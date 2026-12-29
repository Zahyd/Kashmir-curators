import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { conflictBody } from '../lib/inventoryPolicy';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { authenticateSseStream } from '../lib/sseTickets';
import { realtimeBus } from '../lib/realtimeBus';
import { getDriverIdentityForUser } from '../lib/driverIdentity';
import { addDriverSseClient, broadcastDriverEvent } from '../lib/driverRealtime';
import { parseCabFeaturesArray } from '../lib/cabBackfill';
import { emitPermissionSync } from '../lib/portalAccess';
import {
  DEFAULT_TENANT_ID,
  withStrictTenantScope,
  withTenantScope,
  canAccessTenantRecord,
  buildTenantNotificationUserId,
} from '../lib/tenant';

const router = Router();
const p = prisma as any;

const driverOrOps = authorizeRoles('admin', 'director', 'operations', 'driver');
const adminOrOps = authorizeRoles('admin', 'director', 'operations');

const DEFAULT_RATE_CARD = {
  airportTransfer: 1200,
  railwayTransfer: 1400,
  gulmargTransfer: 2800,
  pahalgamTransfer: 3400,
  sonamargTransfer: 3800,
  doodhpathriTransfer: 2400,
  localSightseeing: 2200,
  snowChainSurcharge: 1000,
  snowChainActive: true,
  heaterSurcharge: 300,
  heaterActive: true,
  nightSurcharge: 500,
};

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getActiveIo(req?: Request) {
  return (req as any)?.io || realtimeBus.getIo() || null;
}

function emitSocketAndSse(
  req: Request,
  eventType: string,
  payload: Record<string, any>,
  options?: {
    driverUserId?: string | null;
    driverProfileId?: string | null;
    touristUserId?: string | null;
    tenantId?: string | null;
    notifyPublicCabs?: boolean;
  }
) {
  const activeIo = getActiveIo(req);
  const tenantId = options?.tenantId ?? payload?.tenantId ?? null;

  if (activeIo) {
    const isTargeted = Boolean(options?.driverUserId || options?.driverProfileId || payload?.driverId);
    if (!isTargeted) {
      if (!tenantId || tenantId === DEFAULT_TENANT_ID) {
        activeIo.to('driver-room').emit(eventType, payload);
        activeIo.to(`driver-tenant-${DEFAULT_TENANT_ID}`).emit(eventType, payload);
      } else {
        activeIo.to(`driver-tenant-${tenantId}`).emit(eventType, payload);
        activeIo.to(`tenant-${tenantId}`).emit(eventType, payload);
      }
    }
    if (payload?.driverId) {
      activeIo.to(`driver-${payload.driverId}`).emit(eventType, payload);
    }
    if (options?.driverUserId && options.driverUserId !== payload?.driverId) {
      activeIo.to(`driver-${options.driverUserId}`).emit(eventType, payload);
      activeIo.to(`user-${options.driverUserId}`).emit(eventType, payload);
    }
    if (options?.touristUserId) {
      activeIo.to(`user-${options.touristUserId}`).emit(eventType, payload);
    }
    if (options?.notifyPublicCabs) {
      activeIo.to('cabs-public').emit('live-drivers-updated', { type: eventType, ...payload });
    }
  }

  realtimeBus.publish(eventType, payload, { io: activeIo, tenantId });
  realtimeBus.publish(
    'new-system-event',
    {
      type: eventType.toUpperCase(),
      message: `Fleet operational event: ${eventType}`,
      payload,
    },
    { io: activeIo, tenantId }
  );

  broadcastDriverEvent(
    eventType,
    payload,
    options?.driverUserId || options?.driverProfileId
      ? {
          targetUserIds: options?.driverUserId ? [options.driverUserId] : undefined,
          targetDriverProfileIds: options?.driverProfileId ? [options.driverProfileId] : undefined,
          includeStaff: true,
          tenantId,
        }
      : { tenantId }
  );
}

function serializeVehicleForDriver(cab: any) {
  const complianceDocs = safeJsonParse<Record<string, string>>(cab.complianceDocs, {});
  const rateCard = safeJsonParse<Record<string, any> | null>(cab.rateCard, null);
  return {
    id: cab.id,
    model: cab.name,
    name: cab.name,
    type: cab.type,
    plateNumber: cab.plateNumber || 'PENDING-PLATE',
    capacity: cab.capacity ?? 6,
    luggageCapacity: cab.luggageCapacity ?? 4,
    pricePerKm: cab.pricePerKm ?? 20,
    basePrice: cab.basePrice ?? 1500,
    image: cab.image || '',
    features: parseCabFeaturesArray(cab.features, cab.type),
    isActive: Boolean(cab.isActive),
    snowChains: Boolean(cab.snowChains),
    fourWheelDrive: Boolean(cab.fourWheelDrive),
    skiRack: Boolean(cab.skiRack),
    multiDayAvailable: cab.multiDayAvailable !== false,
    rcVerified: Boolean(cab.rcVerified),
    permitVerified: Boolean(cab.permitVerified),
    insuranceValid: cab.insuranceValid !== false,
    unionVerified: Boolean(cab.unionVerified || cab.verificationStatus === 'APPROVED'),
    verificationStatus: cab.verificationStatus || (cab.isActive ? 'APPROVED' : 'PENDING_APPROVAL'),
    rejectionReason: cab.rejectionReason || undefined,
    unionName: cab.unionName || undefined,
    unionBadgeNumber: cab.unionBadgeNumber || undefined,
    touristPermitNo: cab.touristPermitNo || undefined,
    permitExpiry: cab.permitExpiry || undefined,
    commercialRcNumber: cab.commercialRcNumber || undefined,
    psvBadgeNo: cab.psvBadgeNo || undefined,
    fitnessExpiry: cab.fitnessExpiry || undefined,
    submittedAt: cab.submittedAt ? new Date(cab.submittedAt).toISOString() : undefined,
    approvedAt: cab.approvedAt ? new Date(cab.approvedAt).toISOString() : undefined,
    documents: complianceDocs,
    rateCard: rateCard ? { ...DEFAULT_RATE_CARD, ...rateCard } : undefined,
    driverProfileId: cab.driverProfileId || null,
  };
}

function buildActiveTripPayload(resRecord: any) {
  const telemetry = safeJsonParse<Record<string, any> | null>(resRecord.arrivalTelemetry, null);
  const pickupLower = String(resRecord.pickupLocation || '').toLowerCase();
  const arrivalTelemetry =
    telemetry ||
    (pickupLower.includes('airport') || pickupLower.includes('sxr')
      ? {
          type: 'FLIGHT',
          flightNumber: resRecord.flightNumber || 'Pending',
          airline: resRecord.airline || 'Srinagar SXR Arrival',
          status: 'Arrival Scheduled',
          terminal: 'SXR Arrival Gate',
        }
      : pickupLower.includes('railway') || pickupLower.includes('nowgam')
        ? {
            type: 'TRAIN',
            trainNumber: resRecord.trainNumber || 'Pending',
            trainName: resRecord.trainName || 'Kashmir Rail Arrival',
            status: 'Arrival Scheduled',
            station: 'Nowgam Terminal',
          }
        : {
            type: 'HOTEL',
            propertyName: resRecord.pickupLocation || 'Dal Gate Pickup',
            area: 'Srinagar Valley Sector',
          });

  const stageMap: Record<string, string> = {
    SEARCHING: 'ACCEPTED',
    OFFERED: 'ACCEPTED',
    ALLOCATED: 'ACCEPTED',
    DISPATCHED: 'ACCEPTED',
    AT_PICKUP: 'ARRIVED_AT_PICKUP',
    ON_TRIP: 'STARTED_IN_TRANSIT',
    COMPLETED: 'COMPLETED',
  };

  return {
    id: resRecord.id,
    voucherReference: resRecord.voucherReference,
    passengerName: resRecord.passengerName || resRecord.user?.name || resRecord.inquiry?.customerName || 'Priority Guest',
    passengerPhone: resRecord.passengerPhone || resRecord.user?.phone || resRecord.inquiry?.phone || '',
    travelerCount: resRecord.travelersCount || 2,
    luggageCount: resRecord.luggageCount || 2,
    pickupLocation: resRecord.pickupLocation,
    dropLocation: resRecord.dropLocation,
    distanceKm: resRecord.estimatedDistanceKm || (String(resRecord.dropLocation).toLowerCase().includes('gulmarg') ? 52 : 24),
    estimatedDuration: `${Math.max(20, Number(resRecord.estimatedDurationMin) || 45)} mins`,
    fareAmount: Number(resRecord.agreedFare || resRecord.contractRate || resRecord.totalCost || resRecord.offeredFare || 0),
    counterOfferAmount: resRecord.counterOfferFare || undefined,
    counterOfferReason: resRecord.counterOfferReason || undefined,
    // SECURITY: Boarding PIN is tourist-only; never expose raw securityPin in driver payloads.
    requiresPin: Boolean(resRecord.securityPin),
    arrivalTelemetry,
    status: resRecord.status,
    stage: stageMap[String(resRecord.status).toUpperCase()] || 'ACCEPTED',
    nextTurnInstruction: `Proceed along ${resRecord.pickupLocation} → ${resRecord.dropLocation}`,
  };
}

