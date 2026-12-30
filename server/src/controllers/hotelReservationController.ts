import { Request, Response } from 'express';
import type { HotelReservation, HotelRoom, Prisma } from '@prisma/client';
import crypto from 'crypto';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/authMiddleware';
import { notificationService, receptionUrl } from '../services/notificationService';
import { storefrontUrl } from '../lib/storefrontUrl';
import { isMarketplaceStay, MarketplaceBookingConflict, syncMarketplaceStay, verifiedPaidStay, verifiedStayForEmail } from '../services/marketplace/checkout';
import { withStrictTenantScope, canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import { publishHospitalityEvent } from '../lib/hospitalityRealtime';
import { realtimeBus } from '../lib/realtimeBus';
import { canAccessScopedHotel, parsePermittedHotelIds, reservationHotel, reservationSummarySelect, resolveScopedHotelWhere } from '../lib/propertyScope';
import {
  InventoryConflictError,
  inventoryConflict,
  normalizeUtcDate,
  holdMinutes,
  normalizeRoomCategoryKey,
  releaseAssignedRoom,
  releaseHotelInventory,
  reserveHotelInventoryOrThrow,
} from '../lib/inventoryExchange';

// Helper to compute nights between check-in and check-out
const calculateNights = (checkInStr: string, checkOutStr: string): number => {
  const checkIn = normalizeUtcDate(checkInStr);
  const checkOut = normalizeUtcDate(checkOutStr);
  const diffTime = checkOut.getTime() - checkIn.getTime();
  return Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
};

// Helper to detect conflicts (overlapping bookings for the same guest at the same hotel)
const checkDuplicateConflict = async (hotelId: string, guestName: string, checkInStr: string, checkOutStr: string, excludeId?: string) => {
  const checkIn = normalizeUtcDate(checkInStr);
  const checkOut = normalizeUtcDate(checkOutStr);
  const p = prisma as any;

  const overlapping = await p.hotelReservation.findFirst({
    where: {
      hotelId,
      guestName: { equals: guestName, mode: 'insensitive' },
      status: { notIn: ['Cancelled', 'Rejected'] },
      id: excludeId ? { not: excludeId } : undefined,
      OR: [
        {
          checkIn: { lte: checkIn },
          checkOut: { gt: checkIn }
        },
        {
          checkIn: { lt: checkOut },
          checkOut: { gte: checkOut }
        },
        {
          checkIn: { gte: checkIn },
          checkOut: { lte: checkOut }
        }
      ]
    }
  });

  return !!overlapping;
};

// Read-only views must also exclude contacts and tokens inside nested
// inquiries, messages and audit entries. Select only what these views display.
function staffReservationFields(req: AuthRequest, list = false) {
  if (['admin', 'director', 'operations', 'hospitality'].includes(String(req.user?.role).toLowerCase())) {
    return { include: {
      hotel: reservationHotel,
      inquiry: {
        include: {
          agent: { select: { id: true, name: true, email: true, employeeCode: true, phone: true } },
        },
      },
      ...(list ? { emailDispatches: { orderBy: { createdAt: 'desc' }, take: 5 } } : {}),
    } };
  }
  return { select: {
    ...reservationSummarySelect, organizationId: true, lifecycleStatus: true, destination: true,
    guestVoucherDispatched: true, assignedRoomNumber: true, confirmationDeadline: true,
    confirmedRoomsCount: true, confirmedRoomType: true, confirmedMealPlan: true,
    contractRate: true, commissionRate: true, profitMargin: true, outstandingAmount: true,
    agentName: true, travelAgent: true, bookingSource: true,
  } };
}

// Retrieve all reservations with enhanced multi-parameter filtering
export const getReservations = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const {
      status,
      lifecycleStatus,
      confirmationStage,
      hotelId,
      destination,
      assignedEmployee,
      paymentStatus,
      source,
      checkInStart,
      checkInEnd,
      search
    } = req.query;

    const where: any = {};
    if (status && status !== 'ALL') where.status = status as string;
    if (lifecycleStatus && lifecycleStatus !== 'ALL') where.lifecycleStatus = lifecycleStatus as string;
    if (confirmationStage && confirmationStage !== 'ALL') where.confirmationStage = confirmationStage as string;
    const hotelScoped = resolveScopedHotelWhere(where, req.user, hotelId ? String(hotelId) : null, 'hotelId');
    Object.assign(where, hotelScoped.where);
    if (hotelScoped.denied) {
      return res.json([]);
    }
    if (destination && destination !== 'ALL') where.destination = { contains: destination as string, mode: 'insensitive' };
    if (paymentStatus && paymentStatus !== 'ALL') where.paymentStatus = paymentStatus as string;
    if (source && source !== 'ALL') where.bookingSource = source as string;

    const andConditions: any[] = [];
    if (assignedEmployee && assignedEmployee !== 'ALL') {
      andConditions.push({
        OR: [
          { assignedEmployeeName: { contains: assignedEmployee as string, mode: 'insensitive' } },
          { assignedEmployeeCode: { contains: assignedEmployee as string, mode: 'insensitive' } },
          { agentName: { contains: assignedEmployee as string, mode: 'insensitive' } }
        ]
      });
    }

    if (checkInStart || checkInEnd) {
      where.checkIn = {};
      if (checkInStart) where.checkIn.gte = new Date(checkInStart as string);
      if (checkInEnd) where.checkIn.lte = new Date(checkInEnd as string);
    }

    if (search) {
      const searchStr = (search as string).trim();
      andConditions.push({
        OR: [
          { guestName: { contains: searchStr, mode: 'insensitive' } },
          { guestEmail: { contains: searchStr, mode: 'insensitive' } },
          { guestPhone: { contains: searchStr, mode: 'insensitive' } },
          { bookingReference: { contains: searchStr, mode: 'insensitive' } },
          { hotelConfirmationNumber: { contains: searchStr, mode: 'insensitive' } },
          { roomType: { contains: searchStr, mode: 'insensitive' } },
          { destination: { contains: searchStr, mode: 'insensitive' } },
          { agentName: { contains: searchStr, mode: 'insensitive' } },
          { travelAgent: { contains: searchStr, mode: 'insensitive' } }
        ]
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const reservations = await p.hotelReservation.findMany({
      where: withStrictTenantScope(where, req.tenantId),
      ...staffReservationFields(req, true),
      orderBy: { createdAt: 'desc' }
    });

    // Batch-fetch active reservations once for O(1) in-memory duplicate conflict detection (eliminates N+1)
    const hotelIds = Array.from(new Set(reservations.map((r: any) => r.hotelId).filter(Boolean)));
    const candidateReservations = hotelIds.length > 0
      ? await p.hotelReservation.findMany({
          where: withStrictTenantScope(
            {
              hotelId: { in: hotelIds },
              status: { notIn: ['Cancelled', 'Rejected'] }
            },
            req.tenantId
          ),
          select: { id: true, hotelId: true, guestName: true, checkIn: true, checkOut: true }
        })
      : [];

    const reservationsWithConflictFlag = reservations.map((resItem: any) => {
      const targetIn = new Date(resItem.checkIn).getTime();
      const targetOut = new Date(resItem.checkOut).getTime();
      const guestLower = String(resItem.guestName || '').trim().toLowerCase();

      const isConflicting = candidateReservations.some((cand: any) => {
        if (cand.id === resItem.id || cand.hotelId !== resItem.hotelId) return false;
        if (String(cand.guestName || '').trim().toLowerCase() !== guestLower) return false;
        const cIn = new Date(cand.checkIn).getTime();
        const cOut = new Date(cand.checkOut).getTime();
        return (cIn <= targetIn && cOut > targetIn) ||
               (cIn < targetOut && cOut >= targetOut) ||
               (cIn >= targetIn && cOut <= targetOut);
      });

      return {
        ...resItem,
        hasConflict: isConflicting
      };
    });

    res.json(reservationsWithConflictFlag);
  } catch (error: any) {
    console.error('[ReservationsController] Fetch error:', error.message);
    res.status(500).json({ error: 'Failed to retrieve hotel reservations' });
  }
};

// Retrieve accurate operational KPIs derived from real database records
export const getHospitalityKpis = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { hotelId } = req.query;
    const reqHotelId = hotelId && hotelId !== 'ALL' ? String(hotelId) : null;
    if (reqHotelId && !canAccessScopedHotel(req.user, reqHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this hotel' });
    }
    const permittedHotelIds = parsePermittedHotelIds(req.user?.propertyScope);
    const scopedFilter: any = withStrictTenantScope({}, req.tenantId);
    if (reqHotelId) {
      scopedFilter.hotelId = reqHotelId;
    } else if (permittedHotelIds) {
      scopedFilter.hotelId = permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds };
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const in48Hours = new Date(now.getTime() + 48 * 60 * 60 * 1000);

    const settlementWhere: any = {
      status: 'COMPLETED',
      hotel: withStrictTenantScope({}, req.tenantId),
    };
    if (reqHotelId) {
      settlementWhere.hotelId = reqHotelId;
    } else if (permittedHotelIds) {
      settlementWhere.hotelId = permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds };
    }

    const [
      totalReservations,
      pendingHotelResponses,
      availabilityVerified,
      alternativeOffered,
      hotelConfirmed,
      guestVoucherDispatched,
      guestCheckedIn,
      cancelledReservations,
      upcomingCheckIns,
      todayCheckOuts,
      revenueAgg,
      hotelDuesAgg,
      settledAgg
    ] = await Promise.all([
      p.hotelReservation.count({ where: scopedFilter }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          OR: [
            { confirmationStage: 'PENDING_RESPONSE' },
            { lifecycleStatus: 'SENT_TO_HOTEL' },
            { status: 'Pending' }
          ],
          status: { notIn: ['Cancelled', 'Rejected'] }
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          confirmationStage: 'AVAILABILITY_CONFIRMED' 
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          confirmationStage: 'ALTERNATIVE_OFFERED' 
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          OR: [
            { confirmationStage: 'HOTEL_CONFIRMED' },
            { status: 'Confirmed' }
          ]
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          OR: [
            { guestVoucherDispatched: true },
            { lifecycleStatus: 'VOUCHER_SENT' }
          ]
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          OR: [
            { status: 'Checked-In' },
            { lifecycleStatus: 'GUEST_CHECKED_IN' }
          ]
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          OR: [
            { status: 'Cancelled' },
            { status: 'Rejected' },
            { confirmationStage: 'CANCELLED' },
            { confirmationStage: 'REJECTED_UNAVAILABLE' }
          ]
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          checkIn: { gte: startOfToday, lte: in48Hours },
          status: { notIn: ['Cancelled', 'Rejected'] }
        } 
      }),
      p.hotelReservation.count({ 
        where: { 
          ...scopedFilter, 
          checkOut: { gte: startOfToday, lt: endOfToday },
          status: { notIn: ['Cancelled', 'Rejected'] }
        } 
      }),
      p.hotelReservation.aggregate({
        where: { ...scopedFilter, status: { notIn: ['Cancelled', 'Rejected'] } },
        _sum: { totalAmount: true }
      }),
      p.hotelReservation.aggregate({
        where: { ...scopedFilter, status: { in: ['Confirmed', 'Checked-In', 'Checked-Out'] } },
        _sum: { hotelDues: true }
      }),
      p.vendorSettlement.aggregate({
        where: settlementWhere,
        _sum: { netPaid: true }
      })
    ]);

    const totalRevenue = revenueAgg._sum.totalAmount || 0;
    const totalDues = hotelDuesAgg._sum.hotelDues || 0;
    const totalPaid = settledAgg._sum.netPaid || 0;
    const outstandingHotelPayments = Math.max(0, totalDues - totalPaid);

    res.json({
      totalReservations,
      pendingHotelResponses,
      availabilityVerified,
      alternativeOffered,
      hotelConfirmed,
      guestVoucherDispatched,
      guestCheckedIn,
      cancelledReservations,
      upcomingCheckIns,
      todayCheckOuts,
      totalRevenue,
      outstandingHotelPayments
    });
  } catch (error: any) {
    console.error('[ReservationsController] KPI fetch error:', error);
    res.status(500).json({ error: 'Failed to retrieve operational KPIs' });
  }
};

