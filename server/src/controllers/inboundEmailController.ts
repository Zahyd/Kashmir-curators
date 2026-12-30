import crypto from 'crypto';
import { Request, Response } from 'express';
import { emailQueueService } from '../services/emailQueueService';
import { aiAgentService } from '../services/aiAgentService';
import { notificationService, reservationEmailContext } from '../services/notificationService';
import { isMarketplaceStay, verifiedStayForEmail } from '../services/marketplace/checkout';
import prisma from '../lib/prisma';
import { getRawWebhookPayload, timingSafeStringEqual } from '../lib/webhookSecurity';
import { canAccessTenantRecord, withStrictTenantScope } from '../lib/tenant';
import { canAccessScopedHotel, resolveScopedHotelWhere } from '../lib/propertyScope';
import { publishHospitalityEvent } from '../lib/hospitalityRealtime';
import { canTransitionEmailStatus, normalizeEmailStatusWebhook } from '../lib/hospitalityAnalytics';
import type { AuthRequest } from '../middleware/authMiddleware';

function verifyInboundEmailWebhookAuth(req: Request): { valid: boolean; statusCode?: number; error?: string } {
  const secret = (process.env.INBOUND_EMAIL_WEBHOOK_SECRET || process.env.RESEND_WEBHOOK_SECRET || '').trim();
  const allowUnverified = process.env.ALLOW_UNVERIFIED_INBOUND_EMAIL === 'true';

  if (!secret) {
    if (process.env.NODE_ENV === 'production' && !allowUnverified) {
      return { valid: false, statusCode: 503, error: 'Inbound email webhook verification secret is not configured on server' };
    }
    return { valid: true };
  }

  // 1. Direct shared webhook token header or Authorization Bearer
  const bearerHeader = String(req.headers['authorization'] || '').trim();
  const bearerToken = bearerHeader.toLowerCase().startsWith('bearer ') ? bearerHeader.slice(7).trim() : '';
  const sharedHeader = String(req.headers['x-webhook-secret'] || req.headers['x-inbound-secret'] || '').trim();
  const tokenCandidate = sharedHeader || bearerToken;
  if (tokenCandidate && timingSafeStringEqual(tokenCandidate, secret)) {
    return { valid: true };
  }

  // 2. Svix / Resend HMAC signature verification (`svix-id.svix-timestamp.rawBody` or raw SHA-256 HMAC)
  const svixId = String(req.headers['svix-id'] || '').trim();
  const svixTs = String(req.headers['svix-timestamp'] || '').trim();
  const svixSig = String(req.headers['svix-signature'] || '').trim();
  const rawBody = getRawWebhookPayload(req);
  if (svixId && svixTs && svixSig && rawBody) {
    const keyBytes = secret.startsWith('whsec_')
      ? Buffer.from(secret.slice('whsec_'.length), 'base64')
      : Buffer.from(secret, 'utf8');
    const signedContent = `${svixId}.${svixTs}.${rawBody.toString('utf8')}`;
    const expectedB64 = crypto.createHmac('sha256', keyBytes).update(signedContent).digest('base64');
    const candidateSigs = svixSig.split(/\s+/).map((entry) => entry.replace(/^v\d+,/, ''));
    if (candidateSigs.some((sig) => timingSafeStringEqual(sig, expectedB64))) {
      return { valid: true };
    }
  }

  const hexHeader = String(req.headers['x-webhook-signature'] || req.headers['x-signature-256'] || '').trim();
  if (hexHeader && rawBody) {
    const normalized = hexHeader.replace(/^sha256=/i, '');
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (timingSafeStringEqual(normalized, expectedHex)) {
      return { valid: true };
    }
  }

  return { valid: false, statusCode: 401, error: 'Missing or invalid inbound email webhook signature' };
}

/**
 * Handle incoming email webhooks (Resend Inbound, Cloudflare Email Routing, SendGrid Parse, etc.)
 */
export const receiveInboundWebhook = async (req: Request, res: Response) => {
  const authCheck = verifyInboundEmailWebhookAuth(req);
  if (!authCheck.valid) {
    console.warn(`[InboundWebhook] Rejected unauthenticated request: ${authCheck.error}`);
    return res.status(authCheck.statusCode || 401).json({ error: authCheck.error || 'Webhook verification failed' });
  }

  try {
    const io = req.app.get('io');
    const body = req.body;

    // Resend / Cloudflare / SendGrid webhook payload normalization
    const fromEmail = body.from || body.sender || body.envelope?.from || body['from'] || 'hotel-reception@partner.com';
    const subject = body.subject || 'Hotel Reservation Response';
    const rawText = body.text || body.html || body.content || (typeof body === 'string' ? body : JSON.stringify(body));

    const result = await emailQueueService.processInboundEmailDirect({
      rawText,
      fromEmail,
      subject,
      io
    });

    return res.status(200).json({
      success: true,
      message: 'Inbound hotel email successfully processed by AI Agent',
      result
    });
  } catch (err: any) {
    console.error('[InboundWebhook] Error processing incoming email:', err.message);
    return res.status(500).json({ error: 'Failed to process inbound email', details: err.message });
  }
};

