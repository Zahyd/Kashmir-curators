import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { appCache, invalidateRouteCache } from '../lib/cache';
import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import type { AuthRequest } from '../middleware/authMiddleware';

export const REVIEW_ENTITY_TYPES = ['HOTEL', 'PACKAGE', 'CAB', 'DRIVER', 'VENDOR_LISTING'] as const;
export type ReviewEntityType = (typeof REVIEW_ENTITY_TYPES)[number];
export type ModerationStatus = 'PENDING' | 'PUBLISHED' | 'REJECTED';

export function normalizeReviewEntityType(raw: unknown): ReviewEntityType | null {
  const s = String(raw ?? '').trim().toUpperCase().replace(/-/g, '_');
  if (s === 'HOTEL' || s === 'HOTELS') return 'HOTEL';
  if (s === 'PACKAGE' || s === 'PACKAGES') return 'PACKAGE';
  if (s === 'CAB' || s === 'CABS') return 'CAB';
  if (s === 'DRIVER' || s === 'DRIVERS') return 'DRIVER';
  if (s === 'VENDOR_LISTING' || s === 'LISTING' || s === 'EXPERIENCE' || s === 'EXPERIENCES') {
    return 'VENDOR_LISTING';
  }
  return null;
}

export function sanitizeReviewText(raw: unknown, maxLen = 2000): string {
  const input = String(raw ?? '').slice(0, maxLen * 2);
  let out = '';
  let inTag = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '<') {
      inTag = true;
      continue;
    }
    if (ch === '>') {
      inTag = false;
      continue;
    }
    if (!inTag) {
      const code = ch.charCodeAt(0);
      if ((code >= 0x20 && code !== 0x7f) || code === 0x09 || code === 0x0a || code === 0x0d) {
        out += ch;
      }
    }
  }
  return out.trim().slice(0, maxLen);
}