// Retrieve single reservation details
export const getReservationById = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const reservation = await p.hotelReservation.findUnique({
      where: { id: req.params.id },
      ...staffReservationFields(req)
    });

    if (!reservation) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant or out-of-scope reservation access denied' });
    }

    const hasConflict = await checkDuplicateConflict(
      reservation.hotelId,
      reservation.guestName,
      reservation.checkIn,
      reservation.checkOut,
      reservation.id
    );

    res.json({
      ...reservation,
      hasConflict
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch reservation' });
  }
};

// Shared real-time dispatcher for reservation events (tenant-scoped Socket.IO + SSE)
const emitReservationRealtime = (
  req: any,
  eventPayload: { type: string; message: string; booking?: any },
  hotelId?: string | null,
  organizationId?: string | null
) => {
  if (!req.io && !organizationId && !hotelId) {
    // Still publish via realtimeBus for SSE / singleton IO fallback
  }
  const targetHotelId = hotelId || eventPayload.booking?.hotelId || null;
  const targetTenantId = organizationId ?? eventPayload.booking?.organizationId ?? null;
  const targetUserIds = Array.from(
    new Set(
      [
        eventPayload.booking?.inquiry?.agentId,
        eventPayload.booking?.inquiry?.userId,
        eventPayload.booking?.userId,
      ]
        .filter(Boolean)
        .map((val) => String(val))
    )
  );
  // Dashboards refresh through property-scoped endpoints. Keep bearer links,
  // private notes, ID documents and nested inquiry data off shared channels.
  if (eventPayload.booking?.entityType === 'reservation') {
    const { id, status, confirmationStage, entityType } = eventPayload.booking;
    eventPayload = {
      ...eventPayload,
      message: status ? `Reservation updated: ${status}` : 'Reservation updated',
      booking: { id, status, confirmationStage, entityType, hotelId: targetHotelId, organizationId: targetTenantId },
    };
  }
  const publishOpts = {
    io: req.io,
    tenantId: targetTenantId,
    hotelId: targetHotelId,
    userIds: targetUserIds.length > 0 ? targetUserIds : undefined,
  };
  publishHospitalityEvent('reservation-updated', eventPayload, publishOpts);
  publishHospitalityEvent('new-system-event', eventPayload, publishOpts);
  if (targetHotelId || targetUserIds.length > 0) {
    publishHospitalityEvent('hotel-crs-inquiry', eventPayload, publishOpts);
    publishHospitalityEvent('booking-updated', eventPayload, publishOpts);
  }
};

// Create a new B2B reservation
export const createReservation = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const {
      inquiryId,
      hotelId,
      guestName,
      guestEmail,
      guestPhone,
      checkIn,
      checkOut,
      roomType,
      roomsCount,
      adults,
      children,
      childrenAges,
      mealPlan,
      specialRequests,
      status,
      paymentStatus,
      holdUntil,
      contractRate,
      seasonalPricing,
      commissionRate,
      totalAmount,
      bookingReference,
      agentName,
      internalNotes,
      confirmationDeadline,
      tokenExpiresInHours,
      destination,
      travelAgent,
      bookingSource,
      bedConfiguration,
      requestedTariff,
      agreedWholesaleRate,
      taxGstRate,
      extraBedPolicy,
      advanceReceived,
      outstandingAmount,
      idempotencyKey = req.get('Idempotency-Key'),
      assignedEmployeeName,
      assignedEmployeeCode,
      dispatchEmailImmediately
    } = req.body;

    if (!hotelId || !guestName || !checkIn || !checkOut) {
      return res.status(400).json({ error: 'hotelId, guestName, checkIn, and checkOut are required.' });
    }
    if (status && !['Pending', 'Sent', 'Hold', 'Confirmed'].includes(status)) {
      return res.status(400).json({ error: 'Create an active reservation before using the front desk.' });
    }
    const requestedRoomType = typeof roomType === 'string' && roomType.trim() || 'Standard';
    const parsedCheckIn = normalizeUtcDate(checkIn);
    const parsedCheckOut = normalizeUtcDate(checkOut);
    if (isNaN(parsedCheckIn.getTime()) || isNaN(parsedCheckOut.getTime()) || parsedCheckOut <= parsedCheckIn) {
      return res.status(400).json({ error: 'Check-out date must be after check-in date.' });
    }

    const replay = (existing:HotelReservation) => {
      if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation access denied' });
      }
      if (existing.hotelId!==hotelId || existing.guestName!==guestName ||
          +normalizeUtcDate(existing.checkIn)!==+parsedCheckIn || +normalizeUtcDate(existing.checkOut)!==+parsedCheckOut ||
          (roomsCount!==undefined && existing.roomsCount!==Number(roomsCount)) ||
          (roomType && normalizeRoomCategoryKey(existing.roomType)!==normalizeRoomCategoryKey(roomType))) {
        return res.status(409).json({error:'This key was used for another reservation.'});
      }
      return res.status(200).json(existing);
    };
    if (idempotencyKey) {
      if (typeof idempotencyKey !== 'string' || idempotencyKey.length>160 || /^(marketplace|inventory)[:-]/.test(idempotencyKey)) {
        return res.status(400).json({ error: 'Invalid reservation key.' });
      }
      const existingKeyRes = await p.hotelReservation.findUnique({
        where: { idempotencyKey },
        include: {
          hotel: reservationHotel,
          inquiry: true,
          emailDispatches: { orderBy: { createdAt: 'desc' } }
        }
      });
      if (existingKeyRes) return replay(existingKeyRes);
    }

    const nights = calculateNights(parsedCheckIn.toISOString(),parsedCheckOut.toISOString());
    const rooms = Number(roomsCount ?? 1);
    const adultCount = Number(adults ?? Math.max(2,rooms)), childCount = Number(children ?? 0);
    if (!Number.isSafeInteger(adultCount) || adultCount<1 || !Number.isSafeInteger(childCount) || childCount<0 ||
        (holdUntil && !(new Date(holdUntil)>new Date()))) return res.status(400).json({error:'Invalid party size or hold expiry.'});
    const cRate = Number(agreedWholesaleRate) || Number(contractRate) || 0;
    const sPrice = Number(seasonalPricing) || 0;
    const commRate = Number(commissionRate) || 0;
    const grossTotal = Number(totalAmount) || 0;

    // Fetch hotel partner details for reception contact autofill + tenant check
    const hotelRecord = await p.hotel.findUnique({ where: { id: hotelId } });
    if (!hotelRecord) {
      return res.status(404).json({ error: 'Selected hotel property not found.' });
    }
    if (!canAccessTenantRecord(req, hotelRecord.organizationId) || !canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel booking denied' });
    }
    let linkedInquiryOrgId: string | null = null;
    if (inquiryId) {
      const inquiry = await prisma.inquiry.findUnique({ where: { id: inquiryId }, select: { organizationId: true } });
      if (!inquiry || !canAccessTenantRecord(req, inquiry.organizationId)) {
        return res.status(403).json({ error: 'Choose an inquiry in this workspace.' });
      }
      linkedInquiryOrgId = inquiry.organizationId || null;
    }
    const receptionEmail = req.body.receptionEmail || hotelRecord?.receptionEmail || hotelRecord?.contactEmail || null;
    const receptionPhone = req.body.receptionPhone || hotelRecord?.whatsappNumber || hotelRecord?.contactPhone || null;
    const receptionContact = req.body.receptionContact || hotelRecord?.managerName || hotelRecord?.contactName || 'Front Desk / Reservations';

    // Net Cost calculation: (contractRate + seasonalPricing) * roomsCount * nights
    const netCost = (cRate + sPrice) * rooms * nights;
    
    let profit = grossTotal - netCost;
    if (commRate > 0) {
      profit = grossTotal * (commRate / 100);
    }
    const hotelDues = netCost;

    const hasConflict = await checkDuplicateConflict(hotelId, guestName, checkIn, checkOut);

    // Cryptographically secure token for account-free reception link
    const secureToken = crypto.randomBytes(32).toString('hex');
    const expiryHours = Number(tokenExpiresInHours) || 48;
    const tokenExpiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000);
    const deadline = confirmationDeadline ? new Date(confirmationDeadline) : new Date(Date.now() + 24 * 60 * 60 * 1000);

    const generatedRef = bookingReference || `KC-HTL-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    const employeeName = assignedEmployeeName || req.user?.name || req.user?.assignedName || req.user?.email || 'Operations Desk';
    const employeeCode = req.user?.accessKey ? req.user.id : assignedEmployeeCode || req.user?.code || 'KC-OPS-01';

    // Initial audit log
    const creationHistory = [
      {
        timestamp: new Date().toISOString(),
        action: 'Reservation Created',
        user: employeeName,
        details: `Voucher reference ${generatedRef} for ${hotelRecord.name}. Deadline: ${deadline.toLocaleString()}.`
      }
    ];

    // Validate createdById relation safety
    let validUserId: string | null = null;
    if (req.user?.id && req.user?.role !== 'hospitality') {
      try {
        const u = await p.user.findUnique({ where: { id: req.user.id } });
        if (u) validUserId = req.user.id;
      } catch {
        validUserId = null;
      }
    }

    const requestEmail = dispatchEmailImmediately !== false && status !== 'Confirmed';
    const checkInDate = parsedCheckIn;
    const checkOutDate = parsedCheckOut;
    const reservationId = crypto.randomUUID();

    let reservation = await p.$transaction(async (tx: any) => {
      if (idempotencyKey) {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`stay:${idempotencyKey}`},0))`;
        const prior = await tx.hotelReservation.findUnique({where:{idempotencyKey},
          include:{hotel:reservationHotel,inquiry:true,emailDispatches:true}});
        if (prior) return prior;
      }
      const allocation = await reserveHotelInventoryOrThrow(tx, {
        hotelId,
        hotelName: hotelRecord?.name,
        roomType: requestedRoomType,
        checkIn: checkInDate,
        checkOut: checkOutDate,
        roomsCount: rooms,
        rateHoldCodeOrId: req.body?.rateHoldId || req.body?.holdId || null,
        buyerOrgId: resolveWriteTenantId(req),
        customerId:req.user?.id,partySize:adultCount+childCount,reservationId,
      });
      const snapshot = allocation.priceSnapshot as {totalPaise:number;days:{unitPaise:number}[]}|null;
      const heldRate = snapshot ? snapshot.days[0].unitPaise/100 : cRate;
      return tx.hotelReservation.create({
        data: {
          id:reservationId,
          inquiryId: inquiryId || null,
          hotelId,
          guestName,
          guestEmail: guestEmail || null,
          guestPhone: guestPhone || null,
          checkIn: checkInDate,
          checkOut: checkOutDate,
          roomType: requestedRoomType,
          roomsCount: rooms,
          adults: adultCount,
          children: childCount,
          childrenAges: childrenAges || null,
          mealPlan: mealPlan || 'EP',
          specialRequests: specialRequests || null,
          status: status === 'Sent' ? 'Pending' : status || 'Pending',
          confirmationStage: 'PENDING_RESPONSE',
          lifecycleStatus: 'NEW',
          paymentStatus: paymentStatus || 'Unpaid',
          bookingReference: generatedRef,
          holdUntil: holdUntil ? new Date(holdUntil) : status==='Hold' ? new Date(Date.now()+holdMinutes()*60000) : null,
          contractRate: heldRate,
          seasonalPricing: sPrice,
          commissionRate: commRate,
          totalAmount: grossTotal,
          profitMargin: snapshot && !commRate ? grossTotal-snapshot.totalPaise/100 : profit,
          hotelDues: snapshot ? snapshot.totalPaise/100 : hotelDues,
          createdById: validUserId,
          agentName: agentName || employeeName,
          assignedEmployeeName: employeeName,
          assignedEmployeeCode: employeeCode,
          destination: destination || hotelRecord?.location || 'Kashmir',
          travelAgent: travelAgent || null,
          bookingSource: bookingSource || 'B2B_PORTAL',
          bedConfiguration: bedConfiguration || 'Standard Bedding',
          requestedTariff: Number(requestedTariff) || cRate,
          agreedWholesaleRate: heldRate,
          taxGstRate: Number(taxGstRate) || 12.0,
          extraBedPolicy: extraBedPolicy || null,
          advanceReceived: Number(advanceReceived) || 0,
          outstandingAmount: Number(outstandingAmount) || (grossTotal - (Number(advanceReceived) || 0)),
          idempotencyKey: idempotencyKey || null,
          internalNotes: internalNotes || null,
          secureToken,
          tokenExpiresAt,
          confirmationDeadline: deadline,
          receptionContact,
          receptionEmail,
          receptionPhone,
          auditLogs: JSON.stringify(creationHistory),
          organizationId: linkedInquiryOrgId || resolveWriteTenantId(req)
        },
        include: {
          hotel: reservationHotel,
          inquiry: true,
          emailDispatches: true
        }
      });
    },{timeout:20000});
    if (reservation.id!==reservationId) return replay(reservation);

    // The reservation is already committed. A failed email must leave it
    // available to the desk without prompting the operator to book it twice.
    let deliveryMessage: string | undefined;
    let receptionEmailSent = false;
    if (requestEmail && !receptionEmail) {
      deliveryMessage = 'Add a reception email address to send the request.';
    } else if (requestEmail) {
      try {
        const delivery = await notificationService.sendHotelReservationRequest(reservation, receptionUrl(secureToken), idempotencyKey);
        receptionEmailSent = delivery.success && delivery.provider !== 'SIMULATION';
        deliveryMessage = delivery.success
          ? deliveryNotice(delivery, 'The email provider accepted the reception request.')
          : delivery.inProgress ? 'Check delivery history before resending.' : 'Reception email failed. Check the address and provider.';
        if (receptionEmailSent) {
          reservation = await p.hotelReservation.update({
            where: { id: reservation.id, updatedAt: reservation.updatedAt },
            data: {
              status: reservation.status === 'Pending' ? 'Sent' : reservation.status,
              lifecycleStatus: 'SENT_TO_HOTEL',
              auditLogs: JSON.stringify([...creationHistory, {
                timestamp: new Date().toISOString(), action: 'Reception Email Accepted', user: employeeName, details: deliveryMessage,
              }]),
            },
            include: { hotel: reservationHotel, inquiry: true, emailDispatches: true },
          });
        }
      } catch (emailErr: any) {
        if (receptionEmailSent && emailErr?.code === 'P2025') {
          deliveryMessage = 'The email provider accepted the reception request, but the reservation changed concurrently. Refresh before resending.';
        } else {
          deliveryMessage = 'Check the reservation and email delivery history before resending.';
        }
        console.error('[ReservationsController] Immediate email dispatch error:', emailErr.code || 'Dispatch interrupted');
      }
    }

    emitReservationRealtime(
      req,
      {
        type: 'CREATE',
        message: 'Reservation created',
        booking: { ...reservation, entityType: 'reservation' },
      },
      reservation.hotelId,
      reservation.organizationId
    );

    res.status(201).json({
      ...reservation,
      deliveryMessage,
      receptionEmailSent,
      hasConflict
    });
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[ReservationsController] Creation error:', error);
    res.status(500).json({ error: 'Failed to create reservation' });
  }
};

