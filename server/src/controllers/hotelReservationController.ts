import { Request, Response } from 'express';
import crypto from 'crypto';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/authMiddleware';
import { notificationService } from '../services/notificationService';
import { withStrictTenantScope, canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import { publishHospitalityEvent } from '../lib/hospitalityRealtime';
import { canAccessScopedHotel, parsePermittedHotelIds, resolveScopedHotelWhere } from '../lib/propertyScope';
import {
  InventoryConflictError,
  releaseHotelInventory,
  reserveHotelInventoryOrThrow,
} from '../lib/inventoryExchange';

// Helper to compute nights between check-in and check-out
const calculateNights = (checkInStr: string, checkOutStr: string): number => {
  const checkIn = new Date(checkInStr);
  const checkOut = new Date(checkOutStr);
  const diffTime = checkOut.getTime() - checkIn.getTime();
  return Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
};

// Helper to detect conflicts (overlapping bookings for the same guest at the same hotel)
const checkDuplicateConflict = async (hotelId: string, guestName: string, checkInStr: string, checkOutStr: string, excludeId?: string) => {
  const checkIn = new Date(checkInStr);
  const checkOut = new Date(checkOutStr);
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
          { destination: { contains: searchStr, mode: 'insensitive' } }
        ]
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const reservations = await p.hotelReservation.findMany({
      where: withStrictTenantScope(where, req.tenantId),
      include: {
        hotel: true,
        inquiry: true,
        emailDispatches: {
          orderBy: { createdAt: 'desc' },
          take: 5
        }
      },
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
      include: {
        hotel: true,
        inquiry: true
      }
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
  publishHospitalityEvent('reservation-updated', eventPayload, {
    io: req.io,
    tenantId: targetTenantId,
    hotelId: targetHotelId,
  });
  publishHospitalityEvent('new-system-event', eventPayload, {
    io: req.io,
    tenantId: targetTenantId,
    hotelId: targetHotelId,
  });
  if (targetHotelId) {
    publishHospitalityEvent('hotel-crs-inquiry', eventPayload, {
      io: req.io,
      tenantId: targetTenantId,
      hotelId: targetHotelId,
    });
    publishHospitalityEvent('booking-updated', eventPayload, {
      io: req.io,
      tenantId: targetTenantId,
      hotelId: targetHotelId,
    });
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
      idempotencyKey,
      assignedEmployeeName,
      assignedEmployeeCode,
      dispatchEmailImmediately
    } = req.body;

    if (!hotelId || !guestName || !checkIn || !checkOut) {
      return res.status(400).json({ error: 'hotelId, guestName, checkIn, and checkOut are required.' });
    }
    const parsedCheckIn = new Date(checkIn);
    const parsedCheckOut = new Date(checkOut);
    if (isNaN(parsedCheckIn.getTime()) || isNaN(parsedCheckOut.getTime()) || parsedCheckOut <= parsedCheckIn) {
      return res.status(400).json({ error: 'Check-out date must be after check-in date.' });
    }

    // Idempotency check: if reservation already exists with this key, return it
    if (idempotencyKey) {
      const existingKeyRes = await p.hotelReservation.findUnique({
        where: { idempotencyKey },
        include: {
          hotel: true,
          inquiry: true,
          emailDispatches: { orderBy: { createdAt: 'desc' } }
        }
      });
      if (existingKeyRes) {
        if (!canAccessTenantRecord(req, existingKeyRes.organizationId)) {
          return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation access denied' });
        }
        return res.status(200).json(existingKeyRes);
      }
    }

    const nights = calculateNights(checkIn, checkOut);
    const rooms = Math.max(1, Number(roomsCount) || 1);
    const cRate = Number(agreedWholesaleRate) || Number(contractRate) || 0;
    const sPrice = Number(seasonalPricing) || 0;
    const commRate = Number(commissionRate) || 0;
    const grossTotal = Number(totalAmount) || 0;

    // Fetch hotel partner details for reception contact autofill + tenant check
    const hotelRecord = await p.hotel.findUnique({ where: { id: hotelId } });
    if (!hotelRecord) {
      return res.status(404).json({ error: 'Selected hotel property not found.' });
    }
    if (!canAccessTenantRecord(req, hotelRecord.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel booking denied' });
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
    const employeeCode = assignedEmployeeCode || req.user?.accessKey || req.user?.code || 'KC-OPS-01';

    // Initial audit log
    const auditLogs = JSON.stringify([
      {
        timestamp: new Date().toISOString(),
        action: 'Reservation Dispatched to Hotel',
        user: employeeName,
        details: `Voucher reference ${generatedRef} dispatched to ${hotelRecord?.name || 'Hotel'} (${receptionContact}). Target: ${receptionEmail || 'Desk'}. Deadline: ${deadline.toLocaleString()}.`
      }
    ]);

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

    const initialLifecycle = (receptionEmail && dispatchEmailImmediately !== false) ? 'SENT_TO_HOTEL' : 'NEW';
    const checkInDate = new Date(checkIn);
    const checkOutDate = new Date(checkOut);

    const reservation = await p.$transaction(async (tx: any) => {
      await reserveHotelInventoryOrThrow(tx, {
        hotelId,
        hotelName: hotelRecord?.name,
        roomType: roomType || 'Standard Category',
        checkIn: checkInDate,
        checkOut: checkOutDate,
        roomsCount: rooms,
        rateHoldCodeOrId: req.body?.rateHoldId || req.body?.holdId || null,
      });

      return tx.hotelReservation.create({
        data: {
          inquiryId: inquiryId || null,
          hotelId,
          guestName,
          guestEmail: guestEmail || null,
          guestPhone: guestPhone || null,
          checkIn: checkInDate,
          checkOut: checkOutDate,
          roomType: roomType || 'Standard Category',
          roomsCount: rooms,
          adults: Number(adults) || 2,
          children: Number(children) || 0,
          childrenAges: childrenAges || null,
          mealPlan: mealPlan || 'EP',
          specialRequests: specialRequests || null,
          status: status || (receptionEmail && dispatchEmailImmediately !== false ? 'Sent' : 'Pending'),
          confirmationStage: 'PENDING_RESPONSE',
          lifecycleStatus: initialLifecycle,
          paymentStatus: paymentStatus || 'Unpaid',
          bookingReference: generatedRef,
          holdUntil: holdUntil ? new Date(holdUntil) : null,
          contractRate: cRate,
          seasonalPricing: sPrice,
          commissionRate: commRate,
          totalAmount: grossTotal,
          profitMargin: profit,
          hotelDues: hotelDues,
          createdById: validUserId,
          agentName: agentName || employeeName,
          assignedEmployeeName: employeeName,
          assignedEmployeeCode: employeeCode,
          destination: destination || hotelRecord?.location || 'Kashmir',
          travelAgent: travelAgent || null,
          bookingSource: bookingSource || 'B2B_PORTAL',
          bedConfiguration: bedConfiguration || 'Standard Bedding',
          requestedTariff: Number(requestedTariff) || cRate,
          agreedWholesaleRate: cRate,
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
          auditLogs,
          organizationId: resolveWriteTenantId(req)
        },
        include: {
          hotel: true,
          inquiry: true,
          emailDispatches: true
        }
      });
    });

    // Auto-dispatch email to hotel reception if email provided and not explicitly disabled
    if (receptionEmail && dispatchEmailImmediately !== false) {
      try {
        const referer = req.headers.referer || req.headers.origin || 'https://kashmir-curators.vercel.app';
        let cleanOrigin = 'https://kashmir-curators.vercel.app';
        try {
          const urlObj = new URL(referer);
          cleanOrigin = urlObj.origin;
        } catch (e) {
          if (referer.startsWith('http')) cleanOrigin = referer;
        }
        const publicUrl = `${cleanOrigin}/hospitality?tab=reception&token=${secureToken}`;

        await notificationService.sendHotelReservationRequest(reservation, publicUrl, idempotencyKey);
      } catch (emailErr: any) {
        console.error('[ReservationsController] Immediate email dispatch error:', emailErr.message);
      }
    }

    emitReservationRealtime(
      req,
      {
        type: 'CREATE',
        message: `New reservation voucher ${generatedRef} for ${guestName} dispatched to ${hotelRecord?.name || 'hotel'}`,
        booking: { ...reservation, entityType: 'reservation' },
      },
      reservation.hotelId,
      reservation.organizationId
    );

    res.status(201).json({
      ...reservation,
      hasConflict
    });
  } catch (error: any) {
    if (error instanceof InventoryConflictError || error?.code === 'INVENTORY_CONFLICT') {
      return res.status(409).json({
        error: error.message,
        code: 'INVENTORY_CONFLICT',
        details: error.details,
      });
    }
    console.error('[ReservationsController] Creation error:', error);
    res.status(500).json({ error: error.message || 'Failed to create reservation' });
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
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation modification denied' });
    }

    const updateData: any = {};
    const logEntries: any[] = [];
    const username = req.user?.name || req.user?.email || 'Operations Desk';

    if (status && status !== existing.status) {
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
    if (roomsCount !== undefined) updateData.roomsCount = Math.max(1, Number(roomsCount) || 1);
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
      const checkIn = req.body.checkIn ? new Date(req.body.checkIn) : new Date(existing.checkIn);
      const checkOut = req.body.checkOut ? new Date(req.body.checkOut) : new Date(existing.checkOut);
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

    const updated = await p.$transaction(async (tx: any) => {
      const wasActive = !['Cancelled', 'Rejected'].includes(String(existing.status || ''));
      const willRelease = ['Cancelled', 'Rejected'].includes(String(updateData.status || ''));
      if (wasActive && willRelease) {
        await releaseHotelInventory(tx, {
          hotelId: existing.hotelId,
          roomType: existing.roomType,
          checkIn: new Date(existing.checkIn),
          checkOut: new Date(existing.checkOut),
          roomsCount: existing.roomsCount,
        });
      }
      return tx.hotelReservation.update({
        where: { id },
        data: updateData,
        include: {
          hotel: true,
          inquiry: true
        }
      });
    });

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
    console.error('[ReservationsController] Update error:', error);
    res.status(500).json({ error: 'Failed to update reservation' });
  }
};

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
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation modification denied' });
    }

    let history = [];
    try {
      history = JSON.parse(existing.auditLogs || '[]');
    } catch (e) {
      history = [];
    }

    const username = respondedBy || req.user?.name || req.user?.email || 'Operations Desk';
    const resolvedCrs = hotelConfirmationNumber || existing.hotelConfirmationNumber || null;
    const resolvedRef = bookingReference || hotelConfirmationNumber || existing.bookingReference;
    const nights = calculateNights(existing.checkIn, existing.checkOut);
    const rooms = Number(confirmedRoomsCount) || existing.roomsCount || 1;
    const tariff = confirmedTariff !== undefined ? Number(confirmedTariff) : Number(existing.contractRate || 0);
    const recalculatedDues = tariff > 0 ? tariff * rooms * nights : existing.hotelDues;

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Confirmed',
      user: username,
      details: `Reservation confirmed by Hotel. Reference: ${resolvedCrs || resolvedRef || 'N/A'}${receptionNotes ? `. Notes: ${receptionNotes}` : ''}`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
        lifecycleStatus: 'HOTEL_CONFIRMED',
        bookingReference: resolvedRef,
        hotelConfirmationNumber: resolvedCrs,
        confirmedRoomType: confirmedRoomType || existing.confirmedRoomType || existing.roomType,
        confirmedRoomsCount: rooms,
        confirmedTariff: confirmedTariff !== undefined ? tariff : existing.confirmedTariff,
        confirmedMealPlan: confirmedMealPlan || existing.confirmedMealPlan || existing.mealPlan,
        receptionNotes: receptionNotes !== undefined ? receptionNotes : existing.receptionNotes,
        respondedAt: new Date(),
        respondedBy: username,
        contractRate: tariff > 0 ? tariff : existing.contractRate,
        hotelDues: recalculatedDues,
        auditLogs: JSON.stringify(history)
      },
      include: {
        hotel: true,
        inquiry: true
      }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Hotel Reservation CONFIRMED for ${updated.guestName}`,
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

// Simulate quote dispatch to hotel partner (via email or WhatsApp)
export const simulateSendQuote = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { channel } = req.body; // 'email' | 'whatsapp'

    const existing = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: true }
    });
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant quote dispatch denied' });
    }

    let history = [];
    try {
      history = JSON.parse(existing.auditLogs || '[]');
    } catch (e) {
      history = [];
    }

    const username = req.user?.name || req.user?.email || 'Operations Desk';
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Request Dispatched',
      user: username,
      details: `Reservation quote request transmitted to ${existing.hotel.name} via ${channel || 'Operations Link'}.`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        status: 'Sent',
        auditLogs: JSON.stringify(history)
      },
      include: {
        hotel: true,
        inquiry: true
      }
    });

    // Send actual email if channel is email
    if (channel === 'email') {
      const referer = req.headers.referer || req.headers.origin || 'https://kashmir-connect-main.vercel.app';
      let cleanOrigin = 'https://kashmir-connect-main.vercel.app';
      try {
        const urlObj = new URL(referer);
        cleanOrigin = urlObj.origin;
      } catch (e) {
        if (referer.startsWith('http')) {
          cleanOrigin = referer;
        }
      }
      const publicUrl = `${cleanOrigin}/hotel/confirm/${existing.id}`;
      console.log(`[Hotel Automation] Dispatching actual request email for reservation ${existing.id} to URL: ${publicUrl}`);
      await notificationService.sendHotelReservationRequest(updated, publicUrl);
    }

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Quote request sent to hotel: ${existing.hotel.name} for ${updated.guestName}`,
        booking: { ...updated, entityType: 'reservation' },
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: `Quote successfully dispatched via ${channel || 'email'}.`,
      reservation: updated
    });
  } catch (error: any) {
    console.error('[ReservationsController] Send request error:', error);
    res.status(500).json({ error: 'Failed to dispatch quote' });
  }
};

