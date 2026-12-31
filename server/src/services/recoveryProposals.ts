import type { Booking, DisruptionImpact, Prisma, RecoveryProposal } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { inventoryScope } from '../lib/inventoryAccess';
import { commitService } from '../lib/inventoryCommitments';
import {
  acquireHoldInTransaction,
  inspectInventory,
  InventoryConflictError,
  InventoryForbiddenError,
  normalizeRoomCategoryKey,
  normalizeUtcDate,
  retireHold,
} from '../lib/inventoryExchange';
import { inventoryHandler, RequestError, resourceId } from '../lib/inventoryHttp';
import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import type { AuthRequest } from '../middleware/authMiddleware';
import { continuityResource, lockedAdvisory, serviceFields, validateWindow } from './continuityResources';

type DB = Prisma.TransactionClient;
const staff = ['admin', 'director', 'operations'];
const proposalInput = z.object({
  ...serviceFields,
  quantity: z.number().int().positive().max(10000),
  partySize: z.number().int().positive().max(10000),
}).strict();
const completeInput = z.object({
  pickup: z.string().trim().min(1).max(250).optional(),
  drop: z.string().trim().min(1).max(250).optional(),
  note: z.string().trim().max(400).optional(),
}).strict();
const noteInput = z.object({
  note: z.string().trim().max(400).optional(),
}).strict();
const listQuery = z.object({
  status: z.enum(['PROPOSED', 'APPROVED', 'SUPPLIER_CONFIRMED', 'RECOVERED', 'EXPIRED']).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const deny = () => new InventoryForbiddenError('Access to this recovery is denied.');
const unavailable = (msg = 'The replacement is no longer available. Request a new proposal.') =>
  new InventoryConflictError(msg);

interface AuditEntry {
  status: string;
  actorId?: string;
  actorRole: string;
  at: string;
  note?: string;
}

function parseAuditHistory(raw: unknown): AuditEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is AuditEntry => Boolean(item && typeof item === 'object' && 'status' in item));
}

function appendAudit(raw: unknown, entry: AuditEntry): Prisma.InputJsonValue {
  return [...parseAuditHistory(raw), entry] as unknown as Prisma.InputJsonValue;
}

function sanitizeAuditForView(raw: unknown) {
  return parseAuditHistory(raw).map((e) => ({
    status: String(e.status),
    actorRole: String(e.actorRole || 'system'),
    at: String(e.at),
    ...(e.note ? { note: String(e.note) } : {}),
  }));
}

async function assignedAgent(
  tx: DB,
  impact: DisruptionImpact,
  booking: Booking,
  organizationId: string,
  agentId: string
) {
  // Booking.details may contain customer-supplied JSON. Only a persisted
  // impact link or a converted checkout commitment establishes assignment.
  let inquiryId = impact.inquiryId;
  if (!inquiryId) {
    const commitment = await tx.rateHold.findFirst({
      where: { bookingId: booking.id, supplierOrgId: organizationId, status: 'CONVERTED', heldByUserId: booking.userId },
      select: { quoteId: true },
    });
    if (!commitment?.quoteId) return false;
    const quote = await tx.inquiryQuote.findFirst({
      where: { id: commitment.quoteId, organizationId, status: 'ACCEPTED' },
      select: { inquiryId: true },
    });
    inquiryId = quote?.inquiryId ?? null;
  }
  if (!inquiryId) return false;
  await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id=${inquiryId} FOR SHARE`;
  return Boolean(
    await tx.inquiry.findFirst({
      where: {
        id: inquiryId,
        userId: booking.userId,
        organizationId,
        agentId,
        leadStage: { notIn: ['LOST', 'CANCELLED', 'COMPLETED'] },
      },
      select: { id: true },
    })
  );
}

async function recoveryContext(tx: DB, req: AuthRequest, impactId: string, approving: boolean) {
  await tx.$queryRaw`SELECT id FROM "DisruptionImpact" WHERE id=${impactId} FOR UPDATE`;
  const impact = await tx.disruptionImpact.findUnique({ where: { id: impactId } });
  if (!impact?.bookingId) throw new RequestError(404, 'Booking impact not found.');
  // A booking can be affected by more than one advisory. Serialize approvals
  // across *all* its impacts, including approvals for different assets.
  await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${impact.bookingId} FOR UPDATE`;
  const booking = await tx.booking.findUnique({ where: { id: impact.bookingId } });
  if (!booking) throw new RequestError(404, 'Original booking not found.');
  const organizationId = booking.organizationId ?? DEFAULT_TENANT_ID;
  if (impact.organizationId != null && impact.organizationId !== organizationId) throw deny();
  const user = req.user;
  const role = String(user?.role).toLowerCase();
  if (approving && ['user', 'customer', 'traveller', 'tourist'].includes(role)) {
    if (user.accessKey || user.id !== booking.userId || (user.organizationId && req.tenantId !== organizationId)) throw deny();
    const current = await tx.user.findUnique({
      where: { id: booking.userId },
      select: { role: true, organizationId: true, sessionVersion: true },
    });
    if (
      !current ||
      current.role.toLowerCase() !== role ||
      (user.sessionVersion !== undefined && current.sessionVersion !== user.sessionVersion)
    ) {
      throw deny();
    }
    const membership = await tx.organizationMembership.findFirst({ where: { userId: booking.userId, organizationId } });
    if ((membership && membership.status !== 'ACTIVE') || (current.organizationId && current.organizationId !== organizationId && !membership)) {
      throw deny();
    }
    const operator = await tx.organization.findUnique({ where: { id: organizationId }, select: { status: true } });
    if (operator?.status !== 'ACTIVE') throw deny();
  } else {
    const scope = await inventoryScope(tx, req);
    // A hotel-only grant cannot authorize a change to the whole trip.
    if (scope.organizationId !== organizationId || scope.hotels) throw deny();
    if (!staff.includes(scope.role) && !(approving && scope.role === 'agent' && (await assignedAgent(tx, impact, booking, organizationId, scope.userId)))) {
      throw deny();
    }
  }
  return { impact, booking, organizationId };
}

