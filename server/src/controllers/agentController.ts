import crypto from 'crypto';
import { z } from 'zod';
import dns from 'dns';
import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/authMiddleware';
import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { DEFAULT_TENANT_ID, invalidateStorefrontHostCache } from '../lib/tenant';
import { resolvePreservedPartnerRole, isStaffRole } from '../lib/roleUtils';
import { emitPermissionSync } from '../lib/portalAccess';
import { syncUserOrganizationMembership } from '../lib/tenantBackfill';
import { authenticateSseStream } from '../lib/sseTickets';
import { notificationService } from '../services/notificationService';
import { lookupAvailability, travelDates } from '../services/marketplace/availability';
import { inventoryScope } from '../lib/inventoryAccess';
import { parsePermittedHotelIds } from '../lib/propertyScope';
import {
  computeAgentFinancialSummary,
  getInquiryValueINR,
  parseFirstImageUrl,
} from '../lib/agentFinancials';
import {
  inventoryConflict,
  InventoryForbiddenError,
  acquireSupplyHold,
  blackoutDates,
  releaseRateHold,
  serializeRateHold,
  SLOT_TIME,
  SERVICE_TYPES,
} from '../lib/inventoryExchange';

const CNAME_TARGET = 'cname.kashmircurators.vercel.app';

export interface AgencyBrandingConfig {
  agencyName: string;
  agencyTagline: string;
  logoUrl: string;
  primaryColor: string;
  phone: string;
  website: string;
}

export interface AgencySeatRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'CONCIERGE' | 'OPS_COORDINATOR' | 'SALES_MANAGER';
  code: string;
  isOnline: boolean;
  joinedAt: string;
}

export interface AgencyDomainConfig {
  domain: string;
  status: 'NOT_CONFIGURED' | 'PENDING' | 'VERIFIED' | 'FAILED';
  cnameTarget: string;
  lastCheckedAt: string | null;
  lastError: string | null;
}

interface ParsedOrgSettings {
  branding?: Partial<AgencyBrandingConfig>;
  teamSeats?: AgencySeatRecord[];
  apiKey?: string;
  apiKeyUpdatedAt?: string;
  customDomain?: Partial<AgencyDomainConfig>;
  creditLimit?: number;
  rateHolds?: Array<Record<string, any>>;
  [key: string]: any;
}

function normalizePlan(plan?: string | null): 'STARTER' | 'PRO_DMC' | 'ENTERPRISE' {
  const upper = String(plan || 'STARTER').trim().toUpperCase();
  if (upper === 'ENTERPRISE') return 'ENTERPRISE';
  if (upper === 'PRO_DMC' || upper === 'PROFESSIONAL') return 'PRO_DMC';
  return 'STARTER';
}

