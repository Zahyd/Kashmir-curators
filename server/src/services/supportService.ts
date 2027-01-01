import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  validateBase64Attachment,
} from '../lib/attachmentValidator';
import { invalidateMarketplaceMetrics } from '../lib/cache';
import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { scrubStringSecrets } from '../lib/sentryScrub';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import type { AuthRequest } from '../middleware/authMiddleware';
import { sanitizeReviewText } from './reviewService';

export const SUPPORT_CATEGORIES = [
  'BOOKING',
  'PAYMENT',
  'REFUND',
  'DISPUTE',
  'CHARGEBACK',
  'RELIABILITY_APPEAL',
  'GENERAL',
] as const;
export const SUPPORT_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const SUPPORT_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'RESOLVED',
  'CLOSED',
] as const;
export const APPEAL_OUTCOMES = ['UPHELD', 'OVERTURNED', 'PARTIAL'] as const;

export const SUPPORT_STAFF_ROLES = ['admin', 'director', 'operations', 'finance'];
export const CHARGEBACK_EXPORT_ROLES = ['admin', 'director', 'finance'];
export const APPEAL_REVIEW_ROLES = ['admin', 'director', 'operations'];

const SLA_HOURS: Record<(typeof SUPPORT_PRIORITIES)[number], number> = {
  URGENT: 2,
  HIGH: 8,
  MEDIUM: 24,
  LOW: 72,
};

export class SupportHttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isSupportStaff(role: string | undefined): boolean {
  return SUPPORT_STAFF_ROLES.includes(String(role || '').toLowerCase());
}

export function computeSlaDueAt(priority: (typeof SUPPORT_PRIORITIES)[number], from = new Date()): Date {
  return new Date(from.getTime() + SLA_HOURS[priority] * 3_600_000);
}