export class ReviewHttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const submitReviewSchema = z.object({
  entityType: z.string().min(1),
  itemId: z.string().trim().min(1).max(120),
  bookingId: z.string().trim().min(1).max(120).optional(),
  reservationId: z.string().trim().min(1).max(120).optional(),
  cabReservationId: z.string().trim().min(1).max(120).optional(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
  text: z.string().max(2000).optional(),
  tripType: z.string().trim().max(40).optional(),
}).strict();

export const moderateReviewSchema = z.object({
  decision: z.enum(['PUBLISHED', 'REJECTED']),
  reason: z.string().trim().max(500).optional(),
}).strict();

export const moderationQueueQuerySchema = z.object({
  status: z.enum(['PENDING', 'PUBLISHED', 'REJECTED', 'ALL']).default('PENDING'),
  entityType: z.string().optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

interface ModerationHistoryEntry {
  status: string;
  actorId?: string;
  actorRole: string;
  at: string;
  note?: string;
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

function parseHistory(raw: unknown): ModerationHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is ModerationHistoryEntry => Boolean(e && typeof e === 'object' && 'status' in e));
}

function appendHistory(raw: unknown, entry: ModerationHistoryEntry): Prisma.InputJsonValue {
  return [...parseHistory(raw), entry] as unknown as Prisma.InputJsonValue;
}

function sanitizeHistory(raw: unknown) {
  return parseHistory(raw).map((e) => ({
    status: String(e.status),
    actorRole: String(e.actorRole || 'staff'),
    at: String(e.at),
    ...(e.note ? { note: String(e.note) } : {}),
  }));
}

export function computeDistribution(ratings: number[]) {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const raw of ratings) {
    const rounded = Math.min(5, Math.max(1, Math.round(Number(raw)))) as 1 | 2 | 3 | 4 | 5;
    distribution[rounded] = (distribution[rounded] || 0) + 1;
  }
  return distribution;
}

export function invalidateReviewCaches() {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/hotels');
  invalidateRouteCache('/cabs');
  invalidateRouteCache('/marketplace');
  invalidateRouteCache('/vendors');
  appCache.invalidatePattern('reviews:');
}

export function toPublicReviewDto(entityType: ReviewEntityType, row: any) {
  return {
    id: String(row.id),
    entityType,
    itemId: String(
      entityType === 'HOTEL'
        ? row.hotelId
        : entityType === 'PACKAGE'
          ? row.packageId
          : entityType === 'CAB'
            ? row.cabId
            : entityType === 'DRIVER'
              ? row.driverProfileId
              : row.vendorListingId
    ),
    userName: String(entityType === 'HOTEL' ? row.guestName || 'Verified Guest' : row.userName || 'Verified Traveller'),
    rating: Number(row.rating),
    comment: String(entityType === 'PACKAGE' ? row.text || '' : row.comment || ''),
    text: String(entityType === 'PACKAGE' ? row.text || '' : row.comment || ''),
    tripType: row.tripType || null,
    helpful: Number(row.helpful || 0),
    verifiedBooking: Boolean(row.verifiedBooking),
    isVerified: Boolean(row.verifiedBooking && row.moderationStatus === 'PUBLISHED'),
    moderationStatus: String(row.moderationStatus || 'PENDING'),
    createdAt: row.createdAt || row.date || new Date().toISOString(),
    date: row.date || row.createdAt || new Date().toISOString(),
  };
}

function getReviewIdField(entityType: ReviewEntityType) {
  switch (entityType) {
    case 'HOTEL':
      return 'hotelId';
    case 'PACKAGE':
      return 'packageId';
    case 'CAB':
      return 'cabId';
    case 'DRIVER':
      return 'driverProfileId';
    case 'VENDOR_LISTING':
      return 'vendorListingId';
  }
}

export function buildEmptyReviewSummary() {
  return {
    averageRating: null as number | null,
    reviewCount: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    reviews: [] as Array<ReturnType<typeof toPublicReviewDto>>,
  };
}

/**
 * Fetches exclusively PUBLISHED + verifiedBooking=true reviews and derives exact DB averages.
 * Zero-review listings always return averageRating: null and reviewCount: 0.
 */
export async function getPublishedReviewsForEntity(entityType: ReviewEntityType, itemId: string, limit = 50) {
  const safeLimit = Math.min(100, Math.max(1, limit));
  let rows: any[] = [];
  if (entityType === 'HOTEL') {
    rows = await prisma.hotelReview.findMany({
      where: { hotelId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  } else if (entityType === 'PACKAGE') {
    rows = await prisma.packageReview.findMany({
      where: { packageId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  } else if (entityType === 'CAB') {
    rows = await prisma.cabReview.findMany({
      where: { cabId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  } else if (entityType === 'DRIVER') {
    rows = await prisma.driverReview.findMany({
      where: { driverProfileId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  } else {
    rows = await prisma.vendorListingReview.findMany({
      where: { vendorListingId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });
  }

  if (rows.length === 0) return buildEmptyReviewSummary();
  const ratings = rows.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  if (ratings.length === 0) return buildEmptyReviewSummary();
  const avg = Number((ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(2));
  return {
    averageRating: avg,
    reviewCount: ratings.length,
    distribution: computeDistribution(ratings),
    reviews: rows.map((r) => toPublicReviewDto(entityType, r)),
  };
}

/**
 * Recalculates persisted satisfaction rating strictly from PUBLISHED + verifiedBooking=true reviews.
 * Zero reviews writes rating=0, reviewCount=0 (exposed publicly as averageRating: null).
 * Never mutates supplier operational reliability metrics.
 */
export async function recalculateEntityReviewAggregate(
  tx: Prisma.TransactionClient,
  entityType: ReviewEntityType,
  itemId: string
) {
  let rows: Array<{ rating: number }> = [];
  if (entityType === 'HOTEL') {
    rows = await tx.hotelReview.findMany({
      where: { hotelId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      select: { rating: true },
    });
  } else if (entityType === 'PACKAGE') {
    rows = await tx.packageReview.findMany({
      where: { packageId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      select: { rating: true },
    });
  } else if (entityType === 'CAB') {
    rows = await tx.cabReview.findMany({
      where: { cabId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      select: { rating: true },
    });
  } else if (entityType === 'DRIVER') {
    rows = await tx.driverReview.findMany({
      where: { driverProfileId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      select: { rating: true },
    });
  } else {
    rows = await tx.vendorListingReview.findMany({
      where: { vendorListingId: itemId, moderationStatus: 'PUBLISHED', verifiedBooking: true },
      select: { rating: true },
    });
  }

  const count = rows.length;
  const avg = count > 0 ? Number((rows.reduce((sum, r) => sum + Number(r.rating), 0) / count).toFixed(2)) : 0;

  if (entityType === 'HOTEL') {
    await tx.hotel.update({ where: { id: itemId }, data: { rating: avg, reviewCount: count } });
  } else if (entityType === 'PACKAGE') {
    await tx.package.update({ where: { id: itemId }, data: { rating: avg, reviewCount: count } });
  } else if (entityType === 'CAB') {
    await tx.cab.update({ where: { id: itemId }, data: { rating: avg, reviewCount: count } });
  } else if (entityType === 'DRIVER') {
    await tx.driverProfile.update({ where: { id: itemId }, data: { rating: avg, reviewCount: count } });
  } else {
    await tx.vendorListing.update({ where: { id: itemId }, data: { rating: avg, reviewCount: count } });
  }

  return { averageRating: count > 0 ? avg : null, reviewCount: count };
}

interface VerifiedTarget {
  organizationId: string;
  itemTitle: string;
  bookingId: string | null;
  reservationId: string | null;
  cabReservationId: string | null;
}

async function resolveBookingLink(
  tx: Prisma.TransactionClient,
  bookingId: string,
  userId: string,
  expectedType: 'package' | 'hotel' | 'cab' | 'listing',
  itemId: string,
  now: Date
): Promise<{ bookingId: string; organizationId: string; details: Record<string, unknown> }> {
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking) {
    throw new ReviewHttpError(404, 'BOOKING_NOT_FOUND', 'Booking record not found.');
  }
  if (booking.userId !== userId) {
    throw new ReviewHttpError(403, 'NOT_BOOKING_OWNER', 'You can only review services from your own bookings.');
  }
  const isCompleted = booking.status.toLowerCase() === 'completed' || String(booking.stage || '').toUpperCase() === 'COMPLETED';
  if (!isCompleted) {
    throw new ReviewHttpError(403, 'TRIP_NOT_COMPLETED', 'Reviews can only be submitted after the trip or service is completed.');
  }
  if (booking.bookingDate && booking.bookingDate.getTime() > now.getTime()) {
    throw new ReviewHttpError(403, 'FUTURE_TRIP', 'Future trips cannot be reviewed before completion.');
  }

  const details = parseJsonObject(booking.details);
  const bType = booking.type.toLowerCase();
  const matchesType =
    expectedType === 'listing'
      ? bType === 'listing' || bType === 'experience' || bType === 'activity' || Boolean(details.vendorListingId)
      : bType === expectedType;
  if (!matchesType) {
    throw new ReviewHttpError(403, 'BOOKING_TYPE_MISMATCH', 'This booking does not match the selected review category.');
  }

  // Strictly match authoritative resource IDs — NEVER itemName strings.
  const holdEntityType =
    expectedType === 'package'
      ? 'PACKAGE'
      : expectedType === 'hotel'
        ? 'HOTEL'
        : expectedType === 'cab'
          ? 'CAB'
          : 'LISTING';
  const idMatch =
    String(details.itemId || '') === itemId ||
    (expectedType === 'package' && String(details.packageId || '') === itemId) ||
    (expectedType === 'hotel' && String(details.hotelId || '') === itemId) ||
    (expectedType === 'cab' && String(details.cabId || '') === itemId) ||
    (expectedType === 'listing' && String(details.vendorListingId || '') === itemId);

  let holdMatch = false;
  if (!idMatch) {
    const linkedHold = await tx.rateHold.findFirst({
      where: {
        bookingId: booking.id,
        entityType: holdEntityType,
        itemId,
        status: 'CONVERTED',
      },
      select: { id: true },
    });
    holdMatch = Boolean(linkedHold);
  }

  if (!idMatch && !holdMatch) {
    throw new ReviewHttpError(
      403,
      'RESOURCE_MISMATCH',
      'This booking is not linked to the exact item being reviewed.'
    );
  }

  return {
    bookingId: booking.id,
    organizationId: booking.organizationId || DEFAULT_TENANT_ID,
    details,
  };
}

async function verifyReviewEligibility(
  tx: Prisma.TransactionClient,
  user: { id: string; email: string; name: string },
  entityType: ReviewEntityType,
  itemId: string,
  ids: { bookingId?: string; reservationId?: string; cabReservationId?: string },
  now: Date
): Promise<VerifiedTarget> {
  if (entityType === 'PACKAGE') {
    const pkg = await tx.package.findUnique({ where: { id: itemId }, select: { id: true, name: true, organizationId: true } });
    if (!pkg) throw new ReviewHttpError(404, 'ITEM_NOT_FOUND', 'Package not found.');
    if (!ids.bookingId) {
      throw new ReviewHttpError(403, 'BOOKING_REQUIRED', 'A completed package booking reference is required to submit a review.');
    }
    const linked = await resolveBookingLink(tx, ids.bookingId, user.id, 'package', itemId, now);
    return {
      organizationId: pkg.organizationId || linked.organizationId,
      itemTitle: pkg.name,
      bookingId: linked.bookingId,
      reservationId: null,
      cabReservationId: null,
    };
  }

  if (entityType === 'HOTEL') {
    const hotel = await tx.hotel.findUnique({ where: { id: itemId }, select: { id: true, name: true, organizationId: true } });
    if (!hotel) throw new ReviewHttpError(404, 'ITEM_NOT_FOUND', 'Hotel not found.');

    if (ids.reservationId) {
      const resv = await tx.hotelReservation.findUnique({
        where: { id: ids.reservationId },
        include: { inquiry: { select: { userId: true } } },
      });
      if (!resv) throw new ReviewHttpError(404, 'RESERVATION_NOT_FOUND', 'Hotel reservation not found.');
      if (resv.hotelId !== itemId) {
        throw new ReviewHttpError(403, 'RESOURCE_MISMATCH', 'This reservation does not belong to the selected hotel.');
      }
      const checkedOut =
        ['Checked-Out', 'Completed'].includes(resv.status) || resv.lifecycleStatus === 'COMPLETED';
      if (!checkedOut) {
        throw new ReviewHttpError(403, 'STAY_NOT_COMPLETED', 'Hotel reviews require a completed, checked-out stay.');
      }
      if (resv.checkOut && resv.checkOut.getTime() > now.getTime()) {
        throw new ReviewHttpError(403, 'FUTURE_STAY', 'Cannot review a stay before check-out.');
      }
      let owns = resv.inquiry?.userId === user.id;
      if (!owns && resv.guestEmail && resv.guestEmail.toLowerCase() === user.email.toLowerCase()) {
        owns = true;
      }
      if (!owns && ids.bookingId) {
        const b = await tx.booking.findUnique({ where: { id: ids.bookingId } });
        const d = parseJsonObject(b?.details);
        if (b && b.userId === user.id && String(d.reservationId || '') === resv.id) owns = true;
      }
      if (!owns) {
        throw new ReviewHttpError(403, 'NOT_RESERVATION_OWNER', 'You can only review stays you completed.');
      }
      return {
        organizationId: hotel.organizationId || resv.organizationId || DEFAULT_TENANT_ID,
        itemTitle: hotel.name,
        bookingId: ids.bookingId || null,
        reservationId: resv.id,
        cabReservationId: null,
      };
    }

    if (ids.bookingId) {
      const linked = await resolveBookingLink(tx, ids.bookingId, user.id, 'hotel', itemId, now);
      return {
        organizationId: hotel.organizationId || linked.organizationId,
        itemTitle: hotel.name,
        bookingId: linked.bookingId,
        reservationId: typeof linked.details.reservationId === 'string' ? linked.details.reservationId : null,
        cabReservationId: null,
      };
    }

    throw new ReviewHttpError(403, 'STAY_REQUIRED', 'A completed hotel reservation or booking reference is required.');
  }

  if (entityType === 'CAB') {
    const cab = await tx.cab.findUnique({ where: { id: itemId }, select: { id: true, name: true, organizationId: true } });
    if (!cab) throw new ReviewHttpError(404, 'ITEM_NOT_FOUND', 'Vehicle not found.');

    if (ids.cabReservationId) {
      const cabRes = await tx.cabReservation.findUnique({ where: { id: ids.cabReservationId } });
      if (!cabRes) throw new ReviewHttpError(404, 'RESERVATION_NOT_FOUND', 'Cab reservation not found.');
      if (cabRes.cabId !== itemId) {
        throw new ReviewHttpError(403, 'RESOURCE_MISMATCH', 'This ride did not use the selected vehicle.');
      }
      if (cabRes.status !== 'COMPLETED') {
        throw new ReviewHttpError(403, 'RIDE_NOT_COMPLETED', 'Vehicle reviews require a completed ride.');
      }
      if (cabRes.endDate && cabRes.endDate.getTime() > now.getTime()) {
        throw new ReviewHttpError(403, 'FUTURE_RIDE', 'Cannot review a ride before it finishes.');
      }
      let owns = cabRes.userId === user.id;
      if (!owns && cabRes.bookingId) {
        const b = await tx.booking.findUnique({ where: { id: cabRes.bookingId }, select: { userId: true } });
        owns = b?.userId === user.id;
      }
      if (!owns) {
        throw new ReviewHttpError(403, 'NOT_RESERVATION_OWNER', 'You can only review rides you completed.');
      }
      return {
        organizationId: cab.organizationId || cabRes.organizationId || DEFAULT_TENANT_ID,
        itemTitle: cab.name,
        bookingId: cabRes.bookingId || ids.bookingId || null,
        reservationId: null,
        cabReservationId: cabRes.id,
      };
    }

    if (ids.bookingId) {
      const linked = await resolveBookingLink(tx, ids.bookingId, user.id, 'cab', itemId, now);
      return {
        organizationId: cab.organizationId || linked.organizationId,
        itemTitle: cab.name,
        bookingId: linked.bookingId,
        reservationId: null,
        cabReservationId:
          typeof linked.details.cabReservationId === 'string' ? linked.details.cabReservationId : null,
      };
    }

    throw new ReviewHttpError(403, 'RIDE_REQUIRED', 'A completed ride reservation or booking reference is required.');
  }

  if (entityType === 'DRIVER') {
    const driver = await tx.driverProfile.findUnique({
      where: { id: itemId },
      include: { user: { select: { name: true } } },
    });
    if (!driver) throw new ReviewHttpError(404, 'ITEM_NOT_FOUND', 'Chauffeur profile not found.');

    let cabRes: any = null;
    if (ids.cabReservationId) {
      cabRes = await tx.cabReservation.findUnique({ where: { id: ids.cabReservationId } });
    } else if (ids.bookingId) {
      cabRes = await tx.cabReservation.findFirst({ where: { bookingId: ids.bookingId } });
    } else {
      throw new ReviewHttpError(403, 'RIDE_REQUIRED', 'A completed ride reference is required to review a chauffeur.');
    }

    if (!cabRes) throw new ReviewHttpError(404, 'RESERVATION_NOT_FOUND', 'Completed ride record not found.');
    if (cabRes.driverProfileId !== itemId) {
      throw new ReviewHttpError(403, 'DRIVER_NOT_ASSIGNED', 'This chauffeur was not assigned to the specified journey.');
    }
    if (cabRes.status !== 'COMPLETED') {
      throw new ReviewHttpError(403, 'RIDE_NOT_COMPLETED', 'Chauffeur reviews require a completed journey.');
    }
    if (cabRes.endDate && cabRes.endDate.getTime() > now.getTime()) {
      throw new ReviewHttpError(403, 'FUTURE_RIDE', 'Cannot review a chauffeur before the journey ends.');
    }
    let owns = cabRes.userId === user.id;
    if (!owns && cabRes.bookingId) {
      const b = await tx.booking.findUnique({ where: { id: cabRes.bookingId }, select: { userId: true } });
      owns = b?.userId === user.id;
    }
    if (!owns) {
      throw new ReviewHttpError(403, 'NOT_RESERVATION_OWNER', 'You can only review chauffeurs from your own completed journeys.');
    }
    return {
      organizationId: driver.organizationId || cabRes.organizationId || DEFAULT_TENANT_ID,
      itemTitle: driver.user?.name || 'Chauffeur',
      bookingId: cabRes.bookingId || ids.bookingId || null,
      reservationId: null,
      cabReservationId: cabRes.id,
    };
  }

  // VENDOR_LISTING
  const listing = await tx.vendorListing.findUnique({
    where: { id: itemId },
    select: { id: true, title: true, organizationId: true },
  });
  if (!listing) throw new ReviewHttpError(404, 'ITEM_NOT_FOUND', 'Experience listing not found.');
  if (!ids.bookingId) {
    throw new ReviewHttpError(403, 'BOOKING_REQUIRED', 'A completed experience booking reference is required to submit a review.');
  }
  const linked = await resolveBookingLink(tx, ids.bookingId, user.id, 'listing', itemId, now);
  return {
    organizationId: listing.organizationId || linked.organizationId,
    itemTitle: listing.title,
    bookingId: linked.bookingId,
    reservationId: null,
    cabReservationId: null,
  };
}

export async function submitVerifiedReview(
  reqUser: NonNullable<AuthRequest['user']>,
  rawInput: unknown
) {
  const parsed = submitReviewSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ReviewHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid review payload.');
  }
  const data = parsed.data;
  const entityType = normalizeReviewEntityType(data.entityType);
  if (!entityType) {
    throw new ReviewHttpError(400, 'INVALID_ENTITY_TYPE', 'Unsupported review target type.');
  }
  const cleanComment = sanitizeReviewText(data.comment ?? data.text ?? '');
  const now = new Date();

  const user = await prisma.user.findUnique({
    where: { id: String(reqUser.id) },
    select: { id: true, name: true, email: true, image: true },
  });
  if (!user) throw new ReviewHttpError(401, 'UNAUTHORIZED', 'Authenticated traveller profile not found.');

  try {
    const created = await prisma.$transaction(async (tx) => {
      const target = await verifyReviewEligibility(
        tx,
        user,
        entityType,
        data.itemId,
        {
          bookingId: data.bookingId,
          reservationId: data.reservationId,
          cabReservationId: data.cabReservationId,
        },
        now
      );

      // Explicit pre-check for duplicate reviews (in addition to DB partial unique indexes)
      let duplicate: { id: string } | null = null;
      if (entityType === 'PACKAGE' && target.bookingId) {
        duplicate = await tx.packageReview.findFirst({ where: { packageId: data.itemId, bookingId: target.bookingId }, select: { id: true } });
      } else if (entityType === 'HOTEL') {
        if (target.reservationId) {
          duplicate = await tx.hotelReview.findFirst({ where: { hotelId: data.itemId, reservationId: target.reservationId }, select: { id: true } });
        }
        if (!duplicate && target.bookingId) {
          duplicate = await tx.hotelReview.findFirst({ where: { hotelId: data.itemId, bookingId: target.bookingId }, select: { id: true } });
        }
      } else if (entityType === 'CAB') {
        if (target.cabReservationId) {
          duplicate = await tx.cabReview.findFirst({ where: { cabId: data.itemId, cabReservationId: target.cabReservationId }, select: { id: true } });
        }
        if (!duplicate && target.bookingId) {
          duplicate = await tx.cabReview.findFirst({ where: { cabId: data.itemId, bookingId: target.bookingId }, select: { id: true } });
        }
      } else if (entityType === 'DRIVER') {
        if (target.cabReservationId) {
          duplicate = await tx.driverReview.findFirst({ where: { driverProfileId: data.itemId, cabReservationId: target.cabReservationId }, select: { id: true } });
        }
        if (!duplicate && target.bookingId) {
          duplicate = await tx.driverReview.findFirst({ where: { driverProfileId: data.itemId, bookingId: target.bookingId }, select: { id: true } });
        }
      } else if (entityType === 'VENDOR_LISTING' && target.bookingId) {
        duplicate = await tx.vendorListingReview.findFirst({ where: { vendorListingId: data.itemId, bookingId: target.bookingId }, select: { id: true } });
      }
      if (duplicate) {
        throw new ReviewHttpError(409, 'DUPLICATE_REVIEW', 'A review has already been submitted for this completed service.');
      }

      const history: ModerationHistoryEntry[] = [
        { status: 'PENDING', actorId: user.id, actorRole: 'traveler', at: now.toISOString(), note: 'Submitted for moderation' },
      ];
      const baseName = user.name?.trim() || 'Verified Traveller';

      let row: any;
      if (entityType === 'HOTEL') {
        row = await tx.hotelReview.create({
          data: {
            hotelId: data.itemId,
            organizationId: target.organizationId,
            userId: user.id,
            bookingId: target.bookingId,
            reservationId: target.reservationId,
            verifiedBooking: true,
            guestName: baseName,
            rating: data.rating,
            comment: cleanComment,
            sentiment: data.rating >= 4 ? 'POSITIVE' : data.rating <= 2 ? 'NEGATIVE' : 'NEUTRAL',
            moderationStatus: 'PENDING',
            moderationHistory: history as unknown as Prisma.InputJsonValue,
          },
        });
      } else if (entityType === 'PACKAGE') {
        row = await tx.packageReview.create({
          data: {
            packageId: data.itemId,
            organizationId: target.organizationId,
            userId: user.id,
            bookingId: target.bookingId,
            verifiedBooking: true,
            userName: baseName,
            userAvatar: user.image || null,
            rating: data.rating,
            text: cleanComment,
            tripType: data.tripType ? sanitizeReviewText(data.tripType, 40) : 'Leisure',
            isVerified: false, // Flipped to true only on PUBLISHED moderation!
            moderationStatus: 'PENDING',
            moderationHistory: history as unknown as Prisma.InputJsonValue,
          },
        });
      } else if (entityType === 'CAB') {
        row = await tx.cabReview.create({
          data: {
            cabId: data.itemId,
            organizationId: target.organizationId,
            userId: user.id,
            bookingId: target.bookingId,
            cabReservationId: target.cabReservationId,
            verifiedBooking: true,
            userName: baseName,
            rating: data.rating,
            comment: cleanComment,
            moderationStatus: 'PENDING',
            moderationHistory: history as unknown as Prisma.InputJsonValue,
          },
        });
      } else if (entityType === 'DRIVER') {
        row = await tx.driverReview.create({
          data: {
            driverProfileId: data.itemId,
            organizationId: target.organizationId,
            userId: user.id,
            bookingId: target.bookingId,
            cabReservationId: target.cabReservationId,
            verifiedBooking: true,
            userName: baseName,
            rating: data.rating,
            comment: cleanComment,
            moderationStatus: 'PENDING',
            moderationHistory: history as unknown as Prisma.InputJsonValue,
          },
        });
      } else {
        row = await tx.vendorListingReview.create({
          data: {
            vendorListingId: data.itemId,
            organizationId: target.organizationId,
            userId: user.id,
            bookingId: target.bookingId,
            verifiedBooking: true,
            userName: baseName,
            rating: data.rating,
            comment: cleanComment,
            moderationStatus: 'PENDING',
            moderationHistory: history as unknown as Prisma.InputJsonValue,
          },
        });
      }

      // Mark any pending review invitation completed (best-effort inside tx)
      const sourceId = target.cabReservationId || target.reservationId || target.bookingId;
      if (sourceId) {
        await tx.reviewInvitation.updateMany({
          where: { userId: user.id, entityType, itemId: data.itemId, sourceId, completedAt: null },
          data: { completedAt: now },
        });
      }

      return { row, target };
    });

    try {
      realtimeBus.publish(
        'review:submitted',
        { entityType, itemId: data.itemId, reviewId: created.row.id, moderationStatus: 'PENDING' },
        { tenantId: created.target.organizationId, includeAdminRoom: true }
      );
    } catch {
      // Non-blocking
    }

    return {
      review: toPublicReviewDto(entityType, created.row),
      itemTitle: created.target.itemTitle,
      message: 'Thank you! Your verified review has been submitted and is pending moderation before publication.',
    };
  } catch (err: any) {
    if (err instanceof ReviewHttpError) throw err;
    if (err?.code === 'P2002') {
      throw new ReviewHttpError(409, 'DUPLICATE_REVIEW', 'A review has already been submitted for this completed service.');
    }
    throw err;
  }
}

export async function getEligibleServicesForUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
  if (!user) return [];
  const now = new Date();
  const [bookings, hotelReservations, cabReservations, pkgRevs, hotelRevs, cabRevs, drvRevs, vlRevs] =
    await Promise.all([
      prisma.booking.findMany({
        where: { userId, OR: [{ status: 'completed' }, { stage: 'COMPLETED' }] },
        orderBy: { bookingDate: 'desc' },
        take: 40,
      }),
      prisma.hotelReservation.findMany({
        where: {
          OR: [{ status: { in: ['Checked-Out', 'Completed'] } }, { lifecycleStatus: 'COMPLETED' }],
        },
        include: { hotel: { select: { name: true, location: true } }, inquiry: { select: { userId: true } } },
        orderBy: { checkOut: 'desc' },
        take: 50,
      }),
      prisma.cabReservation.findMany({
        where: { userId, status: 'COMPLETED' },
        include: {
          cab: { select: { name: true, type: true } },
          driverProfile: { include: { user: { select: { name: true } } } },
        },
        orderBy: { endDate: 'desc' },
        take: 40,
      }),
      prisma.packageReview.findMany({ where: { userId }, select: { packageId: true, bookingId: true } }),
      prisma.hotelReview.findMany({ where: { userId }, select: { hotelId: true, bookingId: true, reservationId: true } }),
      prisma.cabReview.findMany({ where: { userId }, select: { cabId: true, bookingId: true, cabReservationId: true } }),
      prisma.driverReview.findMany({ where: { userId }, select: { driverProfileId: true, cabReservationId: true } }),
      prisma.vendorListingReview.findMany({ where: { userId }, select: { vendorListingId: true, bookingId: true } }),
    ]);

  const reviewedKeys = new Set<string>();
  for (const r of pkgRevs) if (r.bookingId) reviewedKeys.add(`PACKAGE:${r.packageId}:${r.bookingId}`);
  for (const r of hotelRevs) {
    if (r.reservationId) reviewedKeys.add(`HOTEL:${r.hotelId}:${r.reservationId}`);
    if (r.bookingId) reviewedKeys.add(`HOTEL:${r.hotelId}:${r.bookingId}`);
  }
  for (const r of cabRevs) {
    if (r.cabReservationId) reviewedKeys.add(`CAB:${r.cabId}:${r.cabReservationId}`);
    if (r.bookingId) reviewedKeys.add(`CAB:${r.cabId}:${r.bookingId}`);
  }
  for (const r of drvRevs) if (r.cabReservationId) reviewedKeys.add(`DRIVER:${r.driverProfileId}:${r.cabReservationId}`);
  for (const r of vlRevs) if (r.bookingId) reviewedKeys.add(`VENDOR_LISTING:${r.vendorListingId}:${r.bookingId}`);

  const eligible: Array<{
    entityType: ReviewEntityType;
    itemId: string;
    title: string;
    subtitle: string;
    completedAt: string;
    bookingId?: string;
    reservationId?: string;
    cabReservationId?: string;
  }> = [];

  for (const b of bookings) {
    if (b.bookingDate && b.bookingDate.getTime() > now.getTime()) continue;
    const d = parseJsonObject(b.details);
    const bType = b.type.toLowerCase();
    if (bType === 'package') {
      const itemId = String(d.packageId || d.itemId || '').trim();
      if (itemId && !reviewedKeys.has(`PACKAGE:${itemId}:${b.id}`)) {
        eligible.push({
          entityType: 'PACKAGE',
          itemId,
          title: b.itemName,
          subtitle: 'Completed package journey',
          completedAt: b.bookingDate.toISOString(),
          bookingId: b.id,
        });
      }
    } else if (bType === 'hotel') {
      const itemId = String(d.hotelId || d.itemId || '').trim();
      const resId = typeof d.reservationId === 'string' ? d.reservationId : undefined;
      if (itemId && !reviewedKeys.has(`HOTEL:${itemId}:${b.id}`) && !(resId && reviewedKeys.has(`HOTEL:${itemId}:${resId}`))) {
        eligible.push({
          entityType: 'HOTEL',
          itemId,
          title: b.itemName,
          subtitle: 'Completed hotel stay',
          completedAt: b.bookingDate.toISOString(),
          bookingId: b.id,
          reservationId: resId,
        });
      }
    } else if (bType === 'listing' || bType === 'experience' || bType === 'activity' || d.vendorListingId) {
      const itemId = String(d.vendorListingId || d.itemId || '').trim();
      if (itemId && !reviewedKeys.has(`VENDOR_LISTING:${itemId}:${b.id}`)) {
        eligible.push({
          entityType: 'VENDOR_LISTING',
          itemId,
          title: b.itemName,
          subtitle: 'Completed local experience',
          completedAt: b.bookingDate.toISOString(),
          bookingId: b.id,
        });
      }
    }
  }

  for (const hr of hotelReservations) {
    if (hr.checkOut && hr.checkOut.getTime() > now.getTime()) continue;
    const owns = hr.inquiry?.userId === userId || (hr.guestEmail && hr.guestEmail.toLowerCase() === user.email.toLowerCase());
    if (!owns) continue;
    if (reviewedKeys.has(`HOTEL:${hr.hotelId}:${hr.id}`)) continue;
    eligible.push({
      entityType: 'HOTEL',
      itemId: hr.hotelId,
      title: hr.hotel?.name || 'Hotel Stay',
      subtitle: hr.hotel?.location ? `Checked out · ${hr.hotel.location}` : 'Checked out stay',
      completedAt: hr.checkOut.toISOString(),
      reservationId: hr.id,
    });
  }

  for (const cr of cabReservations) {
    if (cr.endDate && cr.endDate.getTime() > now.getTime()) continue;
    if (cr.cabId && !reviewedKeys.has(`CAB:${cr.cabId}:${cr.id}`)) {
      eligible.push({
        entityType: 'CAB',
        itemId: cr.cabId,
        title: cr.cab?.name || 'Transfer Vehicle',
        subtitle: `${cr.pickupLocation} → ${cr.dropLocation}`,
        completedAt: cr.endDate.toISOString(),
        cabReservationId: cr.id,
        ...(cr.bookingId ? { bookingId: cr.bookingId } : {}),
      });
    }
    if (cr.driverProfileId && !reviewedKeys.has(`DRIVER:${cr.driverProfileId}:${cr.id}`)) {
      eligible.push({
        entityType: 'DRIVER',
        itemId: cr.driverProfileId,
        title: cr.driverProfile?.user?.name || cr.driverName || 'Assigned Chauffeur',
        subtitle: `Chauffeur · ${cr.pickupLocation} → ${cr.dropLocation}`,
        completedAt: cr.endDate.toISOString(),
        cabReservationId: cr.id,
        ...(cr.bookingId ? { bookingId: cr.bookingId } : {}),
      });
    }
  }

  return eligible;
}

export async function getUserSubmittedReviews(userId: string) {
  const [hotels, packages, cabs, drivers, listings] = await Promise.all([
    prisma.hotelReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.packageReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.cabReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.driverReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.vendorListingReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);

  const mapItem = (entityType: ReviewEntityType, row: any) => ({
    ...toPublicReviewDto(entityType, row),
    rejectionReason: row.rejectionReason || null,
    moderatedAt: row.moderatedAt || null,
    bookingId: row.bookingId || null,
    reservationId: row.reservationId || null,
    cabReservationId: row.cabReservationId || null,
  });

  return [
    ...hotels.map((r) => mapItem('HOTEL', r)),
    ...packages.map((r) => mapItem('PACKAGE', r)),
    ...cabs.map((r) => mapItem('CAB', r)),
    ...drivers.map((r) => mapItem('DRIVER', r)),
    ...listings.map((r) => mapItem('VENDOR_LISTING', r)),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getModerationQueue(tenantId: string, rawQuery: unknown) {
  const query = moderationQueueQuerySchema.parse(rawQuery);
  const targetType = query.entityType ? normalizeReviewEntityType(query.entityType) : null;
  const typesToFetch: ReviewEntityType[] = targetType ? [targetType] : [...REVIEW_ENTITY_TYPES];
  const statusFilter = query.status === 'ALL' ? {} : { moderationStatus: query.status };
  const tenantFilter = { OR: [{ organizationId: tenantId }, { organizationId: null }] };
  const whereBase = { ...statusFilter, ...tenantFilter };

  const all: Array<any> = [];
  await Promise.all(
    typesToFetch.map(async (entityType) => {
      if (entityType === 'HOTEL') {
        const rows = await prisma.hotelReview.findMany({
          where: whereBase,
          include: { hotel: { select: { name: true, location: true } } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        for (const r of rows) {
          all.push({
            id: r.id,
            entityType,
            itemId: r.hotelId,
            itemTitle: r.hotel?.name || 'Hotel',
            userName: r.guestName,
            rating: Number(r.rating),
            comment: r.comment,
            verifiedBooking: Boolean(r.verifiedBooking),
            bookingId: r.bookingId || null,
            reservationId: r.reservationId || null,
            cabReservationId: null,
            moderationStatus: r.moderationStatus,
            moderatedAt: r.moderatedAt || null,
            rejectionReason: r.rejectionReason || null,
            moderationHistory: sanitizeHistory(r.moderationHistory),
            createdAt: r.createdAt,
          });
        }
      } else if (entityType === 'PACKAGE') {
        const rows = await prisma.packageReview.findMany({
          where: whereBase,
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        const pkgIds = [...new Set(rows.map((r) => r.packageId))];
        const pkgs = pkgIds.length
          ? await prisma.package.findMany({ where: { id: { in: pkgIds } }, select: { id: true, name: true } })
          : [];
        const pkgNames = new Map(pkgs.map((p) => [p.id, p.name]));
        for (const r of rows) {
          all.push({
            id: r.id,
            entityType,
            itemId: r.packageId,
            itemTitle: pkgNames.get(r.packageId) || 'Package',
            userName: r.userName,
            rating: Number(r.rating),
            comment: r.text,
            verifiedBooking: Boolean(r.verifiedBooking),
            bookingId: r.bookingId || null,
            reservationId: null,
            cabReservationId: null,
            moderationStatus: r.moderationStatus,
            moderatedAt: r.moderatedAt || null,
            rejectionReason: r.rejectionReason || null,
            moderationHistory: sanitizeHistory(r.moderationHistory),
            createdAt: r.createdAt,
          });
        }
      } else if (entityType === 'CAB') {
        const rows = await prisma.cabReview.findMany({
          where: whereBase,
          include: { cab: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        for (const r of rows) {
          all.push({
            id: r.id,
            entityType,
            itemId: r.cabId,
            itemTitle: r.cab?.name || 'Cab',
            userName: r.userName,
            rating: Number(r.rating),
            comment: r.comment,
            verifiedBooking: Boolean(r.verifiedBooking),
            bookingId: r.bookingId || null,
            reservationId: null,
            cabReservationId: r.cabReservationId || null,
            moderationStatus: r.moderationStatus,
            moderatedAt: r.moderatedAt || null,
            rejectionReason: r.rejectionReason || null,
            moderationHistory: sanitizeHistory(r.moderationHistory),
            createdAt: r.createdAt,
          });
        }
      } else if (entityType === 'DRIVER') {
        const rows = await prisma.driverReview.findMany({
          where: whereBase,
          include: { driverProfile: { include: { user: { select: { name: true } } } } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        for (const r of rows) {
          all.push({
            id: r.id,
            entityType,
            itemId: r.driverProfileId,
            itemTitle: r.driverProfile?.user?.name || 'Chauffeur',
            userName: r.userName,
            rating: Number(r.rating),
            comment: r.comment,
            verifiedBooking: Boolean(r.verifiedBooking),
            bookingId: r.bookingId || null,
            reservationId: null,
            cabReservationId: r.cabReservationId || null,
            moderationStatus: r.moderationStatus,
            moderatedAt: r.moderatedAt || null,
            rejectionReason: r.rejectionReason || null,
            moderationHistory: sanitizeHistory(r.moderationHistory),
            createdAt: r.createdAt,
          });
        }
      } else {
        const rows = await prisma.vendorListingReview.findMany({
          where: whereBase,
          include: { vendorListing: { select: { title: true } } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        for (const r of rows) {
          all.push({
            id: r.id,
            entityType,
            itemId: r.vendorListingId,
            itemTitle: r.vendorListing?.title || 'Experience',
            userName: r.userName,
            rating: Number(r.rating),
            comment: r.comment,
            verifiedBooking: Boolean(r.verifiedBooking),
            bookingId: r.bookingId || null,
            reservationId: null,
            cabReservationId: null,
            moderationStatus: r.moderationStatus,
            moderatedAt: r.moderatedAt || null,
            rejectionReason: r.rejectionReason || null,
            moderationHistory: sanitizeHistory(r.moderationHistory),
            createdAt: r.createdAt,
          });
        }
      }
    })
  );

  const searchLower = query.q?.toLowerCase();
  const filtered = searchLower
    ? all.filter(
        (r) =>
          String(r.itemTitle || '').toLowerCase().includes(searchLower) ||
          String(r.userName || '').toLowerCase().includes(searchLower) ||
          String(r.comment || '').toLowerCase().includes(searchLower)
      )
    : all;

  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const total = filtered.length;
  const start = (query.page - 1) * query.limit;
  return {
    reviews: filtered.slice(start, start + query.limit),
    pagination: { total, page: query.page, limit: query.limit, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function moderateReviewById(
  actor: NonNullable<AuthRequest['user']>,
  tenantId: string,
  entityTypeRaw: string,
  id: string,
  rawBody: unknown
) {
  const entityType = normalizeReviewEntityType(entityTypeRaw);
  if (!entityType) throw new ReviewHttpError(400, 'INVALID_ENTITY_TYPE', 'Unsupported review target type.');
  const parsed = moderateReviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ReviewHttpError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid moderation payload.');
  }
  const { decision, reason } = parsed.data;
  if (decision === 'REJECTED' && (!reason || reason.length < 5)) {
    throw new ReviewHttpError(400, 'REASON_REQUIRED', 'Please provide a clear rejection reason (at least 5 characters).');
  }
  const cleanReason = reason ? sanitizeReviewText(reason, 500) : null;
  const now = new Date();
  const idField = getReviewIdField(entityType);

  const result = await prisma.$transaction(async (tx) => {
    let existing: any = null;
    if (entityType === 'HOTEL') existing = await tx.hotelReview.findUnique({ where: { id } });
    else if (entityType === 'PACKAGE') existing = await tx.packageReview.findUnique({ where: { id } });
    else if (entityType === 'CAB') existing = await tx.cabReview.findUnique({ where: { id } });
    else if (entityType === 'DRIVER') existing = await tx.driverReview.findUnique({ where: { id } });
    else existing = await tx.vendorListingReview.findUnique({ where: { id } });

    if (!existing) throw new ReviewHttpError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    const recordOrg = existing.organizationId || tenantId;
    if (recordOrg !== tenantId) {
      throw new ReviewHttpError(403, 'CROSS_TENANT_DENIED', 'Cannot moderate reviews outside your organization.');
    }
    if (decision === 'PUBLISHED' && !existing.verifiedBooking) {
      throw new ReviewHttpError(
        409,
        'UNVERIFIED_HISTORICAL_REVIEW',
        'Unverified historical reviews cannot be published without independent booking reconciliation.'
      );
    }

    const nextHistory = appendHistory(existing.moderationHistory, {
      status: decision,
      actorId: String(actor.id),
      actorRole: String(actor.role || 'operations'),
      at: now.toISOString(),
      ...(cleanReason ? { note: cleanReason } : {}),
    });

    let updated: any;
    const commonData = {
      moderationStatus: decision,
      moderatedById: String(actor.id),
      moderatedAt: now,
      rejectionReason: decision === 'REJECTED' ? cleanReason : null,
      moderationHistory: nextHistory,
    };

    if (entityType === 'HOTEL') {
      updated = await tx.hotelReview.update({ where: { id }, data: commonData });
    } else if (entityType === 'PACKAGE') {
      updated = await tx.packageReview.update({
        where: { id },
        data: { ...commonData, isVerified: decision === 'PUBLISHED' && Boolean(existing.verifiedBooking) },
      });
    } else if (entityType === 'CAB') {
      updated = await tx.cabReview.update({ where: { id }, data: commonData });
    } else if (entityType === 'DRIVER') {
      updated = await tx.driverReview.update({ where: { id }, data: commonData });
    } else {
      updated = await tx.vendorListingReview.update({ where: { id }, data: commonData });
    }

    const itemId = String(updated[idField]);
    const aggregate = await recalculateEntityReviewAggregate(tx, entityType, itemId);
    const historyLen = parseHistory(nextHistory).length;
    return { updated, itemId, aggregate, recordOrg, historyLen };
  });

  invalidateReviewCaches();

  if (result.updated.userId) {
    const dedupeKey = `review-mod:${entityType}:${id}:${decision}:${result.historyLen}`;
    try {
      await prisma.notification.create({
        data: {
          userId: String(result.updated.userId),
          organizationId: result.recordOrg,
          title: decision === 'PUBLISHED' ? 'Your verified review is live' : 'Update on your submitted review',
          message:
            decision === 'PUBLISHED'
              ? 'Thank you for sharing your experience. Your review has passed moderation and is now published.'
              : `Your review could not be published: ${cleanReason || 'Did not meet review guidelines.'}`,
          type: 'booking',
          priority: 'low',
          link: '/profile?tab=trips',
          dedupeKey,
        },
      });
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        console.warn('[Reviews] Moderation notification skipped:', err?.code || 'unknown');
      }
    }
  }

  try {
    realtimeBus.publish(
      'review:moderated',
      {
        entityType,
        itemId: result.itemId,
        reviewId: id,
        moderationStatus: decision,
        averageRating: result.aggregate.averageRating,
        reviewCount: result.aggregate.reviewCount,
      },
      { tenantId: result.recordOrg, includeAdminRoom: true }
    );
  } catch {
    // Non-blocking
  }

  return {
    review: {
      ...toPublicReviewDto(entityType, result.updated),
      rejectionReason: result.updated.rejectionReason || null,
      moderatedAt: result.updated.moderatedAt || null,
      moderationHistory: sanitizeHistory(result.updated.moderationHistory),
    },
    aggregate: result.aggregate,
  };
}
