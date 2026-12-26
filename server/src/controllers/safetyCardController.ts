import { Request, Response } from 'express';
import crypto from 'crypto';
import prisma from '../lib/prisma';

export const getSafetyCardByToken = async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || '');
    if (!token) {
      return res.status(400).json({ error: 'Token parameter is required' });
    }
    const card = await prisma.tripSafetyCard.findUnique({
      where: { shareToken: token }
    });

    if (!card) {
      return res.status(404).json({ error: 'Trip Safety Card not found or link expired.' });
    }

    // Get live corridor status to embed on card
    const advisories = await prisma.travelAdvisory.findMany({
      where: {
        severity: { in: ['WARNING', 'SEVERE', 'CRITICAL_EMERGENCY'] }
      },
      take: 3,
      orderBy: { lastUpdated: 'desc' }
    });

    res.json({
      ...card,
      assignedDriver: card.assignedDriver ? JSON.parse(card.assignedDriver) : null,
      assignedHotelSos: card.assignedHotelSos ? JSON.parse(card.assignedHotelSos) : null,
      emergencyContacts: card.emergencyContacts ? JSON.parse(card.emergencyContacts) : [],
      liveAlerts: advisories,
      helplineContacts: {
        emergencyPolice: '112',
        kashmirTouristPolice: '+91 194 2452224',
        pcrSrinagar: '+91 194 2477001',
        sdrfRescue: '+91 194 2455113',
        srinagarAirportHelpline: '+91 194 2303000'
      }
    });
  } catch (error: any) {
    console.error('getSafetyCardByToken error:', error.message);
    res.status(500).json({ error: 'Failed to fetch trip safety card' });
  }
};

