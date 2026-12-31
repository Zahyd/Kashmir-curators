import { Request, Response } from 'express';
import type { HousekeepingTask, Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { sanitizeReviewText } from '../services/reviewService';
import { withTenantScope, withStrictTenantScope, canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import { invalidateMarketplaceMetrics, invalidateRouteCache } from '../lib/cache';
import { publishHospitalityEvent } from '../lib/hospitalityRealtime';
import { canAccessScopedHotel, parsePermittedHotelIds, publicHotelSelect, resolveScopedHotelWhere } from '../lib/propertyScope';
import { conflictBody, InventoryConflictError, normalizeUtcDate } from '../lib/inventoryExchange';
import { lockSource } from '../lib/inventoryCapacity';
import {
  attachWinterVerificationMeta,
  computeHospitalityAnalytics,
} from '../lib/hospitalityAnalytics';

const safeParse = (str: any) => {
  if (!str || typeof str !== 'string') return Array.isArray(str) ? str : [];
  try {
    return JSON.parse(str);
  } catch {
    return [];
  }
};

const parseHotel = (hotel: any) => ({
  ...hotel,
  amenities: safeParse(hotel.amenities),
  roomTypes: safeParse(hotel.roomTypes),
});

const financialFields = {
  bankName: true, bankAccountNumber: true, bankAccountName: true, bankIfsc: true,
  paymentTerms: true, commissionStructure: true,
} as const;

function forbiddenFinancialEdit(req: any) {
  return String(req.user?.role).toLowerCase() !== 'admin' &&
    Object.keys(financialFields).some(field => req.body[field] !== undefined);
}

function hotelDirectoryQuery(req: any, id?: string) {
  const role = String(req.user?.role || '').toLowerCase();
  const staff = ['admin', 'finance', 'operations', 'hospitality', 'sales'].includes(role);
  const finance = ['admin', 'finance'].includes(role);
  const scoped = resolveScopedHotelWhere({
    ...(staff && (id || req.query.all === 'true') ? {} : { isActive: true }),
    ...(!staff ? { moderationStatus: 'VERIFIED', visibilityScope: { not: 'PRIVATE_TENANT' } } : {}),
  }, req.user, null, 'id');
  if (id) scoped.where.id = id; // getHotelById has already checked the property scope.
  return {
    where: staff ? withStrictTenantScope(scoped.where, req.tenantId)
      : withTenantScope(scoped.where, req.storefrontTenantId || req.tenantId),
    select: {
      ...publicHotelSelect,
      ...(staff ? {
        contactName: true, contactEmail: true, contactPhone: true, receptionEmail: true, reservationsEmail: true,
        managerName: true, whatsappNumber: true, alternatePhone: true, emergencyContact: true,
        seasonalPricing: true, organizationId: true, visibilityScope: true, moderationStatus: true,
        createdAt: true, updatedAt: true,
      } : {}),
      ...(finance ? financialFields : {}),
    },
  } as const;
}

const normalizeHotelId = (val: any): string | undefined => {
  if (!val) return undefined;
  const trimmed = String(val).trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return undefined;
  return trimmed;
};

export const getHotels = async (req: any, res: Response) => {
  try {
    const hotels = await prisma.hotel.findMany({
      ...hotelDirectoryQuery(req),
      orderBy: { createdAt: 'desc' },
    });
    res.json(hotels.map(parseHotel));
  } catch (error) {
    console.error('Hotels fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch hotels' });
  }
};

export const getHotelById = async (req: any, res: Response) => {
  try {
    const hotelId = req.params.id as string;
    if (!canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this property' });
    }
    const hotel = await prisma.hotel.findFirst(hotelDirectoryQuery(req, hotelId));
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    res.json(parseHotel(hotel));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch hotel' });
  }
};

export const createHotel = async (req: any, res: Response) => {
  try {
    if (forbiddenFinancialEdit(req)) {
      return res.status(403).json({ error: 'Finance access is required to set settlement details.' });
    }
    const {
      name,
      location,
      starRating,
      pricePerNight,
      description,
      imageUrl,
      amenities,
      roomTypes,
      rating,
      reviewCount,
      isActive,
      contactName,
      contactEmail,
      contactPhone,
      receptionEmail,
      reservationsEmail,
      managerName,
      whatsappNumber,
      alternatePhone,
      emergencyContact,
      address,
      cancellationPolicy,
      taxRatePct,
      bankName,
      bankAccountNumber,
      bankIfsc,
      bankAccountName,
      paymentTerms,
      commissionStructure,
      seasonalPricing,
    } = req.body;

    if (!name || !location) {
      return res.status(400).json({ error: 'Hotel name and location are required.' });
    }

    const data = {
      name: String(name).trim(),
      location: String(location).trim(),
      starRating: Number(starRating || 4),
      pricePerNight: Number(pricePerNight || 0),
      description: description || '',
      image: imageUrl || req.body.image || '/images/hotels/hotel_1.png',
      amenities: JSON.stringify(
        Array.isArray(amenities) ? amenities : typeof amenities === 'string' ? safeParse(amenities) : []
      ),
      roomTypes: JSON.stringify(
        Array.isArray(roomTypes) ? roomTypes : typeof roomTypes === 'string' ? safeParse(roomTypes) : []
      ),
      rating: 0,
      reviewCount: 0,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      contactName: contactName ? String(contactName) : null,
      contactEmail: contactEmail ? String(contactEmail) : null,
      contactPhone: contactPhone ? String(contactPhone) : null,
      receptionEmail: receptionEmail ? String(receptionEmail) : null,
      reservationsEmail: reservationsEmail ? String(reservationsEmail) : null,
      managerName: managerName ? String(managerName) : null,
      whatsappNumber: whatsappNumber ? String(whatsappNumber) : null,
      alternatePhone: alternatePhone ? String(alternatePhone) : null,
      emergencyContact: emergencyContact ? String(emergencyContact) : null,
      address: address ? String(address) : null,
      cancellationPolicy: cancellationPolicy ? String(cancellationPolicy) : null,
      taxRatePct: taxRatePct !== undefined && taxRatePct !== null ? Number(taxRatePct) : 12.0,
      bankName: bankName ? String(bankName) : null,
      bankAccountNumber: bankAccountNumber ? String(bankAccountNumber) : null,
      bankIfsc: bankIfsc ? String(bankIfsc).toUpperCase() : null,
      bankAccountName: bankAccountName ? String(bankAccountName) : null,
      paymentTerms: paymentTerms ? String(paymentTerms) : null,
      commissionStructure: commissionStructure ? String(commissionStructure) : null,
      seasonalPricing: seasonalPricing ? String(seasonalPricing) : null,
      organizationId: resolveWriteTenantId(req),
    };

    const hotel = await prisma.hotel.create({ data, select: hotelDirectoryQuery(req).select });
    invalidateRouteCache('/hotels');

    const payload = {
      type: 'CREATE',
      message: `New hotel added: ${hotel.name}`,
      hotelId: hotel.id,
      booking: { id: hotel.id, entityType: 'hotel' },
    };
    publishHospitalityEvent('hotel-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: hotel.id,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: hotel.id,
    });

    res.status(201).json(hotel);
  } catch (error) {
    console.error('Hotel creation error:', error);
    res.status(500).json({ error: (error as any).message || 'Failed to create hotel' });
  }
};