function parseOrgSettings(raw: string | null | undefined): ParsedOrgSettings {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getSeatLimitForPlan(plan: 'STARTER' | 'PRO_DMC' | 'ENTERPRISE'): number | null {
  if (plan === 'ENTERPRISE') return null;
  if (plan === 'PRO_DMC') return 3;
  return 1;
}

function getLeadLimitForPlan(plan: 'STARTER' | 'PRO_DMC' | 'ENTERPRISE'): number | null {
  return plan === 'STARTER' ? 15 : null;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function resolveAgentWorkspace(userId: string, createOrgIfMissing = false) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return null;

  let profile = await prisma.agentProfile.findUnique({ where: { userId } });
  const orgIdCandidates = [user.organizationId, profile?.organizationId].filter(
    (id): id is string => Boolean(id && id !== DEFAULT_TENANT_ID)
  );
  let org =
    orgIdCandidates.length > 0
      ? await prisma.organization.findUnique({ where: { id: orgIdCandidates[0] } })
      : null;

  if (!org && createOrgIfMissing) {
    const baseName = profile?.companyName || (user.name ? `${user.name} Travels` : 'Kashmir B2B Partner');
    const slugBase = baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'partner';
    const uniqueSlug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const plan = normalizePlan(profile?.plan);

    org = await prisma.organization.create({
      data: {
        name: baseName,
        slug: uniqueSlug,
        type: 'AGENCY',
        status: 'ACTIVE',
        tier: plan === 'PRO_DMC' ? 'PROFESSIONAL' : plan,
        email: user.email,
        phone: user.phone || null,
        city: profile?.city || null,
        state: profile?.state || null,
        settings: JSON.stringify({})
      }
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { organizationId: org.id }
    });
    await syncUserOrganizationMembership(user.id, org.id, user.role || 'agent').catch(() => null);

    if (profile) {
      profile = await prisma.agentProfile.update({
        where: { id: profile.id },
        data: { organizationId: org.id }
      });
    }
  } else if (org) {
    const membership = await prisma.organizationMembership.findFirst({where:{userId:user.id,organizationId:org.id}});
    if (membership && membership.status!=='ACTIVE') return null;
    if (!membership) await syncUserOrganizationMembership(user.id, org.id, user.role || 'agent').catch(() => null);
  }

  return { user, profile, org };
}

async function saveOrganizationSettings(orgId: string, updater: (prev: ParsedOrgSettings) => ParsedOrgSettings, extraOrgFields: Record<string, any> = {}) {
  const existing = await prisma.organization.findUnique({ where: { id: orgId } });
  const prevSettings = parseOrgSettings(existing?.settings);
  const nextSettings = updater(prevSettings);
  const updated = await prisma.organization.update({
    where: { id: orgId },
    data: {
      ...extraOrgFields,
      settings: JSON.stringify(nextSettings)
    }
  });
  return { organization: updated, settings: nextSettings };
}

function buildAgentInquiryFilter(user: { id: string; email?: string | null; employeeCode?: string | null }) {
  const orClauses: any[] = [{ agentId: user.id }, { userId: user.id }];
  if (user.email) orClauses.push({ assignedTo: user.email });
  if (user.employeeCode) orClauses.push({ assignedTo: user.employeeCode });
  return { OR: orClauses };
}

function publishWorkspaceUpdate(req: AuthRequest, userId: string, tenantId: string | null | undefined, section: string, data: Record<string, any>) {
  const ioRef = realtimeBus.getIo((req as any).io);
  realtimeBus.publish(
    'agent-workspace-updated',
    {
      userId,
      organizationId: tenantId || null,
      section,
      ...data,
      timestamp: new Date().toISOString()
    },
    { io: ioRef, tenantId: tenantId || null, userIds: [userId] }
  );
}

/**
 * Shared ephemeral-ticket SSE stream authenticator for Agent Command Desk.
 */
export const sseQueryTokenBridge = authenticateSseStream;

/**
 * GET /api/agents/stream
 * Authenticated SSE real-time stream strictly scoped to the agent's userId / agency organization
 */
export const streamAgentEvents = (req: AuthRequest, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  const clientId = `agent-sse-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  realtimeBus.addSseClient({
    id: clientId,
    res,
    userId: String(req.user?.id || ''),
    employeeCode: req.user?.employeeCode || req.user?.code,
    role: String(req.user?.role || 'agent'),
    inventoryUser: req.user,
    tenantId: req.user?.organizationId || null
  });

  res.write(
    `event: connected\ndata: ${JSON.stringify({
      status: 'AGENT_STREAM_CONNECTED',
      clientId,
      userId: req.user?.id || null,
      tenantId: req.user?.organizationId || null,
      timestamp: new Date().toISOString()
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`event: heartbeat\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    } catch {
      clearInterval(heartbeat);
      realtimeBus.removeSseClient(clientId);
    }
  }, 20000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  req.on('close', () => {
    clearInterval(heartbeat);
    realtimeBus.removeSseClient(clientId);
  });
};

/**
 * GET /api/agents/realtime/health
 * Live transport telemetry for Agent Command Desk
 */
export const getAgentRealtimeHealth = (req: AuthRequest, res: Response) => {
  res.json({
    ...realtimeBus.getHealth(),
    userId: req.user?.id || null,
    organizationId: req.user?.organizationId || null,
    timestamp: new Date().toISOString()
  });
};

/**
 * POST /api/agents/apply
 * Dedicated Multi-Step Agency Onboarding Application Submission (Public)
 */
export const submitAgencyApplication = async (req: Request, res: Response): Promise<any> => {
  const {
    agencyName,
    authorizedPerson,
    email,
    phone,
    location,
    websiteOrSocial,
    businessCategory = 'TOUR_OPERATOR',
    tourismLicenseNo,
    gstin,
    documentUrl,
    selectedPlan = 'STARTER',
    billingCycle = 'MONTHLY',
    userId: bodyUserId
  } = req.body || {};

  if (!agencyName || !authorizedPerson || !email || !phone || !location) {
    return res.status(400).json({ error: 'Agency name, contact person, email, phone, and location are required.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'Please provide a valid business email address.' });
  }

  const authUser = (req as any).user;
  const isAdminCaller = authUser && ['admin', 'operations'].includes(String(authUser.role || '').toLowerCase());
  // Never trust an unauthenticated caller-supplied userId (prevents spoofing applications onto victim accounts)
  const resolvedUserId = isAdminCaller ? (bodyUserId || null) : (authUser?.id || null);

  try {
    const year = new Date().getFullYear();
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const applicationRef = `KCB2B-${year}-${randomCode}`;

    const application = await prisma.agencyApplication.create({
      data: {
        applicationRef,
        agencyName: String(agencyName).trim(),
        authorizedPerson: String(authorizedPerson).trim(),
        email: normalizedEmail,
        phone: String(phone).trim(),
        location: String(location).trim(),
        websiteOrSocial: websiteOrSocial?.trim() || null,
        businessCategory,
        tourismLicenseNo: tourismLicenseNo?.trim() || null,
        gstin: gstin?.trim() || null,
        documentUrl: documentUrl || null,
        selectedPlan,
        billingCycle,
        userId: resolvedUserId,
        status: 'SUBMITTED'
      }
    });

    if (resolvedUserId) {
      await prisma.notification.create({
        data: {
          userId: String(resolvedUserId),
          title: 'Agency Partner Application Submitted',
          message: `Application ${applicationRef} for ${application.agencyName} is pending Admin verification.`,
          type: 'INFO',
          link: '/agent/landing'
        }
      }).catch(() => null);
    }

    await prisma.auditLog.create({
      data: {
        userId: String(resolvedUserId || authUser?.id || application.id),
        action: 'SUBMIT_AGENCY_APPLICATION',
        details: JSON.stringify({ applicationId: application.id, applicationRef, agencyName: application.agencyName, email: normalizedEmail })
      }
    }).catch(() => null);

    const ioRef = realtimeBus.getIo((req as any).io);
    realtimeBus.publish(
      'new-system-event',
      {
        type: 'AGENCY_APPLICATION_SUBMITTED',
        application,
        message: `New Agency Application received: ${agencyName} (${location}) by ${authorizedPerson}`
      },
      { io: ioRef, userIds: resolvedUserId ? [String(resolvedUserId)] : undefined }
    );

    if (resolvedUserId) {
      await emitPermissionSync(ioRef, String(resolvedUserId), 'AGENCY_APPLICATION_SUBMITTED', { applicationRef });
    }

    res.status(201).json({
      success: true,
      message: 'Agency application submitted successfully. Verification review is underway.',
      applicationRef,
      application
    });
  } catch (error: any) {
    console.error('submitAgencyApplication error:', error);
    res.status(500).json({ error: 'Failed to submit agency application. Please try again.' });
  }
};

/**
 * GET /api/agents/application-status/:query
 * Check real-time application status by reference number or email (Public)
 */
export const getApplicationStatus = async (req: Request, res: Response): Promise<any> => {
  const { query } = req.params;

  if (!query) {
    return res.status(400).json({ error: 'Application reference or email is required' });
  }

  try {
    const cleanQuery = decodeURIComponent(query as string).trim();
    const digitsOnly = cleanQuery.replace(/[^0-9]/g, '').slice(-10);
    const orFilters: any[] = [
      { applicationRef: { equals: cleanQuery, mode: 'insensitive' } },
      { email: { equals: cleanQuery.toLowerCase(), mode: 'insensitive' } },
    ];
    if (digitsOnly.length >= 7) {
      orFilters.push({ phone: { contains: digitsOnly } });
    }

    const application = await prisma.agencyApplication.findFirst({
      where: { OR: orFilters },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        applicationRef: true,
        agencyName: true,
        location: true,
        businessCategory: true,
        selectedPlan: true,
        billingCycle: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      }
    });

    if (!application) {
      return res.status(404).json({ error: 'No agency application found matching those details.' });
    }

    res.json(application);
  } catch (error) {
    console.error('getApplicationStatus error:', error);
    res.status(500).json({ error: 'Failed to look up application status' });
  }
};

/**
 * GET /api/agents/applications
 * Admin review: list all submitted agency applications
 */
export const getApplications = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const { status } = req.query;
    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status as string;
    }

    const applications = await prisma.agencyApplication.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });

    res.json(applications);
  } catch (error) {
    console.error('getApplications error:', error);
    res.status(500).json({ error: 'Failed to list applications' });
  }
};

/**
 * PATCH /api/agents/applications/:id/review
 * Admin review: approve, reject, or request documents
 */
const ALLOWED_AGENCY_REVIEW_STATUSES = new Set([
  'SUBMITTED',
  'UNDER_REVIEW',
  'DOCUMENTS_VERIFIED',
  'NEEDS_INFO',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'REVOKED',
]);

function escapeEmailHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const reviewApplication = async (req: AuthRequest, res: Response): Promise<any> => {
  const { id } = req.params;
  const { status, adminRemarks, commissionPct = 10.0, listOnMarketplace = true } = req.body || {};
  const normalizedStatus = String(status || '').trim().toUpperCase();

  if (!ALLOWED_AGENCY_REVIEW_STATUSES.has(normalizedStatus)) {
    return res.status(400).json({ error: `Invalid application review status '${status}'` });
  }

  try {
    const application = await prisma.agencyApplication.findUnique({ where: { id: id as string } });
    if (!application) return res.status(404).json({ error: 'Application not found' });

    const txResult = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.agencyApplication.update({
        where: { id: id as string },
        data: {
          status: normalizedStatus,
          adminRemarks: adminRemarks || undefined,
          reviewedAt: new Date()
        }
      });

      const linkedUser = application.userId
        ? await tx.user.findUnique({ where: { id: application.userId } })
        : await tx.user.findUnique({ where: { email: String(application.email || '').trim().toLowerCase() } });

      let agencyOrgId: string | null = null;
      let existingProfile: any = null;

      if (linkedUser) {
        if (!application.userId) {
          await tx.agencyApplication.update({
            where: { id: application.id },
            data: { userId: linkedUser.id }
          });
        }
        existingProfile = await tx.agentProfile.findUnique({ where: { userId: linkedUser.id } });

        if (normalizedStatus === 'APPROVED') {
          agencyOrgId =
            existingProfile?.organizationId ||
            (linkedUser.organizationId && linkedUser.organizationId !== DEFAULT_TENANT_ID
              ? linkedUser.organizationId
              : null);

          if (!agencyOrgId) {
            const matchedOrg = await tx.organization.findFirst({
              where: {
                OR: [
                  { email: String(application.email || '').trim().toLowerCase() },
                  { name: application.agencyName }
                ]
              }
            });
            agencyOrgId = matchedOrg?.id || null;
          }

          if (!agencyOrgId) {
            const slugBase = application.agencyName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/(^-|-$)/g, '') || 'partner';
            const createdOrg = await tx.organization.create({
              data: {
                name: application.agencyName,
                slug: `${slugBase}-${Math.floor(100 + Math.random() * 900)}`,
                type: 'AGENCY',
                tier: application.selectedPlan || 'STARTER',
                status: 'ACTIVE',
                email: application.email,
                phone: application.phone,
                city: application.location,
                isMarketplaceVerified: Boolean(listOnMarketplace),
                settings: JSON.stringify({
                  tourismLicenseNo: application.tourismLicenseNo,
                  gstin: application.gstin,
                  commissionPct: parseFloat(String(commissionPct)) || 10.0
                })
              }
            });
            agencyOrgId = createdOrg.id;
          }

          if (agencyOrgId && listOnMarketplace !== undefined) {
            await tx.organization.update({
              where: { id: agencyOrgId },
              data: { isMarketplaceVerified: Boolean(listOnMarketplace) }
            }).catch(() => null);
          }

          await tx.user.update({
            where: { id: linkedUser.id },
            data: {
              role: resolvePreservedPartnerRole(linkedUser.role, 'agent'),
              organizationId: agencyOrgId || undefined
            }
          });
          if (agencyOrgId) {
            await syncUserOrganizationMembership(
              linkedUser.id,
              agencyOrgId,
              resolvePreservedPartnerRole(linkedUser.role, 'agent'),
              tx
            ).catch(() => null);
          }

          const agentCode =
            existingProfile?.agentCode ||
            `AGT-${application.agencyName.toUpperCase().replace(/\s+/g, '-').slice(0, 8)}-${Math.floor(1000 + Math.random() * 9000)}`;

          await tx.agentProfile.upsert({
            where: { userId: linkedUser.id },
            update: {
              companyName: application.agencyName,
              licenseNumber: application.tourismLicenseNo,
              commissionPct: parseFloat(String(commissionPct)) || 10.0,
              status: 'APPROVED',
              plan: application.selectedPlan,
              billingCycle: application.billingCycle,
              applicationRef: application.applicationRef,
              organizationId: agencyOrgId || undefined
            },
            create: {
              userId: linkedUser.id,
              companyName: application.agencyName,
              licenseNumber: application.tourismLicenseNo,
              agentCode,
              commissionPct: parseFloat(String(commissionPct)) || 10.0,
              status: 'APPROVED',
              plan: application.selectedPlan,
              billingCycle: application.billingCycle,
              applicationRef: application.applicationRef,
              organizationId: agencyOrgId || undefined
            }
          });
        } else if (['REJECTED', 'SUSPENDED', 'REVOKED'].includes(normalizedStatus)) {
          if (existingProfile) {
            await tx.agentProfile.update({
              where: { id: existingProfile.id },
              data: { status: normalizedStatus }
            });
          }
          if (!isStaffRole(linkedUser.role)) {
            await tx.user.update({
              where: { id: linkedUser.id },
              data: { role: 'user' }
            });
          }
        }

        await tx.notification.create({
          data: {
            userId: linkedUser.id,
            title: `Agency Application ${normalizedStatus.replace(/_/g, ' ')}`,
            message:
              normalizedStatus === 'APPROVED'
                ? `Welcome ${application.agencyName}! Your B2B Agent Command Desk is now active.`
                : `Your agency application ${application.applicationRef} was updated to ${normalizedStatus}.${adminRemarks ? ` Note: ${adminRemarks}` : ''}`,
            type: normalizedStatus === 'APPROVED' ? 'SUCCESS' : normalizedStatus === 'REJECTED' ? 'WARNING' : 'INFO',
            link: normalizedStatus === 'APPROVED' ? '/agent' : '/agent/landing'
          }
        }).catch(() => null);
      }

      await tx.auditLog.create({
        data: {
          userId: String(req.user?.id || linkedUser?.id || application.id),
          action: 'REVIEW_AGENCY_APPLICATION',
          details: JSON.stringify({
            applicationId: application.id,
            applicationRef: application.applicationRef,
            status: normalizedStatus,
            linkedUserId: linkedUser?.id || null,
            organizationId: agencyOrgId
          })
        }
      }).catch(() => null);

      return { updated, linkedUserId: linkedUser?.id || null, linkedEmail: linkedUser?.email || application.email, agencyOrgId };
    });

    if (txResult.linkedEmail && ['APPROVED', 'REJECTED', 'SUSPENDED', 'REVOKED', 'NEEDS_INFO'].includes(normalizedStatus)) {
      notificationService
        .sendTrackedEmail({
          emailType: 'AGENCY_APPLICATION_REVIEW',
          to: txResult.linkedEmail,
          recipientName: application.authorizedPerson,
          subject: `Kashmir Curators B2B Partner Status: ${normalizedStatus}`,
          html: `<p>Hello ${escapeEmailHtml(application.authorizedPerson)},</p><p>Your agency application <strong>${escapeEmailHtml(application.applicationRef)}</strong> for <strong>${escapeEmailHtml(application.agencyName)}</strong> has been updated to <strong>${escapeEmailHtml(normalizedStatus)}</strong>.</p>${adminRemarks ? `<p>Remarks: ${escapeEmailHtml(adminRemarks)}</p>` : ''}`,
          idempotencyKey: `agency-review-${application.id}-${normalizedStatus}`,
        })
        .catch(() => null);
    }

    if (txResult.linkedUserId) {
      publishWorkspaceUpdate(req, txResult.linkedUserId, txResult.agencyOrgId, 'verification', { status: normalizedStatus });
      await emitPermissionSync((req as any).io, txResult.linkedUserId, 'AGENCY_APPLICATION_REVIEWED', {
        status: normalizedStatus,
        applicationRef: application.applicationRef
      });
    }

    res.json({ success: true, application: txResult.updated });
  } catch (error) {
    console.error('reviewApplication error:', error);
    res.status(500).json({ error: 'Failed to review application' });
  }
};

export const registerAgent = async (req: AuthRequest, res: Response) => {
  const { companyName, licenseNumber, commissionPct, phone, location } = req.body || {};
  try {
    const userId = String(req.user.id);
    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, role: true }
    });
    if (!existingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const existingProfile = await prisma.agentProfile.findUnique({ where: { userId } });
    const isStaff = isStaffRole(existingUser.role);
    const nextStatus = existingProfile?.status === 'APPROVED' || isStaff ? 'APPROVED' : 'PENDING';
    const agentCode =
      existingProfile?.agentCode ||
      `AGT-${String(companyName || 'PARTNER').toUpperCase().replace(/\s+/g, '-').slice(0, 8)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const profile = await prisma.agentProfile.upsert({
      where: { userId },
      update: {
        companyName: companyName || existingProfile?.companyName || existingUser.name,
        licenseNumber,
        commissionPct: parseFloat(commissionPct) || existingProfile?.commissionPct || 0.0,
        status: nextStatus
      },
      create: {
        userId,
        companyName: companyName || existingUser.name,
        licenseNumber,
        agentCode,
        commissionPct: parseFloat(commissionPct) || 0.0,
        status: nextStatus
      }
    });

    // SECURITY: Never promote a normal customer ('user') to 'agent' on self-registration!
    // Preserve staff roles ('admin'/'operations') and already-approved partners cleanly.
    if (isStaff) {
      await prisma.user.update({
        where: { id: userId },
        data: { role: resolvePreservedPartnerRole(existingUser.role, 'agent') }
      });
    } else if (nextStatus === 'PENDING') {
      const existingOpenApp = await prisma.agencyApplication.findFirst({
        where: { userId, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_VERIFIED'] } }
      });
      if (!existingOpenApp) {
        await prisma.agencyApplication.create({
          data: {
            applicationRef: `KCB2B-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
            agencyName: String(companyName || existingUser.name || 'Agency Applicant').trim(),
            authorizedPerson: existingUser.name,
            email: existingUser.email.toLowerCase(),
            phone: String(phone || existingUser.phone || '+919906000000').trim(),
            location: String(location || 'Srinagar').trim(),
            tourismLicenseNo: licenseNumber || null,
            userId,
            status: 'SUBMITTED'
          }
        }).catch(() => null);
      }
    }

    await emitPermissionSync((req as any).io, userId, 'AGENT_REGISTRATION_SUBMITTED', { status: profile.status });

    res.status(201).json({
      message: nextStatus === 'APPROVED'
        ? 'B2B Agent profile active.'
        : 'B2B Agent application submitted and awaiting Admin verification.',
      profile
    });
  } catch (error) {
    console.error('registerAgent error:', error);
    res.status(500).json({ error: 'Failed to submit agent profile.' });
  }
};

/**
 * POST /api/agents/verify-license
 * Persists J&K Tourism accreditation submission into AgentProfile + Organization + AuditLog
 */
export const verifyAgentLicense = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const { companyName, licenseNumber, association, gstin, officeAddress } = req.body || {};
  if (!licenseNumber || !String(licenseNumber).trim()) {
    return res.status(400).json({ error: 'J&K Tourism License Number is required' });
  }

  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace) return res.status(404).json({ error: 'User not found' });

    const resolvedCompany = String(companyName || workspace.profile?.companyName || workspace.user.name || 'Travel Partner').trim();
    const cleanLicense = String(licenseNumber).trim().toUpperCase();
    const agentCode =
      workspace.profile?.agentCode ||
      `AGT-${resolvedCompany.toUpperCase().replace(/\s+/g, '-').slice(0, 8)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const fileMeta = (req as any).file
      ? {
          fileName: (req as any).file.originalname,
          mimeType: (req as any).file.mimetype,
          size: (req as any).file.size
        }
      : null;

    const profile = await prisma.agentProfile.upsert({
      where: { userId },
      update: {
        companyName: resolvedCompany,
        licenseNumber: cleanLicense,
        organizationId: workspace.org?.id || undefined,
        status: workspace.profile?.status === 'APPROVED' ? 'APPROVED' : 'PENDING'
      },
      create: {
        userId,
        companyName: resolvedCompany,
        licenseNumber: cleanLicense,
        agentCode,
        commissionPct: 10.0,
        status: 'PENDING',
        organizationId: workspace.org?.id || undefined
      }
    });

    if (workspace.org) {
      await saveOrganizationSettings(
        workspace.org.id,
        (prev) => ({
          ...prev,
          tourismLicenseNo: cleanLicense,
          association: association ? String(association).trim() : prev.association,
          gstin: gstin ? String(gstin).trim().toUpperCase() : prev.gstin,
          officeAddress: officeAddress ? String(officeAddress).trim() : prev.officeAddress,
          licenseDocumentMeta: fileMeta || prev.licenseDocumentMeta
        }),
        { name: resolvedCompany, address: officeAddress ? String(officeAddress).trim() : workspace.org.address }
      );
    }

    await prisma.auditLog.create({
      data: {
        userId,
        action: 'AGENT_LICENSE_SUBMITTED',
        details: JSON.stringify({
          agentCode: profile.agentCode,
          licenseNumber: cleanLicense,
          association: association || null,
          gstin: gstin || null,
          hasDocument: Boolean(fileMeta)
        })
      }
    }).catch(() => null);

    publishWorkspaceUpdate(req, userId, workspace.org?.id, 'licensing', { profile });

    res.status(200).json({
      success: true,
      message: 'Accreditation details persisted for J&K Tourism verification.',
      profile
    });
  } catch (error) {
    console.error('verifyAgentLicense error:', error);
    res.status(500).json({ error: 'Failed to persist license verification details.' });
  }
};

export const getAgents = async (_req: AuthRequest, res: Response) => {
  try {
    const agents = await prisma.agentProfile.findMany({
      include: {
        user: {
          select: { name: true, email: true, phone: true }
        }
      }
    });
    res.json(agents);
  } catch (error) {
    console.error('getAgents error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const verifyAgent = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { status, commissionPct } = req.body || {};
  const normalizedStatus = String(status || '').trim().toUpperCase();
  if (!['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'REVOKED'].includes(normalizedStatus)) {
    return res.status(400).json({ error: 'Invalid verification status' });
  }

  try {
    const txResult = await prisma.$transaction(async (tx: any) => {
      const existing = await tx.agentProfile.findUnique({ where: { id: id as string } });
      if (!existing) return null;

      const updated = await tx.agentProfile.update({
        where: { id: id as string },
        data: {
          status: normalizedStatus,
          commissionPct: commissionPct !== undefined ? parseFloat(commissionPct) : undefined
        }
      });

      const linkedUser = await tx.user.findUnique({
        where: { id: existing.userId },
        select: { id: true, role: true, email: true, organizationId: true }
      });

      if (linkedUser) {
        if (normalizedStatus === 'APPROVED') {
          await tx.user.update({
            where: { id: linkedUser.id },
            data: { role: resolvePreservedPartnerRole(linkedUser.role, 'agent') }
          });
        } else if (['REJECTED', 'SUSPENDED', 'REVOKED'].includes(normalizedStatus) && !isStaffRole(linkedUser.role)) {
          await tx.user.update({
            where: { id: linkedUser.id },
            data: { role: 'user' }
          });
        }

        await tx.notification.create({
          data: {
            userId: linkedUser.id,
            title: `B2B Agent Access ${normalizedStatus}`,
            message:
              normalizedStatus === 'APPROVED'
                ? 'Your B2B Agent workspace has been verified and activated.'
                : `Your B2B Agent access status is now ${normalizedStatus}.`,
            type: normalizedStatus === 'APPROVED' ? 'SUCCESS' : 'WARNING',
            link: normalizedStatus === 'APPROVED' ? '/agent' : '/agent/landing'
          }
        }).catch(() => null);
      }

      await tx.auditLog.create({
        data: {
          userId: String(req.user.id),
          action: 'VERIFY_AGENT',
          details: JSON.stringify({ agentProfileId: id, targetUserId: existing.userId, status: normalizedStatus, commissionPct })
        }
      }).catch(() => null);

      return updated;
    });

    if (!txResult) {
      return res.status(404).json({ error: 'Agent profile not found.' });
    }

    publishWorkspaceUpdate(req, txResult.userId, txResult.organizationId, 'verification', { status: normalizedStatus, profile: txResult });
    await emitPermissionSync((req as any).io, txResult.userId, 'AGENT_STATUS_UPDATED', { status: normalizedStatus });
    res.json({ message: `Agent status updated to ${normalizedStatus}`, updated: txResult });
  } catch (error) {
    console.error('verifyAgent error:', error);
    res.status(500).json({ error: 'Failed to verify agent.' });
  }
};

/**
 * GET /api/agents/stats
 * Comprehensive live database stats for the Agent Command Desk
 */
export const getAgentStats = async (req: AuthRequest, res: Response) => {
  try {
    const userId = String(req.user.id);
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace) return res.status(404).json({ error: 'User not found' });

    const { user, profile, org } = workspace;
    const plan = normalizePlan(profile?.plan || org?.tier);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [inquiries, bookings] = await Promise.all([
      prisma.inquiry.findMany({ where: buildAgentInquiryFilter(user) }),
      prisma.booking.findMany({ where: { userId } })
    ]);

    const refIds = Array.from(new Set([...bookings.map((b) => b.id), ...inquiries.map((i) => i.id)]));
    const inquiryIds = inquiries.map((i) => i.id);
    const [ledgerRows, hotelReservations] = await Promise.all([
      refIds.length > 0
        ? prisma.transactionLedger.findMany({ where: { bookingId: { in: refIds } } })
        : Promise.resolve([]),
      inquiryIds.length > 0
        ? prisma.hotelReservation.findMany({
            where: { inquiryId: { in: inquiryIds }, status: { notIn: ['Cancelled', 'Rejected'] } },
            select: { id: true, status: true, hotelDues: true, contractRate: true },
          })
        : Promise.resolve([]),
    ]);

    const monthlyLeadsUsed = inquiries.filter((inq) => new Date(inq.createdAt) >= monthStart).length;
    const confirmedInquiries = inquiries.filter((i) => i.leadStage === 'CONFIRMED' || i.leadStage === 'COMPLETED');
    const commissionPct = Number(profile?.commissionPct || 10.0);
    const financials = computeAgentFinancialSummary({
      inquiries,
      bookings,
      ledgerRows,
      hotelReservations,
      commissionPct,
    });
    const settings = parseOrgSettings(org?.settings);

    const defaultBranding: AgencyBrandingConfig = {
      agencyName: settings.branding?.agencyName || profile?.companyName || org?.name || (user.name ? `${user.name} Travels` : ''),
      agencyTagline: settings.branding?.agencyTagline || 'Verified Kashmir Tour Operator & B2B Partner',
      logoUrl: settings.branding?.logoUrl || org?.logo || '',
      primaryColor: settings.branding?.primaryColor || '#d97706',
      phone: settings.branding?.phone || user.phone || org?.phone || '',
      website: settings.branding?.website || profile?.website || ''
    };

    res.json({
      inquiriesCount: inquiries.length,
      monthlyLeadsUsed,
      leadsLimit: getLeadLimitForPlan(plan),
      bookingsCount: bookings.length,
      confirmedCount: confirmedInquiries.length,
      ...financials,
      profile,
      organization: org,
      plan,
      branding: defaultBranding,
      customDomain: {
        domain: settings.customDomain?.domain || org?.domain || '',
        status: settings.customDomain?.status || (org?.domain ? 'PENDING' : 'NOT_CONFIGURED'),
        cnameTarget: CNAME_TARGET,
        lastCheckedAt: settings.customDomain?.lastCheckedAt || null,
        lastError: settings.customDomain?.lastError || null
      },
      apiKey: settings.apiKeyPrefix || (settings.apiKey ? `${String(settings.apiKey).slice(0, 18)}••••` : null),
      hasApiKey: Boolean(settings.apiKeyHash || settings.apiKey),
      teamSeatsCount: Array.isArray(settings.teamSeats) && settings.teamSeats.length > 0 ? settings.teamSeats.length : 1
    });
  } catch (error) {
    console.error('getAgentStats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /api/agents/branding & PUT /api/agents/branding
 */
export const getAgentBranding = async (req: AuthRequest, res: Response) => {
  try {
    const workspace = await resolveAgentWorkspace(String(req.user.id), false);
    if (!workspace) return res.status(404).json({ error: 'User not found' });
    const settings = parseOrgSettings(workspace.org?.settings);

    res.json({
      branding: {
        agencyName: settings.branding?.agencyName || workspace.profile?.companyName || workspace.org?.name || `${workspace.user.name} Travels`,
        agencyTagline: settings.branding?.agencyTagline || 'Verified Kashmir Tour Operator & B2B Partner',
        logoUrl: settings.branding?.logoUrl || workspace.org?.logo || '',
        primaryColor: settings.branding?.primaryColor || '#d97706',
        phone: settings.branding?.phone || workspace.user.phone || '',
        website: settings.branding?.website || workspace.profile?.website || ''
      }
    });
  } catch (error) {
    console.error('getAgentBranding error:', error);
    res.status(500).json({ error: 'Failed to load agency branding' });
  }
};

export const updateAgentBranding = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  const { agencyName, agencyTagline, logoUrl, primaryColor, phone, website } = req.body || {};

  if (!agencyName || !String(agencyName).trim()) {
    return res.status(400).json({ error: 'Agency name is required' });
  }

  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });
    const currentPlan = normalizePlan(workspace.profile?.plan || workspace.org.tier);
    if (currentPlan === 'STARTER') {
      return res.status(403).json({ error: 'Upgrade to Professional DMC or Enterprise to customize white-label branding.' });
    }

    const cleanBranding: AgencyBrandingConfig = {
      agencyName: String(agencyName).trim(),
      agencyTagline: String(agencyTagline || 'Verified Kashmir Tour Operator & B2B Partner').trim(),
      logoUrl: String(logoUrl || '').trim(),
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(String(primaryColor || '')) ? String(primaryColor) : '#d97706',
      phone: String(phone || '').trim(),
      website: String(website || '').trim()
    };

    await saveOrganizationSettings(
      workspace.org.id,
      (prev) => ({ ...prev, branding: cleanBranding }),
      { name: cleanBranding.agencyName, logo: cleanBranding.logoUrl || workspace.org.logo, phone: cleanBranding.phone || workspace.org.phone }
    );

    if (workspace.profile) {
      await prisma.agentProfile.update({
        where: { id: workspace.profile.id },
        data: { companyName: cleanBranding.agencyName, website: cleanBranding.website || undefined }
      });
    }

    publishWorkspaceUpdate(req, userId, workspace.org.id, 'branding', { branding: cleanBranding });
    res.json({ success: true, branding: cleanBranding });
  } catch (error) {
    console.error('updateAgentBranding error:', error);
    res.status(500).json({ error: 'Failed to save agency branding' });
  }
};

/**
 * GET / POST / DELETE /api/agents/team
 * Persists agency team seats in Organization.settings and computes real assigned lead counts from PostgreSQL
 */
export const getAgentTeamSeats = async (req: AuthRequest, res: Response) => {
  try {
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace) return res.status(404).json({ error: 'User not found' });

    const plan = normalizePlan(workspace.profile?.plan || workspace.org?.tier);
    const maxSeats = getSeatLimitForPlan(plan);
    const settings = parseOrgSettings(workspace.org?.settings);
    const agentCode = workspace.profile?.agentCode || `AGT-${userId.slice(0, 6).toUpperCase()}`;

    const primarySeat: AgencySeatRecord = {
      id: `owner-${workspace.user.id}`,
      name: workspace.user.name,
      email: workspace.user.email,
      phone: workspace.user.phone || 'Not set',
      role: 'SALES_MANAGER',
      code: agentCode,
      isOnline: Boolean(workspace.user.isOnline),
      joinedAt: new Date(workspace.user.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
    };

    const storedSeats = Array.isArray(settings.teamSeats) && settings.teamSeats.length > 0
      ? settings.teamSeats
      : [primarySeat];

    const inquiries = await prisma.inquiry.findMany({
      where: buildAgentInquiryFilter(workspace.user),
      select: { id: true, assignedTo: true }
    });

    const enriched = storedSeats.map((seat) => {
      const seatEmail = String(seat.email || '').toLowerCase();
      const seatCode = String(seat.code || '').toLowerCase();
      const assignedLeadsCount = inquiries.filter((inq) => {
        const assignee = String(inq.assignedTo || '').toLowerCase();
        return (assignee && (assignee === seatEmail || assignee === seatCode)) || (seat.id === primarySeat.id && !inq.assignedTo);
      }).length;
      return { ...seat, assignedLeadsCount };
    });

    res.json({ seats: enriched, plan, maxSeats });
  } catch (error) {
    console.error('getAgentTeamSeats error:', error);
    res.status(500).json({ error: 'Failed to fetch team seats' });
  }
};

export const createAgentTeamSeat = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  const { name, email, phone, role = 'CONCIERGE' } = req.body || {};

  if (!name || !String(name).trim() || !email || !String(email).trim()) {
    return res.status(400).json({ error: 'Staff name and email are required' });
  }

  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });

    const plan = normalizePlan(workspace.profile?.plan || workspace.org.tier);
    const maxSeats = getSeatLimitForPlan(plan);
    const settings = parseOrgSettings(workspace.org.settings);
    const agentCode = workspace.profile?.agentCode || `AGT-${userId.slice(0, 6).toUpperCase()}`;

    const existingSeats: AgencySeatRecord[] = Array.isArray(settings.teamSeats) && settings.teamSeats.length > 0
      ? settings.teamSeats
      : [
          {
            id: `owner-${workspace.user.id}`,
            name: workspace.user.name,
            email: workspace.user.email,
            phone: workspace.user.phone || 'Not set',
            role: 'SALES_MANAGER',
            code: agentCode,
            isOnline: Boolean(workspace.user.isOnline),
            joinedAt: new Date(workspace.user.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
          }
        ];

    if (maxSeats !== null && existingSeats.length >= maxSeats) {
      return res.status(403).json({
        error: `Seat limit (${maxSeats}) reached for ${plan} plan. Upgrade your subscription to add more seats.`
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (existingSeats.some((s) => s.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ error: 'A team seat with this email already exists' });
    }

    const allowedRoles = new Set(['CONCIERGE', 'OPS_COORDINATOR', 'SALES_MANAGER']);
    const normalizedRole = allowedRoles.has(String(role).toUpperCase())
      ? (String(role).toUpperCase() as AgencySeatRecord['role'])
      : 'CONCIERGE';

    const newSeat: AgencySeatRecord = {
      id: `seat-${crypto.randomBytes(4).toString('hex')}`,
      name: String(name).trim(),
      email: cleanEmail,
      phone: String(phone || '').trim() || 'Not set',
      role: normalizedRole,
      code: `${agentCode.slice(0, 8)}-S${existingSeats.length + 1}`,
      isOnline: false,
      joinedAt: new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
    };

    const updatedSeats = [...existingSeats, newSeat];
    await saveOrganizationSettings(workspace.org.id, (prev) => ({ ...prev, teamSeats: updatedSeats }));
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'team', { seats: updatedSeats });

    res.status(201).json({ seat: { ...newSeat, assignedLeadsCount: 0 }, seats: updatedSeats });
  } catch (error) {
    console.error('createAgentTeamSeat error:', error);
    res.status(500).json({ error: 'Failed to provision team seat' });
  }
};

export const deleteAgentTeamSeat = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  const memberId = String(req.params.memberId || '');
  if (!memberId) return res.status(400).json({ error: 'memberId is required' });
  if (memberId === `owner-${userId}`) {
    return res.status(400).json({ error: 'Cannot remove the primary agency owner seat' });
  }

  try {
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });

    const settings = parseOrgSettings(workspace.org.settings);
    const existingSeats: AgencySeatRecord[] = Array.isArray(settings.teamSeats) ? settings.teamSeats : [];
    const nextSeats = existingSeats.filter((s) => s.id !== memberId);
    if (nextSeats.length === existingSeats.length) {
      return res.status(404).json({ error: 'Team seat not found' });
    }

    await saveOrganizationSettings(workspace.org.id, (prev) => ({ ...prev, teamSeats: nextSeats }));
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'team', { seats: nextSeats });
    res.json({ success: true, seats: nextSeats });
  } catch (error) {
    console.error('deleteAgentTeamSeat error:', error);
    res.status(500).json({ error: 'Failed to deactivate team seat' });
  }
};

const units = z.number().int().min(1).max(10000);
const queryUnits = z.string().regex(/^\d+$/).transform(Number).pipe(units);
const roomName = z.string().trim().min(1).max(120).regex(/[a-z0-9]/i);
const selectionParams = z.object({
  quantity:queryUnits.optional(),quantityHeld:queryUnits.optional(),
  partySize:queryUnits.optional(),occupancy:queryUnits.optional(),
  roomCategory:roomName.optional(),slotStart:z.string().regex(SLOT_TIME).optional(),
});
const requestKey = z.string().trim().min(1).max(160);
const agentHold = z.object({
  itemId:z.string().trim().min(1).max(120),category:z.string().trim().toUpperCase().optional(),
  sourceType:z.string().trim().toUpperCase().optional(),roomCategory:roomName.nullish(),
  slotStart:z.string().regex(SLOT_TIME).nullish(),quantity:units.optional(),quantityHeld:units.optional(),
  partySize:units.optional(),occupancy:units.optional(),ttlMinutes:z.number().int().positive().optional(),
  startDate:z.string().min(10).max(35).nullish(),endDate:z.string().min(10).max(35).nullish(),
  requestKey:requestKey.optional(),expectedVersion:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  inquiryId:z.string().trim().min(1).max(120).optional(),
});
function ambiguousSelection(p:{quantity?:number;quantityHeld?:number;partySize?:number;occupancy?:number}) {
  return (p.quantity && p.quantityHeld && p.quantity!==p.quantityHeld) ||
    (p.partySize && p.occupancy && p.partySize!==p.occupancy);
}
async function supplyScope(req:AuthRequest) {
  const scope = await inventoryScope(prisma,req);
  if (scope.hotels || scope.role!=='agent') throw new InventoryForbiddenError('Approved agency workspace required.');
  return scope;
}
async function liveAgencyHolds(buyerOrgId:string) {
  const rows = await prisma.rateHold.findMany({
    where:{buyerOrgId,status:'ACTIVE',expiresAt:{gt:new Date()}},orderBy:{createdAt:'desc'},
  });
  return rows.map(serializeRateHold);
}

/**
 * GET /api/agents/supply & POST /api/agents/supply/hold
 * Live wholesale B2B inventory queried directly from PostgreSQL Hotel, Cab & Package models
 */
export const getAgentSupply = async (req: AuthRequest, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const {organizationId:effectiveTenantId,commissionPct} = await supplyScope(req);
    const parsed = selectionParams.safeParse(req.query);
    const dates = travelDates(req.query.startDate,req.query.endDate);
    if (!parsed.success || !dates || ambiguousSelection(parsed.data) || (parsed.data.slotStart && dates.length!==1)) {
      return res.status(400).json({error:'Invalid inventory selection.'});
    }
    const quantity = parsed.data.quantityHeld ?? parsed.data.quantity ?? 1;
    const partySize = parsed.data.partySize ?? parsed.data.occupancy ?? quantity;
    const {roomCategory:room,slotStart} = parsed.data;
    const isDefaultTenant = effectiveTenantId === DEFAULT_TENANT_ID;

    const category = String(req.query.category || 'ALL').toUpperCase();
    const search = String(req.query.search || '').trim().toLowerCase();

    const buildMarketplaceOrOwnWhere = (extra: Record<string, any>) => ({
      ...extra,
      OR: [
        { organizationId: effectiveTenantId },
        ...(isDefaultTenant ? [{ organizationId: null }] : []),
        { visibilityScope: 'MARKETPLACE_SHARED' },
      ],
    });

    const [hotels, cabs, packages, vendorListings] = await Promise.all([
      prisma.hotel.findMany({
        where: buildMarketplaceOrOwnWhere({ isActive: true, moderationStatus: 'VERIFIED' }),
        select:{id:true,name:true,organizationId:true,location:true,image:true,pricePerNight:true,amenities:true,starRating:true,
          rating:true,cancellationPolicy:true,visibilityScope:true,moderationStatus:true},
        take: 50,
      }),
      prisma.cab.findMany({
        where: buildMarketplaceOrOwnWhere({ isActive: true, verificationStatus: 'APPROVED' }),
        select:{id:true,name:true,type:true,organizationId:true,image:true,basePrice:true,features:true,capacity:true,visibilityScope:true},
        take: 50,
      }),
      prisma.package.findMany({
        where: buildMarketplaceOrOwnWhere({ isActive: true, moderationStatus: 'VERIFIED' }),
        select:{id:true,name:true,organizationId:true,image:true,price:true,highlights:true,destination:true,duration:true,
          rating:true,cancellationPolicy:true,visibilityScope:true,moderationStatus:true},
        take: 50,
      }),
      prisma.vendorListing.findMany({
        where: buildMarketplaceOrOwnWhere({ isActive: true, verificationStatus: 'VERIFIED' }),
        select:{id:true,hotelId:true,cabId:true,packageId:true,organizationId:true,category:true,title:true,location:true,
          images:true,basePrice:true,amenitiesOrFeatures:true,rating:true,visibilityScope:true,verificationStatus:true,blackoutDates:true,inventoryCount:true},
        take: 50,
      }),
    ]);

    const supplyItems: Array<Record<string, any>> = [];
    const seenCanonicalIds = new Set<string>();

    hotels.forEach((h: any) => {
      seenCanonicalIds.add(h.id);
      const retailRate = Number(h.pricePerNight || 0);
      const netRate = retailRate;
      let features: string[] = [];
      try {
        const parsed = JSON.parse(h.amenities || '[]');
        if (Array.isArray(parsed)) features = parsed.slice(0, 4).map(String);
      } catch {
        // Ignore malformed JSON amenities
      }
      const isHouseboat = /houseboat|dal|nigeen/i.test(`${h.name} ${h.location}`);
      supplyItems.push({
        id: h.id,
        sourceType: 'HOTEL',
        category: isHouseboat ? 'HOUSEBOAT' : 'HOTEL',
        title: h.name,
        location: h.location,
        image: parseFirstImageUrl(h.image),
        netRate,
        retailRate,
        unit: 'night / contracted room',
        rating: Number(h.reviewCount || 0) > 0 && Number(h.rating || 0) > 0 ? Number(h.rating) : null,
        reviewCount: Number(h.reviewCount || 0),
        features,
        cancellationPolicy: h.cancellationPolicy || 'Standard J&K DMC Terms',
        supplierOrgId: h.organizationId || null,
        visibilityScope: h.visibilityScope || 'MARKETPLACE_SHARED',
        moderationStatus: h.moderationStatus || 'VERIFIED',
      });
    });

    cabs.forEach((c: any) => {
      seenCanonicalIds.add(c.id);
      const retailRate = Number(c.basePrice ?? 0);
      const netRate = retailRate;
      let features: string[] = [];
      try {
        const parsed = JSON.parse(c.features || '[]');
        if (Array.isArray(parsed)) features = parsed.slice(0, 4).map(String);
      } catch {
        // Ignore malformed JSON features
      }
      supplyItems.push({
        id: c.id,
        sourceType: 'CAB',
        category: 'CAB',
        title: `${c.name} (${c.type})`,
        location: `All-Kashmir Fleet • ${c.capacity} Seats`,
        image: parseFirstImageUrl(c.image),
        netRate,
        retailRate,
        unit: 'day transfer tariff',
        rating: Number(c.reviewCount || 0) > 0 && Number(c.rating || 0) > 0 ? Number(c.rating) : null,
        reviewCount: Number(c.reviewCount || 0),
        features,
        cancellationPolicy: 'Free rescheduling 24h before arrival',
        supplierOrgId: c.organizationId || null,
        visibilityScope: c.visibilityScope || 'MARKETPLACE_SHARED',
      });
    });

    packages.forEach((pkg: any) => {
      seenCanonicalIds.add(pkg.id);
      const retailRate = Number(pkg.price || 0);
      const netRate = retailRate;
      let highlights: string[] = [];
      try {
        const parsed = typeof pkg.highlights === 'string' ? JSON.parse(pkg.highlights) : pkg.highlights;
        if (Array.isArray(parsed)) highlights = parsed.slice(0, 3).map(String);
      } catch {
        // Ignore malformed highlights
      }
      supplyItems.push({
        id: pkg.id,
        sourceType: 'PACKAGE',
        category: 'PACKAGE',
        title: pkg.name,
        location: `${pkg.destination} • ${pkg.duration}`,
        image: parseFirstImageUrl(pkg.image),
        netRate,
        retailRate,
        unit: 'per package departure',
        rating: Number(pkg.reviewCount || 0) > 0 && Number(pkg.rating || 0) > 0 ? Number(pkg.rating) : null,
        reviewCount: Number(pkg.reviewCount || 0),
        features: highlights,
        cancellationPolicy: pkg.cancellationPolicy || 'B2B Partner Allotment',
        supplierOrgId: pkg.organizationId || null,
        visibilityScope: pkg.visibilityScope || 'MARKETPLACE_SHARED',
        moderationStatus: pkg.moderationStatus || 'VERIFIED',
      });
    });

    vendorListings.forEach((vl: any) => {
      if ((vl.hotelId && seenCanonicalIds.has(vl.hotelId)) || (vl.cabId && seenCanonicalIds.has(vl.cabId)) || (vl.packageId && seenCanonicalIds.has(vl.packageId))) {
        return;
      }
      const retailRate = Number(vl.basePrice || 0);
      const netRate = retailRate;
      let features: string[] = [];
      try {
        const parsed = JSON.parse(vl.amenitiesOrFeatures || '[]');
        if (Array.isArray(parsed)) features = parsed.slice(0, 4).map(String);
      } catch {
        // Ignore malformed features
      }
      supplyItems.push({
        id: vl.id,
        sourceType: 'LISTING',
        category: vl.category || 'ACTIVITY',
        title: vl.title,
        location: vl.location,
        image: parseFirstImageUrl(vl.images),
        netRate,
        retailRate,
        unit: 'partner service unit',
        rating: Number(vl.reviewCount || 0) > 0 && Number(vl.rating || 0) > 0 ? Number(vl.rating) : null,
        reviewCount: Number(vl.reviewCount || 0),
        features,
        cancellationPolicy: 'Partner Supply Standard Terms',
        supplierOrgId: vl.organizationId || null,
        visibilityScope: vl.visibilityScope || 'MARKETPLACE_SHARED',
        moderationStatus: vl.verificationStatus || 'VERIFIED',
      });
    });

    const suppliers = [...new Set(supplyItems.map(item=>item.supplierOrgId).filter(Boolean))];
    const active = new Set((await prisma.organization.findMany({
      where:{id:{in:suppliers},status:'ACTIVE'},select:{id:true},
    })).map(org=>org.id));
    const filtered = supplyItems.filter((item) => {
      if ((item.supplierOrgId && !active.has(item.supplierOrgId)) || (slotStart && item.sourceType!=='LISTING')) return false;
      const catOk = category === 'ALL' || item.category === category;
      const searchOk =
        !search ||
        String(item.title).toLowerCase().includes(search) ||
        String(item.location).toLowerCase().includes(search);
      return catOk && searchOk;
    });

    const buyerOrgId = effectiveTenantId;
    if (dates.length) {
      const listingLimits = new Map(vendorListings.filter(l=>l.inventoryCount>0 && ['HOTEL','HOMESTAY'].includes(l.category))
        .map(l=>[l.id,l.inventoryCount]));
      const owners = new Map(filtered.map(item=>[`${item.sourceType}:${item.id}`,item.supplierOrgId ?? DEFAULT_TENANT_ID]));
      const availability = await lookupAvailability(dates,filtered.map(item=>[item.sourceType,item.id,room]),
        {slotStart,partySize,buyerOrgId,owners,listingLimits});
      const byListing = new Map(vendorListings.map(v=>[v.id,v]));
      const byCab = new Map(cabs.map(c=>[c.id,c]));
      for (const item of filtered) {
        const listing = item.sourceType==='LISTING' ? byListing.get(item.id) : undefined;
        const blackouts = blackoutDates(listing?.blackoutDates);
        const cab = item.sourceType==='CAB' ? byCab.get(item.id) : undefined;
        const units = cab && (partySize>cab.capacity || quantity!==1) ? 0 :
          availability(item.sourceType,item.id,quantity,blackouts,room);
        item.availableUnits = units;
        const slots = listing && units ? availability.slots(item.id,quantity) : [];
        item.canHold = units!==null && units>=quantity && (!slots.length || !!slotStart);
        item.availabilityStatus = availability.blocked(item.sourceType,item.id,room) ||
          dates.some(d=>blackouts.includes(d.toISOString().slice(0,10))) ? 'BLOCKED' :
          units===null ? 'ON_REQUEST' : units<quantity ? 'SOLD_OUT' : units<=2 ? 'LIMITED' : 'AVAILABLE';
        item.lastVerifiedAt = availability.verifiedAt(item.sourceType,item.id,room);
        const baseRate = item.retailRate;
        const resolvedRetail = availability.tariff(item.sourceType,item.id,baseRate,quantity,room,true);
        const resolvedNet = availability.tariff(item.sourceType,item.id,baseRate,quantity,room);
        item.retailRate = resolvedRetail;
        item.netRate = resolvedNet;
        item.hasNegotiatedRate = resolvedNet < resolvedRetail;
        item.pricingSource = item.hasNegotiatedRate ? 'NEGOTIATED_NET' : 'RETAIL_FALLBACK';
        if (listing) item.slots = slots;
      }
    } else {
      for (const item of filtered) Object.assign(item,{
        availableUnits:null,
        lastVerifiedAt:null,
        canHold:false,
        availabilityStatus:'ON_REQUEST',
        hasNegotiatedRate:false,
        pricingSource:'BASE_RATE',
      });
    }
    const activeHolds = await liveAgencyHolds(buyerOrgId);

    res.json({
      items: filtered,
      checkedAt:new Date().toISOString(),
      commissionPct,
      activeHolds,
      total: filtered.length
    });
  } catch (error) {
    if (error instanceof InventoryForbiddenError) return res.status(403).json({error:error.message});
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('getAgentSupply error:', error);
    res.status(500).json({ error: 'Failed to load wholesale inventory from database' });
  }
};

export const holdAgentSupplyRate = async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control','private, no-store');
  const parsed = agentHold.safeParse(req.body);
  const header = requestKey.optional().safeParse(req.get('Idempotency-Key'));
  if (!parsed.success || !header.success || ambiguousSelection(parsed.data) ||
      (header.data && parsed.data.requestKey && header.data!==parsed.data.requestKey)) {
    return res.status(400).json({error:'Invalid selection or conflicting request keys.'});
  }
  const data = parsed.data;
  const type = z.enum(SERVICE_TYPES).safeParse(data.sourceType ?? data.category ?? 'HOTEL');
  if (!type.success) return res.status(400).json({error:'Invalid inventory source. Use the supplied sourceType.'});
  try {
    const {organizationId:buyerOrgId,userId} = await supplyScope(req);
    const holdRecord = await acquireSupplyHold({
      ...data,buyerOrgId,heldByUserId:userId,entityType:type.data,
      requestKey:data.requestKey ?? header.data,quantityHeld:data.quantityHeld ?? data.quantity,
      partySize:data.partySize ?? data.occupancy,
      onCreated:async (tx,hold)=>{
        if (data.inquiryId) {
          const inquiry = await tx.inquiry.findFirst({where:{id:data.inquiryId,organizationId:buyerOrgId},select:{id:true}});
          if (!inquiry) throw new InventoryForbiddenError('Choose an inquiry in this workspace.');
          await tx.leadActivity.create({data:{
            organizationId:buyerOrgId,inquiryId:inquiry.id,type:'QUOTE_DISPATCHED',
            title:`B2B Rate Locked: ${hold.title}`,description:'Contract rate held.',performedBy:req.user?.name || userId,
          }});
        }
        await tx.auditLog.create({data:{userId,organizationId:buyerOrgId,action:'AGENT_B2B_RATE_HOLD',
          details:JSON.stringify({holdId:hold.id,itemId:hold.itemId,quantity:hold.quantityHeld})}});
      },
    });
    const activeHolds = await liveAgencyHolds(buyerOrgId);
    res.status(201).json({ success: true, hold: holdRecord, activeHolds });
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError) return res.status(403).json({ error: error.message });
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('holdAgentSupplyRate error:', error);
    res.status(500).json({ error: 'Failed to lock wholesale rate' });
  }
};

export const getAgentSupplyHolds = async (req: AuthRequest, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const scope = await supplyScope(req);
    return res.json({activeHolds:await liveAgencyHolds(scope.organizationId)});
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError) return res.status(403).json({error:error.message});
    console.error('getAgentSupplyHolds error:', error.message);
    return res.status(500).json({ error: 'Failed to load active supply holds' });
  }
};

export const releaseAgentSupplyHold = async (req: AuthRequest, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const {userId,organizationId:callerOrgId} = await supplyScope(req);
    const holdId = String(req.params.holdId || '');
    const released = await releaseRateHold(holdId, callerOrgId, false, prisma, userId);
    if (!released) {
      return res.status(404).json({ error: 'Rate hold not found' });
    }

    return res.json({
      success: true,
      hold: released,
      activeHolds: await liveAgencyHolds(callerOrgId),
    });
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError || error?.code === 'INVENTORY_FORBIDDEN') {
      return res.status(403).json({ error: error.message });
    }
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('releaseAgentSupplyHold error:', error.message);
    return res.status(500).json({ error: 'Failed to release supply rate hold' });
  }
};