// ---------------------------------------------------------------------------
// 1. SSE Real-Time Stream (Scoped per Driver/Staff + Unnamed JSON Frames)
// ---------------------------------------------------------------------------
router.get('/stream', authenticateSseStream, driverOrOps, async (req: any, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  const identity = await getDriverIdentityForUser(req.user).catch(() => null);
  const clientId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const removeClient = addDriverSseClient({
    id: clientId,
    res,
    userId: req.user.id,
    role: req.user.role,
    driverProfileId: identity?.driverProfile?.id || req.user.driverProfileId || null,
    tenantId: req.tenantId || null,
  });

  res.write(
    `data: ${JSON.stringify({
      type: 'CONNECTED',
      status: 'STREAM_CONNECTED',
      driverProfileId: identity?.driverProfile?.id || null,
      timestamp: new Date().toISOString(),
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
      removeClient();
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeClient();
  });
});

// ---------------------------------------------------------------------------
// 2. Driver Self-Onboarding KYC Application (Public Sign-up + Auth Apply)
// ---------------------------------------------------------------------------
router.post('/onboard', async (req: Request, res: Response) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      licenseNumber,
      licenseExpiry,
      aadhaar,
      emergencyContact,
      languages,
      experience,
      psvBadgeNumber,
      unionName,
      unionBadgeNumber,
      upiId,
      kycDocuments,
      vehicleRegNo,
      vehicleModel,
      vehicleType,
      capacity,
      snowChains,
      fourWheelDrive,
      skiRack,
      multiDayAvailable,
      commercialRcNumber,
      touristPermitNo,
    } = req.body || {};

    if (!name || !email || !password || !licenseNumber) {
      return res.status(400).json({ error: 'Name, email, password, and driving license number are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await p.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      return res.status(400).json({ error: 'An account with this email already exists' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const normalizedPlate = vehicleRegNo ? String(vehicleRegNo).trim().toUpperCase() : 'PENDING-PLATE';
    const employeeCode = `DRV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const user = await p.user.create({
      data: {
        name: String(name).trim(),
        email: cleanEmail,
        phone: phone ? String(phone).trim() : null,
        password: hashedPassword,
        role: 'driver',
        employeeCode,
        isOnline: false,
      },
    });

    const driverProfile = await p.driverProfile.create({
      data: {
        userId: user.id,
        licenseNumber: String(licenseNumber).trim().toUpperCase(),
        vehicleRegNo: normalizedPlate,
        status: 'OFFLINE',
        approvalStatus: 'PENDING_APPROVAL',
        attendance: 'Off Duty',
        licenseExpiry: licenseExpiry || '2028-12-31',
        policeVerification: 'Pending',
        aadhaar: aadhaar ? String(aadhaar).trim() : null,
        experience: experience !== undefined ? Number(experience) : 3,
        languages: languages || 'English, Kashmiri, Urdu',
        emergencyContact: emergencyContact || phone || null,
        psvBadgeNumber: psvBadgeNumber || null,
        unionName: unionName || null,
        unionBadgeNumber: unionBadgeNumber || null,
        upiId: upiId ? String(upiId).trim() : null,
        kycDocuments: kycDocuments
          ? typeof kycDocuments === 'string'
            ? kycDocuments
            : JSON.stringify(kycDocuments)
          : null,
      },
    });

    let vehicle: any = null;
    if (vehicleModel && normalizedPlate !== 'PENDING-PLATE') {
      const featureTags = ['Snow Chains Ready', 'Kashmir Permit Applied'];
      if (fourWheelDrive) featureTags.push('4x4 Drivetrain');
      if (skiRack) featureTags.push('Roof Ski Rack');
      vehicle = await p.cab.create({
        data: {
          name: String(vehicleModel).trim(),
          type: vehicleType || 'SUV_SNOW_CHAINS',
          capacity: Number(capacity) || 6,
          luggageCapacity: 4,
          pricePerKm: 22,
          basePrice: 2500,
          image: 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&q=80&w=600',
          features: JSON.stringify(featureTags),
          isActive: false,
          plateNumber: normalizedPlate,
          snowChains: snowChains !== undefined ? Boolean(snowChains) : true,
          fourWheelDrive: Boolean(fourWheelDrive),
          skiRack: Boolean(skiRack),
          multiDayAvailable: multiDayAvailable !== undefined ? Boolean(multiDayAvailable) : true,
          ownership: 'DRIVER_PARTNER',
          verificationStatus: 'PENDING_APPROVAL',
          unionName: unionName || null,
          unionBadgeNumber: unionBadgeNumber || null,
          unionVerified: false,
          touristPermitNo: touristPermitNo || null,
          commercialRcNumber: commercialRcNumber || null,
          psvBadgeNo: psvBadgeNumber || null,
          submittedAt: new Date(),
          driverProfileId: driverProfile.id,
        },
      });
      await p.driverProfile.update({
        where: { id: driverProfile.id },
        data: { activeVehicleId: vehicle.id },
      });
    }

    await p.notification
      .create({
        data: {
          userId: null,
          title: `New Chauffeur KYC Application: ${user.name}`,
          message: `${user.name} submitted license ${driverProfile.licenseNumber} & plate ${normalizedPlate} for Admin approval.`,
          type: 'driver_kyc',
          priority: 'high',
          link: '/admin?tab=cabs',
        },
      })
      .catch(() => null);

    const activeIo = getActiveIo(req);
    if (activeIo) {
      activeIo.to('admin-room').emit('new-system-event', {
        type: 'CREATE',
        message: `New Chauffeur KYC application awaiting approval: ${user.name}`,
        driverProfile,
      });
      activeIo.to('admin-room').emit('driver-kyc-submitted', {
        user: { id: user.id, name: user.name, email: user.email, phone: user.phone },
        driverProfile,
        vehicle,
      });
    }

    const secret = process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET || '';
    const token = secret
      ? jwt.sign(
          {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            employeeCode: user.employeeCode,
            driverProfileId: driverProfile.id,
            organizationId: (user as any).organizationId || undefined,
            sessionVersion: Number((user as any).sessionVersion ?? 0),
          },
          secret,
          { expiresIn: '30d', algorithm: 'HS256' }
        )
      : undefined;

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        employeeCode: user.employeeCode,
      },
      driverProfile,
      vehicle: vehicle ? serializeVehicleForDriver(vehicle) : null,
      message: 'Application submitted! Awaiting Kashmir Curators Admin KYC review.',
    });
  } catch (error: any) {
    console.error('[Driver Onboard] Error:', error);
    res.status(500).json({ error: error.message || 'Failed to submit driver application' });
  }
});

router.post('/apply', authenticateToken, async (req: any, res: Response) => {
  try {
    const userId = req.user.id;
    const {
      licenseNumber,
      vehicleRegNo,
      psvBadgeNumber,
      unionName,
      unionBadgeNumber,
      kycDocuments,
      upiId,
      emergencyContact,
    } = req.body || {};

    if (!licenseNumber || !vehicleRegNo) {
      return res.status(400).json({ error: 'licenseNumber and vehicleRegNo are required' });
    }

    const existingUser = await p.user.findUnique({
      where: { id: userId },
      include: { driverProfile: true },
    });
    if (!existingUser) {
      return res.status(404).json({ error: 'User account not found' });
    }

    // SECURITY: Customer accounts NEVER self-escalate to 'driver' on /apply before Admin KYC approval.
    // Staff roles ('admin', 'operations', etc.) and existing approved drivers keep their verified roles untouched.
    let profile: any;
    if (existingUser.driverProfile) {
      profile = await p.driverProfile.update({
        where: { id: existingUser.driverProfile.id },
        data: {
          licenseNumber: String(licenseNumber).trim().toUpperCase(),
          vehicleRegNo: String(vehicleRegNo).trim().toUpperCase(),
          approvalStatus: existingUser.driverProfile.approvalStatus === 'APPROVED' ? 'APPROVED' : 'PENDING_APPROVAL',
          psvBadgeNumber: psvBadgeNumber ?? existingUser.driverProfile.psvBadgeNumber,
          unionName: unionName ?? existingUser.driverProfile.unionName,
          unionBadgeNumber: unionBadgeNumber ?? existingUser.driverProfile.unionBadgeNumber,
          upiId: upiId ?? existingUser.driverProfile.upiId,
          emergencyContact: emergencyContact ?? existingUser.driverProfile.emergencyContact,
          kycDocuments: kycDocuments ? JSON.stringify(kycDocuments) : existingUser.driverProfile.kycDocuments,
        },
      });
    } else {
      profile = await p.driverProfile.create({
        data: {
          userId,
          licenseNumber: String(licenseNumber).trim().toUpperCase(),
          vehicleRegNo: String(vehicleRegNo).trim().toUpperCase(),
          status: 'OFFLINE',
          approvalStatus: 'PENDING_APPROVAL',
          policeVerification: 'Pending',
          psvBadgeNumber: psvBadgeNumber || null,
          unionName: unionName || null,
          unionBadgeNumber: unionBadgeNumber || null,
          upiId: upiId || 'kashmir.driver@okaxis',
          emergencyContact: emergencyContact || existingUser.phone || '+919876543219',
          kycDocuments: kycDocuments ? JSON.stringify(kycDocuments) : null,
        },
      });
    }

    await p.notification
      .create({
        data: {
          userId,
          title: 'Chauffeur KYC Application Received',
          message: `Your chauffeur dossier (${profile.vehicleRegNo}) is queued for Command Desk compliance review.`,
          type: 'INFO',
          link: '/driver/landing',
        },
      })
      .catch(() => null);

    await p.auditLog
      .create({
        data: {
          userId,
          action: 'SUBMIT_DRIVER_KYC_APPLICATION',
          details: JSON.stringify({ driverProfileId: profile.id, vehicleRegNo: profile.vehicleRegNo, approvalStatus: profile.approvalStatus }),
        },
      })
      .catch(() => null);

    await emitPermissionSync(getActiveIo(req), userId, 'DRIVER_KYC_SUBMITTED', {
      approvalStatus: profile.approvalStatus,
    });

    res.status(201).json({ success: true, driverProfile: profile });
  } catch (error: any) {
    console.error('[Driver Apply] Error:', error);
    res.status(500).json({ error: error.message || 'Failed to submit driver profile application' });
  }
});