export const updateHotel = async (req: any, res: Response) => {
  try {
    if (forbiddenFinancialEdit(req)) {
      return res.status(403).json({ error: 'Finance access is required to change settlement details.' });
    }
    const { id } = req.params;
    const existing = await prisma.hotel.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel modification denied' });
    }

    const updateData: any = {};

    if (req.body.name !== undefined) updateData.name = String(req.body.name).trim();
    if (req.body.location !== undefined) updateData.location = String(req.body.location).trim();
    if (req.body.starRating !== undefined) updateData.starRating = Number(req.body.starRating);
    if (req.body.pricePerNight !== undefined) updateData.pricePerNight = Number(req.body.pricePerNight);
    if (req.body.description !== undefined) updateData.description = req.body.description || '';
    if (req.body.imageUrl !== undefined || req.body.image !== undefined) {
      updateData.image = req.body.imageUrl || req.body.image || '';
    }
    if (req.body.amenities !== undefined) {
      updateData.amenities = JSON.stringify(
        Array.isArray(req.body.amenities) ? req.body.amenities : safeParse(req.body.amenities)
      );
    }
    if (req.body.roomTypes !== undefined) {
      updateData.roomTypes = JSON.stringify(
        Array.isArray(req.body.roomTypes) ? req.body.roomTypes : safeParse(req.body.roomTypes)
      );
    }
    if (req.body.isActive !== undefined) updateData.isActive = Boolean(req.body.isActive);
    if (req.body.contactName !== undefined) updateData.contactName = req.body.contactName ? String(req.body.contactName) : null;
    if (req.body.contactEmail !== undefined) updateData.contactEmail = req.body.contactEmail ? String(req.body.contactEmail) : null;
    if (req.body.contactPhone !== undefined) updateData.contactPhone = req.body.contactPhone ? String(req.body.contactPhone) : null;
    if (req.body.receptionEmail !== undefined) updateData.receptionEmail = req.body.receptionEmail ? String(req.body.receptionEmail) : null;
    if (req.body.reservationsEmail !== undefined) updateData.reservationsEmail = req.body.reservationsEmail ? String(req.body.reservationsEmail) : null;
    if (req.body.managerName !== undefined) updateData.managerName = req.body.managerName ? String(req.body.managerName) : null;
    if (req.body.whatsappNumber !== undefined) updateData.whatsappNumber = req.body.whatsappNumber ? String(req.body.whatsappNumber) : null;
    if (req.body.alternatePhone !== undefined) updateData.alternatePhone = req.body.alternatePhone ? String(req.body.alternatePhone) : null;
    if (req.body.emergencyContact !== undefined) updateData.emergencyContact = req.body.emergencyContact ? String(req.body.emergencyContact) : null;
    if (req.body.address !== undefined) updateData.address = req.body.address ? String(req.body.address) : null;
    if (req.body.cancellationPolicy !== undefined) updateData.cancellationPolicy = req.body.cancellationPolicy ? String(req.body.cancellationPolicy) : null;
    if (req.body.taxRatePct !== undefined) updateData.taxRatePct = Number(req.body.taxRatePct);
    if (req.body.bankName !== undefined) updateData.bankName = req.body.bankName ? String(req.body.bankName) : null;
    if (req.body.bankAccountNumber !== undefined) updateData.bankAccountNumber = req.body.bankAccountNumber ? String(req.body.bankAccountNumber) : null;
    if (req.body.bankIfsc !== undefined) updateData.bankIfsc = req.body.bankIfsc ? String(req.body.bankIfsc).toUpperCase() : null;
    if (req.body.bankAccountName !== undefined) updateData.bankAccountName = req.body.bankAccountName ? String(req.body.bankAccountName) : null;
    if (req.body.paymentTerms !== undefined) updateData.paymentTerms = req.body.paymentTerms ? String(req.body.paymentTerms) : null;
    if (req.body.commissionStructure !== undefined) updateData.commissionStructure = req.body.commissionStructure ? String(req.body.commissionStructure) : null;
    if (req.body.seasonalPricing !== undefined) updateData.seasonalPricing = req.body.seasonalPricing ? String(req.body.seasonalPricing) : null;

    const hotel = await prisma.hotel.update({
      where: { id },
      data: updateData,
      select: hotelDirectoryQuery(req).select,
    });
    invalidateRouteCache('/hotels');

    const payload = {
      type: 'UPDATE',
      message: `Hotel ${hotel.name} updated`,
      hotelId: hotel.id,
      booking: { id: hotel.id, entityType: 'hotel' },
    };
    publishHospitalityEvent('hotel-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: hotel.id,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: hotel.id,
    });

    res.json(hotel);
  } catch (error) {
    console.error('Hotel update error:', error);
    res.status(500).json({ error: (error as any).message || 'Failed to update hotel' });
  }
};

export const updateHotelBankDetails = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.hotel.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel bank modification denied' });
    }

    const {
      bankAccountName,
      bankName,
      bankAccountNumber,
      bankIfsc,
      ifscCode,
      paymentTerms,
      commissionStructure,
    } = req.body;

    const updateData: any = {};
    if (bankAccountName !== undefined) updateData.bankAccountName = bankAccountName ? String(bankAccountName).trim() : null;
    if (bankName !== undefined) updateData.bankName = bankName ? String(bankName).trim() : null;
    if (bankAccountNumber !== undefined) updateData.bankAccountNumber = bankAccountNumber ? String(bankAccountNumber).trim() : null;
    const normalizedIfsc = bankIfsc !== undefined ? bankIfsc : ifscCode;
    if (normalizedIfsc !== undefined) updateData.bankIfsc = normalizedIfsc ? String(normalizedIfsc).trim().toUpperCase() : null;
    if (paymentTerms !== undefined) updateData.paymentTerms = paymentTerms ? String(paymentTerms).trim() : null;
    if (commissionStructure !== undefined) updateData.commissionStructure = commissionStructure ? String(commissionStructure).trim() : null;

    const updated = await prisma.hotel.update({
      where: { id },
      data: updateData,
    });
    invalidateRouteCache('/hotels');

    const payload = {
      type: 'UPDATE',
      message: `Settlement banking coordinates updated for ${updated.name}`,
      hotelId: updated.id,
      organizationId: updated.organizationId,
    };
    publishHospitalityEvent('settlement-updated', payload, {
      io: req.io,
      tenantId: updated.organizationId,
      hotelId: updated.id,
    });
    publishHospitalityEvent('hotel-updated', payload, {
      io: req.io,
      tenantId: updated.organizationId,
      hotelId: updated.id,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: updated.organizationId,
      hotelId: updated.id,
    });

    res.json({
      success: true,
      hotel: updated,
      bankDetails: {
        hotelId: updated.id,
        hotelName: updated.name,
        bankAccountName: updated.bankAccountName,
        bankName: updated.bankName,
        bankAccountNumber: updated.bankAccountNumber,
        bankIfsc: updated.bankIfsc,
        paymentTerms: updated.paymentTerms,
        commissionStructure: updated.commissionStructure,
      },
    });
  } catch (error: any) {
    console.error('Hotel bank details update error:', error);
    res.status(500).json({ error: error.message || 'Failed to update hotel bank details' });
  }
};

export const deleteHotel = async (req: any, res: Response) => {
  try {
    const existing = await prisma.hotel.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, existing.organizationId) || !canAccessScopedHotel(req.user, existing.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel deletion denied' });
    }

    await prisma.hotel.delete({ where: { id: req.params.id } });
    invalidateRouteCache('/hotels');

    const payload = {
      type: 'DELETE',
      message: `Hotel deleted: ${existing.name}`,
      hotelId: req.params.id,
      booking: { id: req.params.id, entityType: 'hotel' },
    };
    publishHospitalityEvent('hotel-updated', payload, {
      io: req.io,
      tenantId: existing.organizationId,
      hotelId: req.params.id,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.organizationId,
      hotelId: req.params.id,
    });

    res.status(204).send();
  } catch (error) {
    if (error instanceof Error && error.message.includes('INVENTORY_CONFLICT:')) return res.status(409).json(conflictBody('This hotel has outstanding holds or reservations.'));
    res.status(500).json({ error: 'Failed to delete hotel' });
  }
};