export function generateTicketRef(): string {
  return `KC-SUP-${randomBytes(4).toString('hex').toUpperCase()}`;
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local[0]}***@${domain[0] || '*'}***`;
}

function maskName(name: string | null | undefined): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  return parts.map((p) => `${p[0]}***`).join(' ');
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface HistoryEntry {
  action: string;
  actorId?: string;
  actorRole: string;
  at: string;
  note?: string;
}

function parseHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is HistoryEntry => Boolean(e && typeof e === 'object' && 'action' in e));
}

function appendHistory(raw: unknown, entry: HistoryEntry): Prisma.InputJsonValue {
  return [...parseHistory(raw), entry] as unknown as Prisma.InputJsonValue;
}

function sanitizeHistoryForViewer(raw: unknown, staffView: boolean) {
  return parseHistory(raw).map((e) => ({
    action: String(e.action),
    actorRole: String(e.actorRole || 'system'),
    at: String(e.at),
    ...(e.note ? { note: String(e.note) } : {}),
    ...(staffView && e.actorId ? { actorId: String(e.actorId) } : {}),
  }));
}

const attachmentInputSchema = z.object({
  fileName: z.string().min(1).max(160),
  mimeType: z.string().min(1).max(80),
  dataBase64: z.string().min(1),
});

export const createTicketSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES).default('GENERAL'),
  priority: z.enum(SUPPORT_PRIORITIES).optional(),
  subject: z.string().trim().min(3).max(160),
  body: z.string().trim().min(2).max(4000),
  bookingId: z.string().trim().min(1).max(120).optional(),
  hotelReservationId: z.string().trim().min(1).max(120).optional(),
  supplierId: z.string().trim().min(1).max(120).optional(),
  appealEventRef: z.string().trim().max(120).optional(),
  appealEvidence: z.string().trim().max(4000).optional(),
  attachments: z.array(attachmentInputSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
});

export const replyTicketSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  isInternal: z.boolean().optional(),
  markWaitingCustomer: z.boolean().optional(),
  attachments: z.array(attachmentInputSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
});

export const updateTicketSchema = z.object({
  status: z.enum(SUPPORT_STATUSES).optional(),
  priority: z.enum(SUPPORT_PRIORITIES).optional(),
  assignedToId: z.string().trim().min(1).max(120).nullable().optional(),
  escalate: z.boolean().optional(),
  resolutionNote: z.string().trim().max(1500).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const resolveAppealSchema = z.object({
  outcome: z.enum(APPEAL_OUTCOMES),
  reason: z.string().trim().min(10).max(1000),
});

export const listTicketsQuerySchema = z.object({
  status: z.enum([...SUPPORT_STATUSES, 'ALL']).optional(),
  category: z.enum([...SUPPORT_CATEGORIES, 'ALL']).optional(),
  priority: z.enum([...SUPPORT_PRIORITIES, 'ALL']).optional(),
  slaBreached: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

function parseAndValidateAttachments(rawList?: Array<z.infer<typeof attachmentInputSchema>>) {
  if (!rawList || rawList.length === 0) return [];
  if (rawList.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new SupportHttpError(400, 'TOO_MANY_ATTACHMENTS', `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} attachments per message.`);
  }
  return rawList.map((item) => {
    try {
      return validateBase64Attachment(item);
    } catch (err) {
      throw new SupportHttpError(
        400,
        'INVALID_ATTACHMENT',
        err instanceof Error ? err.message : 'Invalid attachment.'
      );
    }
  });
}

function mapLegacyCategory(raw: unknown): {
  category: (typeof SUPPORT_CATEGORIES)[number];
  priority: (typeof SUPPORT_PRIORITIES)[number];
} {
  const upper = String(raw || 'GENERAL').toUpperCase();
  if (upper === 'SAFETY') return { category: 'DISPUTE', priority: 'URGENT' };
  if (upper === 'PAYMENT') return { category: 'PAYMENT', priority: 'HIGH' };
  if (upper === 'BOOKING' || upper === 'DRIVER') return { category: 'BOOKING', priority: 'MEDIUM' };
  return { category: 'GENERAL', priority: 'MEDIUM' };
}

/**
 * Idempotently bridges legacy User.uploadedDocuments.supportMessages into relational
 * SupportTicket + SupportMessage rows without mutating uploadedDocuments or duplicating tickets.
 */
export async function syncLegacySupportMessagesForUser(userId: string): Promise<{ migrated: number }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, organizationId: true, role: true, uploadedDocuments: true },
  });
  if (!user?.uploadedDocuments) return { migrated: 0 };

  const vault = parseJsonObject(user.uploadedDocuments);
  const legacyList = Array.isArray(vault.supportMessages) ? vault.supportMessages : [];
  if (legacyList.length === 0) return { migrated: 0 };

  let migrated = 0;
  for (const raw of legacyList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const legacyId = String(item.id || '').trim();
    const body = sanitizeReviewText(item.message || '', 4000);
    if (!legacyId || !body) continue;

    const legacyRef = `legacy:${userId}:${legacyId}`;
    const exists = await prisma.supportTicket.findUnique({ where: { legacyRef }, select: { id: true } });
    if (exists) continue;

    const { category, priority } = mapLegacyCategory(item.category);
    const createdAt = item.createdAt && !Number.isNaN(new Date(String(item.createdAt)).getTime())
      ? new Date(String(item.createdAt))
      : new Date();
    const bookingRef = item.bookingRef ? String(item.bookingRef).trim().slice(0, 120) : null;

    try {
      await prisma.$transaction(async (tx) => {
        const ticket = await tx.supportTicket.create({
          data: {
            ticketRef: generateTicketRef(),
            legacyRef,
            organizationId: user.organizationId || DEFAULT_TENANT_ID,
            createdById: user.id,
            category,
            priority,
            status: 'OPEN',
            subject: sanitizeReviewText(
              bookingRef ? `${category} enquiry (${bookingRef})` : `Legacy ${category.toLowerCase()} message`,
              160
            ),
            bookingId: bookingRef,
            slaDueAt: computeSlaDueAt(priority, createdAt),
            resolutionHistory: [
              {
                action: 'MIGRATED_FROM_VAULT',
                actorRole: 'system',
                at: createdAt.toISOString(),
                note: `Preserved legacy reference ${legacyId}`,
              },
            ] as unknown as Prisma.InputJsonValue,
            createdAt,
            updatedAt: createdAt,
          },
        });
        await tx.supportMessage.create({
          data: {
            ticketId: ticket.id,
            authorId: user.id,
            authorRole: item.sender === 'desk' ? 'operations' : String(user.role || 'user'),
            isInternal: false,
            body,
            attachments: [] as unknown as Prisma.InputJsonValue,
            createdAt,
          },
        });
      });
      migrated += 1;
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        throw err;
      }
    }
  }
  return { migrated };
}

async function resolveSupplierIdsForUser(userId: string, organizationId?: string | null): Promise<string[]> {
  const rows = await prisma.supplier.findMany({
    where: {
      OR: [
        { userId },
        ...(organizationId ? [{ organizationId }] : []),
      ],
    },
    select: { id: true, userId: true },
  });
  return rows.filter((s) => s.userId === userId || !s.userId).map((s) => s.id);
}

function serializeTicket(ticket: any, staffView: boolean, now = new Date()) {
  const slaBreached =
    ['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER'].includes(ticket.status) &&
    new Date(ticket.slaDueAt).getTime() < now.getTime();
  return {
    id: ticket.id,
    ticketRef: ticket.ticketRef,
    organizationId: ticket.organizationId || null,
    createdById: ticket.createdById,
    assignedToId: ticket.assignedToId || null,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    subject: ticket.subject,
    bookingId: ticket.bookingId || null,
    hotelReservationId: ticket.hotelReservationId || null,
    supplierId: ticket.supplierId || null,
    appealEventRef: ticket.appealEventRef || null,
    appealEvidence: ticket.appealEvidence || null,
    appealOutcome: ticket.appealOutcome || null,
    slaDueAt: ticket.slaDueAt,
    slaBreached,
    escalatedAt: ticket.escalatedAt || null,
    resolvedAt: ticket.resolvedAt || null,
    closedAt: ticket.closedAt || null,
    reopenedCount: Number(ticket.reopenedCount || 0),
    resolutionNote: ticket.resolutionNote || null,
    resolutionHistory: sanitizeHistoryForViewer(ticket.resolutionHistory, staffView),
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}

function serializeMessage(msg: any) {
  return {
    id: msg.id,
    ticketId: msg.ticketId,
    authorRole: msg.authorRole,
    isInternal: Boolean(msg.isInternal),
    body: msg.body,
    attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
    createdAt: msg.createdAt,
  };
}

async function assertCanAccessTicket(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticket: any
): Promise<{ staffView: boolean }> {
  const role = String(reqUser.role || '').toLowerCase();
  const userId = String(reqUser.id);

  if (isSupportStaff(role)) {
    const ticketOrg = ticket.organizationId || tenantId;
    if (ticketOrg !== tenantId) {
      throw new SupportHttpError(403, 'CROSS_TENANT_DENIED', 'Ticket belongs to another organization.');
    }
    return { staffView: true };
  }

  if (ticket.createdById === userId) {
    return { staffView: false };
  }

  if (role === 'agent' && ticket.organizationId && reqUser.organizationId && ticket.organizationId === reqUser.organizationId) {
    return { staffView: false };
  }

  if (['supplier', 'vendor', 'hospitality'].includes(role) && ticket.supplierId) {
    const mySupplierIds = await resolveSupplierIdsForUser(userId, reqUser.organizationId);
    if (mySupplierIds.includes(ticket.supplierId)) {
      return { staffView: false };
    }
  }

  throw new SupportHttpError(403, 'FORBIDDEN', 'You do not have access to this support ticket.');
}

async function notifyTicketParticipants(params: {
  ticket: any;
  eventTag: string;
  title: string;
  message: string;
  recipientUserIds: string[];
}) {
  const uniqueIds = [...new Set(params.recipientUserIds.filter(Boolean))];
  for (const uid of uniqueIds) {
    const dedupeKey = `support:${params.ticket.id}:${params.eventTag}:${uid}`;
    try {
      await prisma.notification.create({
        data: {
          userId: uid,
          organizationId: params.ticket.organizationId || DEFAULT_TENANT_ID,
          title: params.title,
          message: params.message,
          type: 'info',
          priority: params.ticket.priority === 'URGENT' ? 'high' : 'medium',
          link: '/profile?tab=support',
          dedupeKey,
        },
      });
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        console.warn('[Support] Notification skipped:', err?.code || 'unknown');
      }
    }
  }

  try {
    realtimeBus.publish(
      'support:updated',
      {
        ticketId: params.ticket.id,
        ticketRef: params.ticket.ticketRef,
        status: params.ticket.status,
        priority: params.ticket.priority,
        category: params.ticket.category,
        event: params.eventTag,
        updatedAt: new Date().toISOString(),
      },
      {
        tenantId: params.ticket.organizationId || DEFAULT_TENANT_ID,
        userIds: uniqueIds,
        includeAdminRoom: true,
      }
    );
  } catch {
    // Non-blocking
  }
}

export async function listSupportTickets(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  rawQuery: unknown
) {
  const query = listTicketsQuerySchema.parse(rawQuery);
  const role = String(reqUser.role || '').toLowerCase();
  const userId = String(reqUser.id);
  const staffView = isSupportStaff(role);

  if (!staffView) {
    // Ensure legacy vault messages appear seamlessly for customers
    await syncLegacySupportMessagesForUser(userId);
  }

  let where: Prisma.SupportTicketWhereInput = {};
  if (staffView) {
    where = { OR: [{ organizationId: tenantId }, { organizationId: null }] };
  } else if (role === 'agent' && reqUser.organizationId) {
    where = {
      OR: [
        { createdById: userId },
        { organizationId: reqUser.organizationId },
      ],
    };
  } else if (['supplier', 'vendor', 'hospitality'].includes(role)) {
    const supplierIds = await resolveSupplierIdsForUser(userId, reqUser.organizationId);
    where = {
      OR: [
        { createdById: userId },
        ...(supplierIds.length > 0 ? [{ supplierId: { in: supplierIds } }] : []),
      ],
    };
  } else {
    where = { createdById: userId };
  }

  if (query.status && query.status !== 'ALL') where = { AND: [where, { status: query.status }] };
  if (query.category && query.category !== 'ALL') where = { AND: [where, { category: query.category }] };
  if (query.priority && query.priority !== 'ALL') where = { AND: [where, { priority: query.priority }] };

  const rows = await prisma.supportTicket.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 250,
  });

  const now = new Date();
  let filtered = rows.map((r) => serializeTicket(r, staffView, now));
  if (query.slaBreached === 'true') {
    filtered = filtered.filter((t) => t.slaBreached);
  }
  if (query.q) {
    const qLower = query.q.toLowerCase();
    filtered = filtered.filter(
      (t) =>
        t.ticketRef.toLowerCase().includes(qLower) ||
        t.subject.toLowerCase().includes(qLower) ||
        (t.bookingId || '').toLowerCase().includes(qLower)
    );
  }

  const total = filtered.length;
  const start = (query.page - 1) * query.limit;
  return {
    tickets: filtered.slice(start, start + query.limit),
    pagination: { total, page: query.page, limit: query.limit, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function createSupportTicket(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  rawBody: unknown
) {
  const parsed = createTicketSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new SupportHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid support ticket payload.');
  }
  const input = parsed.data;
  const role = String(reqUser.role || '').toLowerCase();
  const userId = String(reqUser.id);
  const staffView = isSupportStaff(role);

  const attachments = parseAndValidateAttachments(input.attachments);
  const cleanSubject = sanitizeReviewText(input.subject, 160);
  const cleanBody = sanitizeReviewText(input.body, 4000);
  if (cleanSubject.length < 3 || cleanBody.length < 2) {
    throw new SupportHttpError(400, 'VALIDATION_ERROR', 'Subject and message body are required.');
  }

  // Verify customer ownership of referenced booking
  let orgId = reqUser.organizationId || tenantId || DEFAULT_TENANT_ID;
  if (input.bookingId && !staffView) {
    const booking = await prisma.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, userId: true, organizationId: true },
    });
    if (booking) {
      if (role === 'user' && booking.userId !== userId) {
        throw new SupportHttpError(403, 'NOT_BOOKING_OWNER', 'You can only link tickets to your own bookings.');
      }
      orgId = booking.organizationId || orgId;
    }
  }

  // Supplier reliability appeal must link to verified supplier & exact event reference
  let linkedSupplierId = input.supplierId || null;
  if (input.category === 'RELIABILITY_APPEAL') {
    if (!input.hotelReservationId && !input.bookingId) {
      throw new SupportHttpError(400, 'APPEAL_REFERENCE_REQUIRED', 'Reliability appeals must reference a specific booking or hotel reservation.');
    }
    if (!staffView) {
      const mySuppliers = await resolveSupplierIdsForUser(userId, reqUser.organizationId);
      if (mySuppliers.length === 0) {
        throw new SupportHttpError(403, 'SUPPLIER_REQUIRED', 'Only verified suppliers can submit reliability appeals.');
      }
      if (linkedSupplierId && !mySuppliers.includes(linkedSupplierId)) {
        throw new SupportHttpError(403, 'CROSS_SUPPLIER_DENIED', 'Cannot submit an appeal on behalf of another supplier.');
      }
      linkedSupplierId = linkedSupplierId || mySuppliers[0];
    }
  }

  // Non-staff priority ceiling (auto-elevates CHARGEBACK/RELIABILITY_APPEAL cleanly)
  let priority: (typeof SUPPORT_PRIORITIES)[number] = input.priority || 'MEDIUM';
  if (!staffView) {
    if (input.category === 'CHARGEBACK') priority = 'URGENT';
    else if (input.category === 'PAYMENT' || input.category === 'REFUND' || input.category === 'DISPUTE') {
      priority = priority === 'LOW' ? 'LOW' : 'HIGH';
    } else if (priority === 'URGENT') {
      priority = 'HIGH';
    }
  }

  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.create({
      data: {
        ticketRef: generateTicketRef(),
        organizationId: orgId,
        createdById: userId,
        category: input.category,
        priority,
        status: 'OPEN',
        subject: cleanSubject,
        bookingId: input.bookingId || null,
        hotelReservationId: input.hotelReservationId || null,
        supplierId: linkedSupplierId,
        appealEventRef: input.appealEventRef ? sanitizeReviewText(input.appealEventRef, 120) : null,
        appealEvidence: input.appealEvidence ? sanitizeReviewText(input.appealEvidence, 4000) : null,
        slaDueAt: computeSlaDueAt(priority, now),
        resolutionHistory: [
          {
            action: 'OPENED',
            actorId: userId,
            actorRole: role || 'user',
            at: now.toISOString(),
            note: `Category: ${input.category}`,
          },
        ] as unknown as Prisma.InputJsonValue,
      },
    });

    const attachmentMeta: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }> = [];
    const message = await tx.supportMessage.create({
      data: {
        ticketId: ticket.id,
        authorId: userId,
        authorRole: role || 'user',
        isInternal: false,
        body: cleanBody,
        attachments: [] as unknown as Prisma.InputJsonValue,
      },
    });

    for (const file of attachments) {
      const saved = await tx.supportAttachment.create({
        data: {
          messageId: message.id,
          fileName: file.fileName,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          content: new Uint8Array(file.content),
        },
      });
      attachmentMeta.push({
        id: saved.id,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        sizeBytes: saved.sizeBytes,
      });
    }

    const updatedMsg = attachmentMeta.length
      ? await tx.supportMessage.update({
          where: { id: message.id },
          data: { attachments: attachmentMeta as unknown as Prisma.InputJsonValue },
        })
      : message;

    return { ticket, message: updatedMsg };
  });

  await notifyTicketParticipants({
    ticket: created.ticket,
    eventTag: 'CREATED',
    title: `Support ticket ${created.ticket.ticketRef} opened`,
    message: `Your ${created.ticket.category.replace(/_/g, ' ').toLowerCase()} request has been received.`,
    recipientUserIds: [userId],
  });

  return {
    ticket: serializeTicket(created.ticket, staffView, now),
    messages: [serializeMessage(created.message)],
  };
}

export async function getSupportTicketDetail(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticketId: string
) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');

  const { staffView } = await assertCanAccessTicket(reqUser, tenantId, ticket);
  const messages = await prisma.supportMessage.findMany({
    where: {
      ticketId: ticket.id,
      ...(staffView ? {} : { isInternal: false }),
    },
    orderBy: { createdAt: 'asc' },
  });

  return {
    ticket: serializeTicket(ticket, staffView),
    messages: messages.map(serializeMessage),
  };
}

export async function replyToSupportTicket(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticketId: string,
  rawBody: unknown
) {
  const parsed = replyTicketSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new SupportHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid reply payload.');
  }
  const input = parsed.data;
  const role = String(reqUser.role || '').toLowerCase();
  const userId = String(reqUser.id);
  const isInternal = Boolean(input.isInternal);

  if (isInternal && !isSupportStaff(role)) {
    throw new SupportHttpError(403, 'INTERNAL_NOTE_FORBIDDEN', 'Only support staff can create internal notes.');
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');
  const { staffView } = await assertCanAccessTicket(reqUser, tenantId, ticket);

  const attachments = parseAndValidateAttachments(input.attachments);
  const cleanBody = sanitizeReviewText(input.body, 4000);
  if (!cleanBody) throw new SupportHttpError(400, 'VALIDATION_ERROR', 'Message body cannot be empty.');

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const message = await tx.supportMessage.create({
      data: {
        ticketId: ticket.id,
        authorId: userId,
        authorRole: role || 'user',
        isInternal,
        body: cleanBody,
        attachments: [] as unknown as Prisma.InputJsonValue,
      },
    });

    const attachmentMeta: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }> = [];
    for (const file of attachments) {
      const saved = await tx.supportAttachment.create({
        data: {
          messageId: message.id,
          fileName: file.fileName,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          content: new Uint8Array(file.content),
        },
      });
      attachmentMeta.push({
        id: saved.id,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        sizeBytes: saved.sizeBytes,
      });
    }

    const updatedMsg = attachmentMeta.length
      ? await tx.supportMessage.update({
          where: { id: message.id },
          data: { attachments: attachmentMeta as unknown as Prisma.InputJsonValue },
        })
      : message;

    let nextTicket = ticket;
    if (!isInternal) {
      const nextStatus = staffView && input.markWaitingCustomer
        ? 'WAITING_CUSTOMER'
        : !staffView && ['WAITING_CUSTOMER', 'RESOLVED'].includes(ticket.status)
          ? 'IN_PROGRESS'
          : ticket.status;
      if (nextStatus !== ticket.status) {
        nextTicket = await tx.supportTicket.update({
          where: { id: ticket.id },
          data: {
            status: nextStatus,
            reopenedCount: !staffView && ticket.status === 'RESOLVED' ? Number(ticket.reopenedCount || 0) + 1 : ticket.reopenedCount,
            resolutionHistory: appendHistory(ticket.resolutionHistory, {
              action: `STATUS_${nextStatus}`,
              actorId: userId,
              actorRole: role || 'user',
              at: now.toISOString(),
            }),
          },
        });
      }
    }

    return { message: updatedMsg, ticket: nextTicket };
  });

  // NEVER notify customers or publish realtime events for staff-only internal notes!
  if (!isInternal) {
    const recipients = staffView ? [ticket.createdById] : ticket.assignedToId ? [ticket.assignedToId] : [];
    await notifyTicketParticipants({
      ticket: result.ticket,
      eventTag: `REPLY_${result.message.id}`,
      title: `New reply on ${result.ticket.ticketRef}`,
      message: staffView
        ? 'Support desk replied to your ticket.'
        : 'The requester posted a follow-up message.',
      recipientUserIds: recipients,
    });
  }

  return {
    ticket: serializeTicket(result.ticket, staffView, now),
    message: serializeMessage(result.message),
  };
}

export async function updateSupportTicket(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticketId: string,
  rawBody: unknown
) {
  const role = String(reqUser.role || '').toLowerCase();
  if (!isSupportStaff(role)) {
    throw new SupportHttpError(403, 'FORBIDDEN', 'Staff authorization required.');
  }
  const parsed = updateTicketSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new SupportHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid update payload.');
  }
  const input = parsed.data;
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');
  if ((ticket.organizationId || tenantId) !== tenantId) {
    throw new SupportHttpError(403, 'CROSS_TENANT_DENIED', 'Ticket belongs to another organization.');
  }

  const now = new Date();
  const data: Prisma.SupportTicketUpdateInput = {};
  const historyNote = input.reason ? sanitizeReviewText(input.reason, 500) : undefined;
  let action = 'UPDATED';

  if (input.status) {
    if (ticket.status === 'CLOSED' && input.status === 'RESOLVED') {
      throw new SupportHttpError(409, 'INVALID_TRANSITION', 'Reopen a closed ticket to OPEN before resolving again.');
    }
    if (['RESOLVED', 'CLOSED'].includes(input.status) && !input.resolutionNote && !ticket.resolutionNote) {
      throw new SupportHttpError(400, 'RESOLUTION_REQUIRED', 'A resolution summary is required to resolve or close a ticket.');
    }
    data.status = input.status;
    action = `STATUS_${input.status}`;
    if (input.status === 'RESOLVED') data.resolvedAt = now;
    if (input.status === 'CLOSED') data.closedAt = now;
    if (input.status === 'OPEN' && ['RESOLVED', 'CLOSED'].includes(ticket.status)) {
      data.reopenedCount = Number(ticket.reopenedCount || 0) + 1;
      data.resolvedAt = null;
      data.closedAt = null;
      action = 'REOPENED';
    }
  }

  if (input.priority) {
    data.priority = input.priority;
    data.slaDueAt = computeSlaDueAt(input.priority, ticket.createdAt);
  }
  if (input.assignedToId !== undefined) {
    data.assignedTo = input.assignedToId ? { connect: { id: input.assignedToId } } : { disconnect: true };
  }
  if (input.escalate) {
    data.escalatedAt = now;
    data.priority = 'URGENT';
    data.slaDueAt = computeSlaDueAt('URGENT', now);
    action = 'ESCALATED';
  }
  if (input.resolutionNote) {
    data.resolutionNote = sanitizeReviewText(input.resolutionNote, 1500);
  }
  data.resolutionHistory = appendHistory(ticket.resolutionHistory, {
    action,
    actorId: String(reqUser.id),
    actorRole: role,
    at: now.toISOString(),
    ...(historyNote ? { note: historyNote } : {}),
  });

  const updated = await prisma.supportTicket.update({ where: { id: ticketId }, data });
  await notifyTicketParticipants({
    ticket: updated,
    eventTag: `${action}_${now.getTime()}`,
    title: `Ticket ${updated.ticketRef} updated`,
    message: `Status is now ${updated.status.replace(/_/g, ' ')}.`,
    recipientUserIds: [updated.createdById],
  });

  return { ticket: serializeTicket(updated, true, now) };
}

export async function resolveReliabilityAppeal(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticketId: string,
  rawBody: unknown
) {
  const role = String(reqUser.role || '').toLowerCase();
  if (!APPEAL_REVIEW_ROLES.includes(role)) {
    throw new SupportHttpError(403, 'FORBIDDEN', 'Only operations, director, or admin staff can resolve reliability appeals.');
  }
  const parsed = resolveAppealSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new SupportHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Outcome and reason are required.');
  }
  const { outcome } = parsed.data;
  const reason = sanitizeReviewText(parsed.data.reason, 1000);
  if (reason.length < 10) {
    throw new SupportHttpError(400, 'REASON_REQUIRED', 'Please provide at least 10 characters explaining the appeal decision.');
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Appeal ticket not found.');
    if ((ticket.organizationId || tenantId) !== tenantId) {
      throw new SupportHttpError(403, 'CROSS_TENANT_DENIED', 'Appeal belongs to another organization.');
    }
    if (ticket.category !== 'RELIABILITY_APPEAL') {
      throw new SupportHttpError(400, 'NOT_AN_APPEAL', 'This ticket is not a supplier reliability appeal.');
    }
    if (ticket.createdById === String(reqUser.id)) {
      throw new SupportHttpError(403, 'SELF_REVIEW_DENIED', 'You cannot adjudicate your own reliability appeal.');
    }
    if (ticket.appealOutcome) {
      throw new SupportHttpError(409, 'APPEAL_ALREADY_RESOLVED', 'This reliability appeal has already been resolved.');
    }

    const res = await tx.supportTicket.update({
      where: { id: ticketId },
      data: {
        appealOutcome: outcome,
        status: 'RESOLVED',
        resolvedAt: now,
        resolutionNote: reason,
        resolutionHistory: appendHistory(ticket.resolutionHistory, {
          action: `APPEAL_${outcome}`,
          actorId: String(reqUser.id),
          actorRole: role,
          at: now.toISOString(),
          note: reason,
        }),
      },
    });

    // ONLY an authorized OVERTURNED decision writes an exclusion affecting reliability!
    if (outcome === 'OVERTURNED' && ticket.supplierId) {
      const refType = ticket.hotelReservationId ? 'HOTEL_RESERVATION' : 'BOOKING';
      const refId = ticket.hotelReservationId || ticket.bookingId;
      if (refId) {
        await tx.supplierReliabilityExclusion.create({
          data: {
            ticketId: ticket.id,
            supplierId: ticket.supplierId,
            organizationId: ticket.organizationId || tenantId,
            referenceType: refType,
            referenceId: refId,
            reason,
            approvedById: String(reqUser.id),
          },
        });
      }
    }

    return res;
  });

  if (outcome === 'OVERTURNED') {
    invalidateMarketplaceMetrics();
  }

  await notifyTicketParticipants({
    ticket: updated,
    eventTag: `APPEAL_${outcome}`,
    title: `Reliability appeal ${updated.ticketRef}: ${outcome}`,
    message: outcome === 'OVERTURNED'
      ? 'Your appeal was upheld in your favor and the affected record has been excluded from reliability scoring.'
      : `Your reliability appeal was reviewed (${outcome}).`,
    recipientUserIds: [updated.createdById],
  });

  return { ticket: serializeTicket(updated, true, now) };
}

export async function getPrivateAttachmentForUser(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  attachmentId: string
) {
  const att = await prisma.supportAttachment.findUnique({ where: { id: attachmentId } });
  if (!att) throw new SupportHttpError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  const message = await prisma.supportMessage.findUnique({ where: { id: att.messageId } });
  if (!message) throw new SupportHttpError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment parent message not found.');
  const ticket = await prisma.supportTicket.findUnique({ where: { id: message.ticketId } });
  if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');
  const { staffView } = await assertCanAccessTicket(reqUser, tenantId, ticket);
  if (message.isInternal && !staffView) {
    throw new SupportHttpError(403, 'FORBIDDEN', 'Attachment is restricted to staff.');
  }
  return att;
}

/**
 * Finance/Admin-only redacted Chargeback Evidence Pack (JSON + printable escaped HTML).
 * Strictly excludes internal notes, auth tokens, ID numbers, bank details, and margins.
 */
export async function buildChargebackEvidencePack(
  reqUser: NonNullable<AuthRequest['user']>,
  tenantId: string,
  ticketId: string
) {
  const role = String(reqUser.role || '').toLowerCase();
  if (!CHARGEBACK_EXPORT_ROLES.includes(role)) {
    throw new SupportHttpError(403, 'FORBIDDEN', 'Chargeback evidence export is restricted to finance and admin roles.');
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new SupportHttpError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');
  if ((ticket.organizationId || tenantId) !== tenantId) {
    throw new SupportHttpError(403, 'CROSS_TENANT_DENIED', 'Ticket belongs to another organization.');
  }

  const [booking, reservation, ledger, publicMessages] = await Promise.all([
    ticket.bookingId
      ? prisma.booking.findUnique({
          where: { id: ticket.bookingId },
          select: {
            id: true,
            type: true,
            itemName: true,
            bookingDate: true,
            status: true,
            stage: true,
            totalAmount: true,
            details: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      : null,
    ticket.hotelReservationId
      ? prisma.hotelReservation.findUnique({
          where: { id: ticket.hotelReservationId },
          select: {
            id: true,
            bookingReference: true,
            checkIn: true,
            checkOut: true,
            roomType: true,
            roomsCount: true,
            mealPlan: true,
            status: true,
            confirmationStage: true,
            paymentStatus: true,
            totalAmount: true,
            hotelConfirmationNumber: true,
            respondedAt: true,
            guestVoucherDispatched: true,
            guestVoucherDispatchedAt: true,
            guestIdVerified: true,
            guestName: true,
            guestEmail: true,
            checkInTime: true,
            checkOutTime: true,
            createdAt: true,
          },
        })
      : null,
    ticket.bookingId
      ? prisma.transactionLedger.findMany({
          where: { bookingId: ticket.bookingId },
          select: {
            id: true,
            amount: true,
            type: true,
            paymentId: true,
            orderId: true,
            description: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        })
      : [],
    prisma.supportMessage.findMany({
      where: { ticketId: ticket.id, isInternal: false },
      select: { id: true, authorRole: true, body: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const dispatches = ticket.hotelReservationId
    ? await prisma.emailDispatchRecord.findMany({
        where: { reservationId: ticket.hotelReservationId },
        select: {
          id: true,
          emailType: true,
          recipientEmail: true,
          subject: true,
          status: true,
          provider: true,
          messageId: true,
          attempts: true,
          lastAttemptAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      })
    : [];

  const parsedDetails = booking ? parseJsonObject(booking.details) : {};
  const evidence = {
    generatedAt: new Date().toISOString(),
    redactionNotice:
      'Internal staff notes, authentication tokens, government ID numbers, banking credentials, and wholesale margins are excluded from this evidence export.',
    ticket: {
      ticketRef: ticket.ticketRef,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      subject: ticket.subject,
      createdAt: ticket.createdAt,
      resolvedAt: ticket.resolvedAt,
      resolutionNote: ticket.resolutionNote,
    },
    booking: booking
      ? {
          id: booking.id,
          type: booking.type,
          itemName: booking.itemName,
          bookingDate: booking.bookingDate,
          status: booking.status,
          stage: booking.stage,
          totalAmountInr: Number(booking.totalAmount),
          cancellationPolicy: typeof parsedDetails.cancellationPolicy === 'string' ? parsedDetails.cancellationPolicy : null,
          amountReceivedInr: typeof parsedDetails.amountReceived === 'number' ? parsedDetails.amountReceived : null,
          amountRefundedInr: typeof parsedDetails.amountRefunded === 'number' ? parsedDetails.amountRefunded : null,
          createdAt: booking.createdAt,
        }
      : null,
    payments: ledger.map((l) => ({
      id: l.id,
      type: l.type,
      amountInr: Number(l.amount),
      paymentId: l.paymentId,
      orderId: l.orderId,
      description: l.description ? scrubStringSecrets(l.description) : null,
      createdAt: l.createdAt,
    })),
    hotelConfirmation: reservation
      ? {
          id: reservation.id,
          bookingReference: reservation.bookingReference,
          hotelConfirmationNumber: reservation.hotelConfirmationNumber,
          guestInitials: maskName(reservation.guestName),
          guestEmailMasked: maskEmail(reservation.guestEmail),
          guestIdVerified: reservation.guestIdVerified,
          checkIn: reservation.checkIn,
          checkOut: reservation.checkOut,
          roomType: reservation.roomType,
          roomsCount: reservation.roomsCount,
          mealPlan: reservation.mealPlan,
          status: reservation.status,
          confirmationStage: reservation.confirmationStage,
          paymentStatus: reservation.paymentStatus,
          totalAmountInr: Number(reservation.totalAmount),
          respondedAt: reservation.respondedAt,
          guestVoucherDispatched: reservation.guestVoucherDispatched,
          guestVoucherDispatchedAt: reservation.guestVoucherDispatchedAt,
          checkInTime: reservation.checkInTime,
          checkOutTime: reservation.checkOutTime,
        }
      : null,
    voucherAndConfirmationDispatches: dispatches.map((d) => ({
      id: d.id,
      emailType: d.emailType,
      recipientMasked: maskEmail(d.recipientEmail),
      subject: scrubStringSecrets(d.subject || ''),
      status: d.status,
      provider: d.provider,
      messageId: d.messageId,
      attempts: d.attempts,
      sentAt: d.lastAttemptAt || d.createdAt,
    })),
    customerFacingCommunications: publicMessages.map((m) => ({
      id: m.id,
      authorRole: m.authorRole,
      body: scrubStringSecrets(m.body),
      createdAt: m.createdAt,
    })),
    activityHistory: sanitizeHistoryForViewer(ticket.resolutionHistory, false),
  };

  return evidence;
}

export function renderChargebackEvidenceHtml(evidence: Awaited<ReturnType<typeof buildChargebackEvidencePack>>): string {
  const rows = (items: Array<{ k: string; v: string }>) =>
    items
      .map(
        (r) =>
          `<tr><th style="text-align:left;padding:6px 10px;border:1px solid #ddd;background:#f8f9f6;">${escapeHtml(r.k)}</th><td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(r.v)}</td></tr>`
      )
      .join('');

  const payRows = evidence.payments
    .map(
      (p) =>
        `<tr><td style="padding:6px;border:1px solid #ddd;">${escapeHtml(p.paymentId)}</td><td style="padding:6px;border:1px solid #ddd;">${escapeHtml(p.type)}</td><td style="padding:6px;border:1px solid #ddd;">₹${escapeHtml(p.amountInr.toLocaleString('en-IN'))}</td><td style="padding:6px;border:1px solid #ddd;">${escapeHtml(new Date(p.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</td></tr>`
    )
    .join('');

  const msgRows = evidence.customerFacingCommunications
    .map(
      (m) =>
        `<div style="border-left:3px solid #0B332B;padding:8px 12px;margin:8px 0;background:#faf9f6;"><strong>${escapeHtml(m.authorRole)}</strong> · ${escapeHtml(new Date(m.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}<p style="margin:6px 0 0;">${escapeHtml(m.body)}</p></div>`
    )
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>Chargeback Evidence ${escapeHtml(evidence.ticket.ticketRef)}</title></head>
<body style="font-family:Inter,Arial,sans-serif;color:#151A17;max-width:860px;margin:24px auto;padding:0 16px;">
  <h1 style="color:#0B332B;margin-bottom:4px;">Kashmir Curators — Chargeback Evidence Pack</h1>
  <p style="font-size:12px;color:#555;margin-top:0;">${escapeHtml(evidence.redactionNotice)}</p>
  <h2>Ticket Summary</h2>
  <table style="border-collapse:collapse;width:100%;font-size:13px;">
    ${rows([
      { k: 'Ticket Ref', v: evidence.ticket.ticketRef },
      { k: 'Category', v: evidence.ticket.category },
      { k: 'Status', v: evidence.ticket.status },
      { k: 'Subject', v: evidence.ticket.subject },
      { k: 'Generated At (IST)', v: new Date(evidence.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) },
    ])}
  </table>
  ${evidence.booking ? `<h2>Booking Reference</h2><table style="border-collapse:collapse;width:100%;font-size:13px;">${rows([
    { k: 'Booking ID', v: evidence.booking.id },
    { k: 'Item', v: evidence.booking.itemName },
    { k: 'Status / Stage', v: `${evidence.booking.status} / ${evidence.booking.stage}` },
    { k: 'Total (INR)', v: `₹${evidence.booking.totalAmountInr.toLocaleString('en-IN')}` },
  ])}</table>` : ''}
  <h2>Payment Records</h2>
  ${payRows ? `<table style="border-collapse:collapse;width:100%;font-size:13px;"><thead><tr><th style="text-align:left;padding:6px;border:1px solid #ddd;">Payment ID</th><th style="text-align:left;padding:6px;border:1px solid #ddd;">Type</th><th style="text-align:left;padding:6px;border:1px solid #ddd;">Amount</th><th style="text-align:left;padding:6px;border:1px solid #ddd;">Timestamp (IST)</th></tr></thead><tbody>${payRows}</tbody></table>` : '<p style="font-size:13px;color:#555;">No ledger entries linked.</p>'}
  <h2>Customer-Facing Communications</h2>
  ${msgRows || '<p style="font-size:13px;color:#555;">No public messages recorded.</p>'}
</body></html>`;
}