// ---------------------------------------------------------------------------
// 3. Initial Cockpit State (Scoped Driver Telemetry + Real PostgreSQL Stats)
// ---------------------------------------------------------------------------
router.get('/cockpit-state', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const driverProfile = identity?.driverProfile || null;
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';

    const effectiveTenantId = driverProfile?.organizationId || req.tenantId || null;
    const [cabs, advisories, openReservations, myOffers, myTrips, payoutHistory] = await Promise.all([
      driverProfile
        ? p.cab.findMany({
            where: { driverProfileId: driverProfile.id },
            orderBy: { createdAt: 'desc' },
          })
        : p.cab.findMany({
            where: withStrictTenantScope({}, effectiveTenantId),
            orderBy: { createdAt: 'desc' },
          }),
      p.travelAdvisory
        .findMany({
          orderBy: [{ emergencyModeActive: 'desc' }, { lastUpdated: 'desc' }],
          take: 5,
        })
        .catch(() => []),
      p.cabReservation
        .findMany({
          where: withStrictTenantScope({ status: { in: ['SEARCHING', 'OFFERED'] } }, effectiveTenantId),
          orderBy: { createdAt: 'desc' },
          take: 15,
          include: { offers: true },
        })
        .catch(() => []),
      driverProfile
        ? p.cabDispatchOffer
            .findMany({
              where: {
                driverProfileId: driverProfile.id,
                status: { in: ['OFFERED', 'COUNTERED_BY_TOURIST', 'COUNTERED_BY_DRIVER', 'DRIVER_ACCEPTED'] },
              },
              include: { reservation: true },
              orderBy: { createdAt: 'desc' },
            })
            .catch(() => [])
        : Promise.resolve([]),
      driverProfile
        ? p.cabReservation
            .findMany({
              where: { driverProfileId: driverProfile.id },
              orderBy: { updatedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : Promise.resolve([]),
      driverProfile
        ? p.driverPayout
            .findMany({
              where: { driverProfileId: driverProfile.id },
              orderBy: { createdAt: 'desc' },
              take: 15,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const completedTrips = myTrips.filter((t: any) => String(t.status).toUpperCase() === 'COMPLETED');
    const completedToday = completedTrips.filter((t: any) => {
      const refDate = new Date(t.updatedAt || t.createdAt);
      return refDate >= todayStart;
    });

    const todayTotal = completedToday.reduce(
      (sum: number, t: any) => sum + Number(t.agreedFare || t.contractRate || t.totalCost || 0),
      0
    );

    const serializedVehicles = cabs.map(serializeVehicleForDriver);
    const activeVehicle =
      serializedVehicles.find((v: any) => v.id === driverProfile?.activeVehicleId) ||
      serializedVehicles.find((v: any) => v.isActive && v.verificationStatus === 'APPROVED') ||
      serializedVehicles[0] ||
      null;

    // Build open incoming ride requests queue for online approved drivers
    const offerByResId = new Map<string, any>();
    for (const o of myOffers) {
      offerByResId.set(o.reservationId, o);
    }

    const openRequests =
      driverProfile && driverProfile.approvalStatus === 'APPROVED'
        ? openReservations
            .filter((r: any) => {
              const existing = offerByResId.get(r.id);
              return !existing || !['DECLINED', 'CLOSED', 'EXPIRED'].includes(existing.status);
            })
            .map((r: any) => {
              const matchedOffer = offerByResId.get(r.id);
              return {
                reservationId: r.id,
                offerId: matchedOffer?.id || null,
                offerStatus: matchedOffer?.status || 'OPEN_BROADCAST',
                voucherReference: r.voucherReference,
                pickupLocation: r.pickupLocation,
                dropLocation: r.dropLocation,
                distanceKm: r.estimatedDistanceKm || 28,
                estimatedDuration: `${Math.max(20, Number(r.estimatedDurationMin) || 45)} mins`,
                fareAmount: Number(matchedOffer?.driverFare || r.offeredFare || r.totalCost || 0),
                touristCounter: matchedOffer?.touristCounter || null,
                passengerName: r.passengerName || 'Valued Guest',
                passengerPhone: r.passengerPhone || null,
                travelerCount: r.travelersCount || 2,
                luggageCount: r.luggageCount || 2,
                securityPin: r.securityPin || '4821',
                arrivalTelemetry: safeJsonParse(r.arrivalTelemetry, {
                  type: 'HOTEL',
                  propertyName: r.pickupLocation,
                  area: 'Kashmir Sector',
                }),
              };
            })
        : [];

    const rawAdvisory = advisories[0];
    const advisory = rawAdvisory
      ? {
          ...rawAdvisory,
          title:
            rawAdvisory.title ||
            `${rawAdvisory.location || 'Kashmir Corridor'}${rawAdvisory.status ? ` — ${rawAdvisory.status}` : ''}`,
          fromDb: true,
        }
      : {
          id: 'adv-default-tangmarg',
          title: 'Tangmarg Chains Check',
          location: 'Tangmarg — Gulmarg Road',
          message: 'Anti-skid snow chains recommended beyond Tangmarg above 6,000ft during sub-zero mornings.',
          severity: 'warning',
          fromDb: false,
        };

    res.json({
      driverProfile: driverProfile
        ? {
            ...driverProfile,
            name: identity?.user?.name || req.user.name,
            email: identity?.user?.email || req.user.email,
            phone: identity?.user?.phone || req.user.phone || null,
            employeeCode: identity?.user?.employeeCode || req.user.employeeCode || null,
            kycDocuments: safeJsonParse(driverProfile.kycDocuments, {}),
          }
        : null,
      isStaffPreview: isStaff && !driverProfile,
      vehicles: serializedVehicles,
      activeVehicle,
      rateCard: activeVehicle?.rateCard || DEFAULT_RATE_CARD,
      earnings: {
        todayTotal,
        tripsCount: completedToday.length,
        lifetimeTotal: Number(driverProfile?.earnings || 0),
        lifetimeTrips: Number(driverProfile?.tripsCompleted || completedTrips.length),
        availableBalance: Number(driverProfile?.availableBalance ?? 0),
        onlineHours: Number(((Number(driverProfile?.onlineMinutesToday || 0)) / 60).toFixed(1)),
        acceptanceRate: Number(driverProfile?.acceptanceRate ?? 96),
        upiId: driverProfile?.upiId || 'kashmir.driver@okaxis',
      },
      openRequests,
      recentTrips: myTrips.slice(0, 15).map(buildActiveTripPayload),
      payoutHistory,
      advisory,
      advisories,
    });
  } catch (err: any) {
    console.error('[Driver Cockpit] Error:', err.message);
    res.status(500).json({ error: 'Failed to load driver cockpit state' });
  }
});

// ---------------------------------------------------------------------------
// 4. Online / Offline Duty Toggle + Live GPS Sector Ping
// ---------------------------------------------------------------------------
router.post('/duty', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    if (!identity?.driverProfile) {
      return res.status(404).json({ error: 'Driver profile not found. Complete KYC onboarding first.' });
    }

    const dp = identity.driverProfile;
    const isOpsStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    const requestedStatus = String(req.body?.status || '').trim().toUpperCase();
    const allowedDriverStatuses = isOpsStaff ? ['AVAILABLE', 'OFFLINE', 'ON_TRIP', 'BUSY'] : ['AVAILABLE', 'OFFLINE'];
    if (!allowedDriverStatuses.includes(requestedStatus)) {
      return res.status(400).json({ error: 'Invalid status. Use AVAILABLE or OFFLINE' });
    }

    if (dp.approvalStatus !== 'APPROVED' && requestedStatus === 'AVAILABLE') {
      return res.status(403).json({
        error: `KYC_APPROVAL_REQUIRED: Account is currently ${dp.approvalStatus}. Admin must approve before going online.`,
        approvalStatus: dp.approvalStatus,
        rejectionReason: dp.rejectionReason || null,
      });
    }

    if (requestedStatus === 'AVAILABLE') {
      const driverCabs = await p.cab.findMany({ where: { driverProfileId: dp.id } });
      if (driverCabs.length > 0) {
        const hasApprovedCab = driverCabs.some(
          (c: any) => c.isActive && c.verificationStatus === 'APPROVED'
        );
        if (!hasApprovedCab) {
          return res.status(400).json({
            error: 'At least one Union-verified active vehicle is required before going online',
          });
        }
      }
    }

    const updateData: Record<string, any> = {
      status: requestedStatus,
      lastPingAt: new Date(),
    };
    if (req.body.lat !== undefined) updateData.currentLat = Number(req.body.lat);
    if (req.body.lng !== undefined) updateData.currentLng = Number(req.body.lng);
    if (req.body.sector !== undefined) updateData.currentSector = String(req.body.sector);
    if (req.body.activeVehicleId !== undefined) {
      const requestedCabId = String(req.body.activeVehicleId);
      const ownedCab = await p.cab.findUnique({ where: { id: requestedCabId }, select: { id: true, driverProfileId: true } });
      if (!ownedCab || (!isOpsStaff && ownedCab.driverProfileId !== dp.id)) {
        return res.status(403).json({ error: 'Forbidden: Vehicle does not belong to this driver.' });
      }
      updateData.activeVehicleId = requestedCabId;
    }

    if (requestedStatus === 'AVAILABLE' && dp.status !== 'AVAILABLE') {
      updateData.dutyStartedAt = new Date();
      updateData.attendance = 'Present';
    } else if (requestedStatus === 'OFFLINE' && dp.dutyStartedAt) {
      const elapsedMin = Math.max(1, Math.round((Date.now() - new Date(dp.dutyStartedAt).getTime()) / 60000));
      updateData.onlineMinutesToday = Number(dp.onlineMinutesToday || 0) + elapsedMin;
      updateData.dutyStartedAt = null;
    }

    const updatedProfile = await p.driverProfile.update({
      where: { id: dp.id },
      data: updateData,
    });

    await p.user
      .update({
        where: { id: dp.userId },
        data: { isOnline: requestedStatus === 'AVAILABLE' || requestedStatus === 'ON_TRIP' },
      })
      .catch(() => null);

    // Fetch immediately available open ride requests for driver popping online
    const openReservations =
      requestedStatus === 'AVAILABLE'
        ? await p.cabReservation
            .findMany({
              where: { status: { in: ['SEARCHING', 'OFFERED'] } },
              orderBy: { createdAt: 'desc' },
              take: 10,
            })
            .catch(() => [])
        : [];

    emitSocketAndSse(
      req,
      'driver-status-updated',
      {
        driverProfileId: dp.id,
        driverUserId: dp.userId,
        status: requestedStatus,
        sector: updatedProfile.currentSector,
      },
      { driverUserId: dp.userId, driverProfileId: dp.id, notifyPublicCabs: true }
    );

    res.json({
      success: true,
      driverProfile: updatedProfile,
      openRequests: openReservations.map(buildActiveTripPayload),
    });
  } catch (error: any) {
    console.error('[Driver Duty] Error:', error);
    res.status(500).json({ error: 'Failed to update driver duty status' });
  }
});

router.post('/location', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    if (!identity?.driverProfile) {
      return res.status(404).json({ error: 'Driver profile not found' });
    }
    const { lat, lng, sector } = req.body || {};
    const updated = await p.driverProfile.update({
      where: { id: identity.driverProfile.id },
      data: {
        currentLat: lat !== undefined ? Number(lat) : identity.driverProfile.currentLat,
        currentLng: lng !== undefined ? Number(lng) : identity.driverProfile.currentLng,
        currentSector: sector ? String(sector) : identity.driverProfile.currentSector,
        lastPingAt: new Date(),
      },
    });

    const activeRes = await p.cabReservation
      .findFirst({
        where: {
          driverProfileId: identity.driverProfile.id,
          status: { in: ['DISPATCHED', 'AT_PICKUP', 'ON_TRIP'] },
        },
      })
      .catch(() => null);

    const activeIo = getActiveIo(req);
    if (activeIo) {
      if (activeRes?.userId) {
        activeIo.to(`user-${activeRes.userId}`).emit('driver-location-updated', {
          reservationId: activeRes.id,
          lat: updated.currentLat,
          lng: updated.currentLng,
          sector: updated.currentSector,
          timestamp: new Date().toISOString(),
        });
      }
      activeIo.to('admin-room').emit('driver-location-updated', {
        driverProfileId: updated.id,
        lat: updated.currentLat,
        lng: updated.currentLng,
        sector: updated.currentSector,
      });
    }

    res.json({ success: true, location: { lat: updated.currentLat, lng: updated.currentLng, sector: updated.currentSector } });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to update telemetry location' });
  }
});

router.get('/offers', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    if (!identity?.driverProfile) {
      return res.json({ offers: [] });
    }

    const dp = identity.driverProfile;
    const [offers, openBroadcasts] = await Promise.all([
      p.cabDispatchOffer.findMany({
        where: {
          driverProfileId: dp.id,
          status: { in: ['OFFERED', 'COUNTERED_BY_TOURIST', 'COUNTERED_BY_DRIVER', 'DRIVER_ACCEPTED'] },
        },
        include: { reservation: true },
        orderBy: { createdAt: 'desc' },
      }),
      dp.approvalStatus === 'APPROVED' && dp.status === 'AVAILABLE'
        ? p.cabReservation.findMany({
            where: { status: { in: ['SEARCHING', 'OFFERED'] } },
            orderBy: { createdAt: 'desc' },
            take: 10,
          })
        : Promise.resolve([]),
    ]);

    const seenRes = new Set(offers.map((o: any) => o.reservationId));
    const broadcastExtras = openBroadcasts
      .filter((r: any) => !seenRes.has(r.id))
      .map((r: any) => ({
        id: null,
        reservationId: r.id,
        driverProfileId: dp.id,
        status: 'OPEN_BROADCAST',
        driverFare: r.offeredFare || r.totalCost,
        initialFare: r.offeredFare || r.totalCost,
        touristCounter: null,
        reservation: r,
      }));

    res.json({ offers: [...offers, ...broadcastExtras] });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to load driver offers' });
  }
});