/**
 * Handle provider delivery status webhooks (sent / delivered / bounced / delayed / failed).
 * Uses the same HMAC / shared-secret verification as inbound emails and enforces monotonic transitions.
 */
export const receiveEmailStatusWebhook = async (req: Request, res: Response) => {
  const authCheck = verifyInboundEmailWebhookAuth(req);
  if (!authCheck.valid) {
    return res.status(authCheck.statusCode || 401).json({ error: authCheck.error || 'Webhook verification failed' });
  }

  const normalized = normalizeEmailStatusWebhook(req.body);
  if (!normalized) {
    return res.status(400).json({ error: 'Invalid or unsupported email status webhook payload.' });
  }

  try {
    const record = await prisma.emailDispatchRecord.findFirst({
      where: { messageId: normalized.messageId },
      include: { reservation: { select: { id: true, hotelId: true, organizationId: true } } },
    });

    if (!record) {
      return res.status(202).json({ accepted: true, matched: false, messageId: normalized.messageId });
    }

    if (!canTransitionEmailStatus(record.status, normalized.status)) {
      return res.status(200).json({
        accepted: true,
        matched: true,
        updated: false,
        status: record.status,
        reason: 'Ignored out-of-order status transition',
      });
    }

    let meta: Record<string, any> = {};
    try {
      const parsed = record.deliveryMetadata ? JSON.parse(record.deliveryMetadata) : {};
      if (parsed && typeof parsed === 'object') meta = parsed;
    } catch {
      meta = {};
    }

    const updated = await prisma.emailDispatchRecord.update({
      where: { id: record.id },
      data: {
        status: normalized.status,
        errorMessage: normalized.reason || record.errorMessage,
        deliveryMetadata: JSON.stringify({
          ...meta,
          lastProviderEvent: normalized.providerEvent,
          lastProviderEventAt: normalized.eventTimestamp,
          bounceReason: normalized.reason,
        }),
      },
    });

    publishHospitalityEvent(
      'email-status-updated',
      {
        type: 'EMAIL_STATUS',
        reservationId: record.reservationId,
        dispatchId: record.id,
        status: updated.status,
        messageId: normalized.messageId,
      },
      {
        io: req.app.get('io'),
        tenantId: record.reservation?.organizationId || record.organizationId,
        hotelId: record.reservation?.hotelId,
      }
    );

    return res.status(200).json({
      accepted: true,
      matched: true,
      updated: true,
      dispatchId: updated.id,
      status: updated.status,
    });
  } catch (err: any) {
    console.error('[EmailStatusWebhook] Error:', err.message);
    return res.status(500).json({ error: 'Failed to update email delivery status' });
  }
};

/**
 * Manually analyze an email or WhatsApp message using AI (Employee Dashboard Tool)
 */
export const parseRawHotelReply = async (req: AuthRequest, res: Response) => {
  try {
    const io = req.app.get('io');
    const { rawText, reservationId, fromEmail = 'hotel-reception@partner.com' } = req.body;

    if (typeof rawText !== 'string' || !rawText.trim()) {
      return res.status(400).json({ error: 'Please provide the raw email or message text to analyze.' });
    }
    if (reservationId != null && (typeof reservationId !== 'string' || !reservationId.trim())) {
      return res.status(400).json({ error: 'Invalid reservation ID.' });
    }
    if (reservationId) {
      const stay = await prisma.hotelReservation.findUnique({ where: { id: reservationId } });
      if (!stay) return res.status(404).json({ error: 'Reservation not found' });
      if (!canAccessTenantRecord(req, stay.organizationId) || !canAccessScopedHotel(req.user, stay.hotelId)) {
        return res.status(403).json({ error: 'You cannot review replies for this property.' });
      }
    }

    const result = await emailQueueService.processInboundEmailDirect({
      rawText: rawText.trim(),
      fromEmail,
      subject: 'Front Desk Direct Response',
      reservationId,
      autoMatch: false,
      io
    });

    return res.status(200).json({
      success: true,
      message: result.appliedUpdates?.requiresReview
        ? 'Reply saved. Verify the details in reception to update this paid stay.'
        : 'Hotel reply analyzed.',
      ...result
    });
  } catch (err: any) {
    console.error('[ParseRawHotelReply] Error:', err.message);
    return res.status(500).json({ error: 'AI analysis failed', details: err.message });
  }
};

