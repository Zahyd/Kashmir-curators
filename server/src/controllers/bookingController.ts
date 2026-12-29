import prisma from '../lib/prisma';
import { Request, Response } from 'express';
import { withStrictTenantScope, withTenantScope, canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import { cancelMarketplaceBooking, MarketplaceBookingConflict, marketplaceReference, paymentReviewIds } from '../services/marketplace/checkout';
import { DAY, IST_OFFSET, inventoryConflict, InventoryConflictError, normalizeUtcDate } from '../lib/inventoryExchange';
import { cancelDispatch } from '../lib/inventoryCommitments';
import type { Booking, Prisma } from '@prisma/client';
import { lookupAvailability } from '../services/marketplace/availability';

export const getAllBookings = async (req: any, res: Response) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: withStrictTenantScope({}, req.tenantId),
      include: {
        user: {
          select: {
            name: true,
            email: true,
            phone: true, // TS cache refresh
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const parsedBookings = bookings.map(b => ({
      ...b,
      details: b.details ? JSON.parse(b.details) : {}
    }));

    res.json(parsedBookings);
  } catch (error) {
    console.error('Failed to fetch all bookings:', error);
    res.status(500).json({ error: 'Failed to fetch bookings' });
  }
};

function packageTransfers(booking:Booking) {
  return {userId:booking.userId,organizationId:booking.organizationId,type:'cab',totalAmount:0,
    details:{contains:`"parentPackageBookingId":"${booking.id}"`}};
}

async function linkedDispatches(tx:Prisma.TransactionClient, booking:Booking) {
  const children = booking.type==='package' ? await tx.booking.findMany({where:packageTransfers(booking),select:{id:true}}) : [];
  const trips = await tx.cabReservation.findMany({where:{
    bookingId:{in:[booking.id,...children.map(c=>c.id)]},userId:booking.userId,
    status:{notIn:['CANCELLED','EXPIRED']},
  },orderBy:{id:'asc'}});
  return {children,trips};
}

const autoGenerateCabForPackageBooking = async (packageBooking: Booking) => {
  try {
    if (packageBooking.type !== 'package') return;

    // Check if cab booking already exists for this package booking
    const existingCabBooking = await prisma.booking.findFirst({where:packageTransfers(packageBooking)});

    if (existingCabBooking) return;

    // Create the automatically generated cab booking
    const ref = `KC-CAB-AUTO-${Math.floor(100000 + Math.random() * 900000)}`;
    const serviceDay = normalizeUtcDate(packageBooking.bookingDate);
    const bookingDateStr = serviceDay.toISOString().slice(0,10);

    // Find first active approved cab available on bookingDate within tenant or marketplace-shared pool
    const candidateCabs = await prisma.cab.findMany({
      where: {
        isActive: true,
        verificationStatus: 'APPROVED',
        ...(packageBooking.organizationId
          ? {
              OR: [
                { organizationId: packageBooking.organizationId },
                { visibilityScope: 'MARKETPLACE_SHARED' },
              ],
            }
          : withTenantScope({}, null)),
      },
      include: {
        driverProfile: {
          include: {
            user: { select: { name: true, phone: true } },
          },
        },
      },
      orderBy: { capacity: 'desc' },
      take: 15,
    });

    let partySize = 2;
    try {
      const details = JSON.parse(packageBooking.details);
      const count = Number(details.travelersCount ?? details.partySize ?? details.travelers ??
        (Number(details.adultsCount ?? details.adults ?? 2) + Number(details.childrenCount ?? details.children ?? 0)));
      if (Number.isSafeInteger(count) && count>0) partySize = count;
    } catch { /* Legacy notes can be plain text. */ }
    const available = await lookupAvailability([serviceDay],candidateCabs.map(c=>['CAB',c.id]),{partySize});
    const defaultCab = candidateCabs.find(c=>c.capacity>=partySize && available('CAB',c.id,1)===1);

    const cabDetails = {
      pickupLocation: 'Srinagar Airport (SXR)',
      dropLocation: 'Srinagar Hotel / Resort',
      pickupDateTime: `${bookingDateStr}T10:00`,
      dropDateTime: `${bookingDateStr}T18:00`,
      tripType: 'package-automation',
      estimatedDistance: 120,
      paymentMethod: 'package-inclusive',
      bookingRef: ref,
      parentPackageBookingId: packageBooking.id,
      cabAllocation: defaultCab ? {
        cabId: defaultCab.id,
        cabName: defaultCab.name,
        cabType: defaultCab.type,
        ownership: defaultCab.ownership || 'COMPANY',
        registrationNo: defaultCab.plateNumber || '',
        driverName: defaultCab.driverProfile?.user?.name || '',
        driverPhone: defaultCab.driverProfile?.user?.phone || '',
        pickupDateTime: `${bookingDateStr}T10:00`,
        dropDateTime: `${bookingDateStr}T18:00`,
        pickupLocation: 'Srinagar Airport (SXR)',
        dropLocation: 'Srinagar Hotel / Resort',
        allocatedDates: [bookingDateStr],
        pricing: {
          pricePerKm: defaultCab.pricePerKm,
          estimatedKm: 120,
          baseCost: defaultCab.basePrice,
          driverAllowance: 1500,
          fuelExpenses: 3000,
          tollsExpenses: 500,
          vendorPayout: 0,
          otherExpenses: 0,
          totalCost: 5000,
          margin: 0,
          marginPercent: 0
        },
        voucherGenerated: false,
        whatsappSent: false
      } : undefined
    };

    await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${packageBooking.id} FOR UPDATE`;
    if (!await tx.booking.findFirst({where:{id:packageBooking.id,status:'confirmed',updatedAt:packageBooking.updatedAt}}) ||
        await tx.booking.findFirst({where:packageTransfers(packageBooking)})) return;
    const createdCabBooking = await tx.booking.create({
      data: {
        userId: packageBooking.userId,
        organizationId: packageBooking.organizationId || null,
        type: 'cab',
        itemName: `Package Chauffeur: ${packageBooking.itemName}`,
        bookingDate: packageBooking.bookingDate,
        totalAmount: 0, // Package-inclusive
        details: JSON.stringify(cabDetails),
        status: defaultCab ? 'confirmed' : 'pending'
      }
    });

    if (defaultCab) {
      await tx.cabReservation.create({
        data: {
          bookingId: createdCabBooking.id,
          travelersCount:partySize,
          tripType:'package',
          userId: packageBooking.userId,
          organizationId: packageBooking.organizationId || defaultCab.organizationId || null,
          cabId: defaultCab.id,
          driverProfileId: defaultCab.driverProfileId || null,
          driverName: defaultCab.driverProfile?.user?.name || 'Pending Chauffeur Assignment',
          driverPhone: defaultCab.driverProfile?.user?.phone || null,
          vehicleRegNo: defaultCab.plateNumber || null,
          pickupLocation: 'Srinagar Airport (SXR)',
          dropLocation: 'Srinagar Hotel / Resort',
          startDate: new Date(+serviceDay-IST_OFFSET),
          endDate: new Date(+serviceDay-IST_OFFSET+DAY),
          status: defaultCab.driverProfileId ? 'ALLOCATED' : 'PENDING_DISPATCH',
          contractRate: defaultCab.basePrice || 0,
          totalCost: defaultCab.basePrice || 0,
          voucherReference: `KC-PKGCAB-${createdCabBooking.id.slice(-6).toUpperCase()}`,
        }
      });
    }
    });

    console.log(`[Package-to-Cab Automation] Generated cab transfer for package booking ${packageBooking.id}`);
  } catch (error: any) {
    console.error('[Package-to-Cab Automation] Failed to generate cab booking:', error.message);
  }
};

export const createBooking = async (req: any, res: Response) => {
  const { type, itemName, bookingDate, totalAmount, details, clientEmail, clientName, clientPhone, packageId, hotelId, cabId } = req.body;
  if (marketplaceReference(details)) {
    return res.status(409).json({ error: 'Use the accepted quote to create a marketplace booking.' });
  }
  
  try {
    const isStaff = ['admin', 'operations', 'sales'].includes(String(req.user?.role || '').toLowerCase());
    let targetUserId = req.user.id;
    
    // Check if creator is admin/ops/sales and provided client email
    if (isStaff && clientEmail) {
      let clientUser = await prisma.user.findUnique({
        where: { email: clientEmail }
      });
      
      if (!clientUser) {
        clientUser = await prisma.user.create({
          data: {
            email: clientEmail,
            name: clientName || 'Manual Client',
            phone: clientPhone || ''
          }
        });
      }
      targetUserId = clientUser.id;
    }

    let authoritativeAmount = Number(totalAmount);
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount < 0 || (!isStaff && authoritativeAmount <= 0)) {
      return res.status(400).json({ error: 'Valid positive booking amount is required.' });
    }

    if (!isStaff) {
      if (type === 'package' && packageId) {
        const pkg = await prisma.package.findUnique({ where: { id: String(packageId) } });
        if (pkg && Number(pkg.price) > 0) {
          authoritativeAmount = Math.max(authoritativeAmount, Number(pkg.price));
        }
      } else if (type === 'hotel' && hotelId) {
        const hotel = await prisma.hotel.findUnique({ where: { id: String(hotelId) } });
        if (hotel && Number(hotel.pricePerNight) > 0) {
          authoritativeAmount = Math.max(authoritativeAmount, Number(hotel.pricePerNight));
        }
      } else if (type === 'cab' && cabId) {
        const cab = await prisma.cab.findUnique({ where: { id: String(cabId) } });
        if (cab && Number(cab.basePrice) > 0) {
          authoritativeAmount = Math.max(authoritativeAmount, Number(cab.basePrice));
        }
      }
    }

    const initialStatus = isStaff ? String(req.body.status || 'confirmed') : 'pending_payment';
    const initialStage = isStaff ? String(req.body.stage || 'CONFIRMED') : 'PAYMENT_PENDING';

    const booking = await prisma.booking.create({
      data: {
        userId: targetUserId,
        type,
        itemName,
        bookingDate: new Date(bookingDate),
        totalAmount: authoritativeAmount,
        details: typeof details === 'string' ? details : JSON.stringify(details || {}),
        status: initialStatus,
        stage: initialStage,
        organizationId: resolveWriteTenantId(req)
      }
    });

    // Auto-generate cab only once booking is genuinely confirmed
    if (booking.type === 'package' && booking.status === 'confirmed') {
      await autoGenerateCabForPackageBooking(booking);
    }

    // Emit real-time update
    if (req.io) {
      const payload = { type: 'CREATE', booking };
      req.io.to(`user-${targetUserId}`).emit('booking-updated', payload);
      req.io.to('admin-room').emit('new-system-event', {
        ...payload,
        message: `New manual booking: ${booking.itemName} for ${clientName || clientEmail || 'User'}`
      });

      const tenantId = (booking as any).organizationId || (req as any).tenantId;
      if (tenantId) {
        req.io.to(`tenant-${tenantId}`).emit('booking-updated', payload);
        req.io.to(`tenant-${tenantId}`).emit('new-system-event', {
          ...payload,
          message: `New booking: ${booking.itemName}`
        });
      }
      
      // Emit to everyone for live social proof / curation updates
      let travelers = '2';
      try {
        const detailsParsed = typeof details === 'string' ? JSON.parse(details) : (details || {});
        travelers = detailsParsed.travelers || '2';
      } catch {
        // Fallback to default traveler count if details JSON is invalid
      }
      req.io.emit('new-live-curation', {
        id: booking.id,
        message: `${booking.type === 'package' ? 'Luxury package' : booking.type === 'hotel' ? 'Premium hotel' : 'Chauffeur cab'} secured: ${booking.itemName}`,
        details: `${travelers} Guests from ${clientName || 'Explorer'}`,
        createdAt: booking.createdAt
      });
    }

    res.status(201).json(booking);
  } catch (error: any) {
    console.error('Failed to create booking:', error);
    res.status(500).json({ error: 'Failed to create booking: ' + error.message });
  }
};

export const getMyBookings = async (req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });

    const parsedBookings = bookings.map(b => {
      let details = {};
      if (b.details) {
        try {
          details = JSON.parse(b.details);
        } catch {
          details = {};
        }
      }
      return { ...b, details };
    });

    const active = new Map<string, string>();
    for (const booking of parsedBookings) {
      const reference = marketplaceReference(booking.details);
      if (reference && ['pending', 'confirmed'].includes(booking.status)) active.set(booking.id, reference.inquiryId);
    }
    const reviews = await paymentReviewIds(prisma, [...active.values()]);
    res.json(parsedBookings.map(booking => {
      const inquiryId = active.get(booking.id);
      return inquiryId ? { ...booking, paymentUnderReview: reviews.has(inquiryId) } : booking;
    }));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch bookings' });
  }
};

export const updateBookingStatus = async (req: any, res: Response) => {
  const { id } = req.params;
  const { status, details, totalAmount, bookingDate, itemName } = req.body;
  
  try {
    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Booking not found' });
    }
    const isStaff = ['admin', 'operations', 'sales'].includes(String(req.user?.role || '').toLowerCase());
    const reference = marketplaceReference(existing.details);
    const ownTrip = reference && req.user?.role === 'user' && existing.userId === req.user.id;
    if (!ownTrip && ((existing.userId !== req.user?.id && !isStaff) || !canAccessTenantRecord(req, existing.organizationId))) {
      return res.status(403).json({ error: 'Forbidden: You are not authorized to modify this booking' });
    }
    if (marketplaceReference(details) || (reference && (status !== 'cancelled' || details !== undefined ||
        itemName !== undefined || bookingDate !== undefined || totalAmount !== undefined))) {
      return res.status(409).json({ error: 'The accepted quote and supplier response control this booking.' });
    }

    const updateData: any = {};
    if (!isStaff) {
      if (totalAmount !== undefined && Number(totalAmount) !== Number(existing.totalAmount)) {
        return res.status(403).json({ error: 'Forbidden: Booking totals cannot be modified by customer accounts' });
      }
      if (status !== undefined && String(status).toLowerCase() !== 'cancelled') {
        return res.status(403).json({ error: 'Forbidden: Only authorized staff or verified payments can confirm or complete bookings' });
      }
    }
    if (status !== undefined) updateData.status = status;
    if (details !== undefined) {
      updateData.details = typeof details === 'string' ? details : JSON.stringify(details);
    }
    if (isStaff && totalAmount !== undefined) updateData.totalAmount = Number(totalAmount);
    if (bookingDate !== undefined) updateData.bookingDate = new Date(bookingDate);
    if (itemName !== undefined) updateData.itemName = itemName;

    const include = { user: { select: { name: true, email: true, phone: true } } } as const;
    if (reference) {
      await cancelMarketplaceBooking(existing, reference.inquiryId, ownTrip ? 'Traveller' : 'Operations');
    }
    const booking = reference
      ? await prisma.booking.findUnique({ where: { id }, include })
      : await prisma.$transaction(async tx=>{
          const updated = await tx.booking.update({where:{id,updatedAt:existing.updatedAt},data:updateData,include});
          if (String(status).toLowerCase()==='cancelled' || bookingDate!==undefined) {
            const {children,trips} = await linkedDispatches(tx,existing);
            if (String(status).toLowerCase()==='cancelled') {
              for (const trip of trips) await cancelDispatch(tx,trip);
              if (children.length) await tx.booking.updateMany({where:{id:{in:children.map(c=>c.id)},status:{in:['confirmed','pending']}},
                data:{status:'cancelled',stage:'CANCELLED'}});
            } else if (trips.length && +updated.bookingDate!==+existing.bookingDate) {
              throw new InventoryConflictError('Reschedule the assigned vehicle with dispatch first.');
            }
          }
          return updated;
        });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    // Auto-generate cab for confirmed package booking
    if (booking.type === 'package' && booking.status === 'confirmed') {
      await autoGenerateCabForPackageBooking(booking);
    }

    const parsedBooking = {
      ...booking,
      details: booking.details ? JSON.parse(booking.details) : {}
    };

    // Emit real-time update to the user
    if (req.io) {
      const payload = { type: 'UPDATE', booking: parsedBooking };
      req.io.to(`user-${booking.userId}`).emit('booking-updated', payload);
      req.io.to('admin-room').emit('new-system-event', {
        ...payload,
        message: `Booking ${booking.itemName} (Ref: ${booking.id.slice(0,8)}) updated`
      });

      const tenantId = (booking as any).organizationId || (req as any).tenantId;
      if (tenantId) {
        req.io.to(`tenant-${tenantId}`).emit('booking-updated', payload);
        req.io.to(`tenant-${tenantId}`).emit('new-system-event', {
          ...payload,
          message: `Booking ${booking.itemName} updated`
        });
      }

      // Emit to everyone for live social proof if confirmed
      if (booking.status === 'confirmed') {
        let travelers = '2';
        try {
          const detailsParsed = booking.details ? JSON.parse(booking.details) : {};
          travelers = detailsParsed.travelers || '2';
        } catch {
          // Fallback to default traveler count if details JSON is invalid
        }
        req.io.emit('new-live-curation', {
          id: booking.id,
          message: `${booking.type === 'package' ? 'Luxury package' : booking.type === 'hotel' ? 'Premium hotel' : 'Chauffeur cab'} secured: ${booking.itemName}`,
          details: `${travelers} Guests from ${booking.user?.name || 'Explorer'}`,
          createdAt: booking.createdAt
        });
      }
    }

    res.json(parsedBooking);
  } catch (error) {
    if (error instanceof MarketplaceBookingConflict) return res.status(409).json({ error: error.message });
    if (error instanceof InventoryConflictError) return res.status(409).json(inventoryConflict(error));
    if ((error as any).code==='P2025') return res.status(409).json({error:'The booking changed. Refresh before updating.'});
    console.error('Failed to update booking:', error);
    res.status(500).json({ error: 'Failed to update booking' });
  }
};

export const deleteBooking = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.booking.findUnique({ where: { id: id as string } });
    if (!existing) {
      return res.status(404).json({ error: 'Booking not found' });
    }
    const isStaff = ['admin', 'operations', 'sales'].includes(String(req.user?.role || '').toLowerCase());
    if ((existing.userId !== req.user?.id && !isStaff) || !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: You are not authorized to delete this booking' });
    }
    if (marketplaceReference(existing.details)) {
      return res.status(409).json({ error: 'Cancel the booking to preserve its payment record.' });
    }

    const booking = await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${existing.id} FOR UPDATE`;
      const {children,trips} = await linkedDispatches(tx,existing);
      if (children.length || trips.length) throw new InventoryConflictError('Retain the booking for the assigned vehicle.');
      return tx.booking.delete({where:{id:existing.id,updatedAt:existing.updatedAt}});
    });

    res.json({ message: 'Booking deleted successfully', booking });
  } catch (error) {
    if (error instanceof InventoryConflictError) return res.status(409).json(inventoryConflict(error));
    console.error('Failed to delete booking:', error);
    res.status(500).json({ error: 'Failed to delete booking' });
  }
};