router.get('/trips', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const isStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    const identity = await getDriverIdentityForUser(req.user);
    if (!isStaff && !identity?.driverProfile) {
      return res.json({ trips: [] });
    }
    const where = isStaff
      ? withStrictTenantScope({}, req.tenantId)
      : { driverProfileId: identity!.driverProfile!.id };
    const trips = await p.cabReservation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ trips: trips.map(buildActiveTripPayload) });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to load trip history' });
  }
});

router.get('/payouts', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    if (!identity?.driverProfile) {
      return res.json({ payouts: [], availableBalance: 0, lifetimeEarnings: 0 });
    }
    const payouts = await p.driverPayout.findMany({
      where: { driverProfileId: identity.driverProfile.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({
      payouts,
      availableBalance: Number(identity.driverProfile.availableBalance || 0),
      lifetimeEarnings: Number(identity.driverProfile.earnings || 0),
      upiId: identity.driverProfile.upiId,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to load payout history' });
  }
});

router.patch('/profile', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    if (!identity?.driverProfile) {
      return res.status(404).json({ error: 'Driver profile not found' });
    }

    const {
      name,
      phone,
      upiId,
      bankAccountName,
      bankAccountNumber,
      bankIfsc,
      languages,
      emergencyContact,
      licenseNumber,
      unionName,
      unionBadgeNumber,
      psvBadgeNumber,
      kycDocuments,
      activeVehicleId,
      resubmit,
    } = req.body || {};

    if (name !== undefined || phone !== undefined) {
      const userUpdate: Record<string, any> = {};
      if (name !== undefined) userUpdate.name = String(name).trim();
      if (phone !== undefined) userUpdate.phone = String(phone).trim();
      await p.user.update({ where: { id: identity.user.id }, data: userUpdate });
    }

    const profileUpdate: Record<string, any> = {};
    if (upiId !== undefined) profileUpdate.upiId = String(upiId).trim();
    if (bankAccountName !== undefined) profileUpdate.bankAccountName = bankAccountName;
    if (bankAccountNumber !== undefined) profileUpdate.bankAccountNumber = bankAccountNumber;
    if (bankIfsc !== undefined) profileUpdate.bankIfsc = String(bankIfsc).trim().toUpperCase();
    if (languages !== undefined) profileUpdate.languages = languages;
    if (emergencyContact !== undefined) profileUpdate.emergencyContact = emergencyContact;
    if (licenseNumber !== undefined) profileUpdate.licenseNumber = String(licenseNumber).trim().toUpperCase();
    if (unionName !== undefined) profileUpdate.unionName = unionName;
    if (unionBadgeNumber !== undefined) profileUpdate.unionBadgeNumber = unionBadgeNumber;
    if (psvBadgeNumber !== undefined) profileUpdate.psvBadgeNumber = psvBadgeNumber;
    const isOpsStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (activeVehicleId !== undefined) {
      const targetCab = activeVehicleId
        ? await p.cab.findUnique({ where: { id: String(activeVehicleId) }, select: { id: true, driverProfileId: true } })
        : null;
      if (activeVehicleId && (!targetCab || (!isOpsStaff && targetCab.driverProfileId !== identity.driverProfile.id))) {
        return res.status(403).json({ error: 'Forbidden: Selected vehicle does not belong to this driver.' });
      }
      profileUpdate.activeVehicleId = activeVehicleId || null;
    }
    const kycChanged =
      (licenseNumber !== undefined && String(licenseNumber).trim().toUpperCase() !== identity.driverProfile.licenseNumber) ||
      kycDocuments !== undefined;
    if (kycDocuments !== undefined) {
      profileUpdate.kycDocuments =
        typeof kycDocuments === 'string' ? kycDocuments : JSON.stringify(kycDocuments);
    }

    if ((resubmit && identity.driverProfile.approvalStatus === 'REJECTED') || (!isOpsStaff && kycChanged && identity.driverProfile.approvalStatus === 'APPROVED')) {
      profileUpdate.approvalStatus = 'PENDING_APPROVAL';
      profileUpdate.rejectionReason = null;
      if (!isOpsStaff) {
        profileUpdate.status = 'OFFLINE';
      }
    }

    const updatedProfile = await p.driverProfile.update({
      where: { id: identity.driverProfile.id },
      data: profileUpdate,
    });

    res.json({
      success: true,
      driverProfile: {
        ...updatedProfile,
        kycDocuments: safeJsonParse(updatedProfile.kycDocuments, {}),
      },
    });
  } catch (error: any) {
    console.error('[Driver Profile] Error:', error);
    res.status(500).json({ error: 'Failed to update driver profile' });
  }
});

// ---------------------------------------------------------------------------
// 5. Real-Time Active Trip Resolution (Scoped + Backward Compatible)
// ---------------------------------------------------------------------------
router.get('/active-trip', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;

    let activeRes: any = null;

    if (dp) {
      activeRes = await p.cabReservation.findFirst({
        where: {
          driverProfileId: dp.id,
          status: { in: ['DISPATCHED', 'AT_PICKUP', 'ON_TRIP', 'ALLOCATED'] },
        },
        include: { cab: true, inquiry: true, user: { select: { name: true, phone: true } } },
        orderBy: { updatedAt: 'desc' },
      });

      if (!activeRes) {
        // Also check unassigned legacy reservations matched to driver's cab
        const driverCabs = await p.cab.findMany({ where: { driverProfileId: dp.id } });
        const driverCabIds = driverCabs.map((c: any) => c.id);
        if (driverCabIds.length > 0) {
          activeRes = await p.cabReservation.findFirst({
            where: {
              driverProfileId: null,
              cabId: { in: driverCabIds },
              status: { in: ['ALLOCATED', 'DISPATCHED', 'AT_PICKUP', 'ON_TRIP'] },
            },
            include: { cab: true, inquiry: true, user: { select: { name: true, phone: true } } },
            orderBy: { createdAt: 'desc' },
          });
        }
      }
    }

    // SECURITY: Never return another driver's active trip to an unassigned driver account.
    if (!activeRes && !dp && ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase())) {
      activeRes = await p.cabReservation.findFirst({
        where: withStrictTenantScope({ status: { in: ['ALLOCATED', 'DISPATCHED', 'AT_PICKUP', 'ON_TRIP'] } }, req.tenantId),
        include: { cab: true, inquiry: true, user: { select: { name: true, phone: true } } },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!activeRes) {
      return res.json({ activeTrip: null });
    }

    res.json({ activeTrip: buildActiveTripPayload(activeRes) });
  } catch (err: any) {
    console.error('[Active Trip] Error:', err.message);
    res.status(500).json({ error: 'Failed to retrieve active trip telemetry' });
  }
});

// ---------------------------------------------------------------------------
// 6. Rate Card Management (Structured Cab.rateCard column)
// ---------------------------------------------------------------------------
router.get('/rate-card', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : undefined;
    let cab: any = null;
    const isStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (vehicleId) {
      cab = await p.cab.findUnique({ where: { id: vehicleId } });
      if (cab && !isStaff && (!identity?.driverProfile || cab.driverProfileId !== identity.driverProfile.id)) {
        return res.status(403).json({ error: 'Forbidden: you do not own this vehicle' });
      }
    } else if (identity?.driverProfile) {
      cab = await p.cab.findFirst({ where: { driverProfileId: identity.driverProfile.id } });
    }
    const rateCard = cab ? safeJsonParse(cab.rateCard, DEFAULT_RATE_CARD) : DEFAULT_RATE_CARD;
    res.json({ rateCard: { ...DEFAULT_RATE_CARD, ...rateCard }, vehicleId: cab?.id || null });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch rate card' });
  }
});