/**
 * Get live AI Agent Action logs and inbound parsing history
 */
export const getAiAgentLogs = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { reservationId, limit = '20' } = req.query;

    res.setHeader('Cache-Control', 'private, no-store');
    const scope = resolveScopedHotelWhere(withStrictTenantScope({}, req.tenantId), req.user);
    const whereClause: any = Object.keys(scope.where).length ? { reservation: { is: scope.where } } : {};
    const take = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 20));
    if (reservationId && typeof reservationId === 'string') {
      whereClause.reservationId = reservationId;
    }

    const [actions, inbounds] = await Promise.all([
      p.aiAgentActionLog.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          reservation: {
            select: { id: true, bookingReference: true, guestName: true }
          }
        }
      }),
      p.inboundEmailLog.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          reservation: {
            select: { id: true, bookingReference: true, guestName: true }
          }
        }
      })
    ]);

    return res.status(200).json({
      success: true,
      actions,
      inbounds
    });
  } catch (err: any) {
    console.error('[GetAiAgentLogs] Error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch AI logs', details: err.message });
  }
};

/**
 * Trigger an automated AI Smart Follow-Up Reminder for an overdue reservation
 */
export const triggerSmartFollowUp = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const reservationId = String(req.params.reservationId);
    const { attemptCount = 1 } = req.body;

    const reservation = await p.hotelReservation.findUnique({
      where: { id: reservationId },
      include: { hotel: true }
    });

    if (!reservation) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'You cannot send reminders for this property.' });
    }
    if (isMarketplaceStay(reservation) && (!(reservation.receptionEmail || reservation.hotel?.contactEmail) ||
        !await verifiedStayForEmail(reservation))) {
      return res.status(409).json({ error: 'Check the paid stay and its active reception contact before sending a reminder.' });
    }

    // Generate intelligent escalating follow-up email
    const { subject, html, urgencyLevel } = await aiAgentService.generateSmartFollowUp({
      reservation,
      attemptCount: Number(attemptCount) || 1
    });

    const recipient = reservation.receptionEmail || reservation.hotel?.contactEmail || 'operations@kashmircurators.com';

    // Dispatch tracked email
    const dispatchResult = await notificationService.sendTrackedEmail({
      ...reservationEmailContext(reservation),
      emailType: 'REMINDER',
      to: recipient,
      recipientName: reservation.hotel?.name || 'Hotel Reception',
      subject,
      html
    });

    if (dispatchResult.inProgress) return res.status(409).json({ error: dispatchResult.error });
    if (!dispatchResult.success || (isMarketplaceStay(reservation) && dispatchResult.provider === 'SIMULATION')) {
      return res.status(502).json({ error: 'The reminder could not be sent. Check the email provider.' });
    }
    if (dispatchResult.alreadySent) {
      return res.status(200).json({ success: true, message: 'This reminder was already sent.', urgencyLevel, dispatchResult });
    }
    if (dispatchResult.provider === 'SIMULATION') {
      return res.json({ success: true, simulated: true, message: 'Email simulation only. No reminder was sent.', urgencyLevel, dispatchResult });
    }

    // Log AI Agent Action
    await p.aiAgentActionLog.create({
      data: {
        reservationId,
        organizationId: reservation.organizationId,
        actionType: 'SMART_FOLLOWUP_DISPATCHED',
        title: `AI Smart Follow-Up #${attemptCount} Dispatched`,
        description: `Sent ${urgencyLevel} priority reminder to ${recipient} regarding ${reservation.guestName}.`,
        confidence: 0.98,
        metadata: JSON.stringify({
          recipient,
          urgencyLevel,
          subject,
          dispatchResult
        }),
        triggeredBy: 'AI_AGENT'
      }
    });

    return res.status(200).json({
      success: true,
      message: `AI Smart Follow-up #${attemptCount} dispatched successfully`,
      urgencyLevel,
      dispatchResult
    });
  } catch (err: any) {
    console.error('[TriggerSmartFollowUp] Error:', err.message);
    return res.status(500).json({ error: 'Failed to dispatch AI follow-up', details: err.message });
  }
};