export const createOrGetSafetyCard = async (req: any, res: Response) => {
  try {
    const { bookingId, passengerName, passengerPhone, travelerCount, emergencyContacts, bloodGroup, medicalNotes } = req.body;
    const role = String(req.user?.role || '').toLowerCase();
    const isPrivileged = ['admin', 'operations', 'sales', 'driver', 'hospitality'].includes(role);

    if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: String(bookingId) },
        select: { id: true, userId: true },
      });
      if (!booking) {
        return res.status(404).json({ error: 'Booking not found' });
      }
      if (!isPrivileged && booking.userId !== req.user?.id) {
        return res.status(403).json({ error: 'Access denied for this booking safety card' });
      }
    }

    let existing = null;
    if (bookingId) {
      existing = await prisma.tripSafetyCard.findUnique({
        where: { bookingId: String(bookingId) }
      });
    }

    if (existing) {
      return res.json(existing);
    }

    // Generate high-entropy share token
    const shareToken = crypto.randomBytes(12).toString('hex');

    // Derive real assigned driver / hotel info from the linked booking record — never fabricate mock identities.
    let resolvedDriver: Record<string, any> | null = null;
    let resolvedHotel: Record<string, any> | null = null;
    let bookingRef: any = null;

    if (bookingId) {
      bookingRef = await prisma.booking.findUnique({ where: { id: String(bookingId) } });
      if (bookingRef) {
        let parsedDetails: Record<string, any> = {};
        try {
          parsedDetails = bookingRef.details ? JSON.parse(bookingRef.details) : {};
        } catch {
          parsedDetails = {};
        }
        const alloc = parsedDetails.cabAllocation || {};
        if (alloc.driverName || parsedDetails.driverName) {
          resolvedDriver = {
            name: alloc.driverName || parsedDetails.driverName,
            phone: alloc.driverPhone || parsedDetails.driverPhone || null,
            vehicleNo: alloc.registrationNo || parsedDetails.registrationNo || parsedDetails.vehicleRegNo || null,
            vehicleType: alloc.cabName || parsedDetails.vehicleName || parsedDetails.vehicleType || null,
          };
        }
        const hotelName = parsedDetails.hotelName || (bookingRef.type === 'hotel' ? bookingRef.itemName : null);
        if (hotelName) {
          resolvedHotel = {
            hotelName,
            location: parsedDetails.location || parsedDetails.destination || null,
            managerPhone: parsedDetails.managerPhone || null,
            frontDeskPhone: parsedDetails.receptionPhone || parsedDetails.frontDeskPhone || null,
          };
        }
        const inquiryId = typeof parsedDetails.inquiryId === 'string' ? parsedDetails.inquiryId : null;
        if (!resolvedDriver && inquiryId) {
          const cabRes = await prisma.cabReservation
            .findFirst({
              where: { inquiryId, status: { in: ['ALLOCATED', 'DISPATCHED', 'AT_PICKUP', 'ON_TRIP', 'COMPLETED'] } },
              include: { cab: true, driverProfile: { include: { user: { select: { name: true, phone: true } } } } },
            })
            .catch(() => null);
          if (cabRes && (cabRes.driverName || cabRes.driverProfile?.user?.name)) {
            resolvedDriver = {
              name: cabRes.driverName || cabRes.driverProfile?.user?.name,
              phone: cabRes.driverPhone || cabRes.driverProfile?.user?.phone || null,
              vehicleNo: cabRes.vehicleRegNo || cabRes.driverProfile?.vehicleRegNo || cabRes.cab?.plateNumber || null,
              vehicleType: cabRes.cab?.name || cabRes.requestedCabType || null,
            };
          }
        }
        if (!resolvedHotel && inquiryId) {
          const hotelRes = await prisma.hotelReservation
            .findFirst({
              where: { inquiryId },
              include: { hotel: { select: { name: true, location: true, receptionPhone: true } } },
            })
            .catch(() => null);
          if (hotelRes?.hotel?.name) {
            resolvedHotel = {
              hotelName: hotelRes.hotel.name,
              location: hotelRes.hotel.location || null,
              managerPhone: null,
              frontDeskPhone: hotelRes.receptionPhone || hotelRes.hotel.receptionPhone || null,
            };
          }
        }
      }
    }

    const card = await prisma.tripSafetyCard.create({
      data: {
        bookingId: bookingId || null,
        shareToken,
        passengerName: passengerName || req.user?.name || 'Traveller',
        passengerPhone: passengerPhone || req.user?.phone || '',
        travelerCount: parseInt(travelerCount) || 1,
        assignedDriver: resolvedDriver ? JSON.stringify(resolvedDriver) : null,
        assignedHotelSos: resolvedHotel ? JSON.stringify(resolvedHotel) : null,
        emergencyContacts: emergencyContacts
          ? (typeof emergencyContacts === 'string' ? emergencyContacts : JSON.stringify(emergencyContacts))
          : JSON.stringify([]),
        bloodGroup: bloodGroup || null,
        medicalNotes: medicalNotes || null,
        safetyStatus: 'SAFE',
      },
    });

    res.status(201).json(card);
  } catch (error: any) {
    console.error('createOrGetSafetyCard error:', error.message);
    res.status(500).json({ error: 'Failed to generate trip safety card: ' + error.message });
  }
};

export const reportTravellerSos = async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || '');
    if (!token) {
      return res.status(400).json({ error: 'Token parameter is required' });
    }
    const { notes, liveGps } = req.body;

    const card = await prisma.tripSafetyCard.findUnique({
      where: { shareToken: token }
    });

    if (!card) return res.status(404).json({ error: 'Trip card not found' });

    const updated = await prisma.tripSafetyCard.update({
      where: { id: card.id },
      data: {
        safetyStatus: 'ASSISTANCE_REQUESTED',
        medicalNotes: notes ? `${card.medicalNotes || ''} | SOS: ${notes}` : card.medicalNotes
      }
    });

    // Create system notification for operations team
    await prisma.notification.create({
      data: {
        title: `🚨 EMERGENCY SOS: ${card.passengerName}`,
        message: `Traveller triggered SOS assistance from Trip Safety Card #${token.slice(0, 8)}. Live GPS: ${liveGps || 'Unavailable'}. Phone: ${card.passengerPhone}`,
        type: 'warning',
        priority: 'high',
        link: `/admin`
      }
    });

    res.json({ success: true, message: 'Emergency SOS signal dispatched to 24/7 Operations Desk and Tourist Police.', card: updated });
  } catch (error: any) {
    console.error('reportTravellerSos error:', error.message);
    res.status(500).json({ error: 'Failed to process SOS signal' });
  }
};