// Update reservation status, hold timers, references, and record audit logs
export const updateReservation = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const {
      status,
      paymentStatus,
      bookingReference,
      hotelConfirmationNumber,
      holdUntil,
      specialRequests,
      internalNotes,
      clarificationResponse,
      bedConfiguration,
      receptionEmail,
      receptionPhone,
      receptionContact,
      roomsCount,
      roomType,
      mealPlan,
    } = req.body;

    const existing = await p.hotelReservation.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation modification denied' });
    }

    const updateData: any = {};
    const logEntries: any[] = [];
    const username = req.user?.name || req.user?.email || 'Operations Desk';

    if (status && status !== existing.status) {
      if (['Cancelled', 'Rejected'].includes(existing.status)) {
        return res.status(409).json({ error: 'This reservation has already released its inventory.' });
      }
      if (!['Pending', 'Sent', 'Hold', 'Confirmed', 'Rejected', 'Cancelled'].includes(status)) {
        return res.status(409).json({ error: 'Use the front desk to check guests in or out.' });
      }
      if (isMarketplaceStay(existing) && !['Cancelled', 'Rejected'].includes(status)) {
        return res.status(409).json({ error: 'Use the reception workflow to confirm or check in this paid stay.' });
      }
      updateData.status = status;
      logEntries.push({
        timestamp: new Date().toISOString(),
        action: `Status: ${existing.status} -> ${status}`,
        user: username,
        details: `Reservation status transitioned.`
      });
    }

    if (paymentStatus && paymentStatus !== existing.paymentStatus) {
      updateData.paymentStatus = paymentStatus;
      logEntries.push({
        timestamp: new Date().toISOString(),
        action: `Payment Status: ${existing.paymentStatus} -> ${paymentStatus}`,
        user: username,
        details: `Payment status updated.`
      });
    }

    if (bookingReference !== undefined && bookingReference !== existing.bookingReference) {
      updateData.bookingReference = bookingReference;
      logEntries.push({
        timestamp: new Date().toISOString(),
        action: 'Ref Code Updated',
        user: username,
        details: `Hotel booking reference updated to: ${bookingReference}`
      });
    }

    if (hotelConfirmationNumber !== undefined) {
      updateData.hotelConfirmationNumber = hotelConfirmationNumber;
    }

    if (clarificationResponse !== undefined && clarificationResponse !== existing.clarificationResponse) {
      updateData.clarificationResponse = clarificationResponse;
      logEntries.push({
        timestamp: new Date().toISOString(),
        action: 'Clarification Response Sent',
        user: username,
        details: `Desk replied to hotel inquiry: "${clarificationResponse}"`
      });
    }

    if (holdUntil !== undefined) {
      if ((holdUntil && !(new Date(holdUntil)>new Date())) || (!holdUntil && (status || existing.status)==='Hold') ||
          (existing.status==='Hold' && existing.holdUntil && existing.holdUntil<=new Date())) {
        return res.status(409).json({error:'Choose a future deadline for an active hold.'});
      }
      updateData.holdUntil = holdUntil ? new Date(holdUntil) : null;
    }
    if (req.body.guestName) updateData.guestName = req.body.guestName.trim();
    if (req.body.guestPhone !== undefined) updateData.guestPhone = req.body.guestPhone ? String(req.body.guestPhone).trim() : null;
    if (req.body.guestEmail !== undefined) updateData.guestEmail = req.body.guestEmail ? String(req.body.guestEmail).trim() : null;
    if (req.body.contractRate !== undefined) updateData.contractRate = Number(req.body.contractRate) || 0;
    if (req.body.totalAmount !== undefined) updateData.totalAmount = Number(req.body.totalAmount) || 0;
    if (req.body.seasonalPricing !== undefined) updateData.seasonalPricing = Number(req.body.seasonalPricing) || 0;
    if (req.body.commissionRate !== undefined) updateData.commissionRate = Number(req.body.commissionRate) || 0;
    if (specialRequests !== undefined) updateData.specialRequests = specialRequests;
    if (internalNotes !== undefined) updateData.internalNotes = internalNotes;
    if (bedConfiguration !== undefined) updateData.bedConfiguration = bedConfiguration;
    if (receptionEmail !== undefined) updateData.receptionEmail = receptionEmail;
    if (receptionPhone !== undefined) updateData.receptionPhone = receptionPhone;
    if (receptionContact !== undefined) updateData.receptionContact = receptionContact;
    if (roomsCount !== undefined) {
      if (!Number.isSafeInteger(Number(roomsCount)) || Number(roomsCount)<1 || Number(roomsCount)>2147483647) {
        return res.status(400).json({error:'Invalid room count.'});
      }
      updateData.roomsCount = Number(roomsCount);
    }
    if (roomType !== undefined) updateData.roomType = roomType;
    if (mealPlan !== undefined) updateData.mealPlan = mealPlan;

    // Validate dates if modified and recalculate profit and dues when pricing inputs change
    if (
      roomsCount !== undefined ||
      req.body.checkIn ||
      req.body.checkOut ||
      req.body.contractRate !== undefined ||
      req.body.totalAmount !== undefined ||
      req.body.seasonalPricing !== undefined ||
      req.body.commissionRate !== undefined
    ) {
      const checkIn = normalizeUtcDate(req.body.checkIn || existing.checkIn);
      const checkOut = normalizeUtcDate(req.body.checkOut || existing.checkOut);
      if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime()) || checkOut <= checkIn) {
        return res.status(400).json({ error: 'Check-out date must be after check-in date.' });
      }
      updateData.checkIn = checkIn;
      updateData.checkOut = checkOut;

      const nights = calculateNights(checkIn.toISOString(), checkOut.toISOString());
      const rooms = Math.max(1, Number(roomsCount !== undefined ? roomsCount : existing.roomsCount) || 1);
      const cRate = updateData.contractRate !== undefined ? updateData.contractRate : Number(existing.contractRate || 0);
      const sPrice = updateData.seasonalPricing !== undefined ? updateData.seasonalPricing : Number(existing.seasonalPricing || 0);
      const grossTotal = updateData.totalAmount !== undefined ? updateData.totalAmount : Number(existing.totalAmount || 0);
      const commRate = updateData.commissionRate !== undefined ? updateData.commissionRate : Number(existing.commissionRate || 0);
      const netCost = (cRate + sPrice) * rooms * nights;

      let profit = grossTotal - netCost;
      if (commRate > 0) {
        profit = grossTotal * (commRate / 100);
      }
      updateData.profitMargin = profit;
      updateData.hotelDues = netCost;
    }

    // Append history to auditLogs
    let history = [];
    try {
      history = JSON.parse(existing.auditLogs || '[]');
    } catch (e) {
      history = [];
    }
    const updatedHistory = [...history, ...logEntries];
    updateData.auditLogs = JSON.stringify(updatedHistory);

    const closing = ['Cancelled', 'Rejected'].includes(updateData.status);
    if (updateData.hotelDues!==undefined && await prisma.rateHold.findFirst({
      where:{reservationId:existing.id,status:'CONVERTED'},select:{id:true},
    })) {
      throw new InventoryConflictError('The contracted tariff is fixed by the original hold.');
    }
    const changingInventory =
      (updateData.roomsCount !== undefined && updateData.roomsCount !== existing.roomsCount) ||
      (updateData.roomType !== undefined && normalizeRoomCategoryKey(updateData.roomType) !== normalizeRoomCategoryKey(existing.roomType)) ||
      (updateData.checkIn && updateData.checkIn.getTime() !== existing.checkIn.getTime()) ||
      (updateData.checkOut && updateData.checkOut.getTime() !== existing.checkOut.getTime());
    if (isMarketplaceStay(existing) && (
      updateData.paymentStatus !== undefined || updateData.bookingReference !== undefined ||
      (updateData.guestName !== undefined && updateData.guestName !== existing.guestName) ||
      (updateData.hotelConfirmationNumber !== undefined && updateData.hotelConfirmationNumber !== existing.hotelConfirmationNumber) ||
      (updateData.totalAmount !== undefined && updateData.totalAmount !== existing.totalAmount) ||
      changingInventory
    )) {
      return res.status(409).json({ error: 'The paid quote fixes the price, rooms and dates. Arrange a new reservation to change them.' });
    }
    if (closing) {
      updateData.confirmationStage = status === 'Rejected' ? 'REJECTED_UNAVAILABLE' : 'CANCELLED';
      updateData.lifecycleStatus = status === 'Rejected' ? 'HOTEL_DECLINED' : 'CANCELLED';
      updateData.respondedBy = username;
      updateData.respondedAt = new Date();
    }
    const updated = updateData.status || changingInventory
      ? await recordHotelResponse(existing, updateData)
      : await p.hotelReservation.update({
          where: { id, updatedAt: existing.updatedAt }, data: updateData, include: { hotel: reservationHotel, inquiry: true },
        });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Reservation for ${updated.guestName} updated to ${updated.status}`,
        booking: { ...updated, entityType: 'reservation' },
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[ReservationsController] Update error:', error);
    res.status(500).json({ error: 'Failed to update reservation' });
  }
};

function guestBookingUrl(reservation: HotelReservation) {
  // The guest receives the voucher in the email. A reception token grants
  // write access to the hotel and must never appear on the guest's link.
  return storefrontUrl(reservation.inquiryId
    ? `/itinerary/${encodeURIComponent(reservation.inquiryId)}`
    : '/profile?tab=trips').href;
}

function acceptsHotelResponse(reservation: HotelReservation) {
  return ['Pending', 'Sent', 'Hold'].includes(reservation.status) &&
    !['EXPIRED', 'CANCELLED', 'REJECTED_UNAVAILABLE', 'HOTEL_CONFIRMED'].includes(reservation.confirmationStage) &&
    !['CANCELLED', 'HOTEL_DECLINED', 'EXPIRED', 'COMPLETED', 'NO_SHOW'].includes(reservation.lifecycleStatus);
}

// Keep the reserved inventory unchanged when a property can offer only
// part of a paid stay. A later response can still confirm the original rooms.
function hotelRoomResponse(existing: HotelReservation, roomType: unknown, count: unknown) {
  if (roomType != null && typeof roomType !== 'string') return null;
  if (count != null && typeof count !== 'number' && typeof count !== 'string') return null;
  const confirmedRoomsCount = Number(count ?? existing.confirmedRoomsCount ?? existing.roomsCount);
  const confirmedRoomType = roomType?.trim() || existing.confirmedRoomType || existing.roomType;
  if (!Number.isInteger(confirmedRoomsCount) || confirmedRoomsCount < 1 || confirmedRoomsCount > 100) return null;
  const alternative = isMarketplaceStay(existing) && (
    confirmedRoomsCount !== existing.roomsCount ||
    normalizeRoomCategoryKey(confirmedRoomType) !== normalizeRoomCategoryKey(existing.roomType)
  );
  const stage = alternative ? 'ALTERNATIVE_OFFERED' : 'HOTEL_CONFIRMED';
  return {
    status: alternative ? 'Hold' : 'Confirmed',
    confirmationStage: stage,
    lifecycleStatus: stage,
    confirmedRoomsCount,
    confirmedRoomType,
  };
}

// Staff and reception links must commit the same decision. Claim the version
// that the responder saw before touching either the allotment or the order.
async function recordHotelResponse(
  existing: HotelReservation,
  data: Prisma.HotelReservationUpdateManyMutationInput,
) {
  const cancelling = data.status === 'Cancelled' && existing.status === 'Confirmed';
  if (existing.status==='Hold' && existing.holdUntil && existing.holdUntil<=new Date() &&
      !['Cancelled','Rejected'].includes(String(data.status))) return null;
  if (data.status==='Hold' && !data.holdUntil && !existing.holdUntil && !isMarketplaceStay(existing)) {
    data.holdUntil = new Date(Date.now()+holdMinutes()*60000);
  }
  const amending = !data.status && !isMarketplaceStay(existing) && existing.status === 'Confirmed';
  if (!amending && !cancelling && !acceptsHotelResponse(existing)) return null;
  const committed = await prisma.$transaction(async tx => {
    if (isMarketplaceStay(existing) && existing.inquiryId) {
      await tx.$queryRaw`SELECT "id" FROM "Inquiry" WHERE "id" = ${existing.inquiryId} FOR UPDATE`;
    }
    const claim = await tx.hotelReservation.updateMany({
      where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt },
      data,
    });
    if (!claim.count) return null;
    const reservation = await tx.hotelReservation.findUnique({
      where: { id: existing.id },
      include: { hotel: reservationHotel, inquiry: true },
    });
    if (!reservation) throw new Error('Reservation no longer exists');
    if (['Rejected', 'Cancelled'].includes(reservation.status)) {
      await releaseHotelInventory(tx, existing);
    } else if (existing.roomsCount !== reservation.roomsCount ||
        existing.checkIn.getTime() !== reservation.checkIn.getTime() ||
        existing.checkOut.getTime() !== reservation.checkOut.getTime() ||
        normalizeRoomCategoryKey(existing.roomType) !== normalizeRoomCategoryKey(reservation.roomType)) {
      if (existing.assignedRoomId || isMarketplaceStay(existing) ||
          await tx.rateHold.findFirst({where:{reservationId:existing.id,status:'CONVERTED'},select:{id:true}})) {
        throw new InventoryConflictError('Cancel the original commitment before changing assigned, paid or contracted rooms.');
      }
      // Amend both sides in one transaction. A sold-out replacement must
      // leave the original dates and their inventory intact.
      await releaseHotelInventory(tx, existing);
      await reserveHotelInventoryOrThrow(tx, {
        hotelId: reservation.hotelId, checkIn: reservation.checkIn, checkOut: reservation.checkOut,
        roomsCount: reservation.roomsCount, roomType: reservation.roomType, excludeReservationId: reservation.id,
        partySize:reservation.adults+reservation.children,
      });
    }
    const booking = ['Confirmed', 'Cancelled', 'Rejected'].includes(reservation.status)
      ? await syncMarketplaceStay(tx, reservation) : null;
    return { reservation, booking };
  }).catch(error => {
    // A mismatch must roll back the supplier decision and inventory, too.
    if (error instanceof MarketplaceBookingConflict) return null;
    throw error;
  });
  if (committed?.booking) {
    const { userId, ...booking } = committed.booking;
    realtimeBus.getIo()?.to(`user-${userId}`).emit('booking-updated', { type: 'UPDATE', booking });
  }
  return committed?.reservation ?? null;
}

// Confirm hotel booking and lock dues/margins
export const confirmReservation = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const {
      bookingReference,
      hotelConfirmationNumber,
      confirmedRoomType,
      confirmedRoomsCount,
      confirmedTariff,
      confirmedMealPlan,
      receptionNotes,
      respondedBy,
    } = req.body || {};

    const existing = await p.hotelReservation.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation modification denied' });
    }

    let history = [];
    try {
      history = JSON.parse(existing.auditLogs || '[]');
    } catch (e) {
      history = [];
    }

    const username = respondedBy || req.user?.name || req.user?.email || 'Operations Desk';
    if (hotelConfirmationNumber != null && typeof hotelConfirmationNumber !== 'string') {
      return res.status(400).json({ error: 'Invalid hotel confirmation number.' });
    }
    const resolvedCrs = (hotelConfirmationNumber || existing.hotelConfirmationNumber)?.trim() || null;
    if (isMarketplaceStay(existing) && (!resolvedCrs || resolvedCrs === 'HOTEL-CONFIRMED')) {
      return res.status(400).json({ error: 'Enter the hotel confirmation number for this paid stay.' });
    }
    const resolvedRef = isMarketplaceStay(existing) ? existing.bookingReference
      : bookingReference || hotelConfirmationNumber || existing.bookingReference;
    const nights = calculateNights(existing.checkIn, existing.checkOut);
    const response = hotelRoomResponse(existing, confirmedRoomType, confirmedRoomsCount);
    if (!response) return res.status(400).json({ error: 'Invalid confirmed rooms or category.' });
    const parsedStaffTariff = confirmedTariff !== undefined && confirmedTariff !== '' ? Number(confirmedTariff) : NaN;
    if (confirmedTariff !== undefined && confirmedTariff !== '' && (!Number.isFinite(parsedStaffTariff) || parsedStaffTariff < 0)) {
      return res.status(400).json({ error: 'Confirmed tariff must be a non-negative number.' });
    }
    const tariff = isMarketplaceStay(existing)
      ? Number(existing.contractRate || 0)
      : (Number.isFinite(parsedStaffTariff) ? parsedStaffTariff : Number(existing.contractRate || 0));
    const recalculatedDues = isMarketplaceStay(existing)
      ? Number(existing.hotelDues || 0)
      : (tariff > 0 ? tariff * response.confirmedRoomsCount * nights : existing.hotelDues);

    history.push({
      timestamp: new Date().toISOString(),
      action: response.status === 'Confirmed' ? 'Confirmed' : 'Alternative offered',
      user: username,
      details: `Hotel response: ${response.confirmedRoomsCount} × ${response.confirmedRoomType}. Reference: ${resolvedCrs || resolvedRef || 'N/A'}${receptionNotes ? `. Notes: ${receptionNotes}` : ''}`
    });

    const updated = await recordHotelResponse(existing, {
      ...response,
      bookingReference: resolvedRef,
      hotelConfirmationNumber: resolvedCrs,
      confirmedTariff: confirmedTariff !== undefined ? tariff : existing.confirmedTariff,
      confirmedMealPlan: confirmedMealPlan || existing.confirmedMealPlan || existing.mealPlan,
      receptionNotes: receptionNotes !== undefined ? receptionNotes : existing.receptionNotes,
      respondedAt: new Date(),
      respondedBy: username,
      contractRate: tariff > 0 ? tariff : existing.contractRate,
      hotelDues: recalculatedDues,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Hotel reservation for ${updated.guestName}: ${updated.confirmationStage}`,
        booking: { ...updated, entityType: 'reservation' },
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to confirm reservation' });
  }
};

