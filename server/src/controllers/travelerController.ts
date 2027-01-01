import crypto from 'crypto';
import { Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { createSupportTicket, syncLegacySupportMessagesForUser } from '../services/supportService';
import { marketplaceReference, paymentReviewIds } from '../services/marketplace/checkout';

export const REWARD_CATALOG = [
  {
    id: 'shikara',
    name: 'Complimentary Sunset Shikara',
    description: '1-hour private sunset shikara ride on Dal or Nigeen Lake during your stay.',
    minTrips: 1,
    minSpendInr: 0,
    requirementLabel: '1 confirmed or completed trip',
    validityDays: 180,
  },
  {
    id: 'chauffeur',
    name: 'Complimentary Airport Transfer Upgrade',
    description: 'Priority SUV airport pickup upgrade on your next Srinagar arrival.',
    minTrips: 0,
    minSpendInr: 100_000,
    requirementLabel: '₹1,00,000 lifetime verified spend',
    validityDays: 180,
  },
  {
    id: 'upgrade',
    name: 'Suite Category Upgrade Request',
    description: 'Complimentary room upgrade subject to availability at partner stays.',
    minTrips: 0,
    minSpendInr: 200_000,
    requirementLabel: '₹2,00,000 lifetime verified spend',
    validityDays: 365,
  },
] as const;

const TRACKING_STALE_MS = 5 * 60 * 1000;

export function parseUserVault(raw?: string | null): Record<string, any> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return { docs: parsed };
    if (parsed && typeof parsed === 'object') return parsed;
    return {};
  } catch {
    return {};
  }
}

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeVerifiedTotals(bookings: any[]) {
  const counted = bookings.filter((b) => !['cancelled', 'refunded'].includes(String(b.status || '').toLowerCase()));
  const totalSpendInr = counted.reduce((sum, b) => {
    const d = safeParseJson<Record<string, any>>(b.details, {});
    const isMarketplace = Boolean(d?.quoteId);
    const paid = isMarketplace
      ? Math.max(0, Number(d?.amountReceived || 0) - Number(d?.amountRefunded || 0))
      : ['confirmed', 'completed'].includes(String(b.status || '').toLowerCase())
        ? Number(b.totalAmount || 0)
        : 0;
    return sum + (Number.isFinite(paid) ? paid : 0);
  }, 0);
  const completedTrips = bookings.filter((b) => String(b.status || '').toLowerCase() === 'completed').length;
  const activeOrCompletedTrips = bookings.filter((b) =>
    ['confirmed', 'completed'].includes(String(b.status || '').toLowerCase())
  ).length;
  const loyaltyPoints = activeOrCompletedTrips * 150 + Math.floor(totalSpendInr / 1000);
  const tier =
    totalSpendInr >= 500_000
      ? 'Platinum'
      : totalSpendInr >= 200_000
        ? 'Gold'
        : totalSpendInr >= 100_000
          ? 'Silver'
          : 'Explorer';

  return {
    countedTrips: counted.length,
    completedTrips,
    activeOrCompletedTrips,
    totalSpendInr,
    loyaltyPoints,
    tier,
  };
}

function setPrivateNoStore(res: Response) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
}

// ---------------------------------------------------------------------------
// 1. Notifications (strictly scoped to authenticated user)
// ---------------------------------------------------------------------------
export const getTravelerNotifications = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit || '25'), 10) || 25));
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.notification.count({ where: { userId, read: false } }),
    ]);

    return res.json({ notifications, unreadCount });
  } catch (error: any) {
    console.error('[Traveler:Notifications] Fetch error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
};

export const markTravelerNotificationRead = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const id = String(req.params.id || '');
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Notification not found' });
    if (existing.userId !== userId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { read: true },
    });
    return res.json({ notification: updated });
  } catch (error: any) {
    console.error('[Traveler:Notifications] Mark read error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to update notification' });
  }
};

export const markAllTravelerNotificationsRead = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    await prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });
    return res.json({ success: true });
  } catch (error: any) {
    console.error('[Traveler:Notifications] Mark all read error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to update notifications' });
  }
};