const handleSaveRateCard = async (req: any, res: Response) => {
  try {
    const { vehicleId, rateCard } = req.body || {};
    if (!rateCard || typeof rateCard !== 'object') {
      return res.status(400).json({ error: 'Invalid rateCard object' });
    }

    const identity = await getDriverIdentityForUser(req.user);
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';

    let targetCab: any = null;
    if (vehicleId) {
      targetCab = await p.cab.findUnique({ where: { id: String(vehicleId) } });
      if (!targetCab) {
        return res.status(404).json({ error: 'Vehicle not found' });
      }
      if (!isStaff && (!identity?.driverProfile || targetCab.driverProfileId !== identity.driverProfile.id)) {
        return res.status(403).json({ error: 'Forbidden: you do not own this vehicle' });
      }
    } else if (identity?.driverProfile) {
      targetCab = await p.cab.findFirst({ where: { driverProfileId: identity.driverProfile.id } });
    } else if (isStaff) {
      targetCab = await p.cab.findFirst({ where: withStrictTenantScope({}, req.tenantId) });
    } else {
      return res.status(403).json({ error: 'Driver profile with linked vehicle required.' });
    }

    const mergedRateCard = { ...DEFAULT_RATE_CARD, ...rateCard };

    if (targetCab) {
      await p.cab.update({
        where: { id: targetCab.id },
        data: { rateCard: JSON.stringify(mergedRateCard) },
      });
    }

    emitSocketAndSse(
      req,
      'RATE_CARD_UPDATED',
      { vehicleId: targetCab?.id || null, rateCard: mergedRateCard },
      { driverUserId: identity?.user?.id, driverProfileId: identity?.driverProfile?.id, notifyPublicCabs: true }
    );

    res.json({ success: true, vehicleId: targetCab?.id || null, rateCard: mergedRateCard });
  } catch (err: any) {
    console.error('[Rate Card Save] Error:', err.message);
    res.status(500).json({ error: 'Failed to save driver rate card' });
  }
};

router.post('/rate-card', authenticateToken, driverOrOps, handleSaveRateCard);
router.patch('/rate-card', authenticateToken, driverOrOps, handleSaveRateCard);

// ---------------------------------------------------------------------------
// 7. Vehicle Fleet CRUD & Union Verification Pipeline
// ---------------------------------------------------------------------------
router.get('/vehicles', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';
    const where = isStaff || !identity?.driverProfile ? {} : { driverProfileId: identity.driverProfile.id };
    const cabs = await p.cab.findMany({ where, orderBy: { createdAt: 'desc' } });
    res.json({ vehicles: cabs.map(serializeVehicleForDriver) });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch vehicles' });
  }
});

router.post('/vehicles', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const {
      model,
      name,
      type,
      plateNumber,
      capacity,
      luggageCapacity,
      pricePerKm,
      basePrice,
      image,
      snowChains,
      fourWheelDrive,
      skiRack,
      multiDayAvailable,
      unionName,
      unionBadgeNumber,
      touristPermitNo,
      permitExpiry,
      commercialRcNumber,
      psvBadgeNo,
      fitnessExpiry,
      documents,
      complianceDocs,
      rateCard,
      features,
    } = req.body || {};

    const vehicleModel = String(model || name || '').trim();
    if (!vehicleModel || !plateNumber || !unionBadgeNumber) {
      return res.status(400).json({
        error: 'Vehicle model, plate number, and union badge number are required for verification.',
      });
    }

    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;
    const normalizedPlate = String(plateNumber).trim().toUpperCase();

    const cleanFeatures = Array.isArray(features)
      ? features.filter((f: unknown) => typeof f === 'string' && f.trim())
      : [
          snowChains !== false ? 'Snow Chains Equipped' : 'All-Season Tyres',
          fourWheelDrive ? '4x4 Winter Drivetrain' : 'Heated Cabin',
          ...(skiRack ? ['Roof Ski Rack'] : []),
          'Union Verification Pending',
        ];

    const docsObj = complianceDocs || documents || {};

    const newVehicle = await p.cab.create({
      data: {
        name: vehicleModel,
        type: String(type || (vehicleModel.toLowerCase().includes('innova') ? 'SUV_SNOW_CHAINS' : 'LUXURY_SUV')),
        capacity: Number(capacity) || 6,
        luggageCapacity: Number(luggageCapacity) || 4,
        pricePerKm: Number(pricePerKm) || 22,
        basePrice: Number(basePrice) || 2500,
        image:
          image ||
          'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&q=80&w=600',
        features: JSON.stringify(cleanFeatures),
        isActive: false, // Pending admin approval
        plateNumber: normalizedPlate,
        snowChains: snowChains !== undefined ? Boolean(snowChains) : true,
        fourWheelDrive: Boolean(fourWheelDrive),
        skiRack: Boolean(skiRack),
        multiDayAvailable: multiDayAvailable !== undefined ? Boolean(multiDayAvailable) : true,
        ownership: 'DRIVER_PARTNER',
        verificationStatus: 'PENDING_APPROVAL',
        unionName: unionName || dp?.unionName || 'All Kashmir Taxi Federation',
        unionBadgeNumber: String(unionBadgeNumber).trim(),
        unionVerified: false,
        touristPermitNo: touristPermitNo || null,
        permitExpiry: permitExpiry || null,
        commercialRcNumber: commercialRcNumber || null,
        psvBadgeNo: psvBadgeNo || dp?.psvBadgeNumber || null,
        fitnessExpiry: fitnessExpiry || null,
        rcVerified: false,
        permitVerified: false,
        insuranceValid: true,
        complianceDocs: Object.keys(docsObj).length > 0 ? JSON.stringify(docsObj) : null,
        submittedAt: new Date(),
        rateCard: JSON.stringify({ ...DEFAULT_RATE_CARD, ...(rateCard || {}) }),
        driverProfileId: dp?.id || null,
      },
    });

    if (dp && !dp.activeVehicleId) {
      await p.driverProfile
        .update({ where: { id: dp.id }, data: { activeVehicleId: newVehicle.id, vehicleRegNo: normalizedPlate } })
        .catch(() => null);
    }

    await p.notification
      .create({
        data: {
          userId: null,
          title: `Union Vehicle Pending Verification: ${normalizedPlate}`,
          message: `Chauffeur submitted ${vehicleModel} (${normalizedPlate}) under ${unionName || 'Union'}.`,
          type: 'vehicle_verification',
          priority: 'high',
          link: '/admin?tab=cabs',
        },
      })
      .catch(() => null);

    const serialized = serializeVehicleForDriver(newVehicle);
    emitSocketAndSse(
      req,
      'VEHICLE_SUBMITTED',
      { vehicle: serialized, status: 'PENDING_APPROVAL' },
      { driverUserId: identity?.user?.id, driverProfileId: dp?.id }
    );

    res.status(201).json({
      success: true,
      vehicle: serialized,
    });
  } catch (err: any) {
    console.error('[Register Vehicle] Error:', err.message);
    res.status(500).json({ error: 'Failed to submit vehicle for union verification' });
  }
});

router.get('/vehicles/pending-verification', authenticateToken, adminOrOps, async (_req: Request, res: Response) => {
  try {
    const cabs = await p.cab.findMany({
      include: { driverProfile: { include: { user: { select: { id: true, name: true, phone: true } } } } },
      orderBy: { createdAt: 'desc' },
    });

    const pending = cabs
      .filter((c: any) => !c.isActive || c.verificationStatus !== 'APPROVED')
      .map((c: any) => ({
        ...serializeVehicleForDriver(c),
        driverName: c.driverProfile?.user?.name || null,
        driverPhone: c.driverProfile?.user?.phone || null,
      }));

    res.json({ pending });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch pending verifications' });
  }
});

router.patch('/vehicles/:id', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await p.cab.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Vehicle not found' });

    const identity = await getDriverIdentityForUser(req.user);
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';

    if (!isStaff && (!identity?.driverProfile || existing.driverProfileId !== identity.driverProfile.id)) {
      return res.status(403).json({ error: 'Forbidden: you do not own this vehicle' });
    }

    const {
      model,
      name,
      plateNumber,
      capacity,
      luggageCapacity,
      snowChains,
      fourWheelDrive,
      skiRack,
      multiDayAvailable,
      unionName,
      unionBadgeNumber,
      touristPermitNo,
      permitExpiry,
      commercialRcNumber,
      psvBadgeNo,
      fitnessExpiry,
      documents,
      complianceDocs,
      rateCard,
      features,
    } = req.body || {};

    const updateData: Record<string, any> = {};
    if (model !== undefined || name !== undefined) updateData.name = String(model || name).trim();
    if (plateNumber !== undefined) updateData.plateNumber = String(plateNumber).trim().toUpperCase();
    if (capacity !== undefined) updateData.capacity = Number(capacity);
    if (luggageCapacity !== undefined) updateData.luggageCapacity = Number(luggageCapacity);
    if (snowChains !== undefined) updateData.snowChains = Boolean(snowChains);
    if (fourWheelDrive !== undefined) updateData.fourWheelDrive = Boolean(fourWheelDrive);
    if (skiRack !== undefined) updateData.skiRack = Boolean(skiRack);
    if (multiDayAvailable !== undefined) updateData.multiDayAvailable = Boolean(multiDayAvailable);
    if (unionName !== undefined) updateData.unionName = unionName;
    if (unionBadgeNumber !== undefined) updateData.unionBadgeNumber = unionBadgeNumber;
    if (touristPermitNo !== undefined) updateData.touristPermitNo = touristPermitNo;
    if (permitExpiry !== undefined) updateData.permitExpiry = permitExpiry;
    if (commercialRcNumber !== undefined) updateData.commercialRcNumber = commercialRcNumber;
    if (psvBadgeNo !== undefined) updateData.psvBadgeNo = psvBadgeNo;
    if (fitnessExpiry !== undefined) updateData.fitnessExpiry = fitnessExpiry;
    if (complianceDocs !== undefined || documents !== undefined) {
      updateData.complianceDocs = JSON.stringify(complianceDocs || documents);
    }
    if (rateCard !== undefined) {
      updateData.rateCard = JSON.stringify({ ...DEFAULT_RATE_CARD, ...rateCard });
    }
    if (Array.isArray(features)) {
      updateData.features = JSON.stringify(features);
    }

    // If non-staff edits a REJECTED vehicle, return it to PENDING_APPROVAL for re-review; never allow self-approval!
    if (!isStaff && existing.verificationStatus === 'REJECTED') {
      updateData.verificationStatus = 'PENDING_APPROVAL';
      updateData.rejectionReason = null;
      updateData.isActive = false;
    }

    const updated = await p.cab.update({ where: { id }, data: updateData });
    const serialized = serializeVehicleForDriver(updated);

    emitSocketAndSse(
      req,
      'VEHICLE_UPDATED',
      { vehicle: serialized },
      { driverUserId: identity?.user?.id, driverProfileId: identity?.driverProfile?.id, notifyPublicCabs: true }
    );

    res.json({ success: true, vehicle: serialized });
  } catch (err: any) {
    console.error('[Update Vehicle] Error:', err.message);
    res.status(500).json({ error: 'Failed to update vehicle' });
  }
});

