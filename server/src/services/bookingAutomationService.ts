import prisma from '../lib/prisma';
import type { Prisma } from '@prisma/client';
import { buildStayDates, DAY, IST_OFFSET, normalizeUtcDate } from '../lib/inventoryExchange';
import { lookupAvailability } from './marketplace/availability';
import { notificationService, receptionUrl } from './notificationService';
import { linkedBooking, marketplaceReference, matchesPaidStay, requestedService, syncMarketplaceBooking } from './marketplace/checkout';

// Shared notifications trigger a refresh. Contact details and private notes
// stay behind the authenticated inquiry endpoint.
function inquiryEvent(inquiry: { id: string; organizationId: string | null; userId: string | null; leadStage: string }) {
  const { id, organizationId, userId, leadStage } = inquiry;
  return { id, organizationId, userId, leadStage, entityType: 'inquiry' };
}

export async function flagDispatchFailure(reservationId: string) {
  const stay = await prisma.hotelReservation.findUnique({ where: { id: reservationId } });
  if (!stay?.inquiryId || stay.status !== 'Pending' || stay.confirmationStage !== 'PENDING_RESPONSE') return;
  const id = `dispatch:${reservationId}`;
  await prisma.leadActivity.upsert({
    where: { id },
    create: {
      id, inquiryId: stay.inquiryId, organizationId: stay.organizationId,
      type: 'SUPPLIER_DISPATCH_FAILED', performedBy: 'OPERATIONS_ENGINE',
      title: 'Contact the property about the paid stay',
      description: 'The reception email could not be verified as sent. Check the reservation, reception contact and email delivery history before resending.',
    },
    update: { id },
  });
}