// --- Hospitality Operations Dashboard & KPIs ---
export const getHotelsDashboard = async (req: any, res: Response) => {
  try {
    const rawHotelId = req.query.hotelId;
    const requestedHotelId = normalizeHotelId(rawHotelId);
    const permittedHotelIds = parsePermittedHotelIds(req.user?.propertyScope);
    if (requestedHotelId && !canAccessScopedHotel(req.user, requestedHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key propertyScope excludes this hotel dashboard' });
    }

    const baseHotelScope = withStrictTenantScope({}, req.tenantId);
    const tenantHotelScope = permittedHotelIds
      ? {
          ...baseHotelScope,
          id: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds },
        }
      : baseHotelScope;

    let targetHotel: any = null;
    if (requestedHotelId) {
      targetHotel = await prisma.hotel.findUnique({ where: { id: requestedHotelId } });
      if (!targetHotel) return res.status(404).json({ error: 'Hotel not found' });
      if (!canAccessTenantRecord(req, targetHotel.organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel dashboard access denied' });
      }
    }

    const currentHotelId = targetHotel ? targetHotel.id : undefined;
    const relationFilter: any = {
      hotel: tenantHotelScope,
      ...(currentHotelId ? { hotelId: currentHotelId } : {}),
      ...(!currentHotelId && permittedHotelIds
        ? { hotelId: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds } }
        : {}),
    };
    const reservationFilter: any = withStrictTenantScope(
      currentHotelId
        ? { hotelId: currentHotelId }
        : permittedHotelIds
          ? { hotelId: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds } }
          : {},
      req.tenantId
    );

    const totalHotels = await prisma.hotel.count({ where: tenantHotelScope });
    const activeHotels = await prisma.hotel.count({
      where: { ...tenantHotelScope, isActive: true },
    });

    // Physical Room counts
    const totalRooms = await prisma.hotelRoom.count({ where: relationFilter });
    const occupiedRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, status: 'OCCUPIED' },
    });
    const maintenanceRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, status: 'MAINTENANCE' },
    });
    const reservedRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, operationalStatus: 'RESERVED' },
    });
    const availableRooms = Math.max(0, totalRooms - occupiedRooms - maintenanceRooms);
    const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

    // Housekeeping status counts
    const cleanRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, housekeeping: 'CLEAN' },
    });
    const dirtyRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, housekeeping: 'DIRTY' },
    });
    const inspectedRooms = await prisma.hotelRoom.count({
      where: { ...relationFilter, housekeeping: 'INSPECTED' },
    });

    // Date bounds for arrivals and departures
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const todayCheckIns = await prisma.hotelReservation.count({
      where: {
        ...reservationFilter,
        checkIn: { gte: startOfToday, lt: endOfToday },
        status: { notIn: ['Cancelled', 'Rejected'] },
      },
    });

    const todayCheckOuts = await prisma.hotelReservation.count({
      where: {
        ...reservationFilter,
        checkOut: { gte: startOfToday, lt: endOfToday },
        status: { notIn: ['Cancelled', 'Rejected'] },
      },
    });

    const pendingConfirmations = await prisma.hotelReservation.count({
      where: { ...reservationFilter, status: 'Pending' },
    });

    const inHouseReservations = await prisma.hotelReservation.findMany({
      where: {
        ...reservationFilter,
        status: { in: ['Confirmed', 'Checked-In', 'Hold'] },
        checkIn: { lte: now },
        checkOut: { gte: now },
      },
    });

    const revenueToday = inHouseReservations.reduce((acc, r) => {
      const nights = Math.max(
        1,
        Math.ceil((new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) / (1000 * 60 * 60 * 24))
      );
      return acc + r.totalAmount / nights;
    }, 0);

    const monthlyReservations = await prisma.hotelReservation.findMany({
      where: {
        ...reservationFilter,
        status: { in: ['Confirmed', 'Checked-In', 'Checked-Out'] },
        checkIn: { gte: startOfMonth },
      },
    });

    const monthlyRevenue = monthlyReservations.reduce((sum, r) => sum + r.totalAmount, 0);
    const monthlyNetPayable = monthlyReservations.reduce((sum, r) => sum + r.hotelDues, 0);
    const commissionDue = monthlyReservations.reduce((sum, r) => sum + (r.totalAmount - r.hotelDues), 0);

    const totalHotelDuesPayable = await prisma.hotelReservation.aggregate({
      where: {
        ...reservationFilter,
        status: { in: ['Confirmed', 'Checked-In', 'Checked-Out'] },
      },
      _sum: { hotelDues: true },
    });

    const totalSettledPayouts = await prisma.vendorSettlement.aggregate({
      where: {
        ...relationFilter,
        status: 'COMPLETED',
      },
      _sum: { netPaid: true },
    });

    const outstandingSettlement = Math.max(
      0,
      (totalHotelDuesPayable._sum.hotelDues || 0) - (totalSettledPayouts._sum.netPaid || 0)
    );

    const latestWinterLog = currentHotelId
      ? await prisma.winterOpsLog.findFirst({
          where: { hotelId: currentHotelId },
          orderBy: { createdAt: 'desc' },
        })
      : await prisma.winterOpsLog.findFirst({
          where: { hotel: tenantHotelScope },
          orderBy: { createdAt: 'desc' },
        });

    const maintenanceRequests = await prisma.maintenanceRequest.count({
      where: { ...relationFilter, status: { in: ['PENDING', 'IN_PROGRESS'] } },
    });

    const alertsCount = dirtyRooms + maintenanceRequests;

    res.json({
      hotel: targetHotel
        ? {
            id: targetHotel.id,
            name: targetHotel.name,
            location: targetHotel.location,
            starRating: targetHotel.starRating,
          }
        : null,
      totalHotels,
      activeHotels,
      totalRooms,
      availableRooms,
      occupiedRooms,
      reservedRooms,
      maintenanceRooms,
      occupancyRate,
      todayCheckIns,
      todayCheckOuts,
      pendingConfirmations,
      revenueToday: Math.round(revenueToday),
      monthlyRevenue: Math.round(monthlyRevenue),
      monthlyNetPayable: Math.round(monthlyNetPayable),
      commissionDue: Math.round(commissionDue),
      outstandingSettlement: Math.round(outstandingSettlement),
      housekeeping: {
        clean: cleanRooms,
        dirty: dirtyRooms,
        inspected: inspectedRooms,
      },
      winterOps: latestWinterLog || null,
      maintenanceRequests,
      alertsCount,
    });
  } catch (error: any) {
    console.error('Failed to get hospitality dashboard KPIs:', error);
    res.status(500).json({ error: error.message || 'Failed to aggregate dashboard KPIs' });
  }
};