/**
 * GET /api/agents/api-feed & POST /api/agents/api-keys/regenerate
 * Real PostgreSQL JSON/XML feed backed by Hotel, Cab, and Package tables
 */
export const getAgentApiFeed = async (req: AuthRequest, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace || (workspace.org && workspace.org.status!=='ACTIVE') || parsePermittedHotelIds(req.user?.propertyScope)) {
      return res.status(403).json({error:'Active workspace required.'});
    }
    const category = String(req.query.category || 'hotels').toLowerCase();
    const format = String(req.query.format || 'json').toLowerCase();
    const plan = normalizePlan(workspace.profile?.plan || workspace.org?.tier);
    if (plan !== 'ENTERPRISE') {
      return res.status(403).json({ error: 'Enterprise plan required to access the live XML/JSON inventory feed.' });
    }
    const agentCode = workspace.profile?.agentCode || `AGT-${userId.slice(0, 6).toUpperCase()}`;
    const settings = parseOrgSettings(workspace.org?.settings);
    const apiKeyMasked = settings.apiKeyPrefix || (settings.apiKey ? `${String(settings.apiKey).slice(0, 18)}••••` : null);
    const dates = travelDates(req.query.startDate,req.query.endDate);
    if (!dates) return res.status(400).json({error:'Invalid service dates.'});

    let payload: any;
    if (category === 'cabs') {
      const cabs = await prisma.cab.findMany({
        where: { isActive: true, verificationStatus: 'APPROVED', visibilityScope: 'MARKETPLACE_SHARED' },
        take: 25
      });
      payload = {
        status: 'success',
        timestamp: new Date().toISOString(),
        agencyCode: agentCode,
        plan,
        category: 'cabs',
        count: cabs.length,
        items: cabs.map((c: any) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          capacity: c.capacity,
          b2bNetRate: Number(c.basePrice),
          retailMrp: Number(c.basePrice),
          isActive: Boolean(c.isActive)
        }))
      };
    } else if (category === 'packages') {
      const packages = await prisma.package.findMany({
        where: { isActive: true, moderationStatus:'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
        take: 25
      }).catch(() => []);
      payload = {
        status: 'success',
        timestamp: new Date().toISOString(),
        agencyCode: agentCode,
        plan,
        category: 'packages',
        count: packages.length,
        items: packages.map((p: any) => ({
          id: p.id,
          name: p.name,
          destination: p.destination,
          duration: p.duration,
          b2bNetRate: Number(p.price || 0),
          retailMrp: Number(p.price || 0),
          isActive: Boolean(p.isActive)
        }))
      };
    } else {
      const hotels = await prisma.hotel.findMany({
        where: { isActive: true, moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
        take: 25
      });
      payload = {
        status: 'success',
        timestamp: new Date().toISOString(),
        agencyCode: agentCode,
        plan,
        category: 'hotels',
        count: hotels.length,
        items: hotels.map((h: any) => ({
          id: h.id,
          name: h.name,
          location: h.location,
          starRating: h.starRating,
          b2bNetRate: Number(h.pricePerNight || 0),
          retailMrp: Number(h.pricePerNight || 0),
          isActive: Boolean(h.isActive)
        }))
      };
    }

    if (dates.length && workspace.org) {
      const type = category==='cabs' ? 'CAB' : category==='packages' ? 'PACKAGE' : 'HOTEL';
      const room = type==='HOTEL' && req.query.roomCategory ? String(req.query.roomCategory) : undefined;
      const partySize = Number(req.query.partySize ?? 1);
      if (!Number.isInteger(partySize) || partySize<1 || partySize>10000) return res.status(400).json({error:'Invalid party size.'});
      const calendar = await lookupAvailability(dates,payload.items.map((item:any)=>[type,item.id,room]),{buyerOrgId:workspace.org.id,partySize});
      for (const item of payload.items) {
        item.b2bNetRate = calendar.tariff(type,item.id,item.retailMrp,1,room);
        item.availableUnits = type==='CAB' && partySize>item.capacity ? 0 : calendar(type,item.id,1,[],room);
      }
    }
    if (format === 'xml') {
      const xmlItems = (payload.items || [])
        .map(
          (item: any) =>
            `    <Item id="${escapeXml(item.id)}" name="${escapeXml(item.name)}" location="${escapeXml(item.location || item.destination || item.type || '')}">\n` +
            `      <NetRate currency="INR">${escapeXml(item.b2bNetRate)}</NetRate>\n` +
            `      <RetailMrp currency="INR">${escapeXml(item.retailMrp)}</RetailMrp>\n` +
            (item.availableUnits!=null ? `      <AvailableUnits>${item.availableUnits}</AvailableUnits>\n` : '') +
            `    </Item>`
        )
        .join('\n');

      const xmlPayload =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<KashmirCuratorsB2BFeed version="2.0" timestamp="${escapeXml(payload.timestamp)}">\n` +
        `  <Header>\n` +
        `    <AgencyCode>${escapeXml(agentCode)}</AgencyCode>\n` +
        `    <Category>${escapeXml(category.toUpperCase())}</Category>\n` +
        `    <Count>${escapeXml(payload.count)}</Count>\n` +
        `  </Header>\n` +
        `  <Inventory>\n${xmlItems}\n  </Inventory>\n` +
        `</KashmirCuratorsB2BFeed>`;

      return res.json({ apiKey: apiKeyMasked, hasApiKey: Boolean(settings.apiKeyHash || settings.apiKey), plan, agencyCode: agentCode, format: 'XML', xml: xmlPayload, json: payload });
    }

    res.json({ apiKey: apiKeyMasked, hasApiKey: Boolean(settings.apiKeyHash || settings.apiKey), plan, agencyCode: agentCode, format: 'JSON', json: payload });
  } catch (error) {
    console.error('getAgentApiFeed error:', error);
    res.status(500).json({ error: 'Failed to generate live B2B API feed' });
  }
};

export const regenerateAgentApiKey = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });

    const plan = normalizePlan(workspace.profile?.plan || workspace.org.tier);
    if (plan !== 'ENTERPRISE') {
      return res.status(403).json({ error: 'Enterprise plan required to provision live B2B API keys' });
    }

    const agentCode = workspace.profile?.agentCode || `AGT-${userId.slice(0, 6).toUpperCase()}`;
    const newKey = `kcb2b_live_${agentCode.toLowerCase().replace(/[^a-z0-9]/g, '')}_${crypto.randomBytes(12).toString('hex')}`;
    const apiKeyHash = crypto.createHash('sha256').update(newKey).digest('hex');
    const apiKeyPrefix = `${newKey.slice(0, 18)}••••`;

    await saveOrganizationSettings(workspace.org.id, (prev) => ({
      ...prev,
      apiKey: undefined,
      apiKeyHash,
      apiKeyPrefix,
      apiKeyUpdatedAt: new Date().toISOString()
    }));

    publishWorkspaceUpdate(req, userId, workspace.org.id, 'api-key', { hasApiKey: true, apiKeyPrefix });
    res.json({ success: true, apiKey: newKey, apiKeyPrefix });
  } catch (error) {
    console.error('regenerateAgentApiKey error:', error);
    res.status(500).json({ error: 'Failed to regenerate B2B API key' });
  }
};

/**
 * GET / PUT /api/agents/domain & POST /api/agents/domain/verify
 */
export const getAgentDomain = async (req: AuthRequest, res: Response) => {
  try {
    const workspace = await resolveAgentWorkspace(String(req.user.id), false);
    if (!workspace) return res.status(404).json({ error: 'User not found' });

    const settings = parseOrgSettings(workspace.org?.settings);
    res.json({
      domain: settings.customDomain?.domain || workspace.org?.domain || '',
      status: settings.customDomain?.status || (workspace.org?.domain ? 'PENDING' : 'NOT_CONFIGURED'),
      cnameTarget: CNAME_TARGET,
      lastCheckedAt: settings.customDomain?.lastCheckedAt || null,
      lastError: settings.customDomain?.lastError || null
    });
  } catch (error) {
    console.error('getAgentDomain error:', error);
    res.status(500).json({ error: 'Failed to load custom domain configuration' });
  }
};

export const updateAgentDomain = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  const rawDomain = String(req.body?.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!rawDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(rawDomain)) {
    return res.status(400).json({ error: 'Enter a valid hostname (e.g. quotes.youragency.com)' });
  }

  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });
    const domainPlan = normalizePlan(workspace.profile?.plan || workspace.org.tier);
    if (domainPlan !== 'ENTERPRISE') {
      return res.status(403).json({ error: 'Enterprise plan required to configure a custom domain.' });
    }
    const existingDomainOrg = await prisma.organization.findFirst({
      where: { domain: rawDomain, NOT: { id: workspace.org.id } },
      select: { id: true },
    });
    if (existingDomainOrg) {
      return res.status(409).json({ error: 'This domain is already connected to another agency workspace.' });
    }

    const domainCfg: AgencyDomainConfig = {
      domain: rawDomain,
      status: 'PENDING',
      cnameTarget: CNAME_TARGET,
      lastCheckedAt: null,
      lastError: null
    };

    await saveOrganizationSettings(
      workspace.org.id,
      (prev) => ({ ...prev, customDomain: domainCfg }),
      { domain: rawDomain, domainVerifiedAt: null }
    );
    invalidateStorefrontHostCache(rawDomain);
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'domain', { domainConfig: domainCfg });
    res.json({ success: true, ...domainCfg });
  } catch (error) {
    console.error('updateAgentDomain error:', error);
    res.status(500).json({ error: 'Failed to save custom domain' });
  }
};

export const verifyAgentDomain = async (req: AuthRequest, res: Response) => {
  const userId = String(req.user?.id || '');
  try {
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Custom domain not configured yet' });
    const verifyPlan = normalizePlan(workspace.profile?.plan || workspace.org.tier);
    if (verifyPlan !== 'ENTERPRISE') {
      return res.status(403).json({ error: 'Enterprise plan required to verify a custom domain.' });
    }

    const settings = parseOrgSettings(workspace.org.settings);
    const domain = String(req.body?.domain || settings.customDomain?.domain || workspace.org.domain || '').trim().toLowerCase();
    if (!domain) {
      return res.status(400).json({ error: 'Configure and save a domain before verifying DNS' });
    }

    let status: AgencyDomainConfig['status'] = 'PENDING';
    let lastError: string | null = null;

    try {
      const records = await dns.promises.resolveCname(domain);
      const matched = records.some((r) => r.toLowerCase().replace(/\.$/, '') === CNAME_TARGET);
      if (matched) {
        status = 'VERIFIED';
      } else {
        status = 'FAILED';
        lastError = `Found CNAME [${records.join(', ')}], expected ${CNAME_TARGET}`;
      }
    } catch (dnsErr: any) {
      status = 'PENDING';
      lastError = dnsErr?.code ? `DNS lookup status: ${dnsErr.code}` : 'CNAME record not yet propagating';
    }

    const domainCfg: AgencyDomainConfig = {
      domain,
      status,
      cnameTarget: CNAME_TARGET,
      lastCheckedAt: new Date().toISOString(),
      lastError
    };

    await saveOrganizationSettings(
      workspace.org.id,
      (prev) => ({ ...prev, customDomain: domainCfg }),
      status === 'VERIFIED'
        ? { domain, domainVerifiedAt: new Date() }
        : { domainVerifiedAt: null }
    );
    invalidateStorefrontHostCache(domain);
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'domain', { domainConfig: domainCfg });
    res.json({ success: status === 'VERIFIED', ...domainCfg });
  } catch (error) {
    console.error('verifyAgentDomain error:', error);
    res.status(500).json({ error: 'Failed to verify DNS configuration' });
  }
};

/**
 * GET /api/agents/credit
 * Real PostgreSQL B2B credit facility & settlement ledger (zero hardcoded sample transactions)
 */
export const getAgentCreditLedger = async (req: AuthRequest, res: Response) => {
  try {
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, false);
    if (!workspace) return res.status(404).json({ error: 'User not found' });

    const { user, profile, org } = workspace;
    const plan = normalizePlan(profile?.plan || org?.tier);
    const settings = parseOrgSettings(org?.settings);
    const creditLimit = plan === 'ENTERPRISE' ? Number(settings.creditLimit || 250000) : 0;

    const [inquiries, bookings] = await Promise.all([
      prisma.inquiry.findMany({ where: buildAgentInquiryFilter(user), orderBy: { updatedAt: 'desc' } }),
      prisma.booking.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
    ]);

    // Exclude SaaS subscription payments (stored under profile.id) from supplier/commission credit ledger
    const refIds = Array.from(new Set([
      ...bookings.map((b) => b.id),
      ...inquiries.map((i) => i.id),
    ]));
    const inquiryIds = inquiries.map((i) => i.id);

    const [ledgerRows, hotelReservations] = await Promise.all([
      refIds.length > 0
        ? prisma.transactionLedger.findMany({
            where: { bookingId: { in: refIds } },
            orderBy: { createdAt: 'desc' }
          })
        : Promise.resolve([]),
      inquiryIds.length > 0
        ? prisma.hotelReservation.findMany({
            where: { inquiryId: { in: inquiryIds }, status: { notIn: ['Cancelled', 'Rejected'] } },
            select: { id: true, status: true, hotelDues: true, contractRate: true },
          })
        : Promise.resolve([]),
    ]);

    const activeExposure = inquiries
      .filter((i) => i.leadStage === 'PAYMENT_PENDING' || i.leadStage === 'NEGOTIATION')
      .reduce((sum, i) => sum + getInquiryValueINR(i), 0);

    const commissionPct = Number(profile?.commissionPct || 10.0);
    const financials = computeAgentFinancialSummary({
      inquiries,
      bookings,
      ledgerRows,
      hotelReservations,
      commissionPct,
    });

    const inquiryById = new Map(inquiries.map((i) => [i.id, i]));
    const bookingById = new Map(bookings.map((b) => [b.id, b]));

    const entries = ledgerRows.map((tx: any) => {
      const inq = inquiryById.get(tx.bookingId);
      const bk = bookingById.get(tx.bookingId);
      const isPending = String(tx.type).toUpperCase() === 'CREDIT' && /^pending/i.test(String(tx.description || '').trim());
      return {
        id: tx.paymentId || tx.id,
        date: tx.createdAt,
        description: tx.description || (bk ? bk.itemName : inq ? `${inq.destination} (${inq.duration})` : 'Platform Settlement'),
        guestName: inq?.customerName || user.name,
        amount: Number(tx.amount || 0),
        type: tx.type,
        status: isPending ? 'PENDING' : String(tx.type).toUpperCase() === 'CREDIT' ? 'SETTLED' : 'DEBIT'
      };
    });

    res.json({
      plan,
      creditLimit,
      utilizedCredit: Math.min(creditLimit, activeExposure),
      availableCredit: Math.max(0, creditLimit - activeExposure),
      ...financials,
      entries
    });
  } catch (error) {
    console.error('getAgentCreditLedger error:', error);
    res.status(500).json({ error: 'Failed to load agency financial ledger' });
  }
};

/**
 * GET /api/agents/plans
 * Canonical B2B agency subscription tiers aligned with backend seat and lead enforcement.
 */
export const getAgentPlans = async (_req: Request, res: Response) => {
  const starterLeads = getLeadLimitForPlan('STARTER') ?? 15;
  const proSeats = getSeatLimitForPlan('PRO_DMC') ?? 3;

  res.json({
    plans: [
      {
        id: 'starter',
        code: 'STARTER',
        name: 'Starter Partner',
        tagline: 'Ideal for independent travel consultants and emerging Kashmir agents',
        monthlyPriceInr: 0,
        annualPriceInr: 0,
        annualTotalInr: 0,
        periodLabel: 'Free Forever',
        leadLimitPerMonth: starterLeads,
        teamSeats: getSeatLimitForPlan('STARTER'),
        highlight: false,
        badge: null,
        features: [
          `Up to ${starterLeads} active CRM leads per month`,
          'Standard PDF itinerary generator',
          'Retail tariff view & public availability',
          'Community cab booking requests',
          'Standard email & community support',
          'Live corridor travel advisory alerts'
        ],
        notIncluded: [
          'AI Sales Copilot & auto-pricing',
          'Custom white-label logo branding',
          'Direct wholesale B2B net rates',
          'Priority 4x4 snow-chain cab dispatch',
          'Multi-agent team seats'
        ]
      },
      {
        id: 'professional',
        code: 'PRO_DMC',
        name: 'Professional DMC',
        tagline: 'For established agencies scaling high-margin Kashmir holiday packages',
        monthlyPriceInr: 2999,
        annualPriceInr: 2399,
        annualTotalInr: 28790,
        periodLabel: '/ month',
        leadLimitPerMonth: getLeadLimitForPlan('PRO_DMC'),
        teamSeats: proSeats,
        highlight: true,
        badge: 'Most Popular',
        features: [
          'Unlimited CRM leads & 8-stage Kanban board',
          'AI Sales Copilot & 60s auto-pricing generator',
          'Full White-Label PDF quotes with agency logo & colors',
          'Contracted wholesale net rates across partner estates & fleets*',
          'Priority 4x4 commercial winter cab dispatch',
          `${proSeats} Team Agent seats with activity tracking`,
          'WhatsApp click-to-chat client follow-ups',
          'Live Road Radar corridor alerts (NH44, Sinthan, Gondola)'
        ],
        notIncluded: [
          'Dedicated Key Account Manager',
          'Custom domain client portal',
          'Net 15 credit terms'
        ]
      },
      {
        id: 'enterprise',
        code: 'ENTERPRISE',
        name: 'Enterprise Network',
        tagline: 'For multi-branch travel companies, consolidators, and large DMCs',
        monthlyPriceInr: 7999,
        annualPriceInr: 6399,
        annualTotalInr: 76790,
        periodLabel: '/ month',
        leadLimitPerMonth: getLeadLimitForPlan('ENTERPRISE'),
        teamSeats: getSeatLimitForPlan('ENTERPRISE'),
        highlight: false,
        badge: null,
        features: [
          'Unlimited team seats & granular RBAC',
          'Dedicated Srinagar Key Account Manager',
          'Net 15-day supplier credit terms*',
          'Custom domain client portal (quotes.agency.com)',
          'Direct XML / REST inventory & webhook feed'
        ],
        notIncluded: []
      }
    ]
  });
};

/**
 * GET /api/agents/verify/:agentCode
 * Public non-PII verification badge endpoint for Partner Trust Seals.
 */
export const getPublicAgentVerification = async (req: Request, res: Response): Promise<any> => {
  const rawCode = String(req.params.agentCode || '').trim().toUpperCase();
  if (!rawCode || rawCode.length < 4 || rawCode.length > 40) {
    return res.status(400).json({ error: 'Invalid partner code' });
  }
  try {
    const profile = await prisma.agentProfile.findFirst({
      where: { agentCode: { equals: rawCode, mode: 'insensitive' } },
      select: {
        agentCode: true,
        companyName: true,
        status: true,
        plan: true,
        createdAt: true,
        organization: {
          select: { name: true, city: true, isMarketplaceVerified: true, logo: true, status: true },
        },
      },
    });
    if (!profile) {
      return res.status(404).json({ verified: false, error: 'Partner code not found.' });
    }
    const isApproved = String(profile.status || '').toUpperCase() === 'APPROVED';
    return res.json({
      verified: isApproved,
      agentCode: profile.agentCode,
      companyName: profile.companyName || profile.organization?.name || 'Verified Kashmir Partner',
      city: profile.organization?.city || 'Jammu & Kashmir',
      logo: profile.organization?.logo || null,
      status: isApproved ? 'VERIFIED' : String(profile.status || 'PENDING').toUpperCase(),
      planTier: normalizePlan(profile.plan),
      verifiedSince: profile.createdAt,
    });
  } catch (err) {
    console.error('getPublicAgentVerification error:', err);
    return res.status(500).json({ error: 'Unable to verify partner status right now.' });
  }
};

/**
 * POST /api/agents/plan/downgrade
 * Persists downgrade to STARTER tier on both AgentProfile and Organization in DB.
 */
export const downgradeAgentPlan = async (req: AuthRequest, res: Response): Promise<any> => {
  const userId = String(req.user?.id || '');
  try {
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Workspace unavailable' });

    if (workspace.profile) {
      await prisma.agentProfile.update({
        where: { id: workspace.profile.id },
        data: { plan: 'STARTER', billingCycle: 'MONTHLY' },
      });
    }
    await prisma.organization.update({
      where: { id: workspace.org.id },
      data: { tier: 'STARTER' },
    });

    publishWorkspaceUpdate(req, userId, workspace.org.id, 'plan', { plan: 'STARTER' });
    return res.json({ success: true, plan: 'STARTER' });
  } catch (err) {
    console.error('downgradeAgentPlan error:', err);
    return res.status(500).json({ error: 'Failed to update subscription plan.' });
  }
};

// ============================================================================
// AGENT-OWNED STOREFRONT PACKAGES (scoped to workspace.org.id, admin moderated)
// ============================================================================

const ALLOWED_AGENT_PKG_SCOPES = new Set(['MARKETPLACE_SHARED', 'STOREFRONT_ONLY', 'PRIVATE_TENANT']);

function parsePkgArrays(pkg: any) {
  const safeArr = (val: any) => {
    if (Array.isArray(val)) return val;
    if (typeof val !== 'string' || !val.trim()) return [];
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  return {
    ...pkg,
    highlights: safeArr(pkg.highlights),
    inclusions: safeArr(pkg.inclusions),
    exclusions: safeArr(pkg.exclusions),
    itinerary: safeArr(pkg.itinerary),
  };
}

function sanitizeAgentItinerary(raw: unknown): Array<{ day: number; title: string; description: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .map((entry: any, idx: number) => ({
      day: Number.isFinite(Number(entry?.day)) && Number(entry.day) > 0 ? Math.round(Number(entry.day)) : idx + 1,
      title: String(entry?.title || '').trim().slice(0, 160),
      description: String(entry?.description || entry?.activities || '').trim().slice(0, 800),
    }))
    .filter((d) => d.title.length > 0);
}

/**
 * GET /api/agents/packages
 * List packages owned exclusively by the authenticated agent's organization.
 */
export const getAgentPackages = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const workspace = await resolveAgentWorkspace(String(req.user?.id || ''), true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Agency workspace unavailable' });

    const rows = await prisma.package.findMany({
      where: { organizationId: workspace.org.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({
      organizationSlug: workspace.org.slug,
      isMarketplaceVerified: Boolean(workspace.org.isMarketplaceVerified),
      packages: rows.map(parsePkgArrays),
    });
  } catch (err) {
    console.error('getAgentPackages error:', err);
    return res.status(500).json({ error: 'Failed to load agency packages.' });
  }
};

/**
 * POST /api/agents/packages
 * Creates a public/storefront package strictly under the agent's organizationId.
 * Always enters PENDING moderation so unverified pricing cannot go live unreviewed.
 */
export const createAgentPackage = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Agency workspace unavailable' });

    const body = req.body || {};
    const name = String(body.name || '').trim();
    const destination = String(body.destination || 'Kashmir').trim();
    const duration = String(body.duration || '').trim();
    const price = Number(body.price);
    const originalPrice = body.originalPrice !== undefined && body.originalPrice !== '' ? Number(body.originalPrice) : price;
    if (!name || !duration || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Package name, duration, and positive retail price are required.' });
    }

    const reqScope = String(body.visibilityScope || 'MARKETPLACE_SHARED').toUpperCase();
    const visibilityScope = ALLOWED_AGENT_PKG_SCOPES.has(reqScope) ? reqScope : 'MARKETPLACE_SHARED';
    const cleanStringList = (val: unknown) =>
      Array.isArray(val) ? val.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 30) : [];

    const created = await prisma.package.create({
      data: {
        name: name.slice(0, 160),
        destination: destination.slice(0, 120),
        duration: duration.slice(0, 60),
        price: Math.round(price),
        originalPrice: Number.isFinite(originalPrice) && originalPrice >= price ? Math.round(originalPrice) : Math.round(price),
        rating: 0,
        reviewCount: 0,
        category: String(body.category || 'Holiday Packages').trim().slice(0, 80),
        image: typeof body.image === 'string' && /^https?:\/\//i.test(body.image.trim()) ? body.image.trim().slice(0, 500) : '',
        highlights: JSON.stringify(cleanStringList(body.highlights)),
        inclusions: JSON.stringify(cleanStringList(body.inclusions)),
        exclusions: JSON.stringify(cleanStringList(body.exclusions)),
        itinerary: JSON.stringify(sanitizeAgentItinerary(body.itinerary)),
        bestSeason: String(body.bestSeason || 'All Season').trim().slice(0, 80),
        difficulty: String(body.difficulty || 'Easy').trim().slice(0, 40),
        cancellationPolicy: body.cancellationPolicy ? String(body.cancellationPolicy).trim().slice(0, 300) : null,
        taxRatePct: 5.0,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
        isFeatured: false,
        organizationId: workspace.org.id,
        visibilityScope,
        // Never allow an agency to self-approve public listing visibility
        moderationStatus: 'PENDING',
      },
    });

    publishWorkspaceUpdate(req, userId, workspace.org.id, 'packages', { packageId: created.id });
    return res.status(201).json(parsePkgArrays(created));
  } catch (err) {
    console.error('createAgentPackage error:', err);
    return res.status(500).json({ error: 'Failed to create agency package.' });
  }
};

/**
 * PATCH /api/agents/packages/:id
 * Updates a package strictly belonging to the agent's organizationId.
 * Material edits (name, destination, duration, price, itinerary) return the listing to PENDING review.
 */
export const updateAgentPackage = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Agency workspace unavailable' });

    const existing = await prisma.package.findUnique({ where: { id: String(req.params.id) } });
    if (!existing || existing.organizationId !== workspace.org.id) {
      return res.status(404).json({ error: 'Package not found in your agency workspace.' });
    }

    const body = req.body || {};
    const cleanStringList = (val: unknown) =>
      Array.isArray(val) ? val.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 30) : [];

    const data: Record<string, any> = {};
    let needsRemoderation = false;

    if (body.name !== undefined) {
      const v = String(body.name).trim().slice(0, 160);
      if (!v) return res.status(400).json({ error: 'Package name cannot be empty.' });
      data.name = v;
      if (v !== existing.name) needsRemoderation = true;
    }
    if (body.destination !== undefined) {
      const v = String(body.destination).trim().slice(0, 120);
      data.destination = v || existing.destination;
      if (data.destination !== existing.destination) needsRemoderation = true;
    }
    if (body.duration !== undefined) {
      const v = String(body.duration).trim().slice(0, 60);
      data.duration = v || existing.duration;
      if (data.duration !== existing.duration) needsRemoderation = true;
    }
    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price <= 0) {
        return res.status(400).json({ error: 'Price must be positive.' });
      }
      data.price = Math.round(price);
      if (data.price !== Number(existing.price)) needsRemoderation = true;
    }
    if (body.originalPrice !== undefined) {
      const orig = Number(body.originalPrice);
      const effPrice = data.price ?? Number(existing.price);
      if (Number.isFinite(orig) && orig >= effPrice) data.originalPrice = Math.round(orig);
    }
    if (body.image !== undefined) {
      data.image = typeof body.image === 'string' && /^https?:\/\//i.test(body.image.trim()) ? body.image.trim().slice(0, 500) : '';
    }
    if (body.highlights !== undefined) data.highlights = JSON.stringify(cleanStringList(body.highlights));
    if (body.inclusions !== undefined) data.inclusions = JSON.stringify(cleanStringList(body.inclusions));
    if (body.exclusions !== undefined) data.exclusions = JSON.stringify(cleanStringList(body.exclusions));
    if (body.itinerary !== undefined) {
      data.itinerary = JSON.stringify(sanitizeAgentItinerary(body.itinerary));
      needsRemoderation = true;
    }
    if (body.bestSeason !== undefined) data.bestSeason = String(body.bestSeason).trim().slice(0, 80);
    if (body.difficulty !== undefined) data.difficulty = String(body.difficulty).trim().slice(0, 40);
    if (body.category !== undefined) data.category = String(body.category).trim().slice(0, 80);
    if (body.cancellationPolicy !== undefined) {
      data.cancellationPolicy = body.cancellationPolicy ? String(body.cancellationPolicy).trim().slice(0, 300) : null;
    }
    if (body.visibilityScope !== undefined) {
      const sc = String(body.visibilityScope).toUpperCase();
      if (!ALLOWED_AGENT_PKG_SCOPES.has(sc)) {
        return res.status(400).json({ error: 'Invalid visibility scope.' });
      }
      data.visibilityScope = sc;
      if (sc === 'MARKETPLACE_SHARED' && existing.visibilityScope !== 'MARKETPLACE_SHARED') {
        needsRemoderation = true;
      }
    }
    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);

    if (needsRemoderation && existing.moderationStatus === 'VERIFIED') {
      data.moderationStatus = 'PENDING';
    }

    const updated = await prisma.package.update({ where: { id: existing.id }, data });
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'packages', { packageId: updated.id });
    return res.json(parsePkgArrays(updated));
  } catch (err) {
    console.error('updateAgentPackage error:', err);
    return res.status(500).json({ error: 'Failed to update agency package.' });
  }
};

/**
 * DELETE /api/agents/packages/:id
 * Deletes a package strictly owned by the agent's organizationId.
 */
export const deleteAgentPackage = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const userId = String(req.user?.id || '');
    const workspace = await resolveAgentWorkspace(userId, true);
    if (!workspace || !workspace.org) return res.status(404).json({ error: 'Agency workspace unavailable' });

    const existing = await prisma.package.findUnique({ where: { id: String(req.params.id) } });
    if (!existing || existing.organizationId !== workspace.org.id) {
      return res.status(404).json({ error: 'Package not found in your agency workspace.' });
    }

    await prisma.package.delete({ where: { id: existing.id } });
    publishWorkspaceUpdate(req, userId, workspace.org.id, 'packages', { packageId: existing.id, deleted: true });
    return res.json({ success: true });
  } catch (err) {
    console.error('deleteAgentPackage error:', err);
    return res.status(500).json({ error: 'Failed to delete agency package.' });
  }
};
