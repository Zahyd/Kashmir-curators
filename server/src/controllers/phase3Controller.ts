import crypto from 'crypto';
import { Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import { timingSafeStringEqual } from '../lib/webhookSecurity';
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  isPrivilegedMfaRole,
  verifyTotpCode,
} from '../lib/totp';
import {
  fetchUpstreamInrRates,
  formatFxRows,
  TRACKED_FX_CURRENCIES,
} from '../services/saas/fxRateService';

// ============================================================================
// 1. RECURRING SAAS SUBSCRIPTIONS & DUNNING WEBHOOK
// ============================================================================

const dunningWebhookSchema = z.object({
  provider: z.enum(['RAZORPAY', 'STRIPE']).default('RAZORPAY'),
  providerSubscriptionId: z.string().trim().min(2).max(120),
  event: z.enum(['ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED', 'RENEWED']),
  organizationId: z.string().trim().optional(),
  planId: z.enum(['STARTER', 'PRO_DMC', 'ENTERPRISE']).optional(),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  amountInr: z.coerce.number().finite().min(0).optional(),
  failureReason: z.string().trim().max(300).optional(),
});

export const getCurrentSubscription = async (req: Request, res: Response) => {
  const orgId = (req as any).user?.organizationId || (req as any).tenantId;
  if (!orgId) {
    return res.json({ subscription: null, planId: 'STARTER', status: 'NONE' });
  }
  try {
    const p = prisma as any;
    const sub = await p.subscription.findFirst({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, tier: true, status: true },
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      organization: org,
      subscription: sub || null,
      planId: sub?.planId || org?.tier || 'STARTER',
      status: sub?.status || 'NONE',
    });
  } catch (err: any) {
    console.error('[Phase3 getCurrentSubscription]', err?.message);
    return res.status(500).json({ error: 'Failed to load subscription.' });
  }
};

export const listSubscriptionsAdmin = async (req: Request, res: Response) => {
  try {
    const rows = await (prisma as any).subscription.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    const scoped = rows.filter((r: any) => !r.organizationId || canAccessTenantRecord(req as any, r.organizationId));
    return res.json(scoped);
  } catch (err: any) {
    console.error('[Phase3 listSubscriptionsAdmin]', err?.message);
    return res.status(500).json({ error: 'Failed to list subscriptions.' });
  }
};