// --- Room Category Management ---
export const getRoomCategories = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    const { where } = resolveScopedHotelWhere({ hotel: withStrictTenantScope({}, req.tenantId) }, req.user, hotelId);
    const categories = await prisma.roomCategory.findMany({
      where,
      include: { hotel: { select: { id: true, name: true, location: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(categories);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createRoomCategory = async (req: any, res: Response) => {
  const { hotelId, name, basePrice, capacity, maxOccupancy, amenities, imageUrl } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || !name) {
      return res.status(400).json({ error: 'hotelId and category name are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, hotel.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant category creation denied' });
    }

    if (!Number.isFinite(Number(basePrice ?? 0)) || Number(basePrice)<0 ||
        (maxOccupancy!==undefined && (!Number.isInteger(Number(maxOccupancy)) || Number(maxOccupancy)<1))) {
      return res.status(400).json({error:'Invalid category price or occupancy.'});
    }
    const category = await prisma.roomCategory.create({
      data: {
        hotelId: cleanHotelId,
        name: String(name).trim(),
        basePrice: Number(basePrice || 0),
        capacity: Number(capacity || 2),
        maxOccupancy: Number(maxOccupancy || 3),
        amenities: JSON.stringify(
          Array.isArray(amenities) ? amenities : typeof amenities === 'string' ? safeParse(amenities) : []
        ),
        imageUrl: imageUrl || null,
      },
      include: { hotel: { select: { id: true, name: true, location: true } } },
    });

    const payload = {
      type: 'CREATE',
      message: `New room category added: ${category.name}`,
      hotelId: cleanHotelId,
      category,
    };
    publishHospitalityEvent('category-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(category);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateRoomCategory = async (req: any, res: Response) => {
  const { id } = req.params;
  const { name, basePrice, capacity, maxOccupancy, amenities, imageUrl } = req.body;
  try {
    const existing = await prisma.roomCategory.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Room category not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant category modification denied' });
    }

    if ((basePrice!==undefined && (!Number.isFinite(Number(basePrice)) || Number(basePrice)<0)) ||
        (maxOccupancy!==undefined && (!Number.isInteger(Number(maxOccupancy)) || Number(maxOccupancy)<1))) {
      return res.status(400).json({error:'Invalid category price or occupancy.'});
    }
    const category = await prisma.roomCategory.update({
      where: { id },
      data: {
        name: name !== undefined ? String(name).trim() : undefined,
        basePrice: basePrice !== undefined ? Number(basePrice) : undefined,
        capacity: capacity !== undefined ? Number(capacity) : undefined,
        maxOccupancy: maxOccupancy !== undefined ? Number(maxOccupancy) : undefined,
        amenities:
          amenities !== undefined
            ? JSON.stringify(Array.isArray(amenities) ? amenities : safeParse(amenities))
            : undefined,
        imageUrl: imageUrl !== undefined ? imageUrl : undefined,
      },
      include: { hotel: { select: { id: true, name: true, location: true } } },
    });

    const payload = {
      type: 'UPDATE',
      message: `Room category updated: ${category.name}`,
      hotelId: existing.hotelId,
      category,
    };
    publishHospitalityEvent('category-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.json(category);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteRoomCategory = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.roomCategory.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Room category not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant category deletion denied' });
    }
    // This foreign key cascades; deleting a category must never erase an
    // occupied room or silently remove physical inventory.
    const removed = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "RoomCategory" WHERE "id" = ${id} FOR UPDATE`;
      if (await tx.hotelRoom.count({ where: { categoryId: id } })) return false;
      await tx.roomCategory.delete({ where: { id } });
      return true;
    });
    if (!removed) return res.status(409).json({ error: 'Move or remove the rooms in this category first.' });

    const payload = {
      type: 'DELETE',
      message: `Room category removed: ${existing.name}`,
      hotelId: existing.hotelId,
      categoryId: id,
    };
    publishHospitalityEvent('category-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Seasonal Tariffs & Dynamic Rates ---
export const getSeasonalRates = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  const categoryId = normalizeHotelId(req.query.categoryId);
  try {
    if (hotelId && !canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this property' });
    }
    const { where: scopedHotelWhere, denied } = resolveScopedHotelWhere(
      { hotel: withStrictTenantScope({}, req.tenantId) },
      req.user,
      hotelId && !categoryId ? hotelId : null
    );
    if (denied) return res.status(403).json({ error: 'Forbidden: Property outside scope' });
    const where: any = {
      category: scopedHotelWhere,
    };
    if (categoryId) {
      where.categoryId = categoryId;
    }

    const rates = await prisma.seasonalRate.findMany({
      where,
      include: {
        category: {
          include: {
            hotel: { select: { id: true, name: true, location: true } },
          },
        },
      },
      orderBy: { startDate: 'asc' },
    });
    res.json(rates);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createSeasonalRate = async (req: any, res: Response) => {
  const { categoryId, seasonName, name, startDate, endDate, multiplier, flatRate } = req.body;
  try {
    const resolvedSeasonName = String(seasonName || name || '').trim();
    if (!categoryId || !resolvedSeasonName || !startDate || !endDate) {
      return res.status(400).json({ error: 'categoryId, seasonName, startDate, and endDate are required.' });
    }
    const numericMultiplier = multiplier !== undefined ? Number(multiplier) : 1.0;
    if (!Number.isFinite(numericMultiplier) || numericMultiplier <= 0) {
      return res.status(400).json({ error: 'multiplier must be greater than 0.' });
    }
    if (flatRate!=null && (!Number.isFinite(Number(flatRate)) || Number(flatRate)<0)) return res.status(400).json({error:'Invalid flat rate.'});
    const start = normalizeUtcDate(startDate);
    const end = normalizeUtcDate(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      return res.status(400).json({ error: 'Invalid date range: endDate must be on or after startDate.' });
    }

    const category = await prisma.roomCategory.findUnique({
      where: { id: categoryId },
      include: { hotel: true },
    });
    if (!category) return res.status(404).json({ error: 'Room category not found' });
    if (!canAccessTenantRecord(req, category.hotel?.organizationId) || !canAccessScopedHotel(req.user,category.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant tariff creation denied' });
    }

    const rate = await prisma.seasonalRate.create({
      data: {
        categoryId,
        seasonName: resolvedSeasonName,
        startDate: start,
        endDate: end,
        multiplier: numericMultiplier,
        flatRate: flatRate !== undefined && flatRate !== null && flatRate !== '' ? Number(flatRate) : null,
      },
      include: {
        category: {
          include: {
            hotel: { select: { id: true, name: true, location: true } },
          },
        },
      },
    });

    const payload = {
      type: 'CREATE',
      message: `Seasonal tariff created: ${rate.seasonName} (${rate.multiplier}x)`,
      hotelId: category.hotelId,
      rate,
    };
    publishHospitalityEvent('tariff-updated', payload, {
      io: req.io,
      tenantId: category.hotel?.organizationId,
      hotelId: category.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: category.hotel?.organizationId,
      hotelId: category.hotelId,
    });

    res.status(201).json(rate);
  } catch (error: any) {
    if (error instanceof InventoryConflictError) return res.status(400).json({error:error.message});
    res.status(500).json({ error: error.message });
  }
};

export const updateSeasonalRate = async (req: any, res: Response) => {
  const { id } = req.params;
  const { multiplier, flatRate, seasonName, startDate, endDate } = req.body;
  try {
    const existing = await prisma.seasonalRate.findUnique({
      where: { id },
      include: { category: { include: { hotel: true } } },
    });
    if (!existing) return res.status(404).json({ error: 'Seasonal rate not found' });
    if (!canAccessTenantRecord(req, existing.category?.hotel?.organizationId) || !canAccessScopedHotel(req.user,existing.category.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant tariff modification denied' });
    }

    if ((multiplier!==undefined && (!Number.isFinite(Number(multiplier)) || Number(multiplier)<=0)) ||
        (flatRate!=null && (!Number.isFinite(Number(flatRate)) || Number(flatRate)<0))) return res.status(400).json({error:'Invalid tariff.'});
    const nextStart = normalizeUtcDate(startDate ?? existing.startDate);
    const nextEnd = normalizeUtcDate(endDate ?? existing.endDate);
    if (nextEnd < nextStart) {
      return res.status(400).json({ error: 'Invalid date range: endDate must be on or after startDate.' });
    }

    const rate = await prisma.seasonalRate.update({
      where: { id },
      data: {
        multiplier: multiplier !== undefined ? Number(multiplier) : undefined,
        flatRate: flatRate === null || flatRate === '' ? null : flatRate !== undefined ? Number(flatRate) : undefined,
        seasonName: seasonName ? String(seasonName).trim() : undefined,
        startDate: startDate ? nextStart : undefined,
        endDate: endDate ? nextEnd : undefined,
      },
      include: {
        category: {
          include: {
            hotel: { select: { id: true, name: true, location: true } },
          },
        },
      },
    });

    const payload = {
      type: 'UPDATE',
      message: `Seasonal tariff updated: ${rate.seasonName} (${rate.multiplier}x)`,
      hotelId: existing.category?.hotelId,
      rate,
    };
    publishHospitalityEvent('tariff-updated', payload, {
      io: req.io,
      tenantId: existing.category?.hotel?.organizationId,
      hotelId: existing.category?.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.category?.hotel?.organizationId,
      hotelId: existing.category?.hotelId,
    });

    res.json(rate);
  } catch (error: any) {
    if (error instanceof InventoryConflictError) return res.status(400).json({error:error.message});
    res.status(500).json({ error: error.message });
  }
};

export const deleteSeasonalRate = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.seasonalRate.findUnique({
      where: { id },
      include: { category: { include: { hotel: true } } },
    });
    if (!existing) return res.status(404).json({ error: 'Seasonal rate not found' });
    if (!canAccessTenantRecord(req, existing.category?.hotel?.organizationId) || !canAccessScopedHotel(req.user,existing.category.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant tariff deletion denied' });
    }

    await prisma.seasonalRate.delete({ where: { id } });

    const payload = {
      type: 'DELETE',
      message: `Seasonal tariff deleted: ${existing.seasonName}`,
      hotelId: existing.category?.hotelId,
      rateId: id,
    };
    publishHospitalityEvent('tariff-updated', payload, {
      io: req.io,
      tenantId: existing.category?.hotel?.organizationId,
      hotelId: existing.category?.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.category?.hotel?.organizationId,
      hotelId: existing.category?.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Hotel Room Management ---
export const getHotelRooms = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    const { where } = resolveScopedHotelWhere({ hotel: withStrictTenantScope({}, req.tenantId) }, req.user, hotelId);
    const rooms = await prisma.hotelRoom.findMany({
      where,
      include: {
        category: true,
        hotel: { select: { id: true, name: true, location: true } },
      },
      orderBy: { roomNumber: 'asc' },
    });
    res.json(rooms);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// Room numbers identify maintenance and turnover work as well as check-in
// selections. Serialize numbering changes even when no room has that number yet.
async function roomNumberTaken(tx: Prisma.TransactionClient, hotelId: string, roomNumber: string) {
  await tx.$queryRaw`SELECT "id" FROM "Hotel" WHERE "id" = ${hotelId} FOR UPDATE`;
  return tx.hotelRoom.findFirst({ where: { hotelId, roomNumber }, select: { id: true } });
}

async function openRoomTasks(tx: Prisma.TransactionClient, room: { id: string; hotelId: string; roomNumber: string }) {
  await tx.$queryRaw`SELECT "id" FROM "HotelRoom" WHERE "id" = ${room.id} FOR UPDATE`;
  const where = { hotelId: room.hotelId, roomNumber: room.roomNumber };
  const maintenance = await tx.maintenanceRequest.findFirst({
    where: { ...where, status: { in: ['PENDING', 'IN_PROGRESS'] } }, select: { id: true },
  });
  const cleaning = await tx.housekeepingTask.findFirst({
    where: { ...where, status: { notIn: ['CLEAN', 'INSPECTED'] } }, select: { id: true },
  });
  return { maintenance, cleaning };
}

export const createHotelRoom = async (req: any, res: Response) => {
  const {
    hotelId,
    categoryId,
    roomNumber,
    floor,
    status,
    operationalStatus,
    housekeeping,
    bukhariActive,
    electricWarmerActive,
    assignedHousekeeper,
    housekeepingPriority,
  } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || !categoryId || !roomNumber) {
      return res.status(400).json({ error: 'hotelId, categoryId, and roomNumber are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, hotel.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room creation denied' });
    }
    if (!await prisma.roomCategory.findFirst({ where: { id: categoryId, hotelId: cleanHotelId } })) {
      return res.status(400).json({ error: 'Choose a category at this property.' });
    }

    const number = String(roomNumber).trim();
    const room = await prisma.$transaction(async tx => {
      if (await roomNumberTaken(tx, cleanHotelId, number)) return null;
      return tx.hotelRoom.create({
        data: {
          hotelId: cleanHotelId, categoryId, roomNumber: number,
          floor: floor ? String(floor).trim() : null,
          status: status || 'AVAILABLE',
          operationalStatus: operationalStatus || 'AVAILABLE_CLEAN',
          housekeeping: housekeeping || 'CLEAN',
          bukhariActive: Boolean(bukhariActive),
          electricWarmerActive: Boolean(electricWarmerActive),
          assignedHousekeeper: assignedHousekeeper || null,
          housekeepingPriority: housekeepingPriority || 'NORMAL',
        },
        include: {
          category: true,
          hotel: { select: { id: true, name: true, location: true } },
        },
      });
    });
    if (!room) return res.status(409).json({ error: 'This property already has a room with that number.' });

    const payload = {
      type: 'CREATE',
      message: `Physical room ${room.roomNumber} registered`,
      hotelId: cleanHotelId,
      room,
    };
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(room);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateHotelRoom = async (req: any, res: Response) => {
  const { id } = req.params;
  const {
    status,
    operationalStatus,
    housekeeping,
    roomNumber,
    floor,
    categoryId,
    bukhariActive,
    electricWarmerActive,
    assignedHousekeeper,
    housekeepingPriority,
    maintenanceNotes,
  } = req.body;

  try {
    const existing = await prisma.hotelRoom.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Room not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room modification denied' });
    }
    if (existing.currentReservationId && (
      (categoryId !== undefined && categoryId !== existing.categoryId) ||
      (roomNumber !== undefined && String(roomNumber).trim() !== existing.roomNumber) ||
      (status !== undefined && status !== existing.status) ||
      (operationalStatus !== undefined && operationalStatus !== existing.operationalStatus)
    )) {
      return res.status(409).json({ error: 'Move or check out the guest before changing an assigned room.' });
    }
    if (categoryId !== undefined && !await prisma.roomCategory.findFirst({ where: { id: categoryId, hotelId: existing.hotelId } })) {
      return res.status(400).json({ error: 'Choose a category at this property.' });
    }

    const updateData: any = {};
    if (status !== undefined) updateData.status = status;
    if (operationalStatus !== undefined) updateData.operationalStatus = operationalStatus;
    if (housekeeping !== undefined) updateData.housekeeping = housekeeping;
    if (roomNumber !== undefined) updateData.roomNumber = String(roomNumber).trim();
    if (floor !== undefined) updateData.floor = floor;
    if (categoryId !== undefined) updateData.categoryId = categoryId;
    if (bukhariActive !== undefined) updateData.bukhariActive = Boolean(bukhariActive);
    if (electricWarmerActive !== undefined) updateData.electricWarmerActive = Boolean(electricWarmerActive);
    if (assignedHousekeeper !== undefined) updateData.assignedHousekeeper = assignedHousekeeper;
    if (housekeepingPriority !== undefined) updateData.housekeepingPriority = housekeepingPriority;
    if (maintenanceNotes !== undefined) updateData.maintenanceNotes = maintenanceNotes;

    const room = await prisma.$transaction(async tx => {
      await lockSource(tx,'HOTEL',existing.hotelId);
      const renaming = roomNumber !== undefined && updateData.roomNumber !== existing.roomNumber;
      if (renaming && await roomNumberTaken(tx, existing.hotelId, updateData.roomNumber)) return null;
      if (renaming || status !== undefined || operationalStatus !== undefined || housekeeping !== undefined) {
        const { maintenance, cleaning } = await openRoomTasks(tx, existing);
        if (renaming && (maintenance || cleaning)) return null;
        if (maintenance && ((status !== undefined && status !== 'MAINTENANCE') ||
            (operationalStatus !== undefined && !['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(operationalStatus)))) return null;
        if (cleaning && (['CLEAN', 'INSPECTED'].includes(housekeeping) || operationalStatus === 'AVAILABLE_CLEAN')) return null;
      }
      return tx.hotelRoom.update({
        where: { id, updatedAt: existing.updatedAt, currentReservationId: existing.currentReservationId ?? null },
        data: updateData,
        include: {
          category: true,
          hotel: { select: { id: true, name: true, location: true } },
        },
      });
    });
    if (!room) return res.status(409).json({ error: 'Check for a duplicate room number or unfinished maintenance and housekeeping tasks.' });

    const payload = {
      type: 'UPDATE',
      message: `Room ${room.roomNumber} updated`,
      hotelId: existing.hotelId,
      room,
    };
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.json(room);
  } catch (error: any) {
    if (error.code === 'P2025') return res.status(409).json({ error: 'The room changed. Refresh to check its assignment.' });
    res.status(500).json({ error: error.message });
  }
};

export const deleteHotelRoom = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.hotelRoom.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Room not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant room deletion denied' });
    }
    const removed = await prisma.$transaction(async tx => {
      await lockSource(tx,'HOTEL',existing.hotelId);
      const { maintenance, cleaning } = await openRoomTasks(tx, existing);
      if (maintenance || cleaning) return null;
      return tx.hotelRoom.deleteMany({
        where: { id, currentReservationId: null, updatedAt: existing.updatedAt, status: { not: 'OCCUPIED' } },
      });
    });
    if (!removed?.count) return res.status(409).json({ error: 'Check the room assignment and finish any open tasks before deleting this room.' });

    const payload = {
      type: 'DELETE',
      message: `Room ${existing.roomNumber} deleted`,
      hotelId: existing.hotelId,
      roomId: id,
    };
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Housekeeping & Maintenance Request ---
// Desk, maintenance and housekeeping writes all touch the same room. Read its
// current assignment only after taking the row lock, in the task transaction.
async function lockTaskRoom(tx: Prisma.TransactionClient, { hotelId, roomNumber }: { hotelId: string; roomNumber: string }) {
  await tx.$queryRaw`SELECT "id" FROM "HotelRoom" WHERE "hotelId" = ${hotelId}
    AND "roomNumber" = ${roomNumber} ORDER BY "id" FOR UPDATE`;
  return tx.hotelRoom.findFirst({ where: { hotelId, roomNumber } });
}

async function syncMaintenance(tx: Prisma.TransactionClient, { hotelId, roomNumber }: { hotelId: string; roomNumber: string }) {
  const room = await lockTaskRoom(tx, { hotelId, roomNumber });
  if (!room || room.operationalStatus === 'OUT_OF_SERVICE') return;
  const open = await tx.maintenanceRequest.findFirst({
    where: { hotelId, roomNumber, status: { in: ['PENDING', 'IN_PROGRESS'] } }, select: { id: true },
  });
  if (open) {
    await tx.hotelRoom.update({
      where: { id: room.id }, data: { status: 'MAINTENANCE', operationalStatus: 'UNDER_MAINTENANCE' },
    });
  } else if (room.operationalStatus === 'UNDER_MAINTENANCE') {
    const stay = room.currentReservationId && await tx.hotelReservation.findUnique({
      where: { id: room.currentReservationId }, select: { status: true },
    });
    const occupied = stay && stay.status === 'Checked-In';
    const available = ['CLEAN', 'INSPECTED'].includes(room.housekeeping) ? 'AVAILABLE_CLEAN' : 'AVAILABLE_DIRTY';
    await tx.hotelRoom.update({
      where: { id: room.id },
      data: {
        status: occupied ? 'OCCUPIED' : 'AVAILABLE',
        operationalStatus: occupied ? 'OCCUPIED' : room.currentReservationId ? 'RESERVED' : available,
      },
    });
  }
}

export const getMaintenanceRequests = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    const { where } = resolveScopedHotelWhere({ hotel: withStrictTenantScope({}, req.tenantId) }, req.user, hotelId);
    const logs = await prisma.maintenanceRequest.findMany({
      where,
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(logs);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createMaintenanceRequest = async (req: any, res: Response) => {
  const { hotelId, roomNumber, task, priority, status, cost } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || !roomNumber || !task) {
      return res.status(400).json({ error: 'hotelId, roomNumber, and task are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, hotel.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant maintenance creation denied' });
    }

    const request = await prisma.$transaction(async tx => {
      const created = await tx.maintenanceRequest.create({
        data: {
          hotelId: cleanHotelId,
          roomNumber: String(roomNumber).trim(),
          task: String(task).trim(),
          priority: priority || 'MEDIUM',
          status: status || 'PENDING',
          cost: Number(cost || 0),
          loggedBy: req.user?.name || 'Operator',
        },
      });
      if (created.status !== 'RESOLVED') await syncMaintenance(tx, created);
      return created;
    });

    const payload = {
      type: 'CREATE',
      message: `Maintenance request logged for room ${roomNumber}`,
      hotelId: cleanHotelId,
      request,
    };
    publishHospitalityEvent('maintenance-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(request);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateMaintenanceRequest = async (req: any, res: Response) => {
  const { id } = req.params;
  const { status, cost, priority, task } = req.body;
  try {
    const existing = await prisma.maintenanceRequest.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Maintenance request not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant maintenance update denied' });
    }

    const request = await prisma.$transaction(async tx => {
      const updated = await tx.maintenanceRequest.update({
        where: { id },
        data: {
          status,
          cost: cost !== undefined ? Number(cost) : undefined,
          priority,
          task: task !== undefined ? String(task).trim() : undefined,
        },
      });
      if (status !== undefined) await syncMaintenance(tx, updated);
      return updated;
    });

    const payload = {
      type: 'UPDATE',
      message: `Maintenance request for room ${request.roomNumber} marked as ${request.status}`,
      hotelId: request.hotelId,
      request,
    };
    publishHospitalityEvent('maintenance-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: request.hotelId,
    });
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: request.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: request.hotelId,
    });

    res.json(request);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteMaintenanceRequest = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.maintenanceRequest.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Maintenance request not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant maintenance deletion denied' });
    }

    await prisma.$transaction(async tx => {
      const deleted = await tx.maintenanceRequest.delete({ where: { id } });
      if (deleted.status !== 'RESOLVED') await syncMaintenance(tx, deleted);
    });

    const payload = {
      type: 'DELETE',
      message: `Maintenance request removed for room ${existing.roomNumber}`,
      hotelId: existing.hotelId,
      requestId: id,
    };
    publishHospitalityEvent('maintenance-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Vendor Settlements ---
export const getVendorSettlements = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    const scope = resolveScopedHotelWhere({}, req.user, hotelId);
    if (scope.denied) return res.status(403).json({ error: 'Property outside settlement scope.' });
    const settlements = await prisma.vendorSettlement.findMany({
      where: {
        hotel: withStrictTenantScope({}, req.tenantId),
        ...scope.where,
      },
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { payoutDate: 'desc' },
    });
    res.json(settlements);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createVendorSettlement = async (req: any, res: Response) => {
  const {
    hotelId,
    amount,
    commissionDues,
    netPaid,
    transactionRef,
    status,
    payoutDate,
    bankAccountName,
    bankAccountNumber,
    ifscCode,
    notes,
    bookingIds,
  } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || amount === undefined) {
      return res.status(400).json({ error: 'hotelId and settlement amount are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, cleanHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant settlement creation denied' });
    }

    const numericAmount = Number(amount);
    const numericCommission = Number(commissionDues || 0);
    if (!Number.isFinite(numericAmount) || numericAmount < 0 || !Number.isFinite(numericCommission) || numericCommission < 0) {
      return res.status(400).json({ error: 'Settlement amount and commission must be non-negative numbers.' });
    }
    if (numericCommission > numericAmount) {
      return res.status(400).json({ error: 'Commission cannot exceed the gross settlement amount.' });
    }
    const numericNetPaid = Math.max(0, numericAmount - numericCommission);

    const settlement = await prisma.vendorSettlement.create({
      data: {
        hotelId: cleanHotelId,
        amount: numericAmount,
        commissionDues: numericCommission,
        netPaid: numericNetPaid,
        payoutDate: payoutDate ? new Date(payoutDate) : new Date(),
        transactionRef: transactionRef ? String(transactionRef).trim() : null,
        status: status || 'COMPLETED',
        bankAccountName: bankAccountName || hotel.bankAccountName || null,
        bankAccountNumber: bankAccountNumber || hotel.bankAccountNumber || null,
        ifscCode: ifscCode || hotel.bankIfsc || null,
        notes: notes || null,
        bookingIds: bookingIds ? (typeof bookingIds === 'string' ? bookingIds : JSON.stringify(bookingIds)) : null,
      },
      include: { hotel: { select: { id: true, name: true } } },
    });

    invalidateMarketplaceMetrics();
    const payload = {
      type: 'CREATE',
      message: `Settlement recorded for ${hotel.name}`,
      hotelId: cleanHotelId,
      settlementId: settlement.id,
    };
    publishHospitalityEvent('settlement-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(settlement);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateVendorSettlement = async (req: any, res: Response) => {
  const { id } = req.params;
  const {
    amount,
    commissionDues,
    netPaid,
    status,
    transactionRef,
    payoutDate,
    bankAccountName,
    bankAccountNumber,
    ifscCode,
    notes,
  } = req.body;
  try {
    const existing = await prisma.vendorSettlement.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Settlement record not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant settlement modification denied' });
    }

    const updateData: any = {};
    const nextAmount = amount !== undefined ? Number(amount) : Number(existing.amount || 0);
    const nextCommission = commissionDues !== undefined ? Number(commissionDues) : Number(existing.commissionDues || 0);
    if (!Number.isFinite(nextAmount) || nextAmount < 0 || !Number.isFinite(nextCommission) || nextCommission < 0) {
      return res.status(400).json({ error: 'Settlement amount and commission must be non-negative numbers.' });
    }
    if (nextCommission > nextAmount) {
      return res.status(400).json({ error: 'Commission cannot exceed the gross settlement amount.' });
    }
    if (amount !== undefined) updateData.amount = nextAmount;
    if (commissionDues !== undefined) updateData.commissionDues = nextCommission;
    if (amount !== undefined || commissionDues !== undefined || netPaid !== undefined) {
      updateData.netPaid = Math.max(0, nextAmount - nextCommission);
    }
    if (status !== undefined) updateData.status = status;
    if (transactionRef !== undefined) updateData.transactionRef = transactionRef ? String(transactionRef).trim() : null;
    if (payoutDate !== undefined) updateData.payoutDate = new Date(payoutDate);
    if (bankAccountName !== undefined) updateData.bankAccountName = bankAccountName;
    if (bankAccountNumber !== undefined) updateData.bankAccountNumber = bankAccountNumber;
    if (ifscCode !== undefined) updateData.ifscCode = ifscCode;
    if (notes !== undefined) updateData.notes = notes;

    const settlement = await prisma.vendorSettlement.update({
      where: { id },
      data: updateData,
      include: { hotel: { select: { id: true, name: true } } },
    });

    const payload = {
      type: 'UPDATE',
      message: `Settlement updated for ${existing.hotel?.name || 'Property'}: ${settlement.status}`,
      hotelId: existing.hotelId,
      settlementId: settlement.id,
    };
    publishHospitalityEvent('settlement-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.json(settlement);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteVendorSettlement = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.vendorSettlement.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Settlement record not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant settlement deletion denied' });
    }

    await prisma.vendorSettlement.delete({ where: { id } });

    const payload = {
      type: 'DELETE',
      message: `Settlement record deleted for ${existing.hotel?.name || 'Property'}`,
      hotelId: existing.hotelId,
      settlementId: id,
    };
    publishHospitalityEvent('settlement-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Hotel Reviews ---
export const getHotelReviews = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    if (hotelId && !canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this property' });
    }
    const { where, denied } = resolveScopedHotelWhere(
      { hotel: withStrictTenantScope({}, req.tenantId) },
      req.user,
      hotelId
    );
    if (denied) return res.status(403).json({ error: 'Forbidden: Property outside scope' });
    const reviews = await prisma.hotelReview.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    res.json(reviews);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createHotelReview = async (req: any, res: Response) => {
  const { hotelId, guestName, rating, comment } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || !guestName) {
      return res.status(400).json({ error: 'hotelId and guestName are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, cleanHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant or out-of-scope review creation denied' });
    }

    const numericRating = Math.round(Number(rating));
    if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' });
    }
    const cleanComment = sanitizeReviewText(comment || '', 2000);
    const review = await prisma.hotelReview.create({
      data: {
        hotelId: cleanHotelId,
        organizationId: hotel.organizationId,
        guestName: String(guestName).trim(),
        rating: numericRating,
        comment: cleanComment,
        sentiment: numericRating >= 4 ? 'POSITIVE' : numericRating <= 2 ? 'NEGATIVE' : 'NEUTRAL',
        verifiedBooking: false,
        moderationStatus: 'PENDING',
        moderationHistory: [
          {
            status: 'PENDING',
            actorId: String(req.user?.id || 'staff'),
            actorRole: String(req.user?.role || 'operations'),
            at: new Date().toISOString(),
            note: 'Logged via operations desk; requires independent verification before publication.',
          },
        ],
      },
    });

    res.status(201).json(review);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Housekeeping CMS ---
async function syncHousekeeping(tx: Prisma.TransactionClient, task: HousekeepingTask, created = false) {
  const { hotelId, roomNumber } = task;
  const room = await lockTaskRoom(tx, task);
  if (!room) return;
  const unfinished = await tx.housekeepingTask.findFirst({
    where: { hotelId, roomNumber, status: { notIn: ['CLEAN', 'INSPECTED'] } }, select: { id: true },
  });
  const housekeeping = unfinished ? 'DIRTY' : task.status;
  const available = !room.currentReservationId && room.status === 'AVAILABLE' &&
    ['AVAILABLE_DIRTY', 'AVAILABLE_CLEAN'].includes(room.operationalStatus);
  await tx.hotelRoom.update({
    where: { id: room.id },
    data: {
      housekeeping,
      ...(available ? { operationalStatus: unfinished ? 'AVAILABLE_DIRTY' : 'AVAILABLE_CLEAN' } : {}),
      assignedHousekeeper: created ? task.assignedTo || room.assignedHousekeeper : task.assignedTo,
      ...(created ? { housekeepingPriority: task.priority } : {}),
    },
  });
}

export const getHousekeepingTasks = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  const { status, priority } = req.query;
  try {
    const { where } = resolveScopedHotelWhere({ hotel: withStrictTenantScope({}, req.tenantId) }, req.user, hotelId);
    if (status && status !== 'ALL') where.status = String(status);
    if (priority && priority !== 'ALL') where.priority = String(priority);

    const tasks = await prisma.housekeepingTask.findMany({
      where,
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(tasks);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createHousekeepingTask = async (req: any, res: Response) => {
  const { hotelId, roomNumber, taskType, priority, assignedTo, notes } = req.body;
  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId || !roomNumber) {
      return res.status(400).json({ error: 'hotelId and roomNumber are required.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, hotel.id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant housekeeping creation denied' });
    }

    const task = await prisma.$transaction(async tx => {
      const created = await tx.housekeepingTask.create({
        data: {
          hotelId: cleanHotelId,
          roomNumber: String(roomNumber).trim(),
          taskType: taskType || 'TURNOVER',
          priority: priority || 'NORMAL',
          status: 'DIRTY',
          assignedTo: assignedTo || null,
          notes: notes || null,
        },
      });
      await syncHousekeeping(tx, created, true);
      return created;
    });

    const payload = {
      type: 'HOUSEKEEPING_TASK_CREATED',
      message: `Housekeeping task logged for room ${roomNumber}`,
      hotelId: cleanHotelId,
      task,
    };
    publishHospitalityEvent('housekeeping-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(task);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateHousekeepingTask = async (req: any, res: Response) => {
  const { id } = req.params;
  const { status, assignedTo, notes, linenChanged, inspectedBy } = req.body;
  try {
    const existing = await prisma.housekeepingTask.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Housekeeping task not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant housekeeping update denied' });
    }

    const updateData: any = {};
    if (status !== undefined) {
      updateData.status = status;
      if (status === 'CLEAN' || status === 'INSPECTED') {
        updateData.completedAt = new Date();
      }
    }
    if (assignedTo !== undefined) updateData.assignedTo = assignedTo;
    if (notes !== undefined) updateData.notes = notes;
    if (linenChanged !== undefined) updateData.linenChanged = Boolean(linenChanged);
    if (inspectedBy !== undefined) updateData.inspectedBy = inspectedBy;

    const task = await prisma.$transaction(async tx => {
      const updated = await tx.housekeepingTask.update({ where: { id }, data: updateData });
      await syncHousekeeping(tx, updated);
      return updated;
    });

    const payload = {
      type: 'HOUSEKEEPING_TASK_UPDATED',
      message: `Room ${task.roomNumber} housekeeping is now ${task.status}`,
      hotelId: task.hotelId,
      task,
    };
    publishHospitalityEvent('housekeeping-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: task.hotelId,
    });
    publishHospitalityEvent('room-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: task.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: task.hotelId,
    });

    res.json(task);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteHousekeepingTask = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.housekeepingTask.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Housekeeping task not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant housekeeping deletion denied' });
    }

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.housekeepingTask.delete({ where: { id } });
      await syncHousekeeping(tx, { ...deleted, status: 'CLEAN' });
    });

    const payload = {
      type: 'DELETE',
      message: `Housekeeping task removed for room ${existing.roomNumber}`,
      hotelId: existing.hotelId,
      taskId: id,
    };
    publishHospitalityEvent('housekeeping-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Winter Operations & Heating Readiness ---
export const getWinterOpsStatus = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    if (hotelId && !canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this property' });
    }
    const { where, denied } = resolveScopedHotelWhere(
      { hotel: withStrictTenantScope({}, req.tenantId) },
      req.user,
      hotelId
    );
    if (denied) return res.status(403).json({ error: 'Forbidden: Property outside scope' });
    const log = await prisma.winterOpsLog.findFirst({
      where,
      orderBy: { createdAt: 'desc' },
    });

    if (!log) {
      return res.json(null);
    }
    res.json(attachWinterVerificationMeta(log));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getWinterOpsLogs = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    if (hotelId && !canAccessScopedHotel(req.user, hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key scope excludes this property' });
    }
    const { where, denied } = resolveScopedHotelWhere(
      { hotel: withStrictTenantScope({}, req.tenantId) },
      req.user,
      hotelId
    );
    if (denied) return res.status(403).json({ error: 'Forbidden: Property outside scope' });
    const logs = await prisma.winterOpsLog.findMany({
      where,
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    res.json(logs.map((entry) => attachWinterVerificationMeta(entry)));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * GET /api/hotels/operations/analytics
 * Period-aligned IST occupancy trends, ADR, and RevPAR calculated from real DB records.
 */
export const getHospitalityAnalytics = async (req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const requestedHotelId = normalizeHotelId(req.query.hotelId);
    const permittedHotelIds = parsePermittedHotelIds(req.user?.propertyScope);
    if (requestedHotelId && !canAccessScopedHotel(req.user, requestedHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Portal key propertyScope excludes this hotel' });
    }

    const rawDays = parseInt(String(req.query.days || '14'), 10);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, rawDays)) : 14;
    const rawEndDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : undefined;
    if (rawEndDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawEndDate)) {
      return res.status(400).json({ error: 'endDate must use YYYY-MM-DD format.' });
    }

    const baseHotelScope = withStrictTenantScope({}, req.tenantId);
    const tenantHotelScope = permittedHotelIds
      ? {
          ...baseHotelScope,
          id: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds },
        }
      : baseHotelScope;

    if (requestedHotelId) {
      const targetHotel = await prisma.hotel.findUnique({ where: { id: requestedHotelId }, select: { id: true, organizationId: true } });
      if (!targetHotel) return res.status(404).json({ error: 'Hotel not found' });
      if (!canAccessTenantRecord(req, targetHotel.organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant hotel analytics access denied' });
      }
    }

    const roomWhere: any = {
      hotel: tenantHotelScope,
      status: { not: 'MAINTENANCE' },
      ...(requestedHotelId ? { hotelId: requestedHotelId } : {}),
      ...(!requestedHotelId && permittedHotelIds
        ? { hotelId: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds } }
        : {}),
    };

    const resWhere: any = withStrictTenantScope(
      {
        status: { in: ['Confirmed', 'Checked-In', 'Checked-Out'] },
        ...(requestedHotelId
          ? { hotelId: requestedHotelId }
          : permittedHotelIds
            ? { hotelId: permittedHotelIds.length === 1 ? permittedHotelIds[0] : { in: permittedHotelIds } }
            : {}),
      },
      req.tenantId
    );

    const [sellableRooms, reservations] = await Promise.all([
      prisma.hotelRoom.count({ where: roomWhere }),
      prisma.hotelReservation.findMany({
        where: resWhere,
        select: {
          id: true,
          checkIn: true,
          checkOut: true,
          status: true,
          roomsCount: true,
          confirmedTariff: true,
          contractRate: true,
          confirmedTaxes: true,
          totalAmount: true,
          mealPlan: true,
        },
      }),
    ]);

    const role = String(req.user?.role || '').toLowerCase();
    const includeFinancials = ['admin', 'director', 'finance', 'operations', 'hospitality'].includes(role);

    const analytics = computeHospitalityAnalytics({
      reservations,
      sellableRooms,
      days,
      endDate: rawEndDate,
      includeFinancials,
    });

    res.json({
      hotelId: requestedHotelId || 'ALL',
      ...analytics,
    });
  } catch (error: any) {
    console.error('[getHospitalityAnalytics] Error:', error.message);
    res.status(500).json({ error: error.message || 'Failed to compute hospitality analytics' });
  }
};

export const updateWinterOpsStatus = async (req: any, res: Response) => {
  const {
    hotelId,
    bukhariStatus,
    firewoodStockDays,
    generatorStatus,
    generatorFuelPct,
    generatorRuntimeHrs,
    gridPowerStatus,
    boilerHotWater,
    snowRoadClearance,
    shikaraGhatStatus,
    notes,
  } = req.body;

  try {
    const cleanHotelId = normalizeHotelId(hotelId);
    if (!cleanHotelId) {
      return res.status(400).json({ error: 'Specific hotelId is required to log Winter Operations telemetry.' });
    }
    const hotel = await prisma.hotel.findUnique({ where: { id: cleanHotelId } });
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
    if (!canAccessTenantRecord(req, hotel.organizationId) || !canAccessScopedHotel(req.user, cleanHotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant or out-of-scope winter ops log denied' });
    }

    const log = await prisma.winterOpsLog.create({
      data: {
        hotelId: cleanHotelId,
        bukhariStatus: bukhariStatus || 'OPERATIONAL',
        firewoodStockDays: Number(firewoodStockDays ?? 7),
        generatorStatus: generatorStatus || 'STANDBY',
        generatorFuelPct: Number(generatorFuelPct ?? 85),
        generatorRuntimeHrs: Number(generatorRuntimeHrs ?? 0),
        gridPowerStatus: gridPowerStatus || 'LIVE',
        boilerHotWater: boilerHotWater || 'ACTIVE',
        snowRoadClearance: snowRoadClearance || 'CLEAR',
        shikaraGhatStatus: shikaraGhatStatus || 'OPEN',
        notes: notes || null,
        updatedBy: req.user?.name || 'Hotel Duty Manager',
      },
    });

    const payload = {
      type: 'WINTER_OPS_UPDATED',
      message: `Winter operations status updated for ${hotel.name}`,
      hotelId: cleanHotelId,
      log,
    };
    publishHospitalityEvent('winter-ops-updated', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: hotel.organizationId,
      hotelId: cleanHotelId,
    });

    res.status(201).json(log);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const patchWinterOpsLog = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.winterOpsLog.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Winter ops log not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant or out-of-scope winter ops update denied' });
    }

    const {
      bukhariStatus,
      firewoodStockDays,
      generatorStatus,
      generatorFuelPct,
      generatorRuntimeHrs,
      gridPowerStatus,
      boilerHotWater,
      snowRoadClearance,
      shikaraGhatStatus,
      notes,
    } = req.body;

    const log = await prisma.winterOpsLog.update({
      where: { id },
      data: {
        bukhariStatus: bukhariStatus !== undefined ? bukhariStatus : undefined,
        firewoodStockDays: firewoodStockDays !== undefined ? Number(firewoodStockDays) : undefined,
        generatorStatus: generatorStatus !== undefined ? generatorStatus : undefined,
        generatorFuelPct: generatorFuelPct !== undefined ? Number(generatorFuelPct) : undefined,
        generatorRuntimeHrs: generatorRuntimeHrs !== undefined ? Number(generatorRuntimeHrs) : undefined,
        gridPowerStatus: gridPowerStatus !== undefined ? gridPowerStatus : undefined,
        boilerHotWater: boilerHotWater !== undefined ? boilerHotWater : undefined,
        snowRoadClearance: snowRoadClearance !== undefined ? snowRoadClearance : undefined,
        shikaraGhatStatus: shikaraGhatStatus !== undefined ? shikaraGhatStatus : undefined,
        notes: notes !== undefined ? notes : undefined,
        updatedBy: req.user?.name || existing.updatedBy,
      },
    });

    const payload = {
      type: 'WINTER_OPS_UPDATED',
      message: `Winter operations log updated`,
      hotelId: existing.hotelId,
      log,
    };
    publishHospitalityEvent('winter-ops-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.json(log);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteWinterOpsLog = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.winterOpsLog.findUnique({
      where: { id },
      include: { hotel: true },
    });
    if (!existing) return res.status(404).json({ error: 'Winter ops log not found' });
    if (!canAccessTenantRecord(req, existing.hotel?.organizationId) || !canAccessScopedHotel(req.user, existing.hotelId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant or out-of-scope winter ops deletion denied' });
    }

    await prisma.winterOpsLog.delete({ where: { id } });

    const payload = {
      type: 'DELETE',
      message: `Winter operations log deleted`,
      hotelId: existing.hotelId,
      logId: id,
    };
    publishHospitalityEvent('winter-ops-updated', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });
    publishHospitalityEvent('new-system-event', payload, {
      io: req.io,
      tenantId: existing.hotel?.organizationId,
      hotelId: existing.hotelId,
    });

    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// --- Settlement Ledger & Financial Breakdown ---
export const getSettlementLedger = async (req: any, res: Response) => {
  const hotelId = normalizeHotelId(req.query.hotelId);
  try {
    const scope = resolveScopedHotelWhere({}, req.user, hotelId);
    if (scope.denied) return res.status(403).json({ error: 'Property outside settlement scope.' });
    const tenantHotelScope = withStrictTenantScope({}, req.tenantId);

    let hotelRecord: any = null;
    if (hotelId) {
      hotelRecord = await prisma.hotel.findUnique({
        where: { id: hotelId },
        select: {
          id: true,
          name: true,
          organizationId: true,
          bankAccountName: true,
          bankName: true,
          bankAccountNumber: true,
          bankIfsc: true,
          paymentTerms: true,
          commissionStructure: true,
        },
      });
      if (!hotelRecord) return res.status(404).json({ error: 'Hotel not found' });
      if (!canAccessTenantRecord(req, hotelRecord.organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant settlement ledger access denied' });
      }
    }

    const reservationFilter = withStrictTenantScope(scope.where, req.tenantId);
    const settlementFilter: any = {
      hotel: tenantHotelScope,
      ...scope.where,
    };

    const reservations = await prisma.hotelReservation.findMany({
      where: {
        ...reservationFilter,
        status: { in: ['Confirmed', 'Checked-In', 'Checked-Out'] },
      },
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { checkOut: 'desc' },
    });

    const settlements = await prisma.vendorSettlement.findMany({
      where: settlementFilter,
      include: { hotel: { select: { id: true, name: true } } },
      orderBy: { payoutDate: 'desc' },
    });

    const totalGrossRevenue = reservations.reduce((s, r) => s + r.totalAmount, 0);
    const totalCommissions = reservations.reduce((s, r) => s + (r.totalAmount - r.hotelDues), 0);
    const totalHotelDues = reservations.reduce((s, r) => s + r.hotelDues, 0);
    const totalSettled = settlements
      .filter((s) => s.status === 'COMPLETED')
      .reduce((s, p) => s + p.netPaid, 0);
    const outstandingDues = Math.max(0, totalHotelDues - totalSettled);

    res.json({
      summary: {
        totalGrossRevenue,
        totalCommissions,
        totalHotelDues,
        totalSettled,
        outstandingDues,
        nextSettlementDate: hotelRecord?.paymentTerms || 'Weekly Settlement Cycle',
      },
      hotelBankDetails: hotelRecord
        ? {
            hotelId: hotelRecord.id,
            hotelName: hotelRecord.name,
            bankAccountName: hotelRecord.bankAccountName || '',
            bankName: hotelRecord.bankName || '',
            bankAccountNumber: hotelRecord.bankAccountNumber || '',
            bankIfsc: hotelRecord.bankIfsc || '',
            paymentTerms: hotelRecord.paymentTerms || '',
            commissionStructure: hotelRecord.commissionStructure || '',
          }
        : null,
      reservations: reservations.map((r) => ({
        id: r.id,
        hotelId: r.hotelId,
        hotelName: r.hotel?.name || '',
        bookingRef: r.bookingReference || `KCH-${r.id.slice(0, 6).toUpperCase()}`,
        guestName: r.guestName,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        roomType: r.roomType,
        grossAmount: r.totalAmount,
        commissionRate: r.commissionRate,
        netPayable: r.hotelDues,
        status: r.status,
        paymentStatus: r.paymentStatus,
      })),
      settlements,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