async function requireOpenRecovery(tx: DB, impact: DisruptionImpact, booking: Booking) {
  if (
    !['DETECTED', 'NOTIFIED', 'ALTERNATIVE_PROPOSED'].includes(impact.status) ||
    !['pending', 'confirmed'].includes(booking.status.toLowerCase()) ||
    ['CANCELLED', 'COMPLETED', 'PAYMENT_PENDING', 'REFUNDED'].includes(booking.stage)
  ) {
    throw new InventoryConflictError('This impact or original booking is no longer open for recovery.');
  }
  await lockedAdvisory(tx, impact.advisoryId);
  const winner = await tx.recoveryProposal.findFirst({
    where: { bookingId: booking.id, status: { in: ['APPROVED', 'SUPPLIER_CONFIRMED', 'RECOVERED'] } },
  });
  if (!winner) return;
  const prior = winner.holdId ? await tx.rateHold.findUnique({ where: { id: winner.holdId } }) : null;
  if (
    (winner.status === 'APPROVED' || winner.status === 'SUPPLIER_CONFIRMED') &&
    prior &&
    (['RELEASED', 'EXPIRED'].includes(prior.status) || (prior.status === 'ACTIVE' && prior.expiresAt <= new Date()))
  ) {
    const now = new Date();
    const expiredReason = prior.status === 'RELEASED' ? 'HOLD_RELEASED' : 'HOLD_EXPIRED';
    await tx.recoveryProposal.updateMany({
      where: { id: winner.id, status: { in: ['APPROVED', 'SUPPLIER_CONFIRMED'] } },
      data: {
        status: 'EXPIRED',
        expiredAt: now,
        expiredReason,
        auditHistory: appendAudit((winner as any).auditHistory, {
          status: 'EXPIRED',
          actorId: 'system:reconciler',
          actorRole: 'system',
          at: now.toISOString(),
          note: expiredReason,
        }),
      },
    });
    return;
  }
  throw new InventoryConflictError('A replacement has already been approved for this booking.');
}

function toSafeNumber(val: bigint | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = typeof val === 'bigint' ? Number(val) : Number(val);
  return Number.isSafeInteger(n) ? n : null;
}

export function proposalView(
  p: RecoveryProposal,
  hold?: { status: string; expiresAt: Date } | null,
  extra?: {
    advisoryLocation?: string | null;
    advisoryStatus?: string | null;
    advisorySource?: string | null;
    advisoryVerified?: boolean | null;
    advisoryUpdatedAt?: Date | string | null;
    originalItemName?: string | null;
    originalBookingDate?: Date | string | null;
    originalBookingStatus?: string | null;
    replacementTitle?: string | null;
  }
) {
  const now = new Date();
  const elapsed =
    (p.status === 'PROPOSED' && p.expiresAt <= now) ||
    ((p.status === 'APPROVED' || p.status === 'SUPPLIER_CONFIRMED') &&
      Boolean(
        hold &&
          (['RELEASED', 'EXPIRED'].includes(hold.status) || (hold.status === 'ACTIVE' && hold.expiresAt <= now))
      ));

  const pAny = p as RecoveryProposal & {
    supplierConfirmedAt?: Date | null;
    recoveredAt?: Date | null;
    recoveredReservationId?: string | null;
    expiredAt?: Date | null;
    expiredReason?: string | null;
    originalPricePaise?: bigint | number | null;
    priceDeltaPaise?: bigint | number | null;
    auditHistory?: unknown;
    termsVersion?: number;
  };

  return {
    proposal: {
      id: p.id,
      impactId: p.impactId,
      bookingId: p.bookingId,
      entityType: p.entityType,
      itemId: p.itemId,
      startDate: p.startDate.toISOString().slice(0, 10),
      endDate: p.endDate.toISOString().slice(0, 10),
      quantity: p.quantity,
      partySize: p.partySize,
      roomCategory: p.roomCategory,
      slotStart: p.slotStart,
      priceSnapshot: p.priceSnapshot,
      originalPricePaise: toSafeNumber(pAny.originalPricePaise),
      priceDeltaPaise: toSafeNumber(pAny.priceDeltaPaise),
      termsVersion: pAny.termsVersion ?? 1,
      status: elapsed ? 'EXPIRED' : p.status,
      expiresAt: p.expiresAt,
      approvedAt: p.approvedAt,
      supplierConfirmedAt: pAny.supplierConfirmedAt ?? null,
      recoveredAt: pAny.recoveredAt ?? null,
      recoveredReservationId: pAny.recoveredReservationId ?? null,
      expiredAt: pAny.expiredAt ?? null,
      expiredReason: pAny.expiredReason ?? (elapsed ? 'HOLD_EXPIRED' : null),
      holdExpiresAt: hold?.expiresAt ?? null,
      auditHistory: sanitizeAuditForView(pAny.auditHistory),
      ...(extra
        ? {
            advisoryLocation: extra.advisoryLocation ?? null,
            advisoryStatus: extra.advisoryStatus ?? null,
            advisorySource: extra.advisorySource ?? null,
            advisoryVerified: extra.advisoryVerified ?? null,
            advisoryUpdatedAt: extra.advisoryUpdatedAt ?? null,
            originalItemName: extra.originalItemName ?? null,
            originalBookingDate: extra.originalBookingDate ?? null,
            originalBookingStatus: extra.originalBookingStatus ?? null,
            replacementTitle: extra.replacementTitle ?? null,
          }
        : {}),
    },
  };
}