// This legacy route has a tracked email implementation only.
export const simulateSendQuote = async (req: AuthRequest, res: Response) => {
  if (req.body?.channel === 'email') return sendReceptionEmail(req, res);
  return res.status(409).json({ error: 'Select the tracked reception email to contact the hotel.' });
};

// Delete a B2B reservation
export const deleteReservation = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.hotelReservation.findUnique({ 
      where: { id },
      include: { hotel: reservationHotel }
    });
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation deletion denied' });
    }
    if (isMarketplaceStay(existing)) {
      return res.status(409).json({ error: 'Cancel the paid stay to release its rooms and preserve the payment record.' });
    }
    if (existing.status === 'Checked-In') {
      return res.status(409).json({ error: 'Check out the guest before deleting this reservation.' });
    }

    // Atomic transaction: free linked physical hotelRoom, release allotments, and delete reservation together
    await p.$transaction(async (tx: any) => {
      await tx.hotelReservation.delete({ where: { id, updatedAt: existing.updatedAt, status: existing.status } });
      if (!['Cancelled', 'Rejected'].includes(String(existing.status || ''))) {
        await releaseHotelInventory(tx, existing);
      } else {
        await releaseAssignedRoom(tx, existing.hotelId, existing.id);
      }
    });

    emitReservationRealtime(
      req,
      {
        type: 'DELETE',
        message: `Reservation #${existing.bookingReference || id.slice(0, 8)} for ${existing.guestName} deleted`,
        booking: { id, hotelId: existing.hotelId, organizationId: existing.organizationId, entityType: 'reservation' },
      },
      existing.hotelId,
      existing.organizationId
    );

    res.json({ success: true, message: `Reservation #${existing.bookingReference || id.slice(0, 8)} permanently deleted`, id });
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[ReservationsController] Delete error:', error.message);
    res.status(500).json({ error: error.message || 'Failed to delete reservation' });
  }
};

const findPublicReservationByLookup = async (p: any, lookupKey: string) => {
  if (!lookupKey || lookupKey.length < 16) {
    return null;
  }
  return p.hotelReservation.findFirst({
    where: {
      secureToken: lookupKey,
    },
    include: { hotel: reservationHotel },
  });
};

const maskPhoneForPublicView = (phone?: string | null): string | null => {
  if (!phone) return null;
  const trimmed = String(phone).trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
};

// A reception link acknowledges a response without returning the traveller's
// inquiry, internal notes, contact details or the property's private record.
function publicReservationUpdate(reservation: HotelReservation) {
  return {
    id: reservation.id,
    status: reservation.status,
    confirmationStage: reservation.confirmationStage,
    hotelConfirmationNumber: reservation.hotelConfirmationNumber,
    confirmedRoomType: reservation.confirmedRoomType,
    confirmedRoomsCount: reservation.confirmedRoomsCount,
    hotelDues: reservation.hotelDues,
    respondedAt: reservation.respondedAt,
  };
}