// Delete a B2B reservation
export const deleteReservation = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.hotelReservation.findUnique({ 
      where: { id },
      include: { hotel: true }
    });
    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation deletion denied' });
    }

    // Atomic transaction: free linked physical hotelRoom, release allotments, and delete reservation together
    await p.$transaction(async (tx: any) => {
      if (!['Cancelled', 'Rejected'].includes(String(existing.status || ''))) {
        await releaseHotelInventory(tx, {
          hotelId: existing.hotelId,
          roomType: existing.roomType,
          checkIn: new Date(existing.checkIn),
          checkOut: new Date(existing.checkOut),
          roomsCount: existing.roomsCount,
        });
      }
      await tx.hotelRoom.updateMany({
        where: { currentReservationId: id },
        data: {
          currentReservationId: null,
          status: 'AVAILABLE',
          operationalStatus: 'AVAILABLE_CLEAN'
        }
      });
      await tx.hotelReservation.delete({ where: { id } });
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
    include: { hotel: true },
  });
};

const maskPhoneForPublicView = (phone?: string | null): string | null => {
  if (!phone) return null;
  const trimmed = String(phone).trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
};

// Retrieve reservation details for secure public web confirmations
export const getPublicReservation = async (req: Request, res: Response) => {
  try {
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

    const updated = await p.hotelReservation.update({
      where: { id: existing.id },
      data: {
        confirmationStage: 'AVAILABILITY_CONFIRMED',
        respondedAt: new Date(),
        respondedBy: receptionistName || existing.receptionContact || 'Hotel Reception',
        receptionNotes: notes || existing.receptionNotes,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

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
      reservation: updated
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

    if (!hotelConfirmationNumber) {
      return res.status(400).json({ error: 'Hotel Booking Confirmation Reference is required' });
    }

    const existing = await findPublicReservationByLookup(p, lookupKey);

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (existing.tokenExpiresAt && new Date() > new Date(existing.tokenExpiresAt)) {
      return res.status(410).json({ error: 'Confirmation link has expired. Please contact Kashmir Curators.' });
    }

    const nights = calculateNights(existing.checkIn, existing.checkOut);
    const rooms = Number(confirmedRoomsCount) || existing.roomsCount || 1;
    const tariff = Number(confirmedTariff) || existing.contractRate || 0;
    const recalculatedDues = tariff * rooms * nights;

    let history = [];
    try { history = JSON.parse(existing.auditLogs || '[]'); } catch (e) { history = []; }

    const responder = respondedBy || existing.receptionContact || 'Hotel Reception Manager';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Final Hotel Booking Confirmed',
      user: responder,
      details: `Guaranteed booking confirmed by hotel reception. Hotel Ref: ${hotelConfirmationNumber}. Rate: ₹${tariff}/night. Meal Plan: ${confirmedMealPlan || existing.mealPlan}. Notes: ${receptionNotes || 'Confirmed as requested.'}`
    });

    const updated = await p.hotelReservation.update({
      where: { id: existing.id },
      data: {
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
        hotelConfirmationNumber,
        bookingReference: hotelConfirmationNumber,
        confirmedRoomType: confirmedRoomType || existing.roomType,
        confirmedRoomsCount: rooms,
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
      },
      include: { hotel: true, inquiry: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'HOTEL_CONFIRMED',
        message: `Hotel ${updated.hotel.name} confirmed reservation ${hotelConfirmationNumber} for ${updated.guestName}!`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: 'Reservation booking successfully confirmed and guaranteed.',
      reservation: updated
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

    const updated = await p.hotelReservation.update({
      where: { id: existing.id },
      data: {
        confirmationStage: 'ALTERNATIVE_OFFERED',
        alternativeRoomType: alternativeRoomType || null,
        alternativeTariff: alternativeTariff ? Number(alternativeTariff) : null,
        alternativeDates: alternativeDates || null,
        alternativeNotes: alternativeNotes || null,
        respondedAt: new Date(),
        respondedBy: responder,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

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
      reservation: updated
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

    const updated = await p.hotelReservation.update({
      where: { id: existing.id },
      data: {
        status: 'Rejected',
        confirmationStage: 'REJECTED_UNAVAILABLE',
        rejectionReason: reason || 'Rooms unavailable for requested dates',
        respondedAt: new Date(),
        respondedBy: responder,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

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

    res.json({ success: true, message: 'Reservation decline recorded successfully', reservation: updated });
  } catch (error: any) {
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

    if (!question) {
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

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Clarification Requested by Hotel Reception',
      user: responder,
      details: `Hotel inquiry: "${question}"`
    });

    const updated = await p.hotelReservation.update({
      where: { id: existing.id },
      data: {
        clarificationRequest: question,
        respondedAt: new Date(),
        respondedBy: responder,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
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
      reservation: updated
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
      include: { hotel: true }
    });

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation access denied' });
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

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
        roomType: newRoomType,
        contractRate: newRate,
        hotelDues: recalculatedDues,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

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
      include: { hotel: true }
    });

    if (!existing) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant token regeneration denied' });
    }

    const newToken = crypto.randomBytes(32).toString('hex');
    const hours = Number(extendHours) || 48;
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
      where: { id },
      data: {
        secureToken: newToken,
        tokenExpiresAt: newExpiry,
        confirmationDeadline: newDeadline,
        confirmationStage: existing.confirmationStage === 'EXPIRED' ? 'PENDING_RESPONSE' : existing.confirmationStage,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Secure reception token regenerated for ${updated.guestName}`,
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

// 8. Send / Resend Reception Portal Email (Authenticated)
export const sendReceptionEmail = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const { recipientEmail } = req.body;

    const reservation = await p.hotelReservation.findUnique({
      where: { id },
      include: { hotel: true }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email dispatch denied' });
    }

    const targetEmail = recipientEmail || reservation.receptionEmail || reservation.hotel.contactEmail;
    if (!targetEmail) {
      return res.status(400).json({ error: 'No reception email found. Please provide an email address.' });
    }

    const referer = req.headers.referer || req.headers.origin || 'https://kashmir-connect-main.vercel.app';
    let cleanOrigin = 'https://kashmir-connect-main.vercel.app';
    try {
      const urlObj = new URL(referer);
      cleanOrigin = urlObj.origin;
    } catch (e) {
      if (referer.startsWith('http')) cleanOrigin = referer;
    }

    const tokenOrId = reservation.secureToken || reservation.id;
    const publicUrl = `${cleanOrigin}/hotel/confirm/${tokenOrId}`;

    await notificationService.sendHotelReservationRequest(reservation, publicUrl);

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }

    const employeeName = req.user?.name || req.user?.email || 'Operations Desk';

    history.push({
      timestamp: new Date().toISOString(),
      action: 'Reception Email Dispatched',
      user: employeeName,
      details: `Confirmation portal link emailed to ${targetEmail}.`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        receptionEmail: targetEmail,
        status: reservation.status === 'Pending' ? 'Sent' : reservation.status,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Reception confirmation email dispatched to ${targetEmail}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: `Reservation portal email successfully dispatched to ${targetEmail}`,
      publicUrl
    });
  } catch (error: any) {
    console.error('[ReservationsController] Send reception email error:', error);
    res.status(500).json({ error: 'Failed to send reception portal email' });
  }
};

// Check-In Guest with identity verification and room occupancy transition
export const checkInGuest = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { assignedRoomNumber, guestIdType, guestIdNumber } = req.body;
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant check-in denied' });
    }

    let roomRecord = null;
    if (assignedRoomNumber) {
      roomRecord = await p.hotelRoom.findFirst({
        where: { hotelId: reservation.hotelId, roomNumber: assignedRoomNumber }
      });

      if (!roomRecord) {
        const totalPropertyRooms = await p.hotelRoom.count({
          where: { hotelId: reservation.hotelId }
        });
        if (totalPropertyRooms > 0) {
          return res.status(400).json({ error: `Room ${assignedRoomNumber} is unavailable or does not exist at this property.` });
        }
      }

      if (roomRecord) {
        if (roomRecord.status === 'MAINTENANCE' || roomRecord.operationalStatus === 'UNDER_MAINTENANCE') {
          return res.status(400).json({ error: `Room ${assignedRoomNumber} is currently under maintenance. Please assign an available clean room.` });
        }
        if (roomRecord.housekeeping === 'DIRTY') {
          return res.status(400).json({ error: `Room ${assignedRoomNumber} is dirty. Housekeeping must clean the room before check-in.` });
        }
      }
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Guest Checked-In',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Checked-in to Room ${assignedRoomNumber || 'Allocated'}. ID: ${guestIdType || 'Verified'} - ${guestIdNumber || 'Verified'}`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        status: 'Checked-In',
        lifecycleStatus: 'GUEST_CHECKED_IN',
        checkInTime: new Date(),
        assignedRoomId: roomRecord ? roomRecord.id : undefined,
        assignedRoomNumber: assignedRoomNumber || reservation.assignedRoomNumber,
        guestIdType: guestIdType || reservation.guestIdType,
        guestIdNumber: guestIdNumber || reservation.guestIdNumber,
        guestIdVerified: true,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

    if (roomRecord) {
      await p.hotelRoom.update({
        where: { id: roomRecord.id },
        data: {
          status: 'OCCUPIED',
          operationalStatus: 'OCCUPIED',
          currentReservationId: id
        }
      });
      publishHospitalityEvent(
        'room-updated',
        { type: 'UPDATE', hotelId: reservation.hotelId, roomId: roomRecord.id },
        { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
      );
    }

    emitReservationRealtime(
      req,
      {
        type: 'GUEST_CHECKED_IN',
        message: `${reservation.guestName} checked in to Room ${assignedRoomNumber || ''}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to check in guest' });
  }
};

// Check-Out Guest with automatic housekeeping turnover task
export const checkOutGuest = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const p = prisma as any;

    const reservation = await p.hotelReservation.findUnique({ where: { id } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant check-out denied' });
    }

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Guest Checked-Out',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Checked-out from Room ${reservation.assignedRoomNumber || 'assigned'}. Turnover cleaning scheduled.`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        status: 'Checked-Out',
        checkOutTime: new Date(),
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

    if (reservation.assignedRoomNumber) {
      const room = await p.hotelRoom.findFirst({
        where: { hotelId: reservation.hotelId, roomNumber: reservation.assignedRoomNumber }
      });
      if (room) {
        await p.hotelRoom.update({
          where: { id: room.id },
          data: {
            status: 'AVAILABLE',
            operationalStatus: 'AVAILABLE_DIRTY',
            housekeeping: 'DIRTY',
            currentReservationId: null
          }
        });

        await p.housekeepingTask.create({
          data: {
            hotelId: reservation.hotelId,
            roomNumber: reservation.assignedRoomNumber,
            taskType: 'TURNOVER',
            priority: 'HIGH',
            status: 'DIRTY',
            notes: `Turnover cleaning post checkout for ${reservation.guestName}`
          }
        });

        publishHospitalityEvent(
          'room-updated',
          { type: 'UPDATE', hotelId: reservation.hotelId, roomId: room.id },
          { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
        );
        publishHospitalityEvent(
          'housekeeping-updated',
          { type: 'CREATE', hotelId: reservation.hotelId, roomNumber: reservation.assignedRoomNumber },
          { io: req.io, tenantId: reservation.organizationId, hotelId: reservation.hotelId }
        );
      }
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
    res.status(500).json({ error: error.message || 'Failed to check out guest' });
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
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room assignment denied' });
    }

    const roomRecord = roomId
      ? await p.hotelRoom.findFirst({
          where: { id: String(roomId), hotelId: reservation.hotelId }
        })
      : await p.hotelRoom.findFirst({
          where: { hotelId: reservation.hotelId, roomNumber }
        });

    const resolvedRoomNumber = roomRecord?.roomNumber || roomNumber;
    if (!roomRecord) {
      return res.status(404).json({ error: `Room ${resolvedRoomNumber || roomId || ''} does not exist at this property.` });
    }
    if (roomRecord.status === 'MAINTENANCE' || roomRecord.operationalStatus === 'UNDER_MAINTENANCE') {
      return res.status(400).json({ error: `Room ${resolvedRoomNumber} is currently under maintenance.` });
    }

    if (reservation.assignedRoomId && reservation.assignedRoomId !== roomRecord.id) {
      await p.hotelRoom.updateMany({
        where: { id: reservation.assignedRoomId, currentReservationId: id },
        data: {
          currentReservationId: null,
          status: 'AVAILABLE',
          operationalStatus: 'AVAILABLE_CLEAN'
        }
      });
    }

    const isCheckedIn = reservation.status === 'Checked-In';
    await p.hotelRoom.update({
      where: { id: roomRecord.id },
      data: {
        currentReservationId: id,
        status: isCheckedIn ? 'OCCUPIED' : roomRecord.status,
        operationalStatus: isCheckedIn ? 'OCCUPIED' : 'RESERVED'
      }
    });

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Room Assigned / Changed',
      user: req.user?.name || req.user?.email || 'Front Desk',
      details: `Room changed to ${resolvedRoomNumber}`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        assignedRoomId: roomRecord.id,
        assignedRoomNumber: resolvedRoomNumber,
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true }
    });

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
    res.status(500).json({ error: error.message });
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
      include: { hotel: true }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant voucher dispatch denied' });
    }

    const targetEmail = recipientEmail || reservation.guestEmail;
    if (!targetEmail) {
      return res.status(400).json({ error: 'Guest email address is required to dispatch voucher.' });
    }

    const referer = req.headers.referer || req.headers.origin || 'https://kashmir-curators.vercel.app';
    let cleanOrigin = 'https://kashmir-curators.vercel.app';
    try {
      const urlObj = new URL(referer);
      cleanOrigin = urlObj.origin;
    } catch (e) {
      if (referer.startsWith('http')) cleanOrigin = referer;
    }

    const tokenOrId = reservation.secureToken || reservation.id;
    const voucherUrl = `${cleanOrigin}/hotel/confirm/${tokenOrId}?view=voucher`;
    const employeeName = req.user?.name || req.user?.assignedName || req.user?.email || 'Operations Officer';

    const dispatchResult = await notificationService.sendGuestBookingVoucher(
      { ...reservation, guestEmail: targetEmail },
      voucherUrl
    );

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: 'Guest Booking Voucher Dispatched',
      user: employeeName,
      details: `Official guest voucher dispatched to ${targetEmail}. Provider: ${(dispatchResult as any)?.provider || 'SYSTEM'}. Message ID: ${(dispatchResult as any)?.messageId || 'N/A'}.${customNotes ? ` Notes: "${customNotes}"` : ''}`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: {
        guestEmail: targetEmail,
        guestVoucherDispatched: true,
        guestVoucherDispatchedAt: new Date(),
        voucherApprovedBy: employeeName,
        voucherApprovedAt: new Date(),
        lifecycleStatus: 'VOUCHER_SENT',
        auditLogs: JSON.stringify(history)
      },
      include: { hotel: true, inquiry: true, emailDispatches: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'VOUCHER_DISPATCHED',
        message: `Official booking voucher for ${updated.guestName} dispatched to ${targetEmail}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: true,
      message: `Booking voucher successfully dispatched to ${targetEmail}!`,
      dispatchResult,
      reservation: updated
    });
  } catch (error: any) {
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
      include: { hotel: true }
    });

    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email resend denied' });
    }

    const referer = req.headers.referer || req.headers.origin || 'https://kashmir-curators.vercel.app';
    let cleanOrigin = 'https://kashmir-curators.vercel.app';
    try {
      const urlObj = new URL(referer);
      cleanOrigin = urlObj.origin;
    } catch (e) {
      if (referer.startsWith('http')) cleanOrigin = referer;
    }
    const publicUrl = `${cleanOrigin}/hospitality?tab=reception&token=${reservation.secureToken || reservation.id}`;
    const voucherUrl = `${cleanOrigin}/hotel/confirm/${reservation.secureToken || reservation.id}?view=voucher`;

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
          voucherUrl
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

    let history = [];
    try { history = JSON.parse(reservation.auditLogs || '[]'); } catch (e) { history = []; }
    history.push({
      timestamp: new Date().toISOString(),
      action: `Email Dispatched (${emailType || 'CONFIRMATION_REQUEST'})`,
      user: employeeName,
      details: `Dispatched to ${recipientEmail || reservation.receptionEmail || reservation.guestEmail}. Provider: ${result?.provider || 'SYSTEM'}. Status: ${result?.success ? 'Delivered' : 'Failed'}`
    });

    const updated = await p.hotelReservation.update({
      where: { id },
      data: { auditLogs: JSON.stringify(history) },
      include: { hotel: true, inquiry: true, emailDispatches: true }
    });

    emitReservationRealtime(
      req,
      {
        type: 'UPDATE',
        message: `Email (${emailType || 'CONFIRMATION_REQUEST'}) dispatched for ${reservation.guestName}`,
        booking: { ...updated, entityType: 'reservation' }
      },
      updated.hotelId,
      updated.organizationId
    );

    res.json({
      success: result?.success ?? true,
      message: `Email dispatch processed successfully. Provider: ${result?.provider}`,
      result
    });
  } catch (error: any) {
    console.error('[ReservationsController] Resend email error:', error);
    res.status(500).json({ error: error.message || 'Failed to dispatch email' });
  }
};

// Retrieve email delivery logs for reservation
export const getReservationEmailLogs = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const reservation = await p.hotelReservation.findUnique({ where: { id }, select: { id: true, organizationId: true } });
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant email logs access denied' });
    }
    const logs = await p.emailDispatchRecord.findMany({
      where: { reservationId: id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(logs);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve email dispatch logs' });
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
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant status override denied' });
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
    if (newLifecycleStatus) updateData.lifecycleStatus = newLifecycleStatus;
    if (newConfirmationStage) updateData.confirmationStage = newConfirmationStage;

    const updated = await p.hotelReservation.update({
      where: { id },
      data: updateData,
      include: { hotel: true, inquiry: true, emailDispatches: true }
    });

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
    res.status(500).json({ error: error.message || 'Failed to apply status override' });
  }
};