// ---------------------------------------------------------------------------
// 2. Server-Authoritative Loyalty & Rewards (zero client voucher forgery)
// ---------------------------------------------------------------------------
export const getTravelerRewards = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const [user, bookings, wallet] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, uploadedDocuments: true },
      }),
      prisma.booking.findMany({ where: { userId } }),
      prisma.wallet.findUnique({
        where: { userId },
        include: { history: { orderBy: { createdAt: 'desc' }, take: 50 } },
      }),
    ]);

    if (!user) return res.status(404).json({ error: 'User not found' });

    const vault = parseUserVault(user.uploadedDocuments);
    const rawClaims: Record<string, any> =
      vault.claimedVouchers && typeof vault.claimedVouchers === 'object' ? vault.claimedVouchers : {};
    const stats = computeVerifiedTotals(bookings);

    const rewards = REWARD_CATALOG.map((item) => {
      const claim = rawClaims[item.id];
      const isObjClaim = claim && typeof claim === 'object' && claim.code;
      const code = isObjClaim ? String(claim.code) : typeof claim === 'string' && claim ? claim : null;
      const claimedAt = isObjClaim ? claim.claimedAt || null : null;
      const expiresAt = isObjClaim ? claim.expiresAt || null : null;
      const status = isObjClaim ? String(claim.status || 'ISSUED') : code ? 'ISSUED' : null;
      const eligible =
        stats.activeOrCompletedTrips >= item.minTrips && stats.totalSpendInr >= item.minSpendInr;

      return {
        id: item.id,
        name: item.name,
        description: item.description,
        requirementLabel: item.requirementLabel,
        eligible,
        claimed: Boolean(code),
        code,
        claimedAt,
        expiresAt,
        status,
        serverIssued: Boolean(isObjClaim && claim.serverIssued),
      };
    });

    const history = Object.entries(rawClaims)
      .filter(([, v]) => v)
      .map(([rewardId, v]) => {
        const meta = REWARD_CATALOG.find((r) => r.id === rewardId);
        const isObj = v && typeof v === 'object';
        return {
          rewardId,
          name: meta?.name || rewardId,
          code: isObj ? String(v.code || '') : String(v),
          claimedAt: isObj ? v.claimedAt || null : null,
          expiresAt: isObj ? v.expiresAt || null : null,
          status: isObj ? String(v.status || 'ISSUED') : 'ISSUED',
          serverIssued: Boolean(isObj && v.serverIssued),
        };
      });

    return res.json({
      stats,
      wallet: {
        balance: Number(wallet?.balance || 0),
        currency: wallet?.currency || 'INR',
        history: wallet?.history || [],
      },
      rewards,
      redemptionHistory: history,
    });
  } catch (error: any) {
    console.error('[Traveler:Rewards] Fetch error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load rewards' });
  }
};