interface RecoveryEventSpec {
  proposalId: string;
  impactId: string;
  bookingId: string;
  organizationId: string;
  status: 'PROPOSED' | 'APPROVED' | 'SUPPLIER_CONFIRMED' | 'RECOVERED' | 'EXPIRED';
  entityType: string;
  itemId: string;
  travellerUserId: string;
  supplierUserId?: string | null;
  agentUserId?: string | null;
}

const EVENT_COPY: Record<RecoveryEventSpec['status'], { title: string; message: string; priority: string }> = {
  PROPOSED: {
    title: 'Replacement travel option proposed',
    message: 'Operations proposed a replacement option for an impacted booking. Review and approve before the offer expires.',
    priority: 'high',
  },
  APPROVED: {
    title: 'Replacement option approved',
    message: 'A temporary inventory hold was acquired. Awaiting supplier confirmation to finalize recovery.',
    priority: 'high',
  },
  SUPPLIER_CONFIRMED: {
    title: 'Supplier confirmed replacement',
    message: 'The replacement supplier confirmed availability. Operations can now finalize booking recovery.',
    priority: 'high',
  },
  RECOVERED: {
    title: 'Trip recovery completed',
    message: 'Your replacement reservation is confirmed. Your original booking history remains preserved.',
    priority: 'medium',
  },
  EXPIRED: {
    title: 'Recovery proposal expired',
    message: 'A recovery proposal or backing hold expired. Request a new replacement option if still impacted.',
    priority: 'medium',
  },
};

/**
 * Emits durable, deduplicated in-app Notification rows and scoped Socket.IO events
 * strictly AFTER transaction commit. Never leaks passenger PII, net tariffs, or payment data.
 */
async function emitRecoveryEventAfterCommit(spec: RecoveryEventSpec) {
  const copy = EVENT_COPY[spec.status];
  const recipients: Array<{ userId: string; link: string }> = [
    { userId: spec.travellerUserId, link: '/profile?tab=updates' },
  ];
  if (spec.agentUserId && spec.agentUserId !== spec.travellerUserId) {
    recipients.push({ userId: spec.agentUserId, link: '/agent' });
  }
  if (spec.supplierUserId && spec.supplierUserId !== spec.travellerUserId && spec.supplierUserId !== spec.agentUserId) {
    recipients.push({ userId: spec.supplierUserId, link: '/vendor/portal' });
  }

  for (const recipient of recipients) {
    const dedupeKey = `recovery:${spec.proposalId}:${spec.status}:${recipient.userId}`;
    try {
      await prisma.notification.create({
        data: {
          userId: recipient.userId,
          organizationId: spec.organizationId,
          title: copy.title,
          message: copy.message,
          type: 'booking',
          priority: copy.priority,
          link: recipient.link,
          dedupeKey,
        },
      });
    } catch (err: any) {
      // Unique constraint P2002 means this notification was already delivered
      if (err?.code !== 'P2002') {
        const existing = await prisma.notification.findFirst({ where: { dedupeKey } }).catch(() => null);
        if (!existing) {
          console.warn('[Recovery] Notification write skipped:', err?.code || 'unknown');
        }
      }
    }
  }

  try {
    realtimeBus.publish(
      'recovery:updated',
      {
        proposalId: spec.proposalId,
        impactId: spec.impactId,
        bookingId: spec.bookingId,
        status: spec.status,
        entityType: spec.entityType,
        itemId: spec.itemId,
        updatedAt: new Date().toISOString(),
      },
      {
        tenantId: spec.organizationId,
        userIds: recipients.map((r) => r.userId),
        includeAdminRoom: true,
      }
    );
  } catch {
    // Non-blocking realtime notification
  }
}

async function resolveNotificationUsers(
  supplierId: string | null | undefined,
  impact: DisruptionImpact,
  booking: Booking,
  organizationId: string
) {
  let supplierUserId: string | null = null;
  if (supplierId) {
    const sup = await prisma.supplier.findUnique({ where: { id: supplierId }, select: { userId: true } });
    supplierUserId = sup?.userId ?? null;
  }
  let agentUserId: string | null = null;
  if (impact.inquiryId) {
    const inq = await prisma.inquiry.findFirst({
      where: { id: impact.inquiryId, organizationId, userId: booking.userId },
      select: { agentId: true },
    });
    agentUserId = inq?.agentId ?? null;
  }
  return { supplierUserId, agentUserId };
}