router.delete('/vehicles/:id', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await p.cab.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Vehicle not found' });

    const identity = await getDriverIdentityForUser(req.user);
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';

    if (!isStaff && (!identity?.driverProfile || existing.driverProfileId !== identity.driverProfile.id)) {
      return res.status(403).json({ error: 'Forbidden: you do not own this vehicle' });
    }

    if (!canAccessTenantRecord(req,existing.organizationId)) return res.status(403).json({error:'Vehicle outside this fleet.'});
    await p.cab.delete({ where: { id,organizationId:existing.organizationId } });
    res.status(204).send();
  } catch (err: any) {
    if (err.message?.includes('INVENTORY_CONFLICT:')) return res.status(409).json(conflictBody('Vehicle has outstanding holds or trips.'));
    res.status(500).json({ error: 'Failed to delete vehicle' });
  }
});

router.post('/vehicles/:id/authenticate', authenticateToken, adminOrOps, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const { action = 'APPROVE', rejectionReason } = req.body || {};

    const cab = await p.cab.findUnique({
      where: { id },
      include: { driverProfile: true },
    });
    if (!cab) return res.status(404).json({ error: 'Vehicle not found' });

    const isApproved = String(action).toUpperCase() === 'APPROVE';
    const actionStatus = isApproved ? 'APPROVED' : 'REJECTED';

    const cleanFeatures = parseCabFeaturesArray(cab.features, cab.type).filter(
      (tag) => tag !== 'Union Verification Pending'
    );
    if (isApproved && !cleanFeatures.includes('Taxi Union Verified')) {
      cleanFeatures.push('Taxi Union Verified');
    }

    const updated = await p.cab.update({
      where: { id },
      data: {
        isActive: isApproved,
        verificationStatus: actionStatus,
        unionVerified: isApproved,
        rcVerified: isApproved,
        permitVerified: isApproved,
        rejectionReason: isApproved ? null : rejectionReason || 'Document mismatch or invalid union badge',
        approvedAt: isApproved ? new Date() : null,
        features: JSON.stringify(cleanFeatures),
      },
    });

    const serialized = serializeVehicleForDriver(updated);

    emitSocketAndSse(
      req,
      'VEHICLE_VERIFIED',
      {
        vehicleId: id,
        status: actionStatus,
        plateNumber: serialized.plateNumber,
        rejectionReason: serialized.rejectionReason,
        driverId: cab.driverProfile?.userId || undefined,
      },
      {
        driverUserId: cab.driverProfile?.userId || null,
        driverProfileId: cab.driverProfileId || null,
        notifyPublicCabs: isApproved,
      }
    );

    res.json({ success: true, vehicle: serialized });
  } catch (err: any) {
    console.error('[Authenticate Vehicle] Error:', err.message);
    res.status(500).json({ error: 'Failed to process vehicle verification' });
  }
});

// ---------------------------------------------------------------------------
// 8. Dispatch Negotiation: Counter-Offer, Accept, Decline, PIN & Transitions
// ---------------------------------------------------------------------------
async function driverVehicle(dp: any, reservation: any) {
  const cab = await p.cab.findFirst({
    where: {
      isActive: true, verificationStatus: 'APPROVED',
      ...(reservation.cabId ? { id: reservation.cabId } : {}),
      OR: [{ driverProfileId: dp.id }, ...(dp.activeVehicleId ? [{ id: dp.activeVehicleId, driverProfileId: null }] : [])],
    },
  });
  return cab && cab.capacity >= (reservation.travelersCount || 1) ? cab : null;
}

router.post('/bookings/:id/counter-offer', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const { proposedFare, counterFare, reason } = req.body || {};
    const fare = Number(proposedFare ?? counterFare ?? 0);

    if (!Number.isFinite(fare) || fare < 400) {
      return res.status(400).json({ error: 'Valid proposed fare (>= ₹400) required' });
    }

    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;
    if (dp && dp.approvalStatus !== 'APPROVED') {
      return res.status(403).json({ error: 'KYC verification required before bidding on rides' });
    }

    const reservation = await p.cabReservation.findUnique({ where: { id } }).catch(() => null);
    if (!reservation) {
      return res.status(404).json({ error: 'Ride reservation not found' });
    }

    if (!canAccessTenantRecord(req, reservation.organizationId) || (!dp && req.user.role === 'driver')) {
      return res.status(403).json({error:'This ride is unavailable.'});
    }
    if (!['SEARCHING','OFFERED'].includes(reservation.status)) {
      return res.status(409).json({error:'This request is no longer open for offers.'});
    }
    const existingOffer = dp && await p.cabDispatchOffer.findFirst({where:{reservationId:id,driverProfileId:dp.id}});
    const driverCab = dp && await driverVehicle(dp, existingOffer ? {...reservation, cabId:existingOffer.cabId} : reservation);
    if (dp && !driverCab) return res.status(409).json({error:'An approved matching vehicle is required.'});
    if (existingOffer?.expiresAt && new Date(existingOffer.expiresAt) <= new Date()) {
      return res.status(409).json({error:'This offer has expired.'});
    }
    // Keep per-driver bids isolated inside CabDispatchOffer so concurrent drivers do not clobber each other.
    const updatedReservation =
      reservation.status === 'SEARCHING'
        ? await p.cabReservation.update({
            where: { id,status:'SEARCHING' },
            data: { status: 'OFFERED' },
          })
        : reservation;

    let updatedOffer: any = null;
    if (dp) {
      if (existingOffer) {
        updatedOffer = await p.cabDispatchOffer.update({
          where: { id: existingOffer.id },
          data: {
            driverFare: fare,
            status: 'COUNTERED_BY_DRIVER',
            touristCounter: null,
            driverMessage: reason || null,
          },
        });
      } else {
        if (driverCab) {
          updatedOffer = await p.cabDispatchOffer.create({
            data: {
              reservationId: id,
              driverProfileId: dp.id,
              cabId: driverCab.id,
              driverName: identity?.user?.name || req.user.name || 'Kashmir Chauffeur',
              driverPhone: identity?.user?.phone || null,
              driverRating: Number(dp.rating || 0),
              driverTrips: Number(dp.tripsCompleted || 0),
              vehicleName: driverCab.name,
              vehicleType: driverCab.type,
              vehicleImage: driverCab.image || '',
              vehicleRegNo: driverCab.plateNumber || dp.vehicleRegNo || '',
              capacity: driverCab.capacity,
              luggageCapacity: driverCab.luggageCapacity ?? 0,
              snowChains: Boolean(driverCab.snowChains),
              fourWheelDrive: Boolean(driverCab.fourWheelDrive),
              unionVerified: Boolean(driverCab.unionVerified),
              unionName: driverCab.unionName || dp.unionName || null,
              initialFare: Number(reservation.offeredFare || reservation.totalCost || fare),
              driverFare: fare,
              status: 'COUNTERED_BY_DRIVER',
              driverMessage: reason || null,
              etaMinutes: 0,
            },
          });
        }
      }
    }

    emitSocketAndSse(
      req,
      'driver-counter-offer',
      {
        tripId: id,
        reservationId: id,
        offerId: updatedOffer?.id || null,
        proposedFare: fare,
        driverFare: fare,
        reason: reason || null,
        driverName: identity?.user?.name || req.user.name,
      },
      {
        driverUserId: identity?.user?.id,
        driverProfileId: dp?.id,
        touristUserId: reservation.userId,
      }
    );

    res.json({
      success: true,
      tripId: id,
      proposedFare: fare,
      reason,
      reservation: updatedReservation,
      offer: updatedOffer,
    });
  } catch (err: any) {
    if (err.code==='P2025') return res.status(409).json({error:'Trip changed. Refresh before bidding.'});
    console.error('[Counter Offer] Error:', err.message);
    res.status(500).json({ error: 'Failed to submit counter offer' });
  }
});