export const claimTravelerReward = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const rewardId = String(req.params.rewardId || '').trim().toLowerCase();
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const reward = REWARD_CATALOG.find((r) => r.id === rewardId);
    if (!reward) {
      return res.status(404).json({ error: 'Reward not found' });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const [user, bookings] = await Promise.all([
        tx.user.findUnique({ where: { id: userId }, select: { id: true, uploadedDocuments: true } }),
        tx.booking.findMany({ where: { userId } }),
      ]);
      if (!user) return { status: 404, body: { error: 'User not found' } };

      const stats = computeVerifiedTotals(bookings);
      const eligible =
        stats.activeOrCompletedTrips >= reward.minTrips && stats.totalSpendInr >= reward.minSpendInr;
      if (!eligible) {
        return {
          status: 403,
          body: { error: `Not yet eligible: requires ${reward.requirementLabel}.` },
        };
      }

      const vault = parseUserVault(user.uploadedDocuments);
      const existingClaims =
        vault.claimedVouchers && typeof vault.claimedVouchers === 'object'
          ? { ...vault.claimedVouchers }
          : {};
      if (existingClaims[reward.id]) {
        return {
          status: 409,
          body: { error: 'Reward already claimed for this account.', existing: existingClaims[reward.id] },
        };
      }

      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + reward.validityDays * 86_400_000);
      const code = `KC-${reward.id.slice(0, 4).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const claimRecord = {
        rewardId: reward.id,
        code,
        claimedAt: issuedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        status: 'ISSUED',
        serverIssued: true,
      };
      existingClaims[reward.id] = claimRecord;
      vault.claimedVouchers = existingClaims;

      // Conditional update prevents race-condition duplicate claims when raw string hasn't changed
      const updated = await tx.user.updateMany({
        where: { id: userId, uploadedDocuments: user.uploadedDocuments ?? null },
        data: { uploadedDocuments: JSON.stringify(vault) },
      });
      if (updated.count === 0) {
        return { status: 409, body: { error: 'Concurrent reward claim detected. Please refresh and retry.' } };
      }

      await tx.auditLog
        .create({
          data: {
            userId,
            action: 'REWARD_CLAIMED',
            details: JSON.stringify({ rewardId: reward.id, rewardName: reward.name, code, expiresAt: claimRecord.expiresAt }),
          },
        })
        .catch(() => null);

      await tx.notification
        .create({
          data: {
            userId,
            title: `Privilege Issued: ${reward.name}`,
            message: `Your server-verified voucher code ${code} is valid until ${expiresAt.toISOString().slice(0, 10)}.`,
            type: 'success',
            priority: 'low',
            link: '/profile?tab=rewards',
          },
        })
        .catch(() => null);

      return { status: 201, body: { claim: claimRecord } };
    });

    return res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('[Traveler:Rewards] Claim error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to claim reward' });
  }
};

// ---------------------------------------------------------------------------
// 3. Trip Details & Real Chauffeur Tracking (ZERO simulated data)
// ---------------------------------------------------------------------------
export const getTravelerTripDetails = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const bookingId = String(req.params.bookingId || '');
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.userId !== userId) return res.status(403).json({ error: 'Forbidden' });

    const details = safeParseJson<Record<string, any>>(booking.details, {});
    const ref = marketplaceReference(details);
    const inquiryId = ref?.inquiryId || (typeof details.inquiryId === 'string' ? details.inquiryId : null);

    const [hotelReservations, cabReservations, inquiry, ledgerEntries, userDoc] = await Promise.all([
      prisma.hotelReservation.findMany({
        where: inquiryId ? { inquiryId } : { createdById: userId, bookingReference: booking.id },
        include: { hotel: { select: { id: true, name: true, location: true, address: true, receptionPhone: true, image: true } } },
        orderBy: { checkIn: 'asc' },
      }).catch(() => []),
      prisma.cabReservation.findMany({
        where: { OR: [{ bookingId: booking.id }, ...(inquiryId ? [{ inquiryId }] : [])] },
        include: {
          cab: { select: { id: true, name: true, type: true, plateNumber: true, image: true, snowChains: true, fourWheelDrive: true } },
          driverProfile: {
            select: {
              id: true,
              status: true,
              rating: true,
              vehicleRegNo: true,
              currentLat: true,
              currentLng: true,
              currentSector: true,
              lastPingAt: true,
              user: { select: { name: true, phone: true } },
            },
          },
        },
        orderBy: { startDate: 'asc' },
      }).catch(() => []),
      inquiryId
        ? prisma.inquiry.findUnique({
            where: { id: inquiryId },
            include: {
              quotes: {
                where: { status: 'ACCEPTED' },
                include: {
                  organization: { select: { id: true, name: true, slug: true, city: true, isMarketplaceVerified: true } },
                },
                take: 1,
              },
            },
          }).catch(() => null)
        : Promise.resolve(null),
      prisma.transactionLedger.findMany({
        where: { bookingId: booking.id },
        orderBy: { createdAt: 'desc' },
      }).catch(() => []),
      prisma.user.findUnique({
        where: { id: userId },
        select: { uploadedDocuments: true },
      }),
    ]);

    const ownHotelReservations = hotelReservations.filter(
      (r: any) => r.createdById === userId || (inquiry && inquiry.userId === userId)
    );
    const ownCabReservations = cabReservations.filter(
      (r: any) => r.userId === userId || r.bookingId === booking.id || (inquiry && inquiry.userId === userId)
    );

    const parsedDays = (() => {
      if (Array.isArray(details.itineraryDays) && details.itineraryDays.length > 0) return details.itineraryDays;
      if (inquiry?.quoteData) {
        const parsed = safeParseJson<any>(inquiry.quoteData, null);
        if (Array.isArray(parsed?.days)) return parsed.days;
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    })();

    const reviewIds = inquiryId ? await paymentReviewIds(prisma, [inquiryId]) : new Set<string>();
    const vault = parseUserVault(userDoc?.uploadedDocuments);
    const companions = Array.isArray(vault.tripCompanions?.[booking.id]) ? vault.tripCompanions[booking.id] : [];

    return res.json({
      booking: {
        ...booking,
        details,
        paymentUnderReview: inquiryId ? reviewIds.has(inquiryId) : false,
      },
      itineraryDays: parsedDays,
      acceptedQuote: inquiry?.quotes?.[0]
        ? {
            id: inquiry.quotes[0].id,
            title: inquiry.quotes[0].title,
            summary: inquiry.quotes[0].summary,
            priceInr: Number(inquiry.quotes[0].priceInr),
            inclusionsJson: inquiry.quotes[0].inclusionsJson,
            cancellationPolicy: inquiry.quotes[0].cancellationPolicy,
            organization: inquiry.quotes[0].organization,
          }
        : null,
      hotelReservations: ownHotelReservations.map((r: any) => ({
        id: r.id,
        bookingReference: r.bookingReference || null,
        hotelName: r.hotel?.name || null,
        location: r.hotel?.location || r.destination || null,
        address: r.hotel?.address || null,
        hotelImage: r.hotel?.image || null,
        receptionPhone: r.receptionPhone || r.hotel?.receptionPhone || null,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        roomType: r.confirmedRoomType || r.roomType,
        roomsCount: r.confirmedRoomsCount || r.roomsCount,
        mealPlan: r.confirmedMealPlan || r.mealPlan,
        status: r.status,
        confirmationStage: r.confirmationStage,
        lifecycleStatus: r.lifecycleStatus,
        hotelConfirmationNumber: r.hotelConfirmationNumber || null,
        assignedRoomNumber: r.assignedRoomNumber || null,
        cancellationNotes: r.rejectionReason || null,
      })),
      cabReservations: ownCabReservations.map((c: any) => {
        const isConfirmed = ['ALLOCATED', 'DISPATCHED', 'AT_PICKUP', 'ON_TRIP', 'COMPLETED'].includes(
          String(c.status || '').toUpperCase()
        );
        const lastPingMs = c.driverProfile?.lastPingAt ? new Date(c.driverProfile.lastPingAt).getTime() : 0;
        const hasCoords =
          typeof c.driverProfile?.currentLat === 'number' && typeof c.driverProfile?.currentLng === 'number';
        const isStale = !lastPingMs || Date.now() - lastPingMs > TRACKING_STALE_MS;
        return {
          id: c.id,
          status: c.status,
          tripType: c.tripType,
          pickupLocation: c.pickupLocation,
          dropLocation: c.dropLocation,
          pickupLat: c.pickupLat,
          pickupLng: c.pickupLng,
          dropLat: c.dropLat,
          dropLng: c.dropLng,
          startDate: c.startDate,
          endDate: c.endDate,
          vehicleName: c.cab?.name || c.requestedCabType || null,
          vehicleRegNo: isConfirmed ? c.vehicleRegNo || c.driverProfile?.vehicleRegNo || c.cab?.plateNumber || null : null,
          snowChains: c.cab?.snowChains ?? null,
          fourWheelDrive: c.cab?.fourWheelDrive ?? null,
          driverName: isConfirmed ? c.driverName || c.driverProfile?.user?.name || null : null,
          driverPhone: isConfirmed ? c.driverPhone || c.driverProfile?.user?.phone || null : null,
          driverStatus: c.driverProfile?.status || null,
          securityPin: isConfirmed && ['DISPATCHED', 'AT_PICKUP', 'ON_TRIP'].includes(String(c.status || '').toUpperCase())
            ? c.securityPin || null
            : null,
          tracking: {
            available: Boolean(isConfirmed && hasCoords),
            isStale,
            lat: isConfirmed && hasCoords ? c.driverProfile.currentLat : null,
            lng: isConfirmed && hasCoords ? c.driverProfile.currentLng : null,
            sector: isConfirmed ? c.driverProfile?.currentSector || null : null,
            lastPingAt: c.driverProfile?.lastPingAt || null,
          },
        };
      }),
      payments: ledgerEntries.map((entry: any) => ({
        id: entry.id,
        amount: Number(entry.amount),
        type: entry.type,
        paymentId: entry.paymentId,
        orderId: entry.orderId,
        description: entry.description,
        createdAt: entry.createdAt,
      })),
      companions,
    });
  } catch (error: any) {
    console.error('[Traveler:TripDetails] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load trip details' });
  }
};

export const getTravelerTripTracking = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const bookingId = String(req.params.bookingId || '');
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.userId !== userId) return res.status(403).json({ error: 'Forbidden' });

    const details = safeParseJson<Record<string, any>>(booking.details, {});
    const inquiryId = marketplaceReference(details)?.inquiryId || (typeof details.inquiryId === 'string' ? details.inquiryId : null);

    const cabReservation = await prisma.cabReservation
      .findFirst({
        where: {
          OR: [{ bookingId: booking.id }, ...(inquiryId ? [{ inquiryId }] : [])],
          status: { notIn: ['CANCELLED', 'EXPIRED'] },
        },
        include: {
          cab: { select: { name: true, type: true, plateNumber: true } },
          driverProfile: {
            select: {
              id: true,
              status: true,
              vehicleRegNo: true,
              currentLat: true,
              currentLng: true,
              currentSector: true,
              lastPingAt: true,
              user: { select: { name: true, phone: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      })
      .catch(() => null);

    if (!cabReservation) {
      const alloc = details.cabAllocation || {};
      const hasStaticDriver = Boolean(alloc.driverName || details.driverName);
      return res.json({
        available: false,
        reason: hasStaticDriver ? 'LOCATION_UNAVAILABLE' : 'NO_CAB_LINKED',
        status: booking.status,
        driver: hasStaticDriver
          ? {
              name: alloc.driverName || details.driverName,
              phone: alloc.driverPhone || details.driverPhone || null,
              vehicleName: alloc.cabName || details.vehicleName || details.vehicleType || null,
              vehicleRegNo: alloc.registrationNo || details.registrationNo || details.vehicleRegNo || null,
            }
          : null,
        route: {
          pickupLocation: details.pickupLocation || details.service?.pickup || null,
          dropLocation: details.dropLocation || details.service?.drop || null,
          pickupLat: null,
          pickupLng: null,
          dropLat: null,
          dropLng: null,
        },
        location: null,
        isStale: true,
        lastUpdatedAt: null,
      });
    }

    const isAuthorizedReveal = ['ALLOCATED', 'DISPATCHED', 'AT_PICKUP', 'ON_TRIP', 'COMPLETED'].includes(
      String(cabReservation.status || '').toUpperCase()
    );
    const dp = cabReservation.driverProfile;
    const hasDriver = Boolean(cabReservation.driverName || dp?.user?.name);
    const hasCoords = typeof dp?.currentLat === 'number' && typeof dp?.currentLng === 'number';
    const lastUpdatedAt = dp?.lastPingAt ? new Date(dp.lastPingAt).toISOString() : null;
    const isStale = !lastUpdatedAt || Date.now() - Date.parse(lastUpdatedAt) > TRACKING_STALE_MS;

    return res.json({
      available: Boolean(isAuthorizedReveal && hasCoords),
      reason: !hasDriver
        ? 'DRIVER_UNASSIGNED'
        : !isAuthorizedReveal
          ? 'AWAITING_DISPATCH'
          : !hasCoords
            ? 'LOCATION_UNAVAILABLE'
            : isStale
              ? 'LOCATION_STALE'
              : 'LIVE',
      reservationId: cabReservation.id,
      status: cabReservation.status,
      driver: isAuthorizedReveal && hasDriver
        ? {
            name: cabReservation.driverName || dp?.user?.name || null,
            phone: cabReservation.driverPhone || dp?.user?.phone || null,
            vehicleName: cabReservation.cab?.name || cabReservation.requestedCabType || null,
            vehicleRegNo: cabReservation.vehicleRegNo || dp?.vehicleRegNo || cabReservation.cab?.plateNumber || null,
          }
        : null,
      route: {
        pickupLocation: cabReservation.pickupLocation || null,
        dropLocation: cabReservation.dropLocation || null,
        pickupLat: cabReservation.pickupLat ?? null,
        pickupLng: cabReservation.pickupLng ?? null,
        dropLat: cabReservation.dropLat ?? null,
        dropLng: cabReservation.dropLng ?? null,
      },
      location:
        isAuthorizedReveal && hasCoords
          ? {
              lat: dp!.currentLat,
              lng: dp!.currentLng,
              sector: dp!.currentSector || null,
            }
          : null,
      isStale,
      lastUpdatedAt,
    });
  } catch (error: any) {
    console.error('[Traveler:Tracking] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load chauffeur tracking' });
  }
};

const companionSchema = z.object({
  name: z.string().trim().min(2).max(80),
  relation: z.string().trim().max(40).optional(),
  ageGroup: z.enum(['ADULT', 'CHILD', 'INFANT', 'SENIOR']).default('ADULT'),
  phone: z.string().trim().max(24).optional(),
});

export const saveTravelerCompanions = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const bookingId = String(req.params.bookingId || '');
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.userId !== userId) return res.status(403).json({ error: 'Forbidden' });

    const parsed = z.object({ companions: z.array(companionSchema).max(20) }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid companion details', details: parsed.error.flatten() });
    }

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { uploadedDocuments: true } });
    const vault = parseUserVault(user?.uploadedDocuments);
    const tripCompanions = vault.tripCompanions && typeof vault.tripCompanions === 'object' ? { ...vault.tripCompanions } : {};
    tripCompanions[bookingId] = parsed.data.companions.map((c) => ({
      ...c,
      id: crypto.randomUUID(),
    }));
    vault.tripCompanions = tripCompanions;

    await prisma.user.update({
      where: { id: userId },
      data: { uploadedDocuments: JSON.stringify(vault) },
    });

    return res.json({ companions: tripCompanions[bookingId] });
  } catch (error: any) {
    console.error('[Traveler:Companions] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to save companions' });
  }
};

// ---------------------------------------------------------------------------
// 4. Proposal / Inquiry Revision Feedback (replaces broken PUT /api/inquiries/:id)
// ---------------------------------------------------------------------------
export const submitTravelerInquiryFeedback = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    const inquiryId = String(req.params.inquiryId || '');
    const feedback = String(req.body?.feedback || '').trim();
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    if (!feedback || feedback.length > 2000) {
      return res.status(400).json({ error: 'Please provide feedback between 1 and 2000 characters.' });
    }

    const inquiry = await prisma.inquiry.findUnique({ where: { id: inquiryId } });
    if (!inquiry) return res.status(404).json({ error: 'Proposal not found' });

    const ownsByUser = inquiry.userId && inquiry.userId === userId;
    const ownsByEmail =
      !inquiry.userId &&
      inquiry.email &&
      req.user?.email &&
      String(inquiry.email).toLowerCase() === String(req.user.email).toLowerCase();
    if (!ownsByUser && !ownsByEmail) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const updated = await prisma.inquiry.update({
      where: { id: inquiryId },
      data: {
        feedback,
        ...(ownsByEmail ? { userId } : {}),
      },
    });

    await prisma.leadActivity
      .create({
        data: {
          inquiryId: inquiry.id,
          organizationId: inquiry.organizationId || null,
          type: 'NOTE_ADDED',
          title: 'Traveler requested proposal revision',
          description: feedback.slice(0, 500),
          performedBy: req.user?.email || userId,
        },
      })
      .catch(() => null);

    await prisma.leadNote
      .create({
        data: {
          inquiryId: inquiry.id,
          organizationId: inquiry.organizationId || null,
          authorId: userId,
          authorName: req.user?.name || 'Traveler',
          content: `[Traveler Revision Request] ${feedback}`,
          isInternal: false,
        },
      })
      .catch(() => null);

    realtimeBus.publish(
      'new-system-event',
      {
        type: 'REVISION_REQUESTED',
        inquiryId: inquiry.id,
        message: `Traveler requested a revision for ${inquiry.destination}.`,
      },
      { io: req.io, tenantId: inquiry.organizationId || null }
    );

    return res.json({ success: true, inquiry: updated });
  } catch (error: any) {
    console.error('[Traveler:Feedback] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to submit revision request' });
  }
};

// ---------------------------------------------------------------------------
// 5. Server-Authoritative Financial Ledger
// ---------------------------------------------------------------------------
export const getTravelerPaymentsLedger = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const [bookings, wallet] = await Promise.all([
      prisma.booking.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
      prisma.wallet.findUnique({
        where: { userId },
        include: { history: { orderBy: { createdAt: 'desc' }, take: 50 } },
      }),
    ]);

    const bookingIds = bookings.map((b: any) => b.id);
    const ledgerRows =
      bookingIds.length > 0
        ? await prisma.transactionLedger
            .findMany({
              where: { bookingId: { in: bookingIds } },
              orderBy: { createdAt: 'desc' },
            })
            .catch(() => [])
        : [];

    const parsedBookings = bookings.map((b: any) => ({
      ...b,
      details: safeParseJson<Record<string, any>>(b.details, {}),
    }));

    const activeInquiryIds = parsedBookings
      .filter((b: any) => marketplaceReference(b.details) && ['pending', 'confirmed'].includes(b.status))
      .map((b: any) => marketplaceReference(b.details)!.inquiryId);
    const reviewIds = await paymentReviewIds(prisma, activeInquiryIds);

    let totalBookedInr = 0;
    let totalVerifiedPaidInr = 0;
    let totalRefundedInr = 0;
    let totalOutstandingInr = 0;
    let pendingReviewCount = 0;

    const items = parsedBookings.map((b: any) => {
      const ref = marketplaceReference(b.details);
      const paymentUnderReview = Boolean(ref && reviewIds.has(ref.inquiryId));
      if (paymentUnderReview) pendingReviewCount += 1;

      const isClosed = ['cancelled', 'refunded'].includes(String(b.status || '').toLowerCase());
      const amount = Number(b.totalAmount || 0);
      const matchingTx = ledgerRows.filter((tx: any) => tx.bookingId === b.id);
      const txCredits = matchingTx
        .filter((tx: any) => tx.type === 'CREDIT')
        .reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0);
      const txDebits = matchingTx
        .filter((tx: any) => tx.type === 'DEBIT')
        .reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0);

      const received = Math.max(Number(b.details?.amountReceived || 0), txCredits);
      const refunded = Math.max(Number(b.details?.amountRefunded || 0), txDebits);
      const balanceDue = isClosed ? 0 : Math.max(0, amount - Math.max(0, received - refunded));

      if (!isClosed) {
        totalBookedInr += amount;
        totalOutstandingInr += balanceDue;
      }
      totalVerifiedPaidInr += received;
      totalRefundedInr += refunded;

      return {
        bookingId: b.id,
        itemName: b.itemName,
        type: b.type,
        status: b.status,
        paymentUnderReview,
        inquiryId: ref?.inquiryId || null,
        totalAmountInr: amount,
        verifiedPaidInr: received,
        refundedInr: refunded,
        balanceDueInr: balanceDue,
        bookingDate: b.bookingDate,
        createdAt: b.createdAt,
        transactions: matchingTx.map((t: any) => ({
          id: t.id,
          amount: Number(t.amount),
          type: t.type,
          paymentId: t.paymentId,
          orderId: t.orderId,
          description: t.description,
          createdAt: t.createdAt,
        })),
      };
    });

    return res.json({
      summary: {
        totalBookedInr,
        totalVerifiedPaidInr,
        totalRefundedInr,
        totalOutstandingInr,
        pendingReviewCount,
        walletBalanceInr: Number(wallet?.balance || 0),
      },
      items,
      walletHistory: wallet?.history || [],
    });
  } catch (error: any) {
    console.error('[Traveler:Ledger] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load financial ledger' });
  }
};

// ---------------------------------------------------------------------------
// 6. Persistent Customer Support Inbox (scoped strictly to req.user.id)
// ---------------------------------------------------------------------------
export const getTravelerSupportThread = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    // Idempotently bridge legacy vault.supportMessages into relational tickets without deleting history
    await syncLegacySupportMessagesForUser(userId).catch(() => null);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { uploadedDocuments: true },
    });
    const vault = parseUserVault(user?.uploadedDocuments);
    const legacyMessages = Array.isArray(vault.supportMessages) ? vault.supportMessages : [];

    // Return latest relational public messages mapped compatibly for legacy consumers
    const tickets = await prisma.supportTicket
      .findMany({
        where: { createdById: userId },
        include: {
          messages: {
            where: { isInternal: false },
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: 50,
      })
      .catch(() => null);

    if (!tickets) {
      return res.json({ messages: legacyMessages });
    }

    const relationalMessages = tickets.flatMap((t) =>
      t.messages.map((m) => ({
        id: t.ticketRef,
        ticketId: t.id,
        sender: ['admin', 'director', 'operations', 'finance'].includes(String(m.authorRole || '').toLowerCase())
          ? 'desk'
          : 'traveler',
        category: t.category,
        bookingRef: t.bookingId || null,
        message: m.body,
        status: t.status,
        createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
      }))
    );

    return res.json({ messages: relationalMessages.length > 0 ? relationalMessages : legacyMessages });
  } catch (error: any) {
    console.error('[Traveler:Support] Fetch error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load support messages' });
  }
};

const supportMessageSchema = z.object({
  message: z.string().trim().min(2).max(2000),
  bookingRef: z.string().trim().max(80).optional(),
  category: z.enum(['GENERAL', 'BOOKING', 'PAYMENT', 'DRIVER', 'SAFETY']).default('GENERAL'),
});

export const createTravelerSupportMessage = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid support message.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, uploadedDocuments: true, organizationId: true },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const vault = parseUserVault(user.uploadedDocuments);
    const existing = Array.isArray(vault.supportMessages) ? vault.supportMessages : [];
    const ticket = {
      id: `SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      sender: 'traveler',
      category: parsed.data.category,
      bookingRef: parsed.data.bookingRef || null,
      message: parsed.data.message,
      status: 'RECEIVED_BY_DESK',
      createdAt: new Date().toISOString(),
    };
    vault.supportMessages = [...existing.slice(-49), ticket];

    await prisma.user.update({
      where: { id: userId },
      data: { uploadedDocuments: JSON.stringify(vault) },
    });

    await prisma.notification
      .create({
        data: {
          userId: null,
          organizationId: user.organizationId || null,
          title: `Support Ticket ${ticket.id}: ${parsed.data.category}`,
          message: `${user.name} (${user.email}): ${parsed.data.message.slice(0, 300)}`,
          type: 'info',
          priority: parsed.data.category === 'SAFETY' ? 'high' : 'medium',
          link: '/admin',
        },
      })
      .catch(() => null);

    await prisma.auditLog
      .create({
        data: {
          userId,
          action: 'SUPPORT_MESSAGE_SENT',
          details: JSON.stringify({ ticketId: ticket.id, category: ticket.category, bookingRef: ticket.bookingRef }),
        },
      })
      .catch(() => null);

    realtimeBus.publish(
      'new-system-event',
      {
        type: 'SUPPORT',
        message: `Concierge Ticket ${ticket.id} from ${user.name}: ${parsed.data.message.slice(0, 120)}`,
        booking: { customerName: user.name, email: user.email, entityType: 'support', ticketId: ticket.id },
      },
      { io: req.io, tenantId: user.organizationId || null }
    );

    // Also create relational SupportTicket (gracefully preserves legacy vault write if migration is pending)
    let createdTicketRef = ticket.id;
    let createdTicketId: string | undefined;
    try {
      const mappedCat =
        parsed.data.category === 'SAFETY'
          ? 'DISPUTE'
          : parsed.data.category === 'PAYMENT'
            ? 'PAYMENT'
            : parsed.data.category === 'BOOKING' || parsed.data.category === 'DRIVER'
              ? 'BOOKING'
              : 'GENERAL';
      const createdRel = await createSupportTicket(req.user, user.organizationId || '', {
        category: mappedCat,
        priority: parsed.data.category === 'SAFETY' ? 'URGENT' : undefined,
        subject: parsed.data.bookingRef
          ? `${mappedCat} enquiry (${parsed.data.bookingRef})`
          : `${mappedCat} support request`,
        body: parsed.data.message,
        ...(parsed.data.bookingRef ? { bookingId: parsed.data.bookingRef } : {}),
      });
      createdTicketRef = createdRel.ticket.ticketRef;
      createdTicketId = createdRel.ticket.id;
      await prisma.supportTicket.update({
        where: { id: createdTicketId },
        data: { legacyRef: `legacy:${userId}:${ticket.id}` },
      });
    } catch {
      // Keep legacy vault message intact as fallback
    }

    return res.status(201).json({ message: { ...ticket, id: createdTicketRef, ticketId: createdTicketId } });
  } catch (error: any) {
    console.error('[Traveler:Support] Create error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to send support message' });
  }
};