async function enrichProposalRows(proposals: Array<RecoveryProposal & { hold?: { status: string; expiresAt: Date } | null }>) {
  if (proposals.length === 0) return [];
  const impactIds = [...new Set(proposals.map((p) => p.impactId))];
  const bookingIds = [...new Set(proposals.map((p) => p.bookingId))];
  const hotelIds = [...new Set(proposals.filter((p) => p.entityType === 'HOTEL').map((p) => p.itemId))];
  const cabIds = [...new Set(proposals.filter((p) => p.entityType === 'CAB').map((p) => p.itemId))];
  const listingIds = [...new Set(proposals.filter((p) => p.entityType === 'LISTING').map((p) => p.itemId))];

  const [impacts, bookings, hotels, cabs, listings] = await Promise.all([
    prisma.disruptionImpact.findMany({ where: { id: { in: impactIds } }, include: { advisory: true } }),
    prisma.booking.findMany({
      where: { id: { in: bookingIds } },
      select: { id: true, itemName: true, bookingDate: true, status: true },
    }),
    hotelIds.length ? prisma.hotel.findMany({ where: { id: { in: hotelIds } }, select: { id: true, name: true } }) : [],
    cabIds.length ? prisma.cab.findMany({ where: { id: { in: cabIds } }, select: { id: true, name: true } }) : [],
    listingIds.length ? prisma.vendorListing.findMany({ where: { id: { in: listingIds } }, select: { id: true, title: true } }) : [],
  ]);

  const impactMap = new Map(impacts.map((i) => [i.id, i]));
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const titleMap = new Map<string, string>();
  hotels.forEach((h) => titleMap.set(`HOTEL:${h.id}`, h.name));
  cabs.forEach((c) => titleMap.set(`CAB:${c.id}`, c.name));
  listings.forEach((l) => titleMap.set(`LISTING:${l.id}`, l.title));

  return proposals.map((p) => {
    const impact = impactMap.get(p.impactId);
    const booking = bookingMap.get(p.bookingId);
    const adv = (impact as (DisruptionImpact & { advisory?: { location?: string; status?: string; source?: string; isVerified?: boolean; lastUpdated?: Date } }) | undefined)?.advisory;
    return proposalView(p, p.hold ?? null, {
      advisoryLocation: adv?.location ?? impact?.affectedDestination ?? null,
      advisoryStatus: adv?.status ?? null,
      advisorySource: adv?.source ?? null,
      advisoryVerified: adv?.isVerified ?? null,
      advisoryUpdatedAt: adv?.lastUpdated ?? null,
      originalItemName: booking?.itemName ?? null,
      originalBookingDate: booking?.bookingDate ?? null,
      originalBookingStatus: booking?.status ?? null,
      replacementTitle: titleMap.get(`${p.entityType}:${p.itemId}`) ?? null,
    }).proposal;
  });
}

// ============================================================================
// SCOPED RECOVERY LIST ENDPOINTS
// ============================================================================