export const cancelSubscriptionAtPeriodEnd = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const orgId = user?.organizationId || (req as any).tenantId;
  if (!orgId) return res.status(400).json({ error: 'No active organization bound.' });

  try {
    const p = prisma as any;
    const sub = await p.subscription.findFirst({
      where: { organizationId: orgId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub) return res.status(404).json({ error: 'No active subscription found.' });

    const updated = await p.subscription.update({
      where: { id: sub.id },
      data: { cancelAtPeriodEnd: true },
    });
    return res.json({ success: true, subscription: updated });
  } catch (err: any) {
    console.error('[Phase3 cancelSubscriptionAtPeriodEnd]', err?.message);
    return res.status(500).json({ error: 'Failed to schedule cancellation.' });
  }
};

export const handleDunningWebhook = async (req: Request, res: Response) => {
  const secret =
    process.env.BILLING_WEBHOOK_SECRET ||
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : process.env.JWT_SECRET);
  if (!secret) {
    return res.status(503).json({ error: 'Billing webhook secret is not configured.' });
  }
  const sigHeader = String(req.headers['x-kc-billing-signature'] || '').trim();
  if (!sigHeader) {
    return res.status(401).json({ error: 'Missing billing webhook signature.' });
  }
  const rawBody = (req as any).rawBody ? (req as any).rawBody : JSON.stringify(req.body || {});
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  if (!timingSafeStringEqual(expected, sigHeader)) {
    return res.status(400).json({ error: 'Invalid billing webhook signature.' });
  }

  const parsed = dunningWebhookSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid dunning event.', details: parsed.error.flatten() });
  }

  try {
    const p = prisma as any;
    const now = new Date();
    const { provider, providerSubscriptionId, event, organizationId, planId, billingCycle, amountInr, failureReason } = parsed.data;
    const existing = await p.subscription.findUnique({ where: { providerSubscriptionId } });

    const periodDays = (billingCycle || existing?.billingCycle || 'MONTHLY') === 'ANNUAL' ? 365 : 30;
    const nextPeriodEnd = new Date(now.getTime() + periodDays * 24 * 60 * 60 * 1000);
    const graceEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const nextStatus =
      event === 'RENEWED' || event === 'ACTIVE'
        ? 'ACTIVE'
        : event === 'PAST_DUE'
          ? 'PAST_DUE'
          : event === 'CANCELLED'
            ? 'CANCELLED'
            : 'EXPIRED';

    if (!existing) {
      if (!organizationId) {
        return res.status(404).json({ error: 'Subscription not found and organizationId omitted.' });
      }
      const created = await p.subscription.create({
        data: {
          organizationId,
          provider,
          providerSubscriptionId,
          planId: planId || 'PRO_DMC',
          billingCycle: billingCycle || 'MONTHLY',
          status: nextStatus,
          amountInr: amountInr ?? 0,
          currency: 'INR',
          currentPeriodStart: now,
          currentPeriodEnd: nextPeriodEnd,
          gracePeriodEndsAt: nextStatus === 'PAST_DUE' ? graceEnd : null,
          lastPaymentAt: nextStatus === 'ACTIVE' ? now : null,
          lastFailureReason: nextStatus === 'PAST_DUE' ? failureReason || 'Payment failed' : null,
        },
      });
      if (nextStatus === 'ACTIVE') {
        await prisma.organization.update({
          where: { id: organizationId },
          data: { tier: planId || 'PRO_DMC' },
        }).catch(() => null);
      }
      return res.status(201).json({ success: true, subscription: created });
    }

    const updated = await p.subscription.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        ...(planId ? { planId } : {}),
        ...(billingCycle ? { billingCycle } : {}),
        ...(amountInr !== undefined ? { amountInr } : {}),
        ...(event === 'RENEWED' ? { currentPeriodStart: now, currentPeriodEnd: nextPeriodEnd, lastPaymentAt: now, gracePeriodEndsAt: null, lastFailureReason: null } : {}),
        ...(event === 'ACTIVE' ? { lastPaymentAt: now, gracePeriodEndsAt: null, lastFailureReason: null } : {}),
        ...(event === 'PAST_DUE' ? { gracePeriodEndsAt: graceEnd, lastFailureReason: failureReason || 'Renewal charge failed' } : {}),
      },
    });

    if (nextStatus === 'EXPIRED' || nextStatus === 'CANCELLED') {
      await prisma.organization.update({
        where: { id: existing.organizationId },
        data: { tier: 'STARTER' },
      }).catch(() => null);
    } else if (nextStatus === 'ACTIVE' && planId) {
      await prisma.organization.update({
        where: { id: existing.organizationId },
        data: { tier: planId },
      }).catch(() => null);
    }

    return res.status(200).json({ success: true, subscription: updated });
  } catch (err: any) {
    console.error('[Phase3 handleDunningWebhook]', err?.message);
    return res.status(500).json({ error: 'Failed to process subscription webhook.' });
  }
};

// ============================================================================
// 2. LIVE MULTI-CURRENCY FX RATES
// ============================================================================

const fxPutSchema = z.object({
  targetCurrency: z.enum(TRACKED_FX_CURRENCIES),
  rateFromInr: z.coerce.number().finite().positive().max(10),
  ttlHours: z.coerce.number().finite().min(1).max(720).optional().default(24),
});

export const getFxRates = async (_req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rows = await p.fxRate.findMany({});
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json(formatFxRows(rows));
  } catch (err: any) {
    if (err?.code === 'P2021') {
      console.error('[Phase3 getFxRates] Schema pending migration (FxRate missing)');
      res.setHeader('Retry-After', '30');
      return res.status(503).json({
        error: 'Exchange rates are temporarily unavailable while database migrations are pending.',
        code: 'SCHEMA_NOT_READY',
        retryAfterSeconds: 30,
      });
    }
    console.error('[Phase3 getFxRates]', err?.message);
    return res.status(500).json({ error: 'Failed to load exchange rates.' });
  }
};