// ---------------------------------------------------------------------------
// 7. Active Sessions / Devices & Account Activity
// ---------------------------------------------------------------------------
function maskIp(ip?: string | null): string | null {
  if (!ip) return null;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : ip;
  }
  return ip.slice(0, 10) + '…';
}

export const getTravelerSessions = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const [sessions, user] = await Promise.all([
      prisma.session
        .findMany({
          where: { userId },
          orderBy: { updatedAt: 'desc' },
          take: 20,
          select: { id: true, ipAddress: true, userAgent: true, createdAt: true, updatedAt: true, expiresAt: true },
        })
        .catch(() => []),
      prisma.user.findUnique({
        where: { id: userId },
        select: { sessionVersion: true, updatedAt: true },
      }),
    ]);

    return res.json({
      currentSessionVersion: Number(user?.sessionVersion || 0),
      activeBrowserAgent: String(req.headers['user-agent'] || '').slice(0, 160),
      sessions: sessions.map((s: any) => ({
        id: s.id,
        device: s.userAgent ? String(s.userAgent).slice(0, 120) : 'Web session',
        ipMasked: maskIp(s.ipAddress),
        createdAt: s.createdAt,
        lastSeenAt: s.updatedAt,
        expiresAt: s.expiresAt,
        active: new Date(s.expiresAt).getTime() > Date.now(),
      })),
    });
  } catch (error: any) {
    console.error('[Traveler:Sessions] Fetch error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load active sessions' });
  }
};