router.post('/bookings/:id/accept', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;

    if (dp && dp.approvalStatus !== 'APPROVED') {
      return res.status(403).json({
        error: `KYC approval required (${dp.approvalStatus}) before accepting rides`,
      });
    }

    const reservation = await p.cabReservation.findUnique({ where: { id } }).catch(() => null);
    if (!reservation) {
      return res.status(404).json({ error: 'Trip reservation not found' });
    }
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant reservation accept denied' });
    }

    const driverName = req.body?.driverName || identity?.user?.name || req.user?.name || 'Kashmir Chauffeur';
    const driverPhone = req.body?.driverPhone || identity?.user?.phone || req.user?.phone || null;
    const vehiclePlate = req.body?.vehiclePlate || dp?.vehicleRegNo || null;

    // Tourist-initiated live search request (`SEARCHING` / `OFFERED`): driver accepts -> mark offer DRIVER_ACCEPTED
    // so tourist sees instant live popup card on `/cabs` & confirms (unless directly ALLOCATED by Ops).
    const resStatus = String(reservation.status || '').toUpperCase();
    if ((resStatus === 'SEARCHING' || resStatus === 'OFFERED') && dp) {
      let offer = await p.cabDispatchOffer
        .findFirst({ where: { reservationId: id, driverProfileId: dp.id } })
        .catch(() => null);

      const agreedPrice = Number(offer?.touristCounter || offer?.driverFare || reservation.offeredFare);
      if (!(agreedPrice > 0) || !Number.isFinite(agreedPrice)) {
        return res.status(409).json({error:'Propose a fare for this ride first.'});
      }
      if (offer?.expiresAt && new Date(offer.expiresAt) <= new Date()) {
        return res.status(409).json({error:'This offer has expired.'});
      }
      const driverCab = await driverVehicle(dp, offer ? {...reservation,cabId:offer.cabId} : reservation);
      if (!driverCab) return res.status(409).json({error:'An approved matching vehicle is required.'});

      if (offer) {
        offer = await p.cabDispatchOffer.update({
          where: { id: offer.id },
          data: {
            driverFare: agreedPrice,
            status: 'DRIVER_ACCEPTED',
            driverMessage: req.body?.message || 'Ready for pickup',
          },
        });
      } else {
        if (driverCab) {
          offer = await p.cabDispatchOffer.create({
            data: {
              reservationId: id,
              driverProfileId: dp.id,
              cabId: driverCab.id,
              driverName,
              driverPhone,
              driverRating: Number(dp.rating || 0),
              driverTrips: Number(dp.tripsCompleted || 0),
              vehicleName: driverCab.name,
              vehicleType: driverCab.type,
              vehicleImage: driverCab.image || '',
              vehicleRegNo: driverCab.plateNumber || vehiclePlate || '',
              capacity: driverCab.capacity,
              luggageCapacity: driverCab.luggageCapacity ?? 0,
              snowChains: Boolean(driverCab.snowChains),
              fourWheelDrive: Boolean(driverCab.fourWheelDrive),
              unionVerified: Boolean(driverCab.unionVerified),
              unionName: driverCab.unionName || dp.unionName || null,
              initialFare: Number(reservation.offeredFare || agreedPrice),
              driverFare: agreedPrice,
              status: 'DRIVER_ACCEPTED',
              etaMinutes: 0,
            },
          });
        }
      }

      const updatedReservation = await p.cabReservation.update({
        where: { id,status:reservation.status },
        data: { status: 'OFFERED' },
      });

      emitSocketAndSse(
        req,
        'driver-offer-accepted',
        {
          reservationId: id,
          offer,
          driverFare: agreedPrice,
        },
        {
          driverUserId: identity?.user?.id,
          driverProfileId: dp.id,
          touristUserId: reservation.userId,
        }
      );

      return res.json({
        success: true,
        assignment: updatedReservation,
        offer,
        awaitingTouristConfirm: true,
      });
    }

    // Admin/Ops ALLOCATED direct dispatch -> atomic DISPATCHED (prevent hijacking another driver's trip)
    const isOpsStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (!['ALLOCATED','PENDING_DISPATCH'].includes(resStatus)) return res.status(409).json({error:'This trip cannot be dispatched.'});
    if (!isOpsStaff) {
      if (!dp) {
        return res.status(403).json({ error: 'Verified driver profile required.' });
      }
      if (resStatus !== 'ALLOCATED' || (reservation.driverProfileId && reservation.driverProfileId !== dp.id)) {
        return res.status(403).json({ error: 'Forbidden: This trip is not assigned to you.' });
      }
    }
    const updatePayload: Record<string, any> = {
      driverName,
      driverPhone,
      vehicleRegNo: vehiclePlate,
      status: 'DISPATCHED',
    };
    if (dp) {
      updatePayload.driverProfileId = dp.id;
    }

    const updated = await prisma.$transaction(async tx=>{
      const result = await tx.cabReservation.update({
        where:{id,status:reservation.status,updatedAt:reservation.updatedAt},data:updatePayload,
      });
      if (dp) await tx.driverProfile.update({
        where:{id:dp.id,approvalStatus:'APPROVED'},data:{status:'ON_TRIP',offersAccepted:{increment:1}},
      });
      return result;
    });

    emitSocketAndSse(
      req,
      'trip-accepted',
      { tripId: id, assignment: updated },
      { driverUserId: identity?.user?.id, driverProfileId: dp?.id, touristUserId: reservation.userId }
    );
    if (reservation.userId) {
      getActiveIo(req)?.to(`user-${reservation.userId}`).emit('booking-updated', {
        type: 'UPDATE',
        booking: {
          id: reservation.bookingId || id,
          itemName: `${reservation.pickupLocation} to ${reservation.dropLocation}`,
          status: 'dispatched',
          type: 'cab',
        },
        bookingId: reservation.bookingId || undefined,
        reservationId: id,
        status: 'dispatched',
      });
    }

    res.json({
      success: true,
      assignment: updated,
    });
  } catch (error: any) {
    if (error.code==='P2025' || error.message?.includes('INVENTORY_CONFLICT:')) return res.status(409).json(conflictBody('Trip or availability changed.'));
    console.error('[Driver Accept] Error:', error.message);
    res.status(500).json({ error: 'Failed to lock trip assignment' });
  }
});

router.post('/bookings/:id/decline', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;

    if (dp) {
      await p.cabDispatchOffer.updateMany({
        where: { reservationId: id, driverProfileId: dp.id, status: { not: 'ACCEPTED' } },
        data: { status: 'DECLINED', driverMessage: req.body?.reason || 'Driver unavailable' },
      });
    }

    const reservation = await p.cabReservation.findUnique({ where: { id } }).catch(() => null);
    if (reservation?.userId) {
      const activeIo = getActiveIo(req);
      activeIo?.to(`user-${reservation.userId}`).emit('driver-offer-declined', {
        reservationId: id,
        driverProfileId: dp?.id || null,
      });
    }

    res.json({ success: true, reservationId: id, status: 'DECLINED' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to decline offer' });
  }
});

const pinVerifyAttempts = new Map<string, { count: number; lockedUntil: number }>();
const verifiedPinTrips = new Set<string>();

router.post('/bookings/:id/verify-pin', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const { pin } = req.body || {};

    if (!pin || String(pin).trim().length !== 4) {
      return res.status(400).json({ verified: false, error: 'Valid 4-digit Boarding Security PIN required' });
    }

    const reservation = await p.cabReservation.findUnique({ where: { id } }).catch(() => null);
    if (!reservation) {
      return res.status(404).json({ verified: false, error: 'Trip reservation not found' });
    }
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ verified: false, error: 'Forbidden: Cross-tenant PIN check denied' });
    }

    const isOpsStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    const identity = await getDriverIdentityForUser(req.user);
    if (!isOpsStaff && (!identity?.driverProfile || reservation.driverProfileId !== identity.driverProfile.id)) {
      return res.status(403).json({ verified: false, error: 'Forbidden: Only the assigned chauffeur can verify this PIN.' });
    }

    const attempt = pinVerifyAttempts.get(id);
    if (attempt && attempt.lockedUntil > Date.now()) {
      return res.status(429).json({ verified: false, error: 'Too many invalid PIN attempts. Wait 5 minutes and try again.' });
    }

    const realPin = reservation.securityPin;
    if (!realPin) {
      return res.status(409).json({ verified: false, error: 'No boarding PIN has been issued for this trip yet.' });
    }

    if (String(pin).trim().toUpperCase() !== String(realPin).trim().toUpperCase()) {
      const nextCount = (attempt?.count || 0) + 1;
      pinVerifyAttempts.set(id, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
      });
      return res.status(400).json({ verified: false, error: 'Invalid Boarding Security PIN. Ask guest for 4-digit PIN.' });
    }

    pinVerifyAttempts.delete(id);
    verifiedPinTrips.add(id);

    emitSocketAndSse(
      req,
      'pin-verified',
      { tripId: id, verified: true },
      { driverUserId: identity?.user?.id, driverProfileId: identity?.driverProfile?.id, touristUserId: reservation.userId }
    );
    res.json({ verified: true, message: 'Customer Security PIN validated' });
  } catch (err: any) {
    res.status(500).json({ verified: false, error: 'PIN verification failed' });
  }
});

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  ALLOCATED: ['AT_PICKUP'],
  DISPATCHED: ['AT_PICKUP'],
  AT_PICKUP: ['ON_TRIP'],
  ON_TRIP: ['COMPLETED'],
  IN_PROGRESS: ['COMPLETED'],
};

router.post('/bookings/:id/transition', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const { stage } = req.body || {};
    const statusMap: Record<string, string> = {
      ARRIVED: 'AT_PICKUP',
      ARRIVED_AT_PICKUP: 'AT_PICKUP',
      STARTED: 'ON_TRIP',
      STARTED_IN_TRANSIT: 'ON_TRIP',
      COMPLETED: 'COMPLETED',
    };

    const nextStatus = statusMap[String(stage || '').toUpperCase()];
    if (!nextStatus) {
      return res.status(400).json({ error: 'Invalid trip lifecycle stage' });
    }

    const reservation = await p.cabReservation.findUnique({ where: { id } }).catch(() => null);
    if (!reservation) {
      return res.status(404).json({ error: 'Trip reservation not found' });
    }
    if (!canAccessTenantRecord(req, reservation.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant trip transition denied' });
    }

    const isOpsStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    const identity = await getDriverIdentityForUser(req.user);
    if (!isOpsStaff) {
      if (!identity?.driverProfile || reservation.driverProfileId !== identity.driverProfile.id) {
        return res.status(403).json({ error: 'Forbidden: Only the assigned chauffeur can transition this trip.' });
      }
    }

    const currentStatus = String(reservation.status || '').toUpperCase();
    if (currentStatus===nextStatus) return res.json({success:true,stage,status:currentStatus,updated:reservation});
    const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (currentStatus !== nextStatus && !allowedNext.includes(nextStatus)) {
      return res.status(409).json({
        error: `Cannot transition trip from ${currentStatus} to ${nextStatus}.`,
      });
    }
    if (nextStatus === 'ON_TRIP' && reservation.securityPin && !isOpsStaff && !verifiedPinTrips.has(id)) {
      return res.status(403).json({ error: 'Verify the guest boarding PIN before starting the trip.' });
    }

    const driverProfileId = reservation.driverProfileId || null;

    let updated: any;
    if (nextStatus === 'COMPLETED') {
      const earned = Number(reservation.agreedFare || reservation.contractRate || reservation.totalCost || 0);
      updated = await p.$transaction(async (tx: any) => {
        const resUpdate = await tx.cabReservation.updateMany({
          where: { id, status:currentStatus,updatedAt:reservation.updatedAt },
          data: { status: 'COMPLETED' },
        });
        if (!resUpdate.count) throw Object.assign(new Error('Trip changed.'),{code:'P2025'});
        if (resUpdate.count === 1 && driverProfileId) {
          await tx.driverProfile.update({
              where: { id: driverProfileId },
              data: {
                status: 'AVAILABLE',
                tripsCompleted: { increment: 1 },
                earnings: { increment: earned },
                availableBalance: { increment: earned },
              },
            });
        }
        if (reservation.bookingId) {
          await tx.booking
            .updateMany({
              where: { id: reservation.bookingId,type:'cab',status:'confirmed' },
              data: { status: 'completed', stage: 'COMPLETED' },
            });
        }
        return tx.cabReservation.findUnique({ where: { id } });
      });
    } else {
      updated = await p.cabReservation.update({
        where: { id,status:currentStatus,updatedAt:reservation.updatedAt },
        data: { status: nextStatus },
      });
    }

    emitSocketAndSse(
      req,
      'trip-transitioned',
      { tripId: id, reservationId: id, stage, status: nextStatus, updated },
      {
        driverUserId: identity?.user?.id,
        driverProfileId,
        touristUserId: reservation.userId,
        notifyPublicCabs: nextStatus === 'COMPLETED',
      }
    );

    if (reservation.userId) {
      const activeIo = getActiveIo(req);
      activeIo?.to(`user-${reservation.userId}`).emit('cab-reservation-updated', {
        reservation: updated,
        status: nextStatus,
      });
      activeIo?.to(`user-${reservation.userId}`).emit('booking-updated', {
        type: 'UPDATE',
        booking: {
          id: reservation.bookingId || id,
          itemName: `${reservation.pickupLocation} to ${reservation.dropLocation}`,
          status: nextStatus.toLowerCase(),
          type: 'cab',
        },
        bookingId: reservation.bookingId || undefined,
        reservationId: id,
        status: nextStatus.toLowerCase(),
      });
    }
    if (nextStatus === 'COMPLETED') {
      verifiedPinTrips.delete(id);
    }

    res.json({
      success: true,
      stage,
      status: nextStatus,
      updated,
    });
  } catch (error: any) {
    if (error.code==='P2025' || error.message?.includes('INVENTORY_CONFLICT:')) return res.status(409).json(conflictBody('Trip or availability changed.'));
    console.error('[Driver Transition] Error:', error.message);
    res.status(500).json({ error: 'Failed to transition trip status' });
  }
});