export const setFxRateAdmin = async (req: Request, res: Response) => {
  const parsed = fxPutSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid exchange rate payload.' });
  }
  try {
    const p = prisma as any;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + parsed.data.ttlHours * 3600 * 1000);
    const existing = await p.fxRate.findUnique({ where: { targetCurrency: parsed.data.targetCurrency } });
    const row = existing
      ? await p.fxRate.update({
          where: { id: existing.id },
          data: {
            rateFromInr: parsed.data.rateFromInr,
            source: 'ADMIN_SET',
            fetchedAt: now,
            expiresAt,
          },
        })
      : await p.fxRate.create({
          data: {
            baseCurrency: 'INR',
            targetCurrency: parsed.data.targetCurrency,
            rateFromInr: parsed.data.rateFromInr,
            source: 'ADMIN_SET',
            fetchedAt: now,
            expiresAt,
          },
        });
    return res.status(200).json(row);
  } catch (err: any) {
    console.error('[Phase3 setFxRateAdmin]', err?.message);
    return res.status(500).json({ error: 'Failed to save exchange rate.' });
  }
};

export const refreshFxRatesAdmin = async (_req: Request, res: Response) => {
  try {
    const upstream = await fetchUpstreamInrRates();
    if (!upstream) {
      return res.status(503).json({
        error: 'Live FX provider unreachable. Existing cached rates remain unchanged.',
      });
    }
    const p = prisma as any;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 12 * 3600 * 1000);
    for (const [currency, rate] of Object.entries(upstream)) {
      const existing = await p.fxRate.findUnique({ where: { targetCurrency: currency } });
      if (existing) {
        await p.fxRate.update({
          where: { id: existing.id },
          data: { rateFromInr: rate, source: 'LIVE_API', fetchedAt: now, expiresAt },
        });
      } else {
        await p.fxRate.create({
          data: {
            baseCurrency: 'INR',
            targetCurrency: currency,
            rateFromInr: rate,
            source: 'LIVE_API',
            fetchedAt: now,
            expiresAt,
          },
        });
      }
    }
    const rows = await p.fxRate.findMany({});
    return res.json(formatFxRows(rows));
  } catch (err: any) {
    console.error('[Phase3 refreshFxRatesAdmin]', err?.message);
    return res.status(500).json({ error: 'Failed to refresh FX rates.' });
  }
};

// ============================================================================
// 3. RELATIONAL TEAM INVITES -> OrganizationMembership
// ============================================================================

const inviteSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().min(2).max(120),
  role: z.enum(['agent', 'operations', 'sales', 'finance', 'marketing', 'owner']).default('agent'),
});

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export const listTeamMembersAndInvites = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const orgId = user?.organizationId || (req as any).tenantId;
  if (!orgId) return res.json({ members: [], invites: [] });
  try {
    const p = prisma as any;
    const [members, invites] = await Promise.all([
      p.organizationMembership.findMany({
        where: { organizationId: orgId },
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      p.teamInvite.findMany({
        where: { organizationId: orgId, status: 'PENDING' },
        select: { id: true, email: true, name: true, role: true, status: true, expiresAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return res.json({ members, invites });
  } catch (err: any) {
    console.error('[Phase3 listTeamMembersAndInvites]', err?.message);
    return res.status(500).json({ error: 'Failed to load team directory.' });
  }
};

export const createTeamInvite = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const orgId = user?.organizationId || resolveWriteTenantId(req as any);
  if (!orgId) return res.status(400).json({ error: 'Organization context required.' });

  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid invite details.', details: parsed.error.flatten() });
  }

  try {
    const p = prisma as any;
    const email = parsed.data.email.toLowerCase();
    const existingPending = await p.teamInvite.findFirst({
      where: { organizationId: orgId, email, status: 'PENDING' },
    });
    if (existingPending) {
      return res.status(409).json({ error: 'A pending invitation already exists for this email.' });
    }

    const rawToken = `kc_inv_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invite = await p.teamInvite.create({
      data: {
        organizationId: orgId,
        invitedByUserId: user?.id || null,
        email,
        name: parsed.data.name,
        role: parsed.data.role,
        tokenHash,
        status: 'PENDING',
        expiresAt,
      },
      select: { id: true, email: true, name: true, role: true, status: true, expiresAt: true, createdAt: true },
    });

    // Return raw token ONCE so admin can copy/dispatch invite URL safely
    return res.status(201).json({ invite, inviteToken: rawToken });
  } catch (err: any) {
    console.error('[Phase3 createTeamInvite]', err?.message);
    return res.status(500).json({ error: 'Failed to create team invite.' });
  }
};

export const acceptTeamInvite = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const userId = String(user?.id || '');
  const userEmail = String(user?.email || '').trim().toLowerCase();
  const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!userId || !rawToken) {
    return res.status(400).json({ error: 'Authentication and invite token are required.' });
  }

  try {
    const p = prisma as any;
    const tokenHash = sha256Hex(rawToken);
    const invite = await p.teamInvite.findUnique({ where: { tokenHash } });
    if (!invite || invite.status !== 'PENDING') {
      return res.status(404).json({ error: 'Invitation not found or already used.' });
    }
    if (new Date(invite.expiresAt).getTime() < Date.now()) {
      await p.teamInvite.update({ where: { id: invite.id }, data: { status: 'EXPIRED' } });
      return res.status(410).json({ error: 'Invitation has expired.' });
    }
    if (String(invite.email).toLowerCase() !== userEmail) {
      return res.status(403).json({ error: 'This invitation was issued to a different email address.' });
    }

    const membership = await prisma.$transaction(async (tx: any) => {
      const existing = await tx.organizationMembership.findFirst({
        where: { userId, organizationId: invite.organizationId },
      });
      const mem = existing
        ? await tx.organizationMembership.update({
            where: { id: existing.id },
            data: { role: invite.role, status: 'ACTIVE' },
          })
        : await tx.organizationMembership.create({
            data: {
              userId,
              organizationId: invite.organizationId,
              role: invite.role,
              status: 'ACTIVE',
              isDefault: true,
            },
          });
      await tx.teamInvite.update({
        where: { id: invite.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      await tx.user.update({
        where: { id: userId },
        data: { organizationId: invite.organizationId },
      });
      return mem;
    });

    return res.status(200).json({ success: true, membership });
  } catch (err: any) {
    console.error('[Phase3 acceptTeamInvite]', err?.message);
    return res.status(500).json({ error: 'Failed to accept invitation.' });
  }
};

export const revokeTeamInvite = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const invite = await p.teamInvite.findUnique({ where: { id: req.params.id } });
    if (!invite) return res.status(404).json({ error: 'Invitation not found.' });
    if (!canAccessTenantRecord(req as any, invite.organizationId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    await p.teamInvite.update({ where: { id: invite.id }, data: { status: 'REVOKED' } });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[Phase3 revokeTeamInvite]', err?.message);
    return res.status(500).json({ error: 'Failed to revoke invitation.' });
  }
};

// ============================================================================
// 4. PRIVILEGED MFA / TOTP 2FA (+ SINGLE-USE RECOVERY CODES)
// ============================================================================

export const getMfaStatus = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const userId = String(user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const record = await (prisma as any).userMfa.findUnique({ where: { userId } });
    const hashes = Array.isArray(record?.recoveryCodeHashesJson) ? record.recoveryCodeHashesJson : [];
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      enabled: Boolean(record?.enabled),
      requiredForRole: isPrivilegedMfaRole(user?.role),
      remainingRecoveryCodes: hashes.length,
      verifiedAt: record?.verifiedAt || null,
    });
  } catch (err: any) {
    console.error('[Phase3 getMfaStatus]', err?.message);
    return res.status(500).json({ error: 'Failed to load MFA status.' });
  }
};

export const setupMfa = async (req: Request, res: Response) => {
  const user = (req as any).user;
  const userId = String(user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  try {
    const secret = generateTotpSecret();
    const secretEncrypted = encryptMfaSecret(secret);
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryCodeHashesJson = recoveryCodes.map(hashRecoveryCode);
    const otpauthUri = buildOtpAuthUri(secret, user?.email || userId);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 240,
      margin: 2,
      color: { dark: '#0B332B', light: '#FAF9F6' },
    });

    const p = prisma as any;
    const existing = await p.userMfa.findUnique({ where: { userId } });
    if (existing) {
      await p.userMfa.update({
        where: { userId },
        data: { secretEncrypted, recoveryCodeHashesJson, enabled: false, verifiedAt: null },
      });
    } else {
      await p.userMfa.create({
        data: { userId, secretEncrypted, recoveryCodeHashesJson, enabled: false },
      });
    }

    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({
      otpauthUri,
      qrDataUrl,
      manualKey: secret,
      recoveryCodes,
    });
  } catch (err: any) {
    console.error('[Phase3 setupMfa]', err?.message);
    return res.status(500).json({ error: 'Failed to initialize TOTP setup.' });
  }
};

async function validateTotpOrRecovery(userId: string, code: string): Promise<{ ok: boolean; usedRecovery: boolean }> {
  const p = prisma as any;
  const record = await p.userMfa.findUnique({ where: { userId } });
  if (!record) return { ok: false, usedRecovery: false };

  const clean = String(code || '').trim();
  const secret = decryptMfaSecret(record.secretEncrypted);
  if (/^\d{6}$/.test(clean) && verifyTotpCode(secret, clean)) {
    await p.userMfa.update({ where: { userId }, data: { lastUsedAt: new Date() } });
    return { ok: true, usedRecovery: false };
  }

  // Try single-use recovery code
  const candidateHash = hashRecoveryCode(clean);
  const existingHashes: string[] = Array.isArray(record.recoveryCodeHashesJson)
    ? record.recoveryCodeHashesJson
    : [];
  const matchIdx = existingHashes.findIndex((h) => timingSafeStringEqual(h, candidateHash));
  if (matchIdx !== -1) {
    const remaining = existingHashes.filter((_, i) => i !== matchIdx);
    await p.userMfa.update({
      where: { userId },
      data: { recoveryCodeHashesJson: remaining, lastUsedAt: new Date() },
    });
    return { ok: true, usedRecovery: true };
  }

  return { ok: false, usedRecovery: false };
}

export const enableMfa = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const code = String(req.body?.code || '').trim();
  if (!userId || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Enter the 6-digit code from your authenticator app.' });
  }
  try {
    const p = prisma as any;
    const record = await p.userMfa.findUnique({ where: { userId } });
    if (!record) return res.status(404).json({ error: 'Start MFA setup first.' });
    const secret = decryptMfaSecret(record.secretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      return res.status(400).json({ error: 'Invalid verification code. Check your device clock and retry.' });
    }
    await p.userMfa.update({
      where: { userId },
      data: { enabled: true, verifiedAt: new Date(), lastUsedAt: new Date() },
    });
    return res.json({ success: true, enabled: true });
  } catch (err: any) {
    console.error('[Phase3 enableMfa]', err?.message);
    return res.status(500).json({ error: 'Failed to enable MFA.' });
  }
};

export const verifyMfa = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const code = String(req.body?.code || '').trim();
  if (!userId || !code) return res.status(400).json({ error: 'Verification code required.' });
  try {
    const result = await validateTotpOrRecovery(userId, code);
    if (!result.ok) {
      return res.status(403).json({ error: 'Invalid MFA or recovery code.' });
    }
    return res.json({ success: true, usedRecoveryCode: result.usedRecovery });
  } catch (err: any) {
    console.error('[Phase3 verifyMfa]', err?.message);
    return res.status(500).json({ error: 'MFA verification failed.' });
  }
};

export const disableMfa = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const code = String(req.body?.code || '').trim();
  if (!userId || !code) return res.status(400).json({ error: 'Provide a current TOTP or recovery code.' });
  try {
    const result = await validateTotpOrRecovery(userId, code);
    if (!result.ok) return res.status(403).json({ error: 'Invalid code.' });
    await (prisma as any).userMfa.update({
      where: { userId },
      data: { enabled: false, verifiedAt: null },
    });
    return res.json({ success: true, enabled: false });
  } catch (err: any) {
    console.error('[Phase3 disableMfa]', err?.message);
    return res.status(500).json({ error: 'Failed to disable MFA.' });
  }
};