// Retrieve reservation details for secure public web confirmations
export const getPublicReservation = async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : rawLookup;

    if (!lookupKey) {
      return res.status(400).json({ error: 'Missing reservation identifier or token' });
    }

    const reservation = await findPublicReservationByLookup(p, lookupKey);

    if (!reservation) {
      return res.status(404).json({ error: 'Reservation details not found or link is invalid' });
    }

    const isExpired = reservation.tokenExpiresAt ? new Date() > new Date(reservation.tokenExpiresAt) : false;

    if (isExpired) {
      return res.status(410).json({
        isExpired: true,
        id: reservation.id,
        hotelName: reservation.hotel.name,
        status: reservation.status,
        error: 'Confirmation link has expired. Please contact Kashmir Curators Operations.',
      });
    }

    // Return non-sensitive particulars for public reception view
    res.json({
      isExpired: false,
      id: reservation.id,
      bookingReference: reservation.bookingReference,
      hotelName: reservation.hotel.name,
      hotelLocation: reservation.hotel.location,
      hotelImage: reservation.hotel.image,
      hotelContactName: reservation.hotel.contactName,
      guestName: reservation.guestName,
      guestPhone: maskPhoneForPublicView(reservation.guestPhone),
      checkIn: reservation.checkIn,
      checkOut: reservation.checkOut,
      nights: calculateNights(reservation.checkIn, reservation.checkOut),
      roomType: reservation.roomType,
      roomsCount: reservation.roomsCount,
      adults: reservation.adults,
      children: reservation.children,
      mealPlan: reservation.mealPlan,
      specialRequests: reservation.specialRequests,
      contractRate: reservation.contractRate,
      estimatedNetTotal: (reservation.contractRate || 0) * (reservation.roomsCount || 1) * calculateNights(reservation.checkIn, reservation.checkOut),
      status: reservation.status,
      confirmationStage: reservation.confirmationStage || 'PENDING_RESPONSE',
      confirmationDeadline: reservation.confirmationDeadline,
      tokenExpiresAt: reservation.tokenExpiresAt,
      receptionContact: reservation.receptionContact,
      hotelConfirmationNumber: reservation.hotelConfirmationNumber,
      confirmedRoomType: reservation.confirmedRoomType,
      confirmedRoomsCount: reservation.confirmedRoomsCount,
      confirmedTariff: reservation.confirmedTariff,
      confirmedTaxes: reservation.confirmedTaxes,
      confirmedMealPlan: reservation.confirmedMealPlan,
      confirmationVoucherUrl: reservation.confirmationVoucherUrl,
      receptionNotes: reservation.receptionNotes,
      rejectionReason: reservation.rejectionReason,
      alternativeRoomType: reservation.alternativeRoomType,
      alternativeTariff: reservation.alternativeTariff,
      alternativeDates: reservation.alternativeDates,
      alternativeNotes: reservation.alternativeNotes,
      clarificationRequest: reservation.clarificationRequest,
      clarificationResponse: reservation.clarificationResponse,
      respondedAt: reservation.respondedAt,
      respondedBy: reservation.respondedBy,
      agentName: reservation.agentName
    });
  } catch (error: any) {
    console.error('[ReservationsController] Public fetch error:', error);
    res.status(500).json({ error: 'Failed to retrieve reservation details' });
  }
};

// 1. Reception confirms room availability (stage: AVAILABILITY_CONFIRMED)
export const receptionConfirmAvailability = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : String(rawLookup || '');
    const { receptionistName, notes } = req.body;

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Availability Confirmed by Hotel Reception',
      user: receptionistName || existing.hotel.contactName || 'Hotel Reception Staff',
      details: `Availability verified and reserved. Notes: ${notes || 'Rooms blocked awaiting final confirmation.'}`
    });

    const updated = await recordHotelResponse(existing, {
      confirmationStage: 'AVAILABILITY_CONFIRMED',
      lifecycleStatus: 'AVAILABILITY_CONFIRMED',
      respondedAt: new Date(),
      respondedBy: receptionistName || existing.receptionContact || 'Hotel Reception',
      receptionNotes: notes || existing.receptionNotes,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'AVAILABILITY_CONFIRMED',
        message: `Hotel ${updated.hotel.name} confirmed room availability for ${updated.guestName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Room availability confirmed successfully.',
      reservation: publicReservationUpdate(updated)
    });
  } catch (error: any) {
    console.error('[ReservationsController] Confirm availability error:', error);
    res.status(500).json({ error: 'Failed to record availability confirmation' });
  }
};

// 2. Reception confirms final booking (stage: HOTEL_CONFIRMED, status: Confirmed)
export const receptionConfirmBooking = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : String(rawLookup || '');
    const {
      hotelConfirmationNumber,
      confirmedRoomType,
      confirmedRoomsCount,
      confirmedTariff,
      confirmedTaxes,
      confirmedMealPlan,
      confirmationVoucherUrl,
      receptionNotes,
      respondedBy
    } = req.body;

    if (typeof hotelConfirmationNumber !== 'string' || !hotelConfirmationNumber.trim()) {
      return res.status(400).json({ error: 'Hotel Booking Confirmation Reference is required' });
    }

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    if (isMarketplaceStay(existing) && hotelConfirmationNumber.trim() === 'HOTEL-CONFIRMED') {
      return res.status(400).json({ error: 'Enter the hotel confirmation number for this paid stay.' });
    }
    const nights = calculateNights(existing.checkIn, existing.checkOut);
    const response = hotelRoomResponse(existing, confirmedRoomType, confirmedRoomsCount);
    if (!response) return res.status(400).json({ error: 'Invalid confirmed rooms or category.' });
    // Prevent unauthenticated public confirmation tokens from altering contracted tariff/dues on paid marketplace stays
    const parsedTariff = confirmedTariff !== undefined && confirmedTariff !== '' ? Number(confirmedTariff) : NaN;
    if (!isMarketplaceStay(existing) && Number.isFinite(parsedTariff) && parsedTariff < 0) {
      return res.status(400).json({ error: 'Confirmed tariff must be non-negative.' });
    }
    const tariff = isMarketplaceStay(existing)
      ? Number(existing.contractRate || 0)
      : (Number.isFinite(parsedTariff) && parsedTariff > 0 ? parsedTariff : Number(existing.contractRate || 0));
    const recalculatedDues = isMarketplaceStay(existing)
      ? Number(existing.hotelDues || 0)
      : tariff * response.confirmedRoomsCount * nights;

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const responder = respondedBy || existing.receptionContact || 'Hotel Reception Manager';

    history.push({
      timestamp: new Date().toISOString(),
      action: response.status === 'Confirmed' ? 'Final Hotel Booking Confirmed' : 'Alternative offered',
      user: responder,
      details: `Hotel response: ${response.confirmedRoomsCount} × ${response.confirmedRoomType}. Hotel Ref: ${hotelConfirmationNumber}. Rate: ₹${tariff}/night. Meal Plan: ${confirmedMealPlan || existing.mealPlan}. Notes: ${receptionNotes || 'None'}`
    });

    const updated = await recordHotelResponse(existing, {
      ...response,
      hotelConfirmationNumber: hotelConfirmationNumber.trim(),
      bookingReference: isMarketplaceStay(existing) ? existing.bookingReference : hotelConfirmationNumber.trim(),
      confirmedTariff: tariff,
      confirmedTaxes: confirmedTaxes ? Number(confirmedTaxes) : undefined,
      confirmedMealPlan: confirmedMealPlan || existing.mealPlan,
      confirmationVoucherUrl: confirmationVoucherUrl || existing.confirmationVoucherUrl,
      receptionNotes: receptionNotes || existing.receptionNotes,
      respondedAt: new Date(),
      respondedBy: responder,
      contractRate: tariff > 0 ? tariff : existing.contractRate,
      hotelDues: recalculatedDues > 0 ? recalculatedDues : existing.hotelDues,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: updated.confirmationStage,
        message: `${updated.hotel.name} responded to the reservation for ${updated.guestName}: ${updated.confirmationStage}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: updated.status === 'Confirmed' ? 'Reservation confirmed.' : 'Different rooms offered. The booking needs review.',
      reservation: publicReservationUpdate(updated)
    });
  } catch (error: any) {
    console.error('[ReservationsController] Public confirm booking error:', error);
    res.status(500).json({ error: 'Failed to submit hotel booking confirmation' });
  }
};

// Backward-compatible confirm endpoint
export const confirmPublicReservation = async (req: Request, res: Response) => {
  const { bookingReference, hotelConfirmationNumber } = req.body;
  req.body.hotelConfirmationNumber = hotelConfirmationNumber || bookingReference || 'HOTEL-CONFIRMED';
  return receptionConfirmBooking(req, res);
};