// ---------------------------------------------------------------------------
// 9. Instant UPI Payout Request (PostgreSQL DriverPayout + Balance Ledger)
// ---------------------------------------------------------------------------
router.post('/payout', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;
    const requestedAmount = Number(req.body?.amount ?? 0);
    const targetUpiId = String(req.body?.upiId || dp?.upiId || 'kashmir.driver@okaxis').trim();

    if (!dp) {
      return res.status(404).json({ error: 'Verified driver profile required before initiating payouts' });
    }

    const currentBalance = Number(dp.availableBalance || 0);
    const amount = requestedAmount > 0 ? requestedAmount : currentBalance;
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Available balance must be greater than ₹0 to withdraw' });
    }
    if (amount > currentBalance) {
      return res.status(400).json({
        error: `Requested ₹${amount} exceeds available balance ₹${currentBalance}`,
      });
    }

    const payoutRef = `PAYOUT-UPI-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const { payout, updatedProfile } = await p.$transaction(async (tx: any) => {
      const debited = await tx.driverProfile.updateMany({
        where: { id: dp.id, availableBalance: { gte: amount } },
        data: {
          availableBalance: { decrement: amount },
          upiId: targetUpiId,
        },
      });
      if (!debited || debited.count === 0) {
        const err: any = new Error(`Requested ₹${amount} exceeds available balance`);
        err.statusCode = 400;
        throw err;
      }

      const createdPayout = await tx.driverPayout.create({
        data: {
          driverProfileId: dp.id,
          payoutRef,
          amount,
          upiId: targetUpiId,
          status: 'PENDING_SETTLEMENT',
          notes: req.body?.notes || 'Chauffeur Cockpit UPI payout request',
        },
      });
      const nextProfile = await tx.driverProfile.findUnique({ where: { id: dp.id } });
      return { payout: createdPayout, updatedProfile: nextProfile };
    });

    await p.notification
      .create({
        data: {
          userId: buildTenantNotificationUserId(dp.organizationId || identity?.user?.organizationId || req.tenantId || null),
          title: `⚡ Driver UPI Payout Requested: ₹${amount.toLocaleString('en-IN')}`,
          message: `${identity?.user?.name || 'Driver'} requested ₹${amount} withdrawal to ${targetUpiId} (Ref: ${payoutRef}).`,
          type: 'payment',
          priority: 'high',
          link: '/admin?tab=cabs',
        },
      })
      .catch(() => null);

    return res.json({
      success: true,
      payoutRef,
      amount,
      upiId: targetUpiId,
      availableBalance: Number(updatedProfile?.availableBalance ?? 0),
      payout,
      status: 'PENDING_SETTLEMENT',
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('[Driver Payout] Error:', error);
    res.status(500).json({ error: 'Failed to initiate UPI payout' });
  }
});

// ---------------------------------------------------------------------------
// 10. Real-Time Highway SOS Alerts (PostgreSQL + Admin Dispatch Escalation)
// ---------------------------------------------------------------------------
router.post('/sos', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const identity = await getDriverIdentityForUser(req.user);
    const dp = identity?.driverProfile || null;
    const {
      incidentType = 'SOS Alert Triggered',
      location,
      lat,
      lng,
      severity = 'CRITICAL',
      notes,
      reservationId,
    } = req.body || {};

    const alert = await p.driverSosAlert.create({
      data: {
        driverProfileId: dp?.id || null,
        reservationId: reservationId || null,
        driverName: identity?.user?.name || req.user?.name || 'Active Chauffeur',
        driverPhone: identity?.user?.phone || req.user?.phone || null,
        vehicleRegNo: dp?.vehicleRegNo || req.body?.vehicleRegNo || 'JK01-CAB',
        location: location || dp?.currentSector || 'Srinagar–Gulmarg Corridor',
        lat: lat !== undefined ? Number(lat) : dp?.currentLat ?? null,
        lng: lng !== undefined ? Number(lng) : dp?.currentLng ?? null,
        incidentType: String(incidentType),
        severity: String(severity).toUpperCase(),
        status: 'ACTIVE',
        notes: notes || null,
      },
    });

    await p.notification
      .create({
        data: {
          userId: null,
          title: `🚨 CHAUFFEUR SOS: ${alert.driverName} (${alert.vehicleRegNo})`,
          message: `${alert.incidentType} near ${alert.location}. Immediate rescue escalation required.`,
          type: 'sos_alert',
          priority: 'high',
          link: '/admin?tab=cabs',
        },
      })
      .catch(() => null);

    const activeIo = getActiveIo(req);
    if (activeIo) {
      activeIo.to('admin-room').emit('driver-sos-alert', alert);
      activeIo.to('admin-room').emit('new-system-event', {
        type: 'SOS',
        message: `🚨 SOS Alert from ${alert.driverName} at ${alert.location}`,
        alert,
      });
    }

    broadcastDriverEvent('DRIVER_SOS_ALERT', { alert });
    res.status(201).json({ success: true, alert });
  } catch (error: any) {
    console.error('[Driver SOS] Error:', error);
    res.status(500).json({ error: 'Failed to broadcast SOS alert' });
  }
});

router.get('/sos', authenticateToken, driverOrOps, async (req: any, res: Response) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = role === 'admin' || role === 'operations';
    const identity = await getDriverIdentityForUser(req.user);

    const where = isStaff
      ? {}
      : identity?.driverProfile
        ? { driverProfileId: identity.driverProfile.id }
        : { id: '__none__' };

    const alerts = await p.driverSosAlert.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ alerts });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to load SOS alerts' });
  }
});

router.patch('/sos/:id/resolve', authenticateToken, adminOrOps, async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status = 'RESOLVED', notes } = req.body || {};
    const nextStatus = ['ACTIVE', 'BACKUP_DISPATCHED', 'RESOLVED'].includes(String(status).toUpperCase())
      ? String(status).toUpperCase()
      : 'RESOLVED';

    const updated = await p.driverSosAlert.update({
      where: { id },
      data: {
        status: nextStatus,
        notes: notes !== undefined ? String(notes) : undefined,
        resolvedBy: nextStatus === 'RESOLVED' ? req.user?.name || req.user?.email || 'Admin' : null,
        resolvedAt: nextStatus === 'RESOLVED' ? new Date() : null,
      },
    });

    const activeIo = getActiveIo(req);
    if (activeIo) {
      activeIo.to('admin-room').emit('driver-sos-resolved', updated);
      activeIo.to('driver-room').emit('driver-sos-resolved', updated);
    }

    res.json({ success: true, alert: updated });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to resolve SOS alert' });
  }
});

// ---------------------------------------------------------------------------
// 11. Real-Time Chauffeur Fleet Dispatch Trigger (Admin -> Driver Cockpit)
// ---------------------------------------------------------------------------
router.post('/dispatch-trip', authenticateToken, adminOrOps, async (req: Request, res: Response) => {
  try {
    const {
      tripId = `KC-TRIP-${Math.floor(1000 + Math.random() * 9000)}`,
      pickup = 'Srinagar International Airport (SXR)',
      drop = 'The Khyber Resort & Spa, Gulmarg',
      fare = 2850,
      passengerName = 'Aditi Sharma',
      passengerPhone = '+91 98111 22334',
      travelers = 2,
      driverId,
      tenantId,
    } = req.body || {};

    const offerPayload = {
      tripId,
      reservationId: tripId,
      pickup,
      drop,
      pickupLocation: pickup,
      dropLocation: drop,
      distanceKm: 54,
      estimatedDuration: '1h 35m',
      fare: Number(fare),
      passengerName,
      passengerPhone,
      travelers: Number(travelers),
      expiresInSeconds: 45,
      driverId,
      tenantId,
    };

    emitSocketAndSse(req, 'driver-trip-dispatched', offerPayload, {
      driverUserId: driverId || null,
      tenantId: tenantId || null,
    });

    res.json({
      success: true,
      message: 'Trip dispatch broadcast to chauffeur network.',
      offer: offerPayload,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to dispatch trip' });
  }
});

export default router;