export const bookingAutomationService = {
  /**
   * Orchestrate inquiry stage changes and run automated triggers
   */
  async handleStageTransition(inquiryId: string, newStage: string, io: any, options?:{alreadyClaimedFrom:string}) {
    const p = prisma as any;

    try {
      // 1. Fetch current inquiry
      const inquiry = await p.inquiry.findUnique({
        where: { id: inquiryId },
      });

      if (!inquiry) {
        console.error(`[BookingAutomation] Inquiry ${inquiryId} not found`);
        return null;
      }

      // Payment capture has already updated the lead atomically. Do not move
      // a concurrently confirmed or cancelled trip back to PAYMENT_RECEIVED.
      if (options && inquiry.leadStage !== newStage) return inquiry;
      const updatedInquiry = options ? inquiry : await prisma.$transaction(async tx => {
        const updated = await tx.inquiry.update({
          where:{id:inquiryId},
          data:{leadStage:newStage,...(newStage === 'CONFIRMED' ? {status:'Booked'} : {})},
        });
        await syncMarketplaceBooking(tx,updated);
        return updated;
      });

      console.log(`[BookingAutomation] Transitioned Inquiry ${inquiryId} to ${newStage}`);

      // 3. Write Audit Log
      await p.auditLog.create({
        data: {
          userId: inquiry.assignedTo || 'SYSTEM_ENGINE',
          action: 'STAGE_TRANSITION',
          details: JSON.stringify({
            inquiryId,
            oldStage: options?.alreadyClaimedFrom || inquiry.leadStage,
            newStage,
            timestamp: new Date().toISOString()
          })
        }
      });

      // 4. Save persistent notification & emit system event
      const stageName = newStage.replace('_', ' ');
      await notificationService.emitSystemEvent(
        io,
        'UPDATE',
        `Trip status updated: ${stageName}`,
        inquiryEvent(updatedInquiry)
      );

      // 5. Automated trigger execution based on target stage
      if (newStage === 'PAYMENT_RECEIVED') {
        await this.triggerAutoSupplierDispatch(updatedInquiry, io);
      } else if (newStage === 'CONFIRMED') {
        await this.triggerAutoVoucherGeneration(updatedInquiry, io);
      }

      return updatedInquiry;
    } catch (error: any) {
      console.error('[BookingAutomation] Failed to transition stage:', error.message);
      throw error;
    }
  },

  /**
   * Handle Razorpay / Stripe payment capture automation
   */
  async handlePaymentSuccess(bookingId: string, amount: number, paymentId: string, io: any) {
    const p = prisma as any;

    try {
      // 1. Fetch target booking
      const booking = await p.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking) {
        console.error(`[BookingAutomation] Booking ${bookingId} not found for payment success`);
        return;
      }

      if (marketplaceReference(booking.details)) return;
      // 2. Confirm booking status
      const updatedBooking = await p.booking.update({
        where: { id: bookingId },
        data: { status: 'confirmed', stage: 'CONFIRMED' }
      });

      // 3. Scan for associated inquiries and transition them to PAYMENT_RECEIVED
      // Find inquiry by searching booking details for inquiryId or matching email
      let inquiryId = '';
      try {
        const details = JSON.parse(booking.details);
        inquiryId = details.inquiryId;
      } catch {
        inquiryId = '';
      }

      if (inquiryId) {
        await this.handleStageTransition(inquiryId, 'PAYMENT_RECEIVED', io);
      } else {
        // Fallback: Notify admins of unlinked confirmed payment
        await notificationService.emitSystemEvent(
          io,
          'PAYMENT',
          `Unlinked Payment Recorded: ₹${amount.toLocaleString()} received for booking ${booking.itemName}`,
          { ...updatedBooking, entityType: 'booking' }
        );
      }
    } catch (error: any) {
      console.error('[BookingAutomation] Payment trigger execution failed:', error.message);
    }
  },

  /**
   * Auto-dispatch B2B requests to hotels and transport suppliers
   */
  async triggerAutoSupplierDispatch(inquiry: any, io: any) {
    const p = prisma as any;
    console.log(`[BookingAutomation] Running Auto-Supplier Dispatch for Inquiry: ${inquiry.id}...`);

    try {
      const marketplace = inquiry.sourceCta === 'TRIP_REQUEST_WIZARD';
      const where: Prisma.HotelReservationWhereInput = { inquiryId: inquiry.id, status: 'Pending' };
      let paidStay: Record<string, unknown> | undefined;
      if (marketplace) {
        const service = requestedService(inquiry.intentQuery);
        if (inquiry.leadStage !== 'PAYMENT_RECEIVED' || service?.type !== 'HOTEL') return;
        const booking = await linkedBooking(prisma, inquiry);
        if (!booking?.paymentVerified || booking.status !== 'pending' || booking.details.needsReview ||
            typeof booking.details.reservationId !== 'string') return;
        // Other proposals for this trip may have left unrelated reservations.
        paidStay = booking.details;
        where.id = booking.details.reservationId;
        where.organizationId = inquiry.organizationId;
        where.hotelId = service.id;
        where.confirmationStage = 'PENDING_RESPONSE';
      }
      const reservations = await p.hotelReservation.findMany({
        where,
        include: { hotel: true }
      });

      // Auto-Allocate Cab if not already allocated
      const existingCabReservation = !marketplace && await p.cabReservation.findFirst({
        where: { inquiryId: inquiry.id }
      });

      // Marketplace requests go to the operator selected by the traveller.
      if (!marketplace && !existingCabReservation) {
        const first = normalizeUtcDate(inquiry.travelStartDate ?? new Date());
        const last = inquiry.travelEndDate ? normalizeUtcDate(inquiry.travelEndDate) : new Date(+first+5*DAY);
        const startDate = new Date(+first-IST_OFFSET);
        const endDate = new Date(Math.max(+first+DAY,+last)-IST_OFFSET);
        const partySize = Number(inquiry.adultsCount ?? 2)+Number(inquiry.childrenCount ?? 0);
        const tenantId = inquiry.organizationId || null;

        const candidateCabs = await p.cab.findMany({
          where: {
            isActive: true,
            verificationStatus: 'APPROVED',
            ...(tenantId
              ? {
                  OR: [
                    { organizationId: tenantId },
                    { visibilityScope: 'MARKETPLACE_SHARED' },
                  ],
                }
              : {}),
          },
          include: {
            driverProfile: {
              include: {
                user: { select: { name: true, phone: true } },
              },
            },
          },
          orderBy: { capacity: 'desc' },
          take: 25,
        });

        const available = await lookupAvailability(buildStayDates(startDate,endDate),
          candidateCabs.map((cab:any)=>['CAB',cab.id]),{partySize});
        const selectedCab = candidateCabs.find((cab:any)=>cab.capacity>=partySize && available('CAB',cab.id,1)===1);

        if (selectedCab) {
          const voucherRef = `KC-CAB-${Math.floor(100000 + Math.random() * 900000)}`;
          const resolvedDriverName =
            selectedCab.driverProfile?.user?.name ||
            selectedCab.driverName ||
            'Pending Chauffeur Assignment';
          const resolvedDriverPhone =
            selectedCab.driverProfile?.user?.phone ||
            selectedCab.driverPhone ||
            null;
          const resolvedRegNo = selectedCab.plateNumber || null;

          const linkedBookingRec = await p.booking
            .findFirst({ where: { details: { contains: inquiry.id } }, orderBy: { createdAt: 'desc' }, select: { id: true, userId: true } })
            .catch(() => null);
          const createdCabRes = await prisma.$transaction(async tx=>{
            await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id=${inquiry.id} FOR UPDATE`;
            const prior = await tx.cabReservation.findFirst({where:{inquiryId:inquiry.id}});
            if (prior) return prior;
            return tx.cabReservation.create({
            data: {
              inquiryId: inquiry.id,
              bookingId: linkedBookingRec?.id || null,
              userId: linkedBookingRec?.userId || inquiry.userId || null,
              passengerName: inquiry.customerName || null,
              travelersCount:partySize,
              passengerPhone: inquiry.phone || null,
              organizationId: inquiry.organizationId || selectedCab.organizationId || null,
              cabId: selectedCab.id,
              driverProfileId: selectedCab.driverProfileId || null,
              driverName: resolvedDriverName,
              driverPhone: resolvedDriverPhone,
              vehicleRegNo: resolvedRegNo,
              pickupLocation: inquiry.arrivalCity || 'Srinagar Airport (SXR)',
              dropLocation: inquiry.destination || 'Kashmir Circuit',
              startDate,
              endDate,
              status: selectedCab.driverProfileId ? 'ALLOCATED' : 'PENDING_DISPATCH',
              contractRate: selectedCab.basePrice,
              totalCost: selectedCab.basePrice * 1.15,
              voucherReference: voucherRef
            }
            });
          });
          if (io) {
            io.to('admin-room').emit('new-system-event', {
              type: 'CREATE',
              message: `Cab ${selectedCab.name} matched for ${inquiry.customerName || inquiry.id}`,
            });
            const targetUserId = linkedBookingRec?.userId || inquiry.userId;
            if (targetUserId) {
              io.to(`user-${targetUserId}`).emit('booking-updated', {
                type: 'UPDATE',
                booking: {
                  id: linkedBookingRec?.id || createdCabRes.id,
                  itemName: selectedCab.name,
                  status: createdCabRes.status,
                  type: 'cab',
                },
                bookingId: linkedBookingRec?.id || undefined,
                reservationId: createdCabRes.id,
                status: createdCabRes.status,
              });
            }
            if (selectedCab.driverProfile?.userId) {
              io.to(`driver-${selectedCab.driverProfile.userId}`).emit('trip-allocated', {
                reservation: createdCabRes,
              });
            }
          }

          await p.leadActivity.create({
            data: {
              inquiryId: inquiry.id,
              type: 'CAB_ALLOCATED',
              title: `Cab Matched: ${selectedCab.name}`,
              description: `Vehicle matched for ${inquiry.destination}. Voucher Ref: ${voucherRef}`,
              performedBy: 'OPERATIONS_ENGINE'
            }
          });

          console.log(`[BookingAutomation] Auto-matched cab ${selectedCab.name} for inquiry ${inquiry.id}`);
        }
      }

      if (reservations.length === 0) {
        console.log(`[BookingAutomation] No hotel reservations found for Inquiry ${inquiry.id} to dispatch`);
        return;
      }

      // 2. Automatically dispatch emails to hotels
      for (const res of reservations) {
        if (paidStay && (!matchesPaidStay(inquiry, res, paidStay) ||
            !res.secureToken || !process.env.FRONTEND_URL || !(res.receptionEmail || res.hotel?.contactEmail) ||
            (res.tokenExpiresAt && res.tokenExpiresAt <= new Date()))) {
          await flagDispatchFailure(res.id);
          continue;
        }
        try {
          const publicUrl = res.secureToken ? receptionUrl(res.secureToken) : '';
          const delivery = await notificationService.sendHotelReservationRequest(res, publicUrl);
          if (!delivery.success || delivery.provider === 'SIMULATION') {
            if (marketplace && !delivery.inProgress) await flagDispatchFailure(res.id);
            continue;
          }
        } catch (error) {
          if (marketplace) await flagDispatchFailure(res.id);
          throw error;
        }

        // A response may have arrived while the email was in flight.
        const sent = await p.hotelReservation.updateMany({
          where: { id: res.id, status: 'Pending', updatedAt: res.updatedAt },
          data: { status: 'Sent', ...(marketplace ? { lifecycleStatus: 'PENDING_HOTEL_RESPONSE' } : {}) }
        });
        if (!sent.count) continue;
        await notificationService.emitSystemEvent(
          io,
          'UPDATE',
          `Lodging request sent to ${res.hotel.name}`,
          inquiryEvent(inquiry)
        );
      }
    } catch (error: any) {
      console.error('[BookingAutomation] Auto supplier dispatch failed:', error.message);
    }
  },

  /**
   * Auto-generate vouchers and notify operations once all confirmations are locked in
   */
  async triggerAutoVoucherGeneration(inquiry: any, io: any) {
    const p = prisma as any;
    console.log(`[BookingAutomation] Auto-generating voucher alerts for inquiry: ${inquiry.id}`);

    try {
      // Dispatch a notification alerting operations that vouchers are ready to be exported
      await notificationService.emitSystemEvent(
        io,
        'UPDATE',
        'All suppliers confirmed. Vouchers are ready for export.',
        inquiryEvent(inquiry)
      );
    } catch (error: any) {
      console.error('[BookingAutomation] Auto voucher notification failed:', error.message);
    }
  }
};