// 3. Reception proposes alternative room category, rates, or dates (stage: ALTERNATIVE_OFFERED)
export const receptionOfferAlternative = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : String(rawLookup || '');
    const {
      alternativeRoomType,
      alternativeTariff,
      alternativeDates,
      alternativeNotes,
      respondedBy
    } = req.body;

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const responder = respondedBy || existing.receptionContact || 'Hotel Reception Desk';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Alternative Proposed by Hotel',
      user: responder,
      details: `Hotel proposed alternative: Category: ${alternativeRoomType || 'Same'} | Tariff: ₹${alternativeTariff || 'N/A'}/night | Dates: ${alternativeDates || 'Same'}. Note: ${alternativeNotes || 'Awaiting Kashmir Curators approval.'}`
    });

    const updated = await recordHotelResponse(existing, {
      confirmationStage: 'ALTERNATIVE_OFFERED',
      lifecycleStatus: 'ALTERNATIVE_OFFERED',
      alternativeRoomType: alternativeRoomType || null,
      alternativeTariff: alternativeTariff ? Number(alternativeTariff) : null,
      alternativeDates: alternativeDates || null,
      alternativeNotes: alternativeNotes || null,
      respondedAt: new Date(),
      respondedBy: responder,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'ALTERNATIVE_OFFERED',
        message: `Hotel ${updated.hotel.name} proposed an alternative for ${updated.guestName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Alternative proposal transmitted to Kashmir Curators desk.',
      reservation: publicReservationUpdate(updated)
    });
  } catch (error: any) {
    console.error('[ReservationsController] Propose alternative error:', error);
    res.status(500).json({ error: 'Failed to record alternative proposal' });
  }
};

// 4. Reception rejects request as unavailable (stage: REJECTED_UNAVAILABLE, status: Rejected)
export const rejectPublicReservation = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : String(rawLookup || '');
    const { reason, respondedBy } = req.body;

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const responder = respondedBy || existing.receptionContact || 'Hotel Partner';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Declined as Unavailable by Hotel',
      user: responder,
      details: `Reservation declined by hotel. Reason: ${reason || 'Sold Out / Unavailable'}`
    });

    if (existing.status === 'Rejected') {
      return res.json({ success: true, message: 'Reservation decline already recorded.', reservation: publicReservationUpdate(existing) });
    }
    const updated = await recordHotelResponse(existing, {
      status: 'Rejected',
      confirmationStage: 'REJECTED_UNAVAILABLE',
      lifecycleStatus: 'HOTEL_DECLINED',
      rejectionReason: reason || 'Rooms unavailable for requested dates',
      respondedAt: new Date(),
      respondedBy: responder,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Hotel ${updated.hotel.name} DECLINED reservation for ${updated.guestName}: ${reason || 'Sold Out'}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({ success: true, message: 'Reservation decline recorded successfully', reservation: publicReservationUpdate(updated) });
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[ReservationsController] Public decline error:', error);
    res.status(500).json({ error: 'Failed to decline reservation' });
  }
};

// 5. Reception requests clarification
export const receptionRequestClarification = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rawLookup = req.params.tokenOrId || req.params.id;
    const lookupKey = Array.isArray(rawLookup) ? rawLookup[0] : String(rawLookup || '');
    const { question, respondedBy } = req.body;

    if (typeof question !== 'string' || !question.trim() || question.length > 2000) {
      return res.status(400).json({ error: 'Question or query is required' });
    }

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const responder = respondedBy || existing.receptionContact || 'Hotel Reception Staff';

    if (isMarketplaceStay(existing) && !acceptsHotelResponse(existing)) {
      return res.status(409).json({ error: 'The reservation has been closed for responses.' });
    }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Clarification Requested by Hotel Reception',
      user: responder,
      details: `Hotel inquiry: "${question}"`
    });

    const updated = await p.hotelReservation.update({
      where: { id: existing.id, updatedAt: existing.updatedAt },
      data: {
        clarificationRequest: question,
        ...(acceptsHotelResponse(existing) ? { respondedAt: new Date(), respondedBy: responder } : {}),
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: reservationHotel, inquiry: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'CLARIFICATION_REQUESTED',
        message: `Hotel ${updated.hotel.name} requested clarification for ${updated.guestName}: "${question}"`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Question sent to Kashmir Curators Operations Desk.',
      reservation: publicReservationUpdate(updated)
    });
  } catch (error: any) {
    console.error('[ReservationsController] Request clarification error:', error);
    res.status(500).json({ error: 'Failed to submit clarification request' });
  }
};

// 6. Employee accepts hotel's proposed alternative (Authenticated)
export const employeeAcceptAlternative = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: reservationHotel }
    });

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation access denied' });
    }
    if (isMarketplaceStay(existing)) {
      return res.status(409).json({ error: 'Confirm the original paid rooms or arrange a revised quote with the traveller.' });
    }
    if (!existing.alternativeRoomType && !existing.alternativeTariff && !existing.alternativeDates) {
      return res.status(400).json({ error: 'No alternative proposal found on this reservation' });
    }

    const nights = calculateNights(existing.checkIn, existing.checkOut);
    const rooms = existing.roomsCount || 1;
    const newRate = existing.alternativeTariff || existing.contractRate;
    const newRoomType = existing.alternativeRoomType || existing.roomType;
    const recalculatedDues = newRate * rooms * nights;

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const employeeName = req.user?.name || req.user?.email || 'Operations Desk';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Alternative Proposal Accepted by Kashmir Curators',
      user: employeeName,
      details: `Accepted hotel proposal: Room Category -> ${newRoomType}, Contract Rate -> ₹${newRate}/night. Booking confirmed.`
    });

    const updated = await recordHotelResponse(existing, {
      status: 'Confirmed',
      confirmationStage: 'HOTEL_CONFIRMED',
      lifecycleStatus: 'HOTEL_CONFIRMED',
      roomType: newRoomType,
      contractRate: newRate,
      hotelDues: recalculatedDues,
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Alternative for ${updated.guestName} at ${updated.hotel.name} accepted by ${employeeName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Hotel proposal accepted and reservation confirmed!',
      reservation: updated
    });
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[ReservationsController] Accept alternative error:', error);
    res.status(500).json({ error: 'Failed to accept alternative proposal' });
  }
};

// 7. Regenerate secure token and extend deadline (Authenticated)
export const regenerateSecureToken = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { extendHours } = req.body;

    const existing = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: reservationHotel }
    });

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant token regeneration denied' });
    }

    const newToken = crypto.randomBytes(32).toString('hex');
    const hours = Number(extendHours ?? 48);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 168) {
      return res.status(400).json({ error: 'Choose an expiry within the next seven days.' });
    }
    if (isMarketplaceStay(existing) && !['Pending', 'Sent', 'Hold'].includes(existing.status)) {
      return res.status(409).json({ error: 'This reservation is closed for hotel responses.' });
    }
    const newExpiry = new Date(Date.now() + hours * 60 * 60 * 1000);
    const newDeadline = new Date(Date.now() + Math.min(hours, 24) * 60 * 60 * 1000);

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const employeeName = req.user?.name || req.user?.email || 'Operations Desk';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Secure Token Regenerated',
      user: employeeName,
      details: `Generated new reception confirmation link. Extended deadline to ${newDeadline.toLocaleString()}.`
    });

    const updated = await p.hotelReservation.update({
      where: { id, updatedAt: existing.updatedAt },
      data: {
        secureToken: newToken,
        tokenExpiresAt: newExpiry,
        confirmationDeadline: newDeadline,
        ...(existing.confirmationStage === 'EXPIRED' && ['Pending', 'Sent', 'Hold'].includes(existing.status)
          ? { confirmationStage: 'PENDING_RESPONSE', lifecycleStatus: 'PENDING_HOTEL_RESPONSE' } : {}),
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: reservationHotel, inquiry: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: 'Reception link regenerated',
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Secure link successfully regenerated with fresh expiry.',
      reservation: updated
    });
  } catch (error: any) {
    console.error('[ReservationsController] Regenerate token error:', error);
    res.status(500).json({ error: 'Failed to regenerate secure link' });
  }
};

function deliveryNotice(delivery: { provider: string; alreadySent?: boolean }, sentMessage: string) {
  if (delivery.alreadySent) return 'The provider already accepted this email. No additional email was sent.';
  if (delivery.provider === 'SIMULATION') return 'Email simulation only. No email was sent.';
  return sentMessage;
}

// 8. Send / Resend Reception Portal Email (Authenticated)
export const sendReceptionEmail = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { recipientEmail } = req.body;

    const reservation = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: reservationHotel }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email dispatch denied' });
    }
    if (!acceptsHotelResponse(reservation) || !reservation.secureToken || !await verifiedStayForEmail(reservation) ||
        (reservation.tokenExpiresAt && reservation.tokenExpiresAt <= new Date())) {
      return res.status(409).json({ error: 'This reservation is closed or has no active reception link.' });
    }

    const targetEmail = recipientEmail || reservation.receptionEmail || reservation.hotel.contactEmail;
    if (!targetEmail) {
      return res.status(400).json({ error: 'No reception email found. Please provide an email address.' });
    }

    const publicUrl = receptionUrl(reservation.secureToken);
    const delivery = await notificationService.sendHotelReservationRequest({ ...reservation, receptionEmail: targetEmail }, publicUrl);
    if (delivery.inProgress) return res.status(409).json({ error: delivery.error });
    if (!delivery.success || (isMarketplaceStay(reservation) && delivery.provider === 'SIMULATION')) {
      return res.status(502).json({ error: 'Failed to send the reception email. Check the email provider.' });
    }
    if (delivery.provider === 'SIMULATION') {
      return res.json({ success: true, simulated: true, message: deliveryNotice(delivery, ''), reservation, publicUrl });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }

    const employeeName = req.user?.name || req.user?.email || 'Operations Desk';

    history.push({
      timestamp: new Date().toISOString(),
      action: delivery.alreadySent ? 'Reception Email Receipt Recovered' : 'Reception Email Dispatched',
      user: employeeName,
      details: deliveryNotice(delivery, `Confirmation portal link emailed to ${targetEmail}.`)
    });

    const updated = await recordHotelResponse(reservation, {
      receptionEmail: targetEmail,
      status: reservation.status === 'Pending' ? 'Sent' : reservation.status,
      ...(reservation.status === 'Pending' ? { lifecycleStatus: isMarketplaceStay(reservation) ? 'PENDING_HOTEL_RESPONSE' : 'SENT_TO_HOTEL' } : {}),
      auditLogs: JSON.stringify(history)
    });
    if (!updated) return res.status(409).json({ error: 'The reservation changed during dispatch. Check delivery history before resending.' });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: 'Reception email processed',
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      alreadySent: !!delivery.alreadySent,
      message: deliveryNotice(delivery, `Reservation portal email successfully dispatched to ${targetEmail}`),
      reservation: updated,
      publicUrl
    });
  } catch (error: any) {
    console.error('[ReservationsController] Send reception email error:', error);
    res.status(500).json({ error: 'Failed to send reception portal email' });
  }
};

type DeskRoom = HotelRoom & { category: { name: string } };

// assignedRoomId identifies the primary room. Every occupied room points
// back to the stay through HotelRoom.currentReservationId.
async function updateFrontDeskStay(
  stay: HotelReservation, data: Prisma.HotelReservationUpdateManyMutationInput,
  rooms: DeskRoom[] = [],
) {
  const checkingOut = data.status === 'Checked-Out';
  const occupied = data.status === 'Checked-In' || stay.status === 'Checked-In';
  return prisma.$transaction(async tx => {
    if (isMarketplaceStay(stay)) {
      if (!stay.inquiryId) throw new MarketplaceBookingConflict('This stay needs operator review.');
      await tx.$queryRaw`SELECT "id" FROM "Inquiry" WHERE "id" = ${stay.inquiryId} FOR UPDATE`;
      if (!checkingOut && (!['Confirmed', 'Checked-In'].includes(stay.status) || !await verifiedPaidStay(tx, stay, true))) {
        throw new MarketplaceBookingConflict('Verify the hotel confirmation and payment before assigning rooms or checking in.');
      }
      const category = normalizeRoomCategoryKey(stay.roomType);
      if (category !== 'STANDARD' && rooms.some(room => normalizeRoomCategoryKey(room.category?.name) !== category)) {
        throw new MarketplaceBookingConflict('Assign a room in the confirmed category.');
      }
    }
    if (data.status === 'Checked-In' && rooms.length !== stay.roomsCount &&
        (rooms.length || await tx.hotelRoom.count({ where: { hotelId: stay.hotelId } }))) {
      throw new MarketplaceBookingConflict(`Select all ${stay.roomsCount} rooms for this stay before check-in.`);
    }
    const claim = await tx.hotelReservation.updateMany({
      where: { id: stay.id, hotelId: stay.hotelId, status: stay.status, updatedAt: stay.updatedAt }, data,
    });
    if (!claim.count) throw new MarketplaceBookingConflict('The reservation changed. Refresh and try again.');
    const changingRoom = rooms.length > 0 && stay.assignedRoomId && !rooms.some(room => room.id === stay.assignedRoomId);
    if (checkingOut || changingRoom) {
      if (stay.status === 'Checked-In') {
        if (changingRoom && rooms.some(room => room.currentReservationId === stay.id)) {
          throw new MarketplaceBookingConflict('The selected room is already occupied by this party.');
        }
        const previousRooms = await tx.hotelRoom.findMany({
          where: {
            hotelId: stay.hotelId, currentReservationId: stay.id,
            ...(!checkingOut && stay.assignedRoomId ? { id: stay.assignedRoomId } : {}),
          },
          orderBy: { id: 'asc' },
        });
        if (stay.assignedRoomId && !previousRooms.some(previous => previous.id === stay.assignedRoomId)) {
          throw new MarketplaceBookingConflict('The room assignment changed. Check the room before continuing.');
        }
        for (const previous of previousRooms) {
          const freed = await tx.hotelRoom.updateMany({
            where: { id: previous.id, currentReservationId: stay.id, updatedAt: previous.updatedAt },
            data: {
              currentReservationId: null, housekeeping: 'DIRTY',
              ...(!['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(previous.operationalStatus) && previous.status !== 'MAINTENANCE'
                ? { status: 'AVAILABLE', operationalStatus: 'AVAILABLE_DIRTY' } : {}),
            },
          });
          if (!freed.count) throw new MarketplaceBookingConflict('The room assignment changed. Check the room before continuing.');
          await tx.housekeepingTask.create({ data: {
            hotelId: stay.hotelId, roomNumber: previous.roomNumber, taskType: 'TURNOVER', priority: 'HIGH',
            status: 'DIRTY', notes: `Turnover cleaning for ${stay.guestName}`,
          } });
        }
      } else {
        await releaseAssignedRoom(tx, stay.hotelId, stay.id);
      }
    }
    // Acquire room rows in the same order even if two desks select them in
    // a different order. One stale or unavailable room rolls back the party.
    for (const room of [...rooms].sort((a, b) => a.id.localeCompare(b.id))) {
      if ((room.currentReservationId && room.currentReservationId !== stay.id) ||
          ((room.status === 'OCCUPIED' || ['OCCUPIED', 'RESERVED'].includes(room.operationalStatus)) && room.currentReservationId !== stay.id) ||
          (occupied && (!['CLEAN', 'INSPECTED'].includes(room.housekeeping) || room.operationalStatus === 'AVAILABLE_DIRTY'))) {
        throw new MarketplaceBookingConflict('The room is already assigned or is not ready for check-in.');
      }
      const assigned = await tx.hotelRoom.updateMany({
        where: {
          id: room.id, hotelId: stay.hotelId, updatedAt: room.updatedAt,
          currentReservationId: room.currentReservationId ?? null,
          status: { not: 'MAINTENANCE' }, operationalStatus: { notIn: ['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'] },
        },
        data: {
          currentReservationId: stay.id, operationalStatus: occupied ? 'OCCUPIED' : 'RESERVED',
          ...(occupied ? { status: 'OCCUPIED' } : {}),
        },
      });
      if (!assigned.count) throw new MarketplaceBookingConflict('The selected room is no longer available.');
    }
    const updated = await tx.hotelReservation.findUnique({
      where: { id: stay.id }, include: { hotel: reservationHotel, inquiry: true },
    });
    if (!updated) throw new MarketplaceBookingConflict('The reservation is no longer available.');
    return updated;
  });
}

// Check-In Guest with identity verification and room occupancy transition
export const checkInGuest = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { guestIdType, guestIdNumber } = req.body;
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant check-in denied' });
    }
    if (!['Confirmed', 'Pending', 'Sent', 'Hold'].includes(reservation.status) ||
        (isMarketplaceStay(reservation) && reservation.status !== 'Confirmed')) {
      return res.status(409).json({ error: 'This stay is not ready for check-in.' });
    }

    const primary = req.body.assignedRoomNumber || reservation.assignedRoomNumber;
    const numbers: string[] = req.body.assignedRoomNumbers ?? (primary ? [primary] : []);
    if (new Set(numbers).size !== numbers.length || numbers.length > reservation.roomsCount ||
        (req.body.assignedRoomNumber && numbers[0] !== req.body.assignedRoomNumber)) {
      return res.status(400).json({ error: 'Choose distinct rooms and specify the primary room first.' });
    }
    const selected = numbers.length ? await prisma.hotelRoom.findMany({
      where: { hotelId: reservation.hotelId, roomNumber: { in: numbers } },
      include: { category: { select: { name: true } } },
    }) : [];
    if (numbers.length && (selected.length !== numbers.length || new Set(selected.map(r => r.roomNumber)).size !== numbers.length) &&
        (numbers.length > 1 || await prisma.hotelRoom.count({ where: { hotelId: reservation.hotelId } }))) {
      return res.status(400).json({ error: 'Choose room numbers that uniquely identify rooms at this property.' });
    }
    for (const room of selected) {
      if (room.status === 'MAINTENANCE' || ['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.operationalStatus)) {
        return res.status(400).json({ error: `Room ${room.roomNumber} is currently under maintenance. Please assign an available clean room.` });
      }
      if (room.housekeeping === 'DIRTY') {
        return res.status(400).json({ error: `Room ${room.roomNumber} is dirty. Housekeeping must clean the room before check-in.` });
      }
    }
    const roomRecord = selected.find(room => room.roomNumber === numbers[0]);
    const assignedRoomNumber = numbers[0];
    const roomLabel = numbers.join(', ') || 'Allocated';

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Guest Checked-In',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Checked in to room(s) ${roomLabel}.`
    });

    const updated = await updateFrontDeskStay(reservation, {
      status: 'Checked-In',
      lifecycleStatus: 'GUEST_CHECKED_IN',
      checkInTime: new Date(),
      assignedRoomId: roomRecord ? roomRecord.id : undefined,
      assignedRoomNumber: assignedRoomNumber || reservation.assignedRoomNumber,
      guestIdType: guestIdType || reservation.guestIdType,
      guestIdNumber: guestIdNumber || reservation.guestIdNumber,
      guestIdVerified: !!(guestIdType || reservation.guestIdType) && !!(guestIdNumber || reservation.guestIdNumber),
      auditLogs: JSON.stringify(history),
    }, selected);

    if (roomRecord) {
      publishHospitalityEvent(
        'room-updated',
        { type: 'UPDATE', hotelId: reservation.hotelId, roomId: roomRecord.id, roomIds: selected.map(room => room.id) },
        { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
      );
    }

    emitReservationRealtime(
      req,
      {
        type: 'GUEST_CHECKED_IN',
        message: `${reservation.guestName} checked in to room(s) ${roomLabel}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    res.status(error instanceof MarketplaceBookingConflict ? 409 : 500).json({ error: error.message || 'Failed to check in guest' });
  }
};

// Check-Out Guest with automatic housekeeping turnover task
export const checkOutGuest = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant check-out denied' });
    }
    if (reservation.status !== 'Checked-In') {
      return res.status(409).json({ error: 'Check in the guest before checking out this stay.' });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Guest Checked-Out',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Checked-out from Room ${reservation.assignedRoomNumber || 'assigned'}. Turnover cleaning scheduled.`
    });

    const updated = await updateFrontDeskStay(reservation, {
      status: 'Checked-Out', lifecycleStatus: 'COMPLETED', checkOutTime: new Date(), auditLogs: JSON.stringify(history),
    });

    if (reservation.assignedRoomId) {
      publishHospitalityEvent(
        'room-updated',
        { type: 'UPDATE', hotelId: reservation.hotelId, roomId: reservation.assignedRoomId },
        { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
      );
      publishHospitalityEvent(
        'housekeeping-updated',
        { type: 'CREATE', hotelId: reservation.hotelId, roomNumber: reservation.assignedRoomNumber },
        { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
      );
    }

    emitReservationRealtime(
      req,
      {
        type: 'GUEST_CHECKED_OUT',
        message: `${reservation.guestName} checked out`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    res.status(error instanceof MarketplaceBookingConflict ? 409 : 500).json({ error: error.message || 'Failed to check out guest' });
  }
};

// Reassign Room
export const assignRoom = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { roomId, roomNumber } = req.body;
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room assignment denied' });
    }

    if (!['Confirmed', 'Pending', 'Sent', 'Hold', 'Checked-In'].includes(reservation.status)) {
      return res.status(409).json({ error: 'The stay is closed.' });
    }
    if (!roomId && (typeof roomNumber !== 'string' || !roomNumber.trim())) {
      return res.status(400).json({ error: 'Select a room.' });
    }
    const matches = await p.hotelRoom.findMany({
      where: { hotelId: reservation.hotelId, ...(roomId ? { id: String(roomId) } : { roomNumber: roomNumber.trim() }) },
      include: { category: { select: { name: true } } },
      take: 2,
    });
    if (matches.length > 1) return res.status(409).json({ error: 'Resolve the duplicate room number at this property first.' });
    const [roomRecord] = matches;

    const resolvedRoomNumber = roomRecord?.roomNumber || roomNumber;
    if (!roomRecord) {
      return res.status(404).json({ error: `Room ${resolvedRoomNumber || roomId || ''} does not exist at this property.` });
    }
    if (roomRecord.status === 'MAINTENANCE' || ['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(roomRecord.operationalStatus)) {
      return res.status(400).json({ error: `Room ${resolvedRoomNumber} is currently under maintenance.` });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Room Assigned / Changed',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Room changed to ${resolvedRoomNumber}`
    });

    const updated = await updateFrontDeskStay(reservation, {
      assignedRoomId: roomRecord.id, assignedRoomNumber: resolvedRoomNumber, auditLogs: JSON.stringify(history),
    }, [roomRecord]);

    publishHospitalityEvent(
      'room-updated',
      { type: 'UPDATE', hotelId: reservation.hotelId, roomId: roomRecord.id },
      { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
    );
    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Room ${resolvedRoomNumber} assigned to ${reservation.guestName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    res.status(error instanceof MarketplaceBookingConflict ? 409 : 500).json({ error: error.message });
  }
};

// Atomic Multi-Room Reassignment with overlap & optimistic concurrency validation
export const reassignRooms = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { roomIds, roomNumbers, expectedUpdatedAt } = req.body || {};
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room reassignment denied' });
    }
    if (!['Confirmed', 'Pending', 'Sent', 'Hold', 'Checked-In'].includes(reservation.status)) {
      return res.status(409).json({ error: 'The stay is closed and rooms cannot be reassigned.', code: 'RESERVATION_CLOSED' });
    }
    if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== new Date(reservation.updatedAt).getTime()) {
      return res.status(409).json({
        error: 'The reservation changed since you opened it. Refresh and retry.',
        code: 'RESERVATION_CONFLICT',
      });
    }

    const cleanIds: string[] = Array.isArray(roomIds)
      ? Array.from(new Set(roomIds.map((v) => String(v || '').trim()).filter(Boolean)))
      : [];
    const cleanNums: string[] = Array.isArray(roomNumbers)
      ? Array.from(new Set(roomNumbers.map((v) => String(v || '').trim()).filter(Boolean)))
      : [];

    if (!cleanIds.length && !cleanNums.length) {
      return res.status(400).json({ error: 'Provide at least one roomId or roomNumber.' });
    }
    if (cleanIds.length > 0 && cleanNums.length > 0) {
      return res.status(400).json({ error: 'Specify either roomIds or roomNumbers, not both.' });
    }

    const rooms: DeskRoom[] = await p.hotelRoom.findMany({
      where: {
        hotelId: reservation.hotelId,
        ...(cleanIds.length ? { id: { in: cleanIds } } : { roomNumber: { in: cleanNums } }),
      },
      include: { category: { select: { name: true } } },
    });

    const requestedCount = cleanIds.length || cleanNums.length;
    if (rooms.length !== requestedCount) {
      return res.status(404).json({ error: 'One or more requested rooms do not exist at this property (or duplicate room numbers exist).' });
    }
    if (reservation.roomsCount > 0 && requestedCount !== reservation.roomsCount && reservation.status === 'Checked-In') {
      return res.status(409).json({
        error: `Checked-in stay requires all ${reservation.roomsCount} rooms to be assigned atomically.`,
        code: 'ROOM_COUNT_MISMATCH',
      });
    }

    for (const room of rooms) {
      if (room.status === 'MAINTENANCE' || ['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.operationalStatus)) {
        return res.status(409).json({ error: `Room ${room.roomNumber} is currently out of service or under maintenance.`, code: 'ROOM_CONFLICT' });
      }
      if (reservation.status === 'Checked-In' && (!['CLEAN', 'INSPECTED'].includes(room.housekeeping) || room.operationalStatus === 'AVAILABLE_DIRTY')) {
        return res.status(409).json({ error: `Room ${room.roomNumber} is not clean/inspected for an in-house move.`, code: 'ROOM_NOT_READY' });
      }
    }

    // Check overlapping stays across the same property & target rooms
    const targetRoomIds = new Set(rooms.map((r) => r.id));
    const targetRoomNumbers = new Set(rooms.map((r) => r.roomNumber));
    const overlapping = await p.hotelReservation.findMany({
      where: {
        hotelId: reservation.hotelId,
        id: { not: reservation.id },
        status: { in: ['Pending', 'Sent', 'Hold', 'Confirmed', 'Checked-In'] },
        checkIn: { lt: reservation.checkOut },
        checkOut: { gt: reservation.checkIn },
      },
      select: { id: true, guestName: true, assignedRoomId: true, assignedRoomNumber: true },
    });

    for (const other of overlapping) {
      const assignedTokens = String(other.assignedRoomNumber || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const idConflict = other.assignedRoomId && targetRoomIds.has(other.assignedRoomId);
      const numConflict = assignedTokens.some((tok) => targetRoomNumbers.has(tok));
      if (idConflict || numConflict) {
        return res.status(409).json({
          error: `Selected room overlaps with ${other.guestName}'s active stay on those dates.`,
          code: 'ROOM_CONFLICT',
          conflictingReservationId: other.id,
        });
      }
    }

    const assignedLabel = rooms.map((r) => r.roomNumber).sort().join(', ');
    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Rooms Reassigned Atomically',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Reassigned rooms to ${assignedLabel}`,
    });

    const updated = await updateFrontDeskStay(
      reservation,
      {
        assignedRoomId: rooms[0].id,
        assignedRoomNumber: assignedLabel,
        auditLogs: JSON.stringify(history),
      },
      rooms
    );

    publishHospitalityEvent(
      'room-updated',
      { type: 'REASSIGN', hotelId: reservation.hotelId, roomIds: rooms.map((r) => r.id) },
      { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
    );
    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Rooms ${assignedLabel} assigned to ${reservation.guestName}`,
        booking: { ...updated, entityType: 'reservation' },
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({ reservation: updated, assignedRooms: rooms.map((r) => ({ id: r.id, roomNumber: r.roomNumber })) });
  } catch (error: any) {
    res.status(error instanceof MarketplaceBookingConflict ? 409 : 500).json({ error: error.message || 'Failed to reassign rooms' });
  }
};

// Dispatch final guest booking voucher with approval
export const dispatchGuestVoucher = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { recipientEmail, customNotes } = req.body;

    const reservation = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: reservationHotel }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant voucher dispatch denied' });
    }
    if (isMarketplaceStay(reservation) && (!['Confirmed', 'Checked-In', 'Checked-Out'].includes(reservation.status) ||
        !await verifiedStayForEmail(reservation, true))) {
      return res.status(409).json({ error: 'The hotel must confirm the paid stay before a voucher can be sent.' });
    }

    const targetEmail = recipientEmail || reservation.guestEmail;
    if (!targetEmail) {
      return res.status(400).json({ error: 'Guest email address is required to dispatch voucher.' });
    }

    const voucherUrl = guestBookingUrl(reservation);
    const employeeName = req.user?.name || req.user?.assignedName || req.user?.email || 'Operations Officer';

    const dispatchResult = await notificationService.sendGuestBookingVoucher(
      { ...reservation, guestEmail: targetEmail },
      voucherUrl
    );
    if (dispatchResult.inProgress) return res.status(409).json({ error: dispatchResult.error });
    if (!dispatchResult.success || (isMarketplaceStay(reservation) && dispatchResult.provider === 'SIMULATION')) {
      return res.status(502).json({ error: 'Failed to send the guest voucher. Check the email provider.' });
    }
    if (dispatchResult.provider === 'SIMULATION') {
      return res.json({ success: true, simulated: true, message: deliveryNotice(dispatchResult, ''), dispatchResult, reservation });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: dispatchResult.alreadySent ? 'Guest Voucher Receipt Recovered' : 'Guest Booking Voucher Dispatched',
      user: employeeName,
      details: deliveryNotice(dispatchResult, `Official guest voucher dispatched to ${targetEmail}. Provider: ${dispatchResult.provider}. Message ID: ${dispatchResult.messageId || 'N/A'}.${customNotes ? ` Notes: "${customNotes}"` : ''}`)
    });

    const updated = await p.hotelReservation.update({
      where: { id, updatedAt: reservation.updatedAt },
      data: {
        guestEmail: targetEmail,
        guestVoucherDispatched: true,
        guestVoucherDispatchedAt: dispatchResult.previousAttemptAt ?? new Date(),
        voucherApprovedBy: employeeName,
        voucherApprovedAt: new Date(),
        ...(!isMarketplaceStay(reservation) || reservation.status === 'Confirmed' ? { lifecycleStatus: 'VOUCHER_SENT' } : {}),
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: reservationHotel, inquiry: true, emailDispatches: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'VOUCHER_DISPATCHED',
        message: 'Guest booking voucher dispatched',
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: deliveryNotice(dispatchResult, `Booking voucher successfully dispatched to ${targetEmail}.`),
      dispatchResult,
      reservation: updated
    });
  } catch (error: any) {
    if (error.code === 'P2025') return res.status(409).json({ error: 'The reservation changed during dispatch. Check delivery history.' });
    console.error('[ReservationsController] Dispatch guest voucher error:', error);
    res.status(500).json({ error: error.message || 'Failed to dispatch guest booking voucher' });
  }
};

// Resend reservation emails (availability, confirmation, voucher, reminder, cancellation)
export const resendReservationEmail = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { emailType, recipientEmail } = req.body;

    const reservation = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: reservationHotel }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email resend denied' });
    }

    if (isMarketplaceStay(reservation)) {
      if (emailType && !['CANCELLATION', 'CONFIRMATION_REQUEST', 'GUEST_VOUCHER', 'BOOKING_CONFIRMATION', 'REMINDER'].includes(emailType)) {
        return res.status(400).json({ error: 'Use a booking confirmation request for a paid stay.' });
      }
      const allowed = emailType === 'CANCELLATION'
        ? ['Cancelled', 'Rejected'].includes(reservation.status)
        : ['GUEST_VOUCHER', 'BOOKING_CONFIRMATION'].includes(emailType)
          ? ['Confirmed', 'Checked-In', 'Checked-Out'].includes(reservation.status) && await verifiedStayForEmail(reservation, true)
          : acceptsHotelResponse(reservation) && await verifiedStayForEmail(reservation);
      if (!allowed) return res.status(409).json({ error: 'This email does not match the current reservation status.' });
    }
    if (emailType !== 'GUEST_VOUCHER' && !(recipientEmail || reservation.receptionEmail || reservation.hotel?.contactEmail)) {
      return res.status(400).json({ error: 'A hotel reception email address is required.' });
    }
    const needsLink = !['CANCELLATION', 'GUEST_VOUCHER', 'BOOKING_CONFIRMATION'].includes(emailType);
    if (needsLink && (!acceptsHotelResponse(reservation) || !reservation.secureToken ||
        (reservation.tokenExpiresAt && reservation.tokenExpiresAt <= new Date()))) {
      return res.status(409).json({ error: 'This reservation is closed or has no active reception link.' });
    }
    const publicUrl = needsLink ? receptionUrl(reservation.secureToken) : '';

    let result: any;
    const employeeName = req.user?.name || req.user?.assignedName || req.user?.email || 'Operations Officer';

    switch (emailType) {
      case 'AVAILABILITY_REQUEST':
        result = await notificationService.sendHotelAvailabilityRequest(
          { ...reservation, receptionEmail: recipientEmail || reservation.receptionEmail },
          publicUrl
        );
        break;
      case 'CONFIRMATION_REQUEST':
      default:
        result = await notificationService.sendHotelReservationRequest(
          { ...reservation, receptionEmail: recipientEmail || reservation.receptionEmail },
          publicUrl
        );
        break;
      case 'BOOKING_CONFIRMATION':
        result = await notificationService.sendHotelBookingConfirmedNotice(
          { ...reservation, receptionEmail: recipientEmail || reservation.receptionEmail },
          publicUrl
        );
        break;
      case 'GUEST_VOUCHER':
        result = await notificationService.sendGuestBookingVoucher(
          { ...reservation, guestEmail: recipientEmail || reservation.guestEmail },
          guestBookingUrl(reservation)
        );
        break;
      case 'CANCELLATION':
        result = await notificationService.sendBookingCancellationNotice(
          { ...reservation, receptionEmail: recipientEmail || reservation.receptionEmail },
          'Resent operational cancellation notice'
        );
        break;
      case 'REMINDER':
        result = await notificationService.sendHotelResponseReminder(
          { ...reservation, receptionEmail: recipientEmail || reservation.receptionEmail },
          publicUrl
        );
        break;
    }

    if (result?.inProgress) return res.status(409).json({ error: result.error });
    if (!result?.success || (isMarketplaceStay(reservation) && result.provider === 'SIMULATION')) {
      return res.status(502).json({ error: 'Email could not be sent. Check the email provider and recipient.' });
    }
    if (result.provider === 'SIMULATION') {
      return res.json({ success: true, simulated: true, message: deliveryNotice(result, ''), result });
    }
    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: `${result.alreadySent ? 'Email Receipt Recovered' : 'Email Dispatched'} (${emailType || 'CONFIRMATION_REQUEST'})`,
      user: employeeName,
      details: deliveryNotice(result, `Dispatched to ${recipientEmail || (emailType === 'GUEST_VOUCHER' ? reservation.guestEmail : reservation.receptionEmail || reservation.hotel?.contactEmail)}. Provider: ${result.provider}.`)
    });

    const updated = await p.hotelReservation.update({
      where: { id, updatedAt: reservation.updatedAt },
      data: {
        auditLogs: JSON.stringify(history),
        ...(reservation.status === 'Pending' && (!emailType || emailType === 'CONFIRMATION_REQUEST')
          ? { status: 'Sent', lifecycleStatus: isMarketplaceStay(reservation) ? 'PENDING_HOTEL_RESPONSE' : 'SENT_TO_HOTEL',
              receptionEmail: recipientEmail || reservation.receptionEmail || reservation.hotel?.contactEmail } : {}),
      },
      include: { hotel: reservationHotel, inquiry: true, emailDispatches: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: 'Reservation email processed',
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: result?.success ?? true,
      message: deliveryNotice(result, `Email dispatch processed successfully. Provider: ${result.provider}`),
      result
    });
  } catch (error: any) {
    if (error.code === 'P2025') return res.status(409).json({ error: 'The reservation changed during dispatch. Check delivery history.' });
    console.error('[ReservationsController] Resend email error:', error);
    res.status(500).json({ error: error.message || 'Failed to dispatch email' });
  }
};

// Retrieve email delivery logs for reservation
export const getReservationEmailLogs = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const reservation = await p.hotelReservation.findUnique({ where: { id }, select: { id: true, organizationId: true, hotelId: true } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email logs access denied' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    const logs = await p.emailDispatchRecord.findMany({
      where: { reservationId: id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(logs);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve email dispatch logs' });
  }
};

// Only release the exact interrupted attempt reviewed by the desk. This
// action never sends mail or treats a manual decision as a delivery receipt.
export const releaseInterruptedEmail = async (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const dispatchId = String(req.params.dispatchId);
  const { attempts, confirmedNotSent } = req.body || {};
  if (confirmedNotSent !== true || !Number.isSafeInteger(attempts) || attempts < 1) {
    return res.status(400).json({ error: 'Verify that the provider did not send this attempt first.' });
  }
  try {
    const stay = await prisma.hotelReservation.findUnique({ where: { id } });
    if (!stay) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, stay.organizationId) || !canAccessScopedHotel(req.user, stay.hotelId)) {
      return res.status(403).json({ error: 'You cannot review email for this property.' });
    }
    const inquiryId = stay.inquiryId;
    if (!inquiryId || !isMarketplaceStay(stay)) return res.status(409).json({ error: 'No paid stay to review.' });
    const released = await prisma.$transaction(async tx => {
      const claim = await tx.emailDispatchRecord.updateMany({
        where: { id: dispatchId, reservationId: id, organizationId: stay.organizationId, attempts, status: 'DELIVERY_UNKNOWN' },
        data: { status: 'FAILED', errorMessage: 'Desk verified that the interrupted attempt was not sent.' },
      });
      if (!claim.count) return false;
      await tx.leadActivity.create({ data: {
        organizationId: stay.organizationId, inquiryId, type: 'EMAIL_DELIVERY_REVIEWED',
        title: 'Interrupted email cleared for retry', performedBy: req.user?.name || req.user?.id || 'Reception',
        description: `Checked provider history for ${dispatchId}, attempt ${attempts}. No delivery found.`,
      } });
      return true;
    });
    if (!released) return res.status(409).json({ error: 'This delivery changed. Refresh the email audit.' });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Could not record the delivery review.' });
  }
};

// Manager override for reservation lifecycle and states
export const managerOverrideStatus = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { newStatus, newLifecycleStatus, newConfirmationStage, reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'A mandatory managerial override justification reason is required.' });
    }

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId) || !canAccessScopedHotel(req.user, reservation.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant status override denied' });
    }
    if (isMarketplaceStay(reservation) && !['Cancelled', 'Rejected'].includes(newStatus)) {
      return res.status(409).json({ error: 'Use the reception workflow to change a paid stay.' });
    }
    if (reservation.status==='Hold' && reservation.holdUntil && reservation.holdUntil<=new Date() &&
        !['Cancelled','Rejected'].includes(newStatus)) return res.status(409).json({error:'This hold has expired.'});
    const completing = reservation.status === 'Checked-Out' && newStatus === 'Completed';
    if (!completing && (!['Pending', 'Sent', 'Hold', 'Confirmed'].includes(reservation.status) ||
        (newStatus && !['Pending', 'Sent', 'Hold', 'Confirmed', 'Rejected', 'Cancelled'].includes(newStatus)) ||
        (!['Cancelled', 'Rejected'].includes(newStatus) &&
          ['CANCELLED', 'REJECTED', 'REJECTED_UNAVAILABLE'].includes(newConfirmationStage)))) {
      return res.status(409).json({ error: 'A status override cannot reopen released inventory or replace check-in or checkout.' });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    const employeeName = req.user?.name || req.user?.assignedName || req.user?.email || 'Operations Manager';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Managerial State Override',
      user: employeeName,
      details: `Override applied: Status [${reservation.status} -> ${newStatus || reservation.status}], Lifecycle [${reservation.lifecycleStatus || 'N/A'} -> ${newLifecycleStatus || 'N/A'}], Stage [${reservation.confirmationStage || 'N/A'} -> ${newConfirmationStage || 'N/A'}]. Reason: "${reason.trim()}"`
    });

    const updateData: any = { auditLogs: JSON.stringify(history) };
    if (newStatus) updateData.status = newStatus;
    if (newStatus==='Hold' && !reservation.holdUntil) updateData.holdUntil = new Date(Date.now()+holdMinutes()*60000);
    if (newLifecycleStatus) updateData.lifecycleStatus = newLifecycleStatus;
    if (newConfirmationStage) updateData.confirmationStage = newConfirmationStage;

    const updated = ['Cancelled', 'Rejected'].includes(newStatus)
      ? await recordHotelResponse(reservation, {
          ...updateData,
          confirmationStage: newStatus === 'Cancelled' ? 'CANCELLED' : 'REJECTED_UNAVAILABLE',
          lifecycleStatus: newStatus === 'Cancelled' ? 'CANCELLED' : 'HOTEL_DECLINED',
          respondedAt: new Date(), respondedBy: employeeName,
        })
      : await p.hotelReservation.update({
          where: { id, updatedAt: reservation.updatedAt }, data: updateData, include: { hotel: reservationHotel, inquiry: true, emailDispatches: true },
        });
    if (!updated) return res.status(409).json({ error: 'The reservation has changed or is closed.' });

    emitReservationRealtime(
      req,
      {
        type: 'STATUS_OVERRIDE',
        message: `Reservation ${reservation.bookingReference || reservation.id} state overridden by ${employeeName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    res.status(500).json({ error: 'Failed to apply status override' });
  }
};