export const revokeAllTravelerSessions = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    await prisma.$transaction(async (tx: any) => {
      await tx.user.update({
        where: { id: userId },
        data: { sessionVersion: { increment: 1 } },
      });
      await tx.session.deleteMany({ where: { userId } }).catch(() => null);
      await tx.auditLog
        .create({
          data: {
            userId,
            action: 'SESSIONS_REVOKED',
            details: JSON.stringify({ scope: 'ALL_DEVICES' }),
          },
        })
        .catch(() => null);
    });

    return res.json({
      success: true,
      message: 'All sessions have been signed out. Please sign in again on this device.',
    });
  } catch (error: any) {
    console.error('[Traveler:Sessions] Revoke error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to revoke sessions' });
  }
};

export const getTravelerActivity = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const logs = await prisma.auditLog
      .findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: { id: true, action: true, details: true, createdAt: true },
      })
      .catch(() => []);

    return res.json({
      activity: logs.map((l: any) => ({
        id: l.id,
        action: l.action,
        details: safeParseJson(l.details, {}),
        createdAt: l.createdAt,
      })),
    });
  } catch (error: any) {
    console.error('[Traveler:Activity] Fetch error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load activity history' });
  }
};

// ---------------------------------------------------------------------------
// 8. Personalized Marketplace Recommendations (preserving operator attribution)
// ---------------------------------------------------------------------------
export const getTravelerRecommendations = async (req: any, res: Response) => {
  try {
    setPrivateNoStore(res);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const [user, bookings, wishlist, packages, hotels, listings] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { uploadedDocuments: true } }),
      prisma.booking.findMany({ where: { userId }, select: { itemName: true, type: true, details: true } }),
      prisma.wishlistItem.findMany({ where: { userId }, select: { itemId: true, itemType: true } }).catch(() => []),
      prisma.package.findMany({
        where: { isActive: true, moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
        include: { organization: { select: { id: true, name: true, slug: true, isMarketplaceVerified: true } } },
        take: 16,
      }).catch(() => []),
      prisma.hotel.findMany({
        where: { isActive: true, moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
        include: { organization: { select: { id: true, name: true, slug: true, isMarketplaceVerified: true } } },
        take: 16,
      }).catch(() => []),
      prisma.vendorListing.findMany({
        where: { isActive: true, verificationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
        include: { organization: { select: { id: true, name: true, slug: true, isMarketplaceVerified: true } } },
        take: 16,
      }).catch(() => []),
    ]);

    const vault = parseUserVault(user?.uploadedDocuments);
    const prefDest = Array.isArray(vault.conciergePreferences?.destinations)
      ? vault.conciergePreferences.destinations.map((d: string) => String(d).toLowerCase())
      : [];
    const bookedNames = new Set(bookings.map((b: any) => String(b.itemName || '').toLowerCase()));
    const savedIds = new Set(wishlist.map((w: any) => `${w.itemType}:${w.itemId}`));

    const bookedDests: string[] = [];
    for (const b of bookings) {
      const d = safeParseJson<Record<string, any>>(b.details, {});
      if (d?.destination) bookedDests.push(String(d.destination).toLowerCase());
      for (const hub of ['srinagar', 'gulmarg', 'pahalgam', 'sonamarg', 'yusmarg', 'doodhpathri']) {
        if (String(b.itemName || '').toLowerCase().includes(hub)) bookedDests.push(hub);
      }
    }
    const targetDests = Array.from(new Set([...bookedDests, ...prefDest]));

    const scoreItem = (title: string, dest: string, itemType: string, id: string, verifiedOrg: boolean) => {
      let score = verifiedOrg ? 2 : 0;
      const hay = `${title} ${dest}`.toLowerCase();
      if (targetDests.some((td) => td && hay.includes(td))) score += 5;
      if (savedIds.has(`${itemType}:${id}`)) score += 2;
      return score;
    };

    const items = [
      ...packages
        .filter((p: any) => !bookedNames.has(String(p.name || '').toLowerCase()))
        .map((p: any) => ({
          id: p.id,
          itemType: 'PACKAGE',
          title: p.name,
          category: p.category || 'Package',
          destination: p.destination || 'Kashmir',
          priceInr: Number(p.price || 0),
          priceUnitLabel: 'per trip',
          image: p.image || '',
          rating: Number(p.reviewCount || 0) > 0 && Number(p.rating || 0) > 0 ? Number(p.rating) : null,
          reviewCount: Number(p.reviewCount || 0),
          operatorName: p.organization?.name || null,
          operatorSlug: p.organization?.slug || null,
          organizationId: p.organization?.id || null,
          verifiedOperator: Boolean(p.organization?.isMarketplaceVerified),
          detailHref: `/packages/${encodeURIComponent(p.id)}`,
          reason: targetDests.some((td) => `${p.name} ${p.destination}`.toLowerCase().includes(td))
            ? 'Matches your trip destinations'
            : 'Verified operator package',
          score: scoreItem(p.name, p.destination, 'PACKAGE', p.id, Boolean(p.organization?.isMarketplaceVerified)),
        })),
      ...hotels
        .filter((h: any) => !bookedNames.has(String(h.name || '').toLowerCase()))
        .map((h: any) => ({
          id: h.id,
          itemType: 'HOTEL',
          title: h.name,
          category: /houseboat/i.test(h.name) ? 'Houseboat' : 'Stay',
          destination: h.location || 'Kashmir',
          priceInr: Number(h.pricePerNight || 0),
          priceUnitLabel: 'per night',
          image: h.image || '',
          rating: Number(h.reviewCount || 0) > 0 && Number(h.rating || 0) > 0 ? Number(h.rating) : null,
          reviewCount: Number(h.reviewCount || 0),
          operatorName: h.organization?.name || null,
          operatorSlug: h.organization?.slug || null,
          organizationId: h.organization?.id || null,
          verifiedOperator: Boolean(h.organization?.isMarketplaceVerified),
          detailHref: `/hotels?highlight=${encodeURIComponent(h.id)}`,
          reason: targetDests.some((td) => `${h.name} ${h.location}`.toLowerCase().includes(td))
            ? 'Near your planned route'
            : 'Verified Kashmir stay',
          score: scoreItem(h.name, h.location, 'HOTEL', h.id, Boolean(h.organization?.isMarketplaceVerified)),
        })),
      ...listings.map((l: any) => ({
        id: l.id,
        itemType: 'LISTING',
        title: l.title,
        category: l.category,
        destination: l.location || 'Kashmir',
        priceInr: Number(l.basePrice || 0),
        priceUnitLabel: ['HOTEL', 'HOMESTAY'].includes(l.category) ? 'per night' : 'per experience',
        image: safeParseJson<string[]>(l.images, [])[0] || '',
        rating: Number(l.reviewCount || 0) > 0 && Number(l.rating || 0) > 0 ? Number(l.rating) : null,
        reviewCount: Number(l.reviewCount || 0),
        operatorName: l.organization?.name || null,
        operatorSlug: l.organization?.slug || null,
        organizationId: l.organization?.id || null,
        verifiedOperator: Boolean(l.organization?.isMarketplaceVerified),
        detailHref: `/experiences?category=${encodeURIComponent(l.category)}&listing=${encodeURIComponent(l.id)}`,
        reason: targetDests.some((td) => `${l.title} ${l.location}`.toLowerCase().includes(td))
          ? 'Curated for your destination'
          : 'Local Kashmir experience',
        score: scoreItem(l.title, l.location, 'LISTING', l.id, Boolean(l.organization?.isMarketplaceVerified)),
      })),
    ]
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map(({ score: _score, ...rest }) => rest);

    return res.json({
      personalizedFor: targetDests,
      recommendations: items,
    });
  } catch (error: any) {
    console.error('[Traveler:Recommendations] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load recommendations' });
  }
};