const maskGuestDisplayName = (rawName?: string | null): string => {
  const parts = String(rawName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Explorer';
  const first = parts[0];
  return first.length <= 2 ? `${first[0]}***` : `${first.slice(0, Math.min(4, first.length))}***`;
};

export const getRecentBookings = async (req: Request, res: Response) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { status: 'confirmed' },
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            name: true
          }
        }
      }
    });

    const inquiries = await prisma.inquiry.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        destination: true,
        travelers: true,
        customerName: true,
        createdAt: true
      }
    });

    const formattedBookings = bookings.map(b => {
      let travelers = '2';
      try {
        const detailsParsed = b.details ? JSON.parse(b.details) : {};
        travelers = detailsParsed.travelers || '2';
      } catch {
        // Fallback to default traveler count
      }
      return {
        id: b.id,
        message: `${b.type === 'package' ? 'Luxury package' : b.type === 'hotel' ? 'Premium hotel' : 'Chauffeur cab'} secured: ${b.itemName}`,
        details: `${travelers} Guests from ${maskGuestDisplayName(b.user?.name)}`,
        createdAt: b.createdAt
      };
    });

    const formattedInquiries = inquiries.map(i => {
      return {
        id: i.id,
        message: `Expedition to ${i.destination} curated`,
        details: `${i.travelers} Travelers • for ${maskGuestDisplayName(i.customerName)}`,
        createdAt: i.createdAt
      };
    });

    const combined = [...formattedBookings, ...formattedInquiries]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 5);

    res.json(combined);
  } catch (error) {
    console.error('Failed to fetch recent bookings:', error);
    res.status(500).json({ error: 'Failed to fetch recent bookings' });
  }
};