export const getMyRecoveryProposals = inventoryHandler(async (req, res) => {
  if (!req.user?.id || req.user?.accessKey) throw deny();
  const { status, page, limit } = listQuery.parse(req.query);
  const bookings = await prisma.booking.findMany({
    where: { userId: String(req.user.id) },
    select: { id: true },
  });
  const bookingIds = bookings.map((b) => b.id);
  if (bookingIds.length === 0) {
    return res.json({ proposals: [], pagination: { total: 0, page, limit, totalPages: 1 } });
  }
  const where: Prisma.RecoveryProposalWhereInput = {
    bookingId: { in: bookingIds },
    ...(status ? { status } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.recoveryProposal.findMany({
      where,
      include: { hold: { select: { status: true, expiresAt: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.recoveryProposal.count({ where }),
  ]);
  res.json({
    proposals: await enrichProposalRows(rows),
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

export const getAgentRecoveryProposals = inventoryHandler(async (req, res) => {
  const { status, page, limit } = listQuery.parse(req.query);
  const scope = await inventoryScope(prisma, req);
  if (scope.role !== 'agent' || scope.hotels) {
    throw new InventoryForbiddenError('Approved agency workspace required.');
  }
  const inquiries = await prisma.inquiry.findMany({
    where: { organizationId: scope.organizationId, agentId: scope.userId },
    select: { id: true },
  });
  const inquiryIds = inquiries.map((i) => i.id);
  if (inquiryIds.length === 0) {
    return res.json({ proposals: [], pagination: { total: 0, page, limit, totalPages: 1 } });
  }
  const impacts = await prisma.disruptionImpact.findMany({
    where: { organizationId: scope.organizationId, inquiryId: { in: inquiryIds } },
    select: { id: true },
  });
  const impactIds = impacts.map((i) => i.id);
  if (impactIds.length === 0) {
    return res.json({ proposals: [], pagination: { total: 0, page, limit, totalPages: 1 } });
  }
  const where: Prisma.RecoveryProposalWhereInput = {
    organizationId: scope.organizationId,
    impactId: { in: impactIds },
    ...(status ? { status } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.recoveryProposal.findMany({
      where,
      include: { hold: { select: { status: true, expiresAt: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.recoveryProposal.count({ where }),
  ]);
  res.json({
    proposals: await enrichProposalRows(rows),
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

export const getSupplierRecoveryProposals = inventoryHandler(async (req, res) => {
  const { status, page, limit } = listQuery.parse(req.query);
  const scope = await inventoryScope(prisma, req);
  if (!['supplier', 'vendor', 'hospitality', ...staff].includes(scope.role)) {
    throw deny();
  }
  const where: Prisma.RecoveryProposalWhereInput = {
    organizationId: scope.organizationId,
    ...(status ? { status } : {}),
    ...(scope.supplierIds ? { supplierId: { in: scope.supplierIds } } : {}),
    ...(scope.hotels ? { entityType: 'HOTEL', itemId: { in: scope.hotels } } : {}),
    ...(scope.role === 'hospitality' && !scope.hotels ? { entityType: 'HOTEL' } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.recoveryProposal.findMany({
      where,
      include: { hold: { select: { status: true, expiresAt: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.recoveryProposal.count({ where }),
  ]);
  res.json({
    proposals: await enrichProposalRows(rows),
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// ============================================================================
// LIFECYCLE TRANSITIONS
// ============================================================================

export const createRecoveryProposal = inventoryHandler(async (req, res) => {
  const impactId = resourceId.parse(req.params.impactId);
  const data = proposalInput.parse(req.body);
  validateWindow(data, data.quantity);
  const out = await prisma.$transaction(async (tx) => {
    const { impact, booking, organizationId } = await recoveryContext(tx, req, impactId, false);
    await requireOpenRecovery(tx, impact, booking);
    const { entityType: type, itemId } = data;
    const { supplierId } = await continuityResource(tx, organizationId, type, itemId);
    const original = await tx.rateHold.findFirst({
      where: { bookingId: booking.id, status: 'CONVERTED' },
      select: { entityType: true, itemId: true },
    });
    if (original?.entityType === type && original.itemId === itemId) {
      throw new InventoryConflictError('Choose a different replacement resource.');
    }
    const roomCategory = data.roomCategory ? normalizeRoomCategoryKey(data.roomCategory) : null;
    const selection = { ...data, roomCategory, quantityHeld: data.quantity, storefrontId: organizationId };
    const { view, rows, driverProfileId } = await inspectInventory(tx, selection);
    if (!view.canHold) throw unavailable();
    if (roomCategory && roomCategory !== 'STANDARD' && !rows.some((r) => r.roomCategoryName === roomCategory)) {
      const categories = await tx.roomCategory.findMany({ where: { hotelId: itemId }, select: { name: true } });
      if (!categories.some((c) => normalizeRoomCategoryKey(c.name) === roomCategory)) throw unavailable();
    }
    const now = new Date();
    const originalPricePaise =
      Number.isFinite(Number(booking.totalAmount)) && Number(booking.totalAmount) > 0
        ? BigInt(Math.round(Number(booking.totalAmount) * 100))
        : null;
    const priceDeltaPaise =
      originalPricePaise !== null ? BigInt(view.price.totalPaise) - originalPricePaise : null;

    const proposal = await tx.recoveryProposal.create({
      data: {
        ...data,
        roomCategory,
        impactId,
        organizationId,
        bookingId: booking.id,
        supplierId,
        resourceKey: rows[0]?.resourceKey ?? null,
        driverProfileId: driverProfileId ?? null,
        hotelId: type === 'HOTEL' ? itemId : null,
        cabId: type === 'CAB' ? itemId : null,
        vendorListingId: type === 'LISTING' ? itemId : null,
        priceSnapshot: view.price,
        originalPricePaise,
        priceDeltaPaise,
        auditHistory: [
          {
            status: 'PROPOSED',
            actorId: String(req.user.id),
            actorRole: String(req.user.role || 'operations'),
            at: now.toISOString(),
          },
        ],
        createdById: String(req.user.id),
        status: 'PROPOSED',
        expiresAt: new Date(now.getTime() + 30 * 60_000),
      },
    });
    return { proposal, impact, booking, organizationId };
  });

  const extra = await resolveNotificationUsers(out.proposal.supplierId, out.impact, out.booking, out.organizationId);
  await emitRecoveryEventAfterCommit({
    proposalId: out.proposal.id,
    impactId,
    bookingId: out.booking.id,
    organizationId: out.organizationId,
    status: 'PROPOSED',
    entityType: out.proposal.entityType,
    itemId: out.proposal.itemId,
    travellerUserId: out.booking.userId,
    ...extra,
  });

  res.status(201).json(proposalView(out.proposal));
});

export const approveRecoveryProposal = inventoryHandler(async (req, res) => {
  const impactId = resourceId.parse(req.params.impactId);
  const id = resourceId.parse(req.params.proposalId);
  z.object({}).strict().parse(req.body ?? {});
  const out = await prisma.$transaction(async (tx) => {
    const { impact, booking, organizationId } = await recoveryContext(tx, req, impactId, true);
    const proposal = await tx.recoveryProposal.findFirst({ where: { id, impactId, organizationId, bookingId: booking.id } });
    if (!proposal) throw new RequestError(404, 'Replacement proposal not found.');
    // Authorization precedes replay. An expired approval never buys another hold.
    if (proposal.holdId) {
      const hold = await tx.rateHold.findUnique({ where: { id: proposal.holdId }, select: { status: true, expiresAt: true } });
      return { view: proposalView(proposal, hold), transitioned: false, proposal, impact, booking, organizationId };
    }
    if (
      proposal.status !== 'PROPOSED' ||
      proposal.expiresAt <= new Date() ||
      proposal.startDate < normalizeUtcDate(new Date()) ||
      (proposal.hotelId ?? proposal.cabId ?? proposal.vendorListingId) !== proposal.itemId
    ) {
      throw unavailable();
    }
    await requireOpenRecovery(tx, impact, booking);
    const { entityType, itemId, roomCategory, slotStart, quantity, partySize, startDate, endDate } = proposal;
    let held;
    try {
      const resource = await continuityResource(tx, organizationId, entityType, itemId);
      if (resource.supplierId !== proposal.supplierId) throw unavailable();
      // No buyer organization: a traveller's recovery must use the retail
      // tariff and cannot be converted through the supplier B2B endpoint.
      held = await acquireHoldInTransaction(tx, {
        entityType,
        itemId,
        roomCategory,
        slotStart,
        quantityHeld: quantity,
        partySize,
        startDate,
        endDate,
        storefrontId: organizationId,
        heldByUserId: booking.userId,
        requestKey: `recovery:${id}`,
        onCreated: async (_tx, hold) => {
          if (hold.resourceKey !== proposal.resourceKey || (hold.driverProfileId ?? null) !== proposal.driverProfileId) {
            throw unavailable();
          }
        },
      });
    } catch (error) {
      if (error instanceof InventoryForbiddenError || error instanceof RequestError) throw unavailable();
      throw error;
    }
    if (held.status !== 'ACTIVE' || held.supplierOrgId !== organizationId || !isDeepStrictEqual(held.price, proposal.priceSnapshot)) {
      throw new InventoryConflictError('Replacement terms have changed. Request a new proposal.');
    }
    const approvedAt = new Date();
    if (proposal.expiresAt <= approvedAt || new Date(held.expiresAt) <= approvedAt) throw unavailable();
    const claimed = await tx.recoveryProposal.updateMany({
      where: { id, status: 'PROPOSED', holdId: null, expiresAt: { gt: approvedAt } },
      data: {
        status: 'APPROVED',
        approvedAt,
        approvedById: String(req.user.id),
        holdId: held.dbId,
        auditHistory: appendAudit((proposal as any).auditHistory, {
          status: 'APPROVED',
          actorId: String(req.user.id),
          actorRole: String(req.user.role || 'user'),
          at: approvedAt.toISOString(),
        }),
      },
    });
    if (claimed.count !== 1) throw unavailable();
    const updated = await tx.recoveryProposal.findUnique({ where: { id } });
    if (!updated) throw unavailable();
    return {
      view: proposalView(updated, { status: held.status, expiresAt: new Date(held.expiresAt) }),
      transitioned: true,
      proposal: updated,
      impact,
      booking,
      organizationId,
    };
  });

  if (out.transitioned) {
    const extra = await resolveNotificationUsers(out.proposal.supplierId, out.impact, out.booking, out.organizationId);
    await emitRecoveryEventAfterCommit({
      proposalId: out.proposal.id,
      impactId,
      bookingId: out.booking.id,
      organizationId: out.organizationId,
      status: 'APPROVED',
      entityType: out.proposal.entityType,
      itemId: out.proposal.itemId,
      travellerUserId: out.booking.userId,
      ...extra,
    });
  }

  res.json(out.view);
});

export const confirmRecoveryProposal = inventoryHandler(async (req, res) => {
  const impactId = resourceId.parse(req.params.impactId);
  const id = resourceId.parse(req.params.proposalId);
  const { note } = noteInput.parse(req.body ?? {});

  const out = await prisma.$transaction(async (tx) => {
    const scope = await inventoryScope(tx, req);
    await tx.$queryRaw`SELECT id FROM "DisruptionImpact" WHERE id=${impactId} FOR UPDATE`;
    const impact = await tx.disruptionImpact.findUnique({ where: { id: impactId } });
    if (!impact?.bookingId) throw new RequestError(404, 'Booking impact not found.');
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${impact.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: impact.bookingId } });
    if (!booking) throw new RequestError(404, 'Original booking not found.');
    const organizationId = booking.organizationId ?? DEFAULT_TENANT_ID;
    if (scope.organizationId !== organizationId) throw deny();

    const proposal = await tx.recoveryProposal.findFirst({ where: { id, impactId, organizationId, bookingId: booking.id } });
    if (!proposal) throw new RequestError(404, 'Replacement proposal not found.');

    // Authorize exact owning supplier, scoped hospitality property, or trip-wide staff
    const isStaff = staff.includes(scope.role) && !scope.hotels;
    const isOwningSupplier = Boolean(scope.supplierIds && proposal.supplierId && scope.supplierIds.includes(proposal.supplierId));
    const isScopedHotel = Boolean(
      scope.role === 'hospitality' &&
        proposal.entityType === 'HOTEL' &&
        (!scope.hotels || scope.hotels.includes(proposal.itemId))
    );
    if (!isStaff && !isOwningSupplier && !isScopedHotel) throw deny();

    if (proposal.status === 'SUPPLIER_CONFIRMED' || proposal.status === 'RECOVERED') {
      const hold = proposal.holdId
        ? await tx.rateHold.findUnique({ where: { id: proposal.holdId }, select: { status: true, expiresAt: true } })
        : null;
      return { view: proposalView(proposal, hold), transitioned: false, proposal, impact, booking, organizationId };
    }
    if (proposal.status !== 'APPROVED' || !proposal.holdId) {
      throw unavailable('Only an approved proposal with an active hold can be confirmed.');
    }

    const resource = await continuityResource(
      tx,
      organizationId,
      proposal.entityType,
      proposal.itemId,
      scope.supplierIds
    );
    if (resource.supplierId !== proposal.supplierId) throw unavailable('Supplier ownership changed.');

    const hold = await tx.rateHold.findUnique({ where: { id: proposal.holdId } });
    const now = new Date();
    if (!hold || hold.status !== 'ACTIVE' || hold.expiresAt <= now) {
      throw unavailable('The temporary replacement hold expired before supplier confirmation.');
    }

    const claimed = await tx.recoveryProposal.updateMany({
      where: { id, status: 'APPROVED', holdId: hold.id },
      data: {
        status: 'SUPPLIER_CONFIRMED',
        supplierConfirmedAt: now,
        supplierConfirmedById: scope.userId,
        auditHistory: appendAudit((proposal as any).auditHistory, {
          status: 'SUPPLIER_CONFIRMED',
          actorId: scope.userId,
          actorRole: scope.role,
          at: now.toISOString(),
          ...(note ? { note } : {}),
        }),
      },
    });
    if (claimed.count !== 1) throw unavailable('Proposal state changed concurrently.');
    const updated = await tx.recoveryProposal.findUniqueOrThrow({ where: { id } });
    return {
      view: proposalView(updated, { status: hold.status, expiresAt: hold.expiresAt }),
      transitioned: true,
      proposal: updated,
      impact,
      booking,
      organizationId,
    };
  });

  if (out.transitioned) {
    const extra = await resolveNotificationUsers(out.proposal.supplierId, out.impact, out.booking, out.organizationId);
    await emitRecoveryEventAfterCommit({
      proposalId: out.proposal.id,
      impactId,
      bookingId: out.booking.id,
      organizationId: out.organizationId,
      status: 'SUPPLIER_CONFIRMED',
      entityType: out.proposal.entityType,
      itemId: out.proposal.itemId,
      travellerUserId: out.booking.userId,
      ...extra,
    });
  }

  res.json(out.view);
});

export const completeRecoveryProposal = inventoryHandler(async (req, res) => {
  const impactId = resourceId.parse(req.params.impactId);
  const id = resourceId.parse(req.params.proposalId);
  const body = completeInput.parse(req.body ?? {});

  const out = await prisma.$transaction(async (tx) => {
    const { impact, booking, organizationId } = await recoveryContext(tx, req, impactId, false);
    const proposal = await tx.recoveryProposal.findFirst({ where: { id, impactId, organizationId, bookingId: booking.id } });
    if (!proposal) throw new RequestError(404, 'Replacement proposal not found.');

    if (proposal.status === 'RECOVERED') {
      const hold = proposal.holdId
        ? await tx.rateHold.findUnique({ where: { id: proposal.holdId }, select: { status: true, expiresAt: true } })
        : null;
      return { view: proposalView(proposal, hold), transitioned: false, proposal, impact, booking, organizationId };
    }

    if (proposal.status !== 'SUPPLIER_CONFIRMED' || !proposal.holdId) {
      throw unavailable('Recovery completion requires supplier confirmation first.');
    }

    const resource = await continuityResource(tx, organizationId, proposal.entityType, proposal.itemId);
    if (resource.supplierId !== proposal.supplierId) throw unavailable('Supplier ownership changed.');

    const hold = await tx.rateHold.findUnique({ where: { id: proposal.holdId } });
    const now = new Date();
    if (!hold || hold.status !== 'ACTIVE' || hold.expiresAt <= now) {
      throw unavailable('The replacement hold expired or was released before completion. Request a new proposal.');
    }
    if (!isDeepStrictEqual(hold.priceSnapshot, proposal.priceSnapshot)) {
      throw unavailable('Commercial terms changed. Request a new proposal.');
    }

    const traveller = await tx.user.findUnique({
      where: { id: booking.userId },
      select: { id: true, name: true, phone: true },
    });

    // Respect unique RateHold.bookingId: pass bookingId=undefined so the original
    // booking's converted RateHold remains untouched and linked to its original ledger.
    let parsedPickup = body.pickup;
    let parsedDrop = body.drop;
    if (proposal.entityType === 'CAB' && (!parsedPickup || !parsedDrop)) {
      try {
        const details = JSON.parse(booking.details || '{}') as { pickup?: string; drop?: string };
        parsedPickup = parsedPickup || details.pickup;
        parsedDrop = parsedDrop || details.drop;
      } catch {
        // Handled cleanly below
      }
      if (!parsedPickup || !parsedDrop) {
        throw new RequestError(400, 'Pickup and drop locations are required to complete a cab replacement.');
      }
    }

    const reservationId = await commitService(
      tx,
      hold,
      {
        name: traveller?.name || 'Traveller',
        phone: traveller?.phone || null,
        pickup: parsedPickup,
        drop: parsedDrop,
        inquiryId: impact.inquiryId ?? undefined,
        userId: booking.userId,
      },
      undefined
    );

    const recoveredRef = proposal.entityType === 'LISTING' ? hold.holdCode : reservationId;
    const claimed = await tx.recoveryProposal.updateMany({
      where: { id, status: 'SUPPLIER_CONFIRMED', holdId: hold.id },
      data: {
        status: 'RECOVERED',
        recoveredAt: now,
        recoveredById: String(req.user.id),
        recoveredReservationId: recoveredRef,
        auditHistory: appendAudit((proposal as any).auditHistory, {
          status: 'RECOVERED',
          actorId: String(req.user.id),
          actorRole: String(req.user.role || 'operations'),
          at: now.toISOString(),
          ...(body.note ? { note: body.note } : {}),
        }),
      },
    });
    if (claimed.count !== 1) throw unavailable('Proposal state changed concurrently.');

    await tx.disruptionImpact.update({
      where: { id: impact.id },
      data: { status: 'RESOLVED', resolutionType: 'REROUTED' },
    });

    const updated = await tx.recoveryProposal.findUniqueOrThrow({ where: { id } });
    return {
      view: proposalView(updated, { status: 'CONVERTED', expiresAt: hold.expiresAt }),
      transitioned: true,
      proposal: updated,
      impact,
      booking,
      organizationId,
    };
  }, { timeout: 20000 });

  if (out.transitioned) {
    const extra = await resolveNotificationUsers(out.proposal.supplierId, out.impact, out.booking, out.organizationId);
    await emitRecoveryEventAfterCommit({
      proposalId: out.proposal.id,
      impactId,
      bookingId: out.booking.id,
      organizationId: out.organizationId,
      status: 'RECOVERED',
      entityType: out.proposal.entityType,
      itemId: out.proposal.itemId,
      travellerUserId: out.booking.userId,
      ...extra,
    });
  }

  res.json(out.view);
});

export const expireRecoveryProposal = inventoryHandler(async (req, res) => {
  const impactId = resourceId.parse(req.params.impactId);
  const id = resourceId.parse(req.params.proposalId);
  const { note } = noteInput.parse(req.body ?? {});

  const out = await prisma.$transaction(async (tx) => {
    const scope = await inventoryScope(tx, req);
    await tx.$queryRaw`SELECT id FROM "DisruptionImpact" WHERE id=${impactId} FOR UPDATE`;
    const impact = await tx.disruptionImpact.findUnique({ where: { id: impactId } });
    if (!impact?.bookingId) throw new RequestError(404, 'Booking impact not found.');
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${impact.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: impact.bookingId } });
    if (!booking) throw new RequestError(404, 'Original booking not found.');
    const organizationId = booking.organizationId ?? DEFAULT_TENANT_ID;
    if (scope.organizationId !== organizationId) throw deny();

    const proposal = await tx.recoveryProposal.findFirst({ where: { id, impactId, organizationId, bookingId: booking.id } });
    if (!proposal) throw new RequestError(404, 'Replacement proposal not found.');

    const isStaff = staff.includes(scope.role) && !scope.hotels;
    const isOwningSupplier = Boolean(scope.supplierIds && proposal.supplierId && scope.supplierIds.includes(proposal.supplierId));
    if (!isStaff && !isOwningSupplier) throw deny();

    if (proposal.status === 'EXPIRED') {
      const hold = proposal.holdId
        ? await tx.rateHold.findUnique({ where: { id: proposal.holdId }, select: { status: true, expiresAt: true } })
        : null;
      return { view: proposalView(proposal, hold), transitioned: false, proposal, impact, booking, organizationId };
    }
    if (proposal.status === 'RECOVERED') {
      throw unavailable('Completed recoveries cannot be expired.');
    }

    const now = new Date();
    let hold = proposal.holdId ? await tx.rateHold.findUnique({ where: { id: proposal.holdId } }) : null;
    if (hold?.status === 'CONVERTED') {
      throw unavailable('Proposal with a converted hold cannot be expired.');
    }

    let retiredHold = false;
    if (proposal.status === 'SUPPLIER_CONFIRMED') {
      if (hold && hold.status === 'ACTIVE' && hold.expiresAt > now) {
        throw unavailable('Cannot expire a supplier-confirmed proposal while its replacement hold is still active.');
      }
      if (hold && hold.status === 'ACTIVE' && hold.expiresAt <= now) {
        await retireHold(tx, hold, now, true);
        retiredHold = true;
        hold = await tx.rateHold.findUnique({ where: { id: hold.id } });
      }
    } else if (proposal.status === 'APPROVED') {
      if (!isStaff && hold && hold.status === 'ACTIVE' && hold.expiresAt > now) {
        throw deny();
      }
      if (hold && hold.status === 'ACTIVE') {
        await retireHold(tx, hold, now, !isStaff);
        retiredHold = true;
        hold = await tx.rateHold.findUnique({ where: { id: hold.id } });
      }
    } else if (!isStaff && proposal.expiresAt > now) {
      throw deny();
    }

    const reason =
      hold?.status === 'RELEASED'
        ? 'HOLD_RELEASED'
        : hold?.status === 'EXPIRED'
          ? 'HOLD_EXPIRED'
          : proposal.expiresAt <= now
            ? 'OFFER_EXPIRED'
            : 'WITHDRAWN_BY_OPS';

    // In PostgreSQL, retiring the backing RateHold fires kc_recovery_hold_state(),
    // which synchronously transitions APPROVED/SUPPLIER_CONFIRMED proposals to EXPIRED.
    if (retiredHold) {
      const current = await tx.recoveryProposal.findUniqueOrThrow({ where: { id } });
      if (current.status === 'EXPIRED') {
        return {
          view: proposalView(current, hold ? { status: hold.status, expiresAt: hold.expiresAt } : null),
          transitioned: true,
          proposal: current,
          impact,
          booking,
          organizationId,
        };
      }
    }

    const claimed = await tx.recoveryProposal.updateMany({
      where: { id, status: proposal.status },
      data: {
        status: 'EXPIRED',
        expiredAt: now,
        expiredReason: reason,
        auditHistory: appendAudit((proposal as any).auditHistory, {
          status: 'EXPIRED',
          actorId: scope.userId,
          actorRole: scope.role,
          at: now.toISOString(),
          note: note || reason,
        }),
      },
    });
    if (claimed.count !== 1) throw unavailable('Proposal state changed concurrently.');
    const updated = await tx.recoveryProposal.findUniqueOrThrow({ where: { id } });
    return {
      view: proposalView(updated, hold ? { status: hold.status, expiresAt: hold.expiresAt } : null),
      transitioned: true,
      proposal: updated,
      impact,
      booking,
      organizationId,
    };
  });

  if (out.transitioned) {
    const extra = await resolveNotificationUsers(out.proposal.supplierId, out.impact, out.booking, out.organizationId);
    await emitRecoveryEventAfterCommit({
      proposalId: out.proposal.id,
      impactId,
      bookingId: out.booking.id,
      organizationId: out.organizationId,
      status: 'EXPIRED',
      entityType: out.proposal.entityType,
      itemId: out.proposal.itemId,
      travellerUserId: out.booking.userId,
      ...extra,
    });
  }

  res.json(out.view);
});
