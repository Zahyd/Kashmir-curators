import prisma from '../../lib/prisma';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Booking, HotelReservation, Inquiry, InquiryQuote, Prisma, RateHold } from '@prisma/client';
import { acquireHoldInTransaction, expireStaleRateHolds, inspectInventory, inventoryConflict, InventoryConflictError, InventoryForbiddenError,
  normalizeRoomCategoryKey, normalizeUtcDate, releaseHotelInventory, reserveHotelInventoryOrThrow, retireHold } from '../../lib/inventoryExchange';
import { lockSource, windowFor } from '../../lib/inventoryCapacity';
import { cancelService, commitService, lockedCommitment } from '../../lib/inventoryCommitments';
import { travelDates } from './availability';
import { isRefundEntry } from '../../lib/paymentLedger';

// Cash collection is in INR. Cap the existing minimum advance at the full
// quote so that a small booking can never be overcharged.
export function advanceInr(total: number) {
  return Number.isFinite(total) && total > 0 ? Math.min(total, Math.max(5000,Math.round(total*.25))) : null;
}

export function canPayProposal(inquiry: {sourceCta?:string|null;leadStage:string;netPrice?:unknown}) {
  if (!advanceInr(Number(inquiry.netPrice))) return false;
  if (inquiry.sourceCta === 'TRIP_REQUEST_WIZARD') return inquiry.leadStage === 'PAYMENT_PENDING';
  return ['PAYMENT_PENDING','QUOTED','QUOTE_SENT','NEGOTIATION'].includes(inquiry.leadStage);
}

export interface RequestedService {
  type:'HOTEL'|'LISTING'|'PACKAGE'|'CAB';
  id:string;
  quantity:number;
  roomCategory?:string;
  pickup?:string;
  drop?:string;
  time?:string;
  slotStart?:string;
}

export function requestedService(intent?:string|null): RequestedService | null {
  if (!intent?.startsWith('{')) return null;
  try {
    const service = JSON.parse(intent);
    if (['HOTEL','LISTING','PACKAGE','CAB'].includes(service.type) && typeof service.id === 'string'
        && Number.isInteger(service.quantity) && service.quantity > 0) return service;
  } catch { /* Older enquiries contain free-text searches. */ }
  return null;
}

type Trip = Pick<Inquiry,'intentQuery'|'travelStartDate'|'travelEndDate'|'organizationId'|'adultsCount'|'childrenCount'> &
  Partial<Pick<Inquiry,'id'|'userId'>>;

const unavailable = () => new InventoryConflictError('Refresh your dates and supplier availability before paying.');

// The same selection is checked at acceptance, checkout and verified capture.
// A retry may credit only this traveller's own unexpired hold on this quote.
async function checkTrip(db:Prisma.TransactionClient, inquiry:Trip, quoteId?:string, lock=false, expectedVersion?:string) {
  const service = requestedService(inquiry.intentQuery);
  const day = (d:Date|null) => d ? normalizeUtcDate(d).toISOString().slice(0,10) : undefined;
  const dates = travelDates(day(inquiry.travelStartDate),day(inquiry.travelEndDate));
  if (!dates) throw unavailable();
  if (!service) return null;
  const {type,id,quantity,roomCategory,slotStart} = service;
  if (type==='HOTEL' && !inquiry.travelEndDate) throw unavailable();
  const params = {entityType:type,itemId:id,roomCategory,slotStart,quantityHeld:quantity,
    partySize:inquiry.adultsCount+inquiry.childrenCount,storefrontId:inquiry.organizationId,
    startDate:inquiry.travelStartDate,endDate:inquiry.travelEndDate,expectedVersion};
  if (lock) {
    await lockSource(db,type,id);
    await expireStaleRateHolds(db,new Date(),id);
  }
  const prior = quoteId && inquiry.userId ? await db.rateHold.findFirst({
    where:{quoteId,heldByUserId:inquiry.userId,status:'ACTIVE',expiresAt:{gt:new Date()}},
  }) : null;
  const {startDate,endDate} = windowFor(params);
  if (prior && (prior.entityType!==type || prior.itemId!==id || prior.quantityHeld!==quantity ||
      prior.partySize!==params.partySize || +prior.startDate!==+startDate || +prior.endDate!==+endDate ||
      (prior.slotStart ?? null)!==(slotStart ?? null) ||
      normalizeRoomCategoryKey(prior.roomCategory)!==normalizeRoomCategoryKey(roomCategory))) throw unavailable();
  const checked = await inspectInventory(db,params,lock,prior);
  if (checked.source.organizationId && checked.source.organizationId!==inquiry.organizationId) throw unavailable();
  if (!dates.length) return null; // Undated requests remain subject to an operator's decision.
  if ((!prior && checked.view.stale) || !checked.view.canHold ||
      (prior && ((checked.rows[0]?.resourceKey ?? null)!==prior.resourceKey ||
        (checked.driverProfileId ?? null)!==(prior.driverProfileId ?? null) ||
        checked.source.organizationId!==prior.supplierOrgId))) throw unavailable();
  return {params,prior,tracked:checked.view.canHold};
}

export async function canFulfilRequest(inquiry:Trip, quoteId?:string) {
  try {
    if (!quoteId && inquiry.id && inquiry.userId) {
      quoteId = (await prisma.inquiryQuote.findFirst({where:{inquiryId:inquiry.id,status:'ACCEPTED',
        organizationId:inquiry.organizationId ?? undefined},select:{id:true}}))?.id;
    }
    await checkTrip(prisma,inquiry,quoteId);
    return true;
  } catch (e) {
    if (e instanceof InventoryConflictError || e instanceof InventoryForbiddenError) return false;
    throw e;
  }
}

export async function prepareCheckoutInventory(inquiry:Inquiry, quoteId:string, expectedVersion?:string) {
  return prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id=${inquiry.id} FOR UPDATE`;
    const current = await tx.inquiry.findFirst({where:{id:inquiry.id,userId:inquiry.userId,organizationId:inquiry.organizationId,
      leadStage:'PAYMENT_PENDING',updatedAt:inquiry.updatedAt,netPrice:inquiry.netPrice}});
    const quote = await tx.inquiryQuote.findFirst({where:{id:quoteId,inquiryId:inquiry.id,status:'ACCEPTED',currency:'INR'}});
    if (!current?.userId || !quote || quote.organizationId!==current.organizationId || Number(quote.priceInr)!==current.netPrice ||
        (quote.validUntil && quote.validUntil<=new Date()) || await hasPaymentReview(tx,inquiry.id) || await linkedBooking(tx,current,quote)) {
      throw unavailable();
    }
    const selection = await checkTrip(tx,current,quoteId,true,expectedVersion);
    if (!selection?.tracked) return undefined;
    if (selection.prior) return {id:selection.prior.id,expiresAt:selection.prior.expiresAt.toISOString()};
    const hold = await acquireHoldInTransaction(tx,{...selection.params,quoteId,heldByUserId:current.userId});
    return {id:hold.dbId,expiresAt:hold.expiresAt};
  },{timeout:20000});
}

export function marketplaceReference(raw: unknown) {
  try {
    const details = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (typeof details?.inquiryId === 'string' && typeof details?.quoteId === 'string') {
      return details as Record<string, unknown> & { inquiryId: string; quoteId: string };
    }
  } catch { /* Legacy booking notes can be free text. */ }
  return null;
}

export async function paymentReviewIds(db: Prisma.TransactionClient, inquiryIds: string[]) {
  if (!inquiryIds.length) return new Set<string>();
  const reviews = await db.leadActivity.findMany({
    where: { inquiryId: { in: inquiryIds }, type: { in: ['PAYMENT_REVIEW', 'REFUND_REVIEW'] } },
    select: { inquiryId: true },
  });
  return new Set(reviews.map(review => review.inquiryId));
}

export async function hasPaymentReview(db: Prisma.TransactionClient, inquiryId: string) {
  return (await paymentReviewIds(db, [inquiryId])).has(inquiryId);
}

// The desk's payment reminders and both providers must agree on which
// accepted quote can be paid. The gateway checks again when checkout starts.
export async function marketplaceCheckoutQuote(
  inquiry: Inquiry
): Promise<
  | { quoteId: string; error?: never; status?: never }
  | { quoteId?: never; error: string; status: 409 | 503; inventory?: boolean }
> {
  const needsQuote = { error: 'This selection needs a new quote. Please contact your operator.', status: 409 } as const;
  if (!inquiry.userId || !inquiry.organizationId || !canPayProposal(inquiry)) return needsQuote;
  const quote = await prisma.inquiryQuote.findFirst({
    where: { inquiryId: inquiry.id, organizationId: inquiry.organizationId, status: 'ACCEPTED' },
    select: { id: true, currency: true, priceInr: true, validUntil: true },
  });
  if (!quote || quote.currency !== 'INR' || Number(quote.priceInr) !== Number(inquiry.netPrice) ||
      (quote.validUntil && quote.validUntil <= new Date())) return needsQuote;
  if (await linkedBooking(prisma, inquiry, quote)) {
    return { error: 'This quote already has a booking. Check your itinerary for its status.', status: 409 } as const;
  }
  if (await hasPaymentReview(prisma, inquiry.id)) {
    return { error: 'Your operator is checking an earlier payment. Please contact them before paying again.', status: 409 } as const;
  }
  if (!await canFulfilRequest(inquiry,quote.id)) return {...needsQuote,inventory:true};
  if (!process.env.FRONTEND_URL?.trim()) {
    return { error: 'Payment return links are not configured. Contact your operator.', status: 503 } as const;
  }
  return { quoteId: quote.id } as const;
}

export async function hasAcceptedQuote(db: Prisma.TransactionClient, inquiryId: string) {
  return !!await db.inquiryQuote.findFirst({
    where: { inquiryId, status: 'ACCEPTED' }, select: { id: true },
  });
}

// Both staff editors can update a lead. Keep the terms shown at checkout
// consistent with the quote even when staff edit notes or reassign the lead.
export async function guardQuotedTerms(db: Prisma.TransactionClient, inquiry: Inquiry, data: Partial<Inquiry>) {
  if (inquiry.sourceCta !== 'TRIP_REQUEST_WIZARD') return;
  const fields = [
    'netPrice', 'destination', 'duration', 'adultsCount', 'childrenCount', 'travelers', 'accommodation',
    'customerName', 'email', 'phone', 'quoteData', 'proposalUrl', 'arrivalCity', 'transportPreference', 'intentQuery',
  ] as const;
  const datesChanged = (['travelStartDate','travelEndDate'] as const).some(field=>
    data[field]!==undefined && data[field]?.getTime()!==inquiry[field]?.getTime());
  if ((datesChanged || fields.some(field => data[field] !== undefined && data[field] !== inquiry[field])) &&
      await hasAcceptedQuote(db, inquiry.id)) {
    throw new MarketplaceBookingConflict('Create a new proposal to change the accepted trip or its price.');
  }
}

// A hosted payment receipt does not establish supplier confirmation. Link
// only the booking generated for this accepted quote, never a similarly
// named trip, a legacy free-text booking, or a different customer's order.
export async function linkedBooking(
  db: Prisma.TransactionClient,
  inquiry: Pick<Inquiry, 'id' | 'userId' | 'organizationId' | 'netPrice'>,
  acceptedQuote?: Pick<InquiryQuote, 'id' | 'currency' | 'priceInr'>,
) {
  if (!inquiry.userId || !inquiry.organizationId) return null;
  const quote = acceptedQuote ?? await db.inquiryQuote.findFirst({
    where: { inquiryId: inquiry.id, organizationId: inquiry.organizationId, status: 'ACCEPTED' },
    select: { id: true, currency: true, priceInr: true },
  });
  if (!quote) return null;
  const candidates = await db.booking.findMany({
    where: {
      userId:inquiry.userId, organizationId:inquiry.organizationId,
      details:{contains:`"inquiryId":"${inquiry.id}"`},
    },
    select:{id:true,status:true,details:true,totalAmount:true}, orderBy:{createdAt:'desc'},
  });
  for (const booking of candidates) {
    const details = marketplaceReference(booking.details);
    if (details?.inquiryId !== inquiry.id || details.quoteId !== quote.id) continue;
    // Legacy booking forms allowed free-form JSON. Verify the credit before
    // treating those fields as proof of an order created by checkout.
    const entries = await db.transactionLedger.findMany({
      where: { bookingId: booking.id, organizationId: inquiry.organizationId },
      select: { type: true, amount: true, description: true, paymentId: true },
    });
    const credits = entries.filter(row => row.type === 'CREDIT');
    if (!credits.length && !details.amountReceived) continue;
    // Keep a mismatched credit linked to prevent a second checkout, but
    // withhold supplier dispatch and confirmation until it is reconciled.
    const total = Number(quote.priceInr);
    const [credit] = credits;
    const paymentVerified = credits.length === 1 && credit.amount > 0 && !/^pending/i.test(credit.description || '') &&
      quote.currency === 'INR' && total === inquiry.netPrice && booking.totalAmount === total &&
      credit.amount === details.amountReceived && [total, advanceInr(total)].includes(credit.amount);
    const refundedPaise = entries.filter(row => isRefundEntry(row) &&
      row.description === `${details.paymentMethod} refund of ${credit?.paymentId}`)
      .reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
    // Refunds do not erase the original credit. Keep active stays available
    // for cancellation, but suspend automatic confirmation and voucher sends.
    if (refundedPaise && !['cancelled', 'refunded'].includes(booking.status)) details.needsReview = true;
    return { ...booking, details, paymentVerified, paymentId: credit?.paymentId, refundedPaise };
  }
  return null;
}

export class MarketplaceBookingConflict extends Error {
  readonly statusCode = 409;
}

type PaidBooking = NonNullable<Awaited<ReturnType<typeof linkedBooking>>>;

// Cancellation of the entire trip is distinct from a single hotel declining.
// Close the supplier request, release rooms once and leave the credit intact.
async function cancelPaidTrip(tx: Prisma.TransactionClient, inquiry: Inquiry, booking: PaidBooking, actor: string) {
  if (['cancelled', 'refunded'].includes(booking.status)) return;
  if (!booking.paymentVerified || !['pending', 'confirmed'].includes(booking.status)) {
    throw new MarketplaceBookingConflict('This booking can no longer be cancelled.');
  }
  const { reservationId } = booking.details;
  if (typeof booking.details.serviceReservationId === 'string') {
    const commitment = await tx.rateHold.findUnique({where:{bookingId:booking.id}});
    if (!commitment || commitment.quoteId!==booking.details.quoteId ||
        commitment.reservationId!==booking.details.serviceReservationId) throw new MarketplaceBookingConflict('Review the service reservation.');
    await cancelService(tx,await lockedCommitment(tx,commitment.id));
  }
  if (typeof reservationId === 'string') {
    const stay = await tx.hotelReservation.findUnique({ where: { id: reservationId } });
    if (!stay || !matchesPaidStay(inquiry, stay, booking.details) || ['Checked-In', 'Checked-Out'].includes(stay.status)) {
      throw new MarketplaceBookingConflict('Contact the operator to review this stay before cancelling.');
    }
    if (!['Rejected', 'Cancelled'].includes(stay.status)) {
      const closed = await tx.hotelReservation.updateMany({
        where: { id: stay.id, status: stay.status, updatedAt: stay.updatedAt },
        data: { status: 'Cancelled', confirmationStage: 'CANCELLED', lifecycleStatus: 'CANCELLED', respondedAt: new Date(), respondedBy: actor },
      });
      if (!closed.count) throw new MarketplaceBookingConflict('The stay has changed. Refresh your booking.');
      await releaseHotelInventory(tx, stay);
    }
  }
  const refunded = booking.refundedPaise === Math.round(Number(booking.details.amountReceived) * 100);
  await tx.booking.update({
    where: { id: booking.id, status: booking.status }, data: {
      status: refunded ? 'refunded' : 'cancelled', stage: 'CANCELLED',
      details: JSON.stringify({ ...booking.details, needsReview: false }),
    },
  });
  await tx.leadActivity.create({ data: {
    inquiryId: inquiry.id, organizationId: inquiry.organizationId, type: 'BOOKING_CANCELLED',
    title: 'Paid booking cancelled', performedBy: actor,
    description: 'Notify the supplier and review the captured payment under the cancellation policy.',
  } });
}

export async function cancelMarketplaceBooking(existing: Booking, inquiryId: string, actor: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Inquiry" WHERE "id" = ${inquiryId} FOR UPDATE`;
    const inquiry = await tx.inquiry.findUnique({ where: { id: inquiryId } });
    if (inquiry?.sourceCta !== 'TRIP_REQUEST_WIZARD' || inquiry.userId !== existing.userId ||
        inquiry.organizationId !== existing.organizationId || inquiry.leadStage === 'COMPLETED') {
      throw new MarketplaceBookingConflict('This booking cannot be cancelled online.');
    }
    const booking = await linkedBooking(tx, inquiry);
    if (booking?.id !== existing.id) throw new MarketplaceBookingConflict('The accepted quote has changed.');
    if (['cancelled', 'refunded'].includes(booking.status)) return;
    const closed = await tx.inquiry.updateMany({
      where: { id: inquiry.id, leadStage: inquiry.leadStage, userId: existing.userId, organizationId: existing.organizationId },
      data: { leadStage: 'CANCELLED', status: 'Cancelled' },
    });
    if (!closed.count) throw new MarketplaceBookingConflict('The trip has changed. Refresh your booking.');
    await cancelPaidTrip(tx, inquiry, booking, actor);
  });
}

export async function syncMarketplaceBooking(tx:Prisma.TransactionClient, inquiry:Inquiry) {
  if (inquiry.sourceCta !== 'TRIP_REQUEST_WIZARD') return;
  const cancelled = ['CANCELLED','LOST'].includes(inquiry.leadStage);
  const booking = await linkedBooking(tx,inquiry);
  if (booking && !booking.paymentVerified) {
    throw new MarketplaceBookingConflict('Reconcile the credit against the accepted quote first.');
  }
  if (cancelled) {
    if (booking) await cancelPaidTrip(tx, inquiry, booking, 'Operations');
    else {
      const quotes = await tx.inquiryQuote.findMany({where:{inquiryId:inquiry.id,status:'ACCEPTED'},select:{id:true}});
      const held = await tx.rateHold.findMany({where:{quoteId:{in:quotes.map(q=>q.id)},status:'ACTIVE',heldByUserId:inquiry.userId}});
      for (const hold of held) await retireHold(tx,hold,new Date(),false);
    }
    return;
  }
  if (!['CONFIRMED','COMPLETED'].includes(inquiry.leadStage)) {
    if (booking && !(inquiry.leadStage === 'PAYMENT_RECEIVED' && booking.status === 'pending')) {
      throw new MarketplaceBookingConflict('This trip already has a paid booking.');
    }
    if (!booking && inquiry.leadStage === 'PAYMENT_RECEIVED') {
      throw new MarketplaceBookingConflict('Wait for the payment provider to verify this quote.');
    }
    return;
  }
  if (requestedService(inquiry.intentQuery)?.type === 'HOTEL' &&
      (booking?.status !== 'confirmed' || booking.details.needsReview)) {
    // This runs inside the lead update transaction. Do not let a CRM stage
    // change bypass a hotel decline, partial response or missing payment.
    throw new MarketplaceBookingConflict('Confirm the paid stay through hotel reception first.');
  }
  if (!booking || booking.details.needsReview || !['pending', 'confirmed'].includes(booking.status)) {
    throw new MarketplaceBookingConflict('The accepted quote must have a verified payment before confirmation.');
  }
  if (booking.status === 'confirmed') return;
  await tx.booking.updateMany({
    where:{id:booking.id,status:booking.status},
    data:{status:'confirmed',stage:'CONFIRMED'},
  });
}

// The paid booking records the original dates and selection. Do not send or
// confirm a different stay if an inquiry or reservation is amended later.
export function matchesPaidStay(
  inquiry: Inquiry, reservation: HotelReservation, details: Record<string, unknown>,
) {
  const service = requestedService(inquiry.intentQuery);
  const paid = details.service as RequestedService | undefined;
  return service?.type === 'HOTEL' && paid?.type === 'HOTEL' &&
    reservation.id === details.reservationId && reservation.idempotencyKey === `marketplace:${details.quoteId}` &&
    reservation.inquiryId === inquiry.id && reservation.organizationId === inquiry.organizationId &&
    reservation.totalAmount === inquiry.netPrice && reservation.advanceReceived === details.amountReceived &&
    reservation.adults === inquiry.adultsCount && reservation.children === inquiry.childrenCount &&
    reservation.hotelId === service.id && paid.id === service.id &&
    reservation.roomsCount === service.quantity && paid.quantity === service.quantity &&
    normalizeRoomCategoryKey(reservation.roomType) === normalizeRoomCategoryKey(service.roomCategory) &&
    normalizeRoomCategoryKey(paid.roomCategory) === normalizeRoomCategoryKey(service.roomCategory) &&
    reservation.checkIn.getTime() === inquiry.travelStartDate?.getTime() &&
    reservation.checkOut.getTime() === inquiry.travelEndDate?.getTime() &&
    reservation.checkIn.toISOString() === details.checkIn && reservation.checkOut.toISOString() === details.checkOut;
}

export function isMarketplaceStay(reservation: Pick<HotelReservation, 'idempotencyKey'>) {
  return reservation.idempotencyKey?.startsWith('marketplace:') === true;
}

// Manual sends and reminders must enforce the same booking and payment
// association as the first dispatch, including after a token is regenerated.
export async function verifiedStayForEmail(stay: HotelReservation, confirmed = false) {
  if (!isMarketplaceStay(stay)) return true;
  if (!stay.inquiryId || !process.env.FRONTEND_URL || (!confirmed && (
    !stay.secureToken || (stay.tokenExpiresAt && stay.tokenExpiresAt <= new Date()) ||
    !['Pending', 'Sent', 'Hold'].includes(stay.status) || ['CANCELLED', 'EXPIRED', 'REJECTED_UNAVAILABLE'].includes(stay.confirmationStage)
  ))) return false;
  return verifiedPaidStay(prisma, stay, confirmed);
}

export async function verifiedPaidStay(db: Prisma.TransactionClient, stay: HotelReservation, confirmed: boolean) {
  if (!stay.inquiryId) return false;
  const inquiry = await db.inquiry.findUnique({ where: { id: stay.inquiryId } });
  if (!inquiry || inquiry.sourceCta !== 'TRIP_REQUEST_WIZARD' ||
      !(confirmed ? ['CONFIRMED', 'COMPLETED'] : ['PAYMENT_RECEIVED']).includes(inquiry.leadStage)) return false;
  const booking = await linkedBooking(db, inquiry);
  return !!booking?.paymentVerified && !booking.details.needsReview &&
    booking.status === (confirmed ? 'confirmed' : 'pending') && matchesPaidStay(inquiry, stay, booking.details);
}

// Run in the same transaction as the hotel's response. A single property
// response can settle a standalone stay, never a multi-supplier package.
export async function syncMarketplaceStay(
  tx: Prisma.TransactionClient,
  reservation: HotelReservation & { inquiry: Inquiry | null },
) {
  const { inquiry } = reservation;
  if (!reservation.idempotencyKey?.startsWith('marketplace:')) return;
  const cancellingConfirmed = reservation.status === 'Cancelled' && inquiry?.leadStage === 'CONFIRMED';
  if (inquiry?.sourceCta !== 'TRIP_REQUEST_WIZARD' || (!cancellingConfirmed && inquiry.leadStage !== 'PAYMENT_RECEIVED') ||
      inquiry.organizationId !== reservation.organizationId) {
    throw new MarketplaceBookingConflict('The trip is no longer awaiting this response.');
  }
  const booking = await linkedBooking(tx, inquiry);
  if (!booking?.paymentVerified || booking.status !== (cancellingConfirmed ? 'confirmed' : 'pending') ||
      !matchesPaidStay(inquiry, reservation, booking.details)) {
    throw new MarketplaceBookingConflict('The stay no longer matches the accepted quote.');
  }

  if (reservation.status === 'Rejected' || reservation.status === 'Cancelled') {
    if (cancellingConfirmed) {
      await tx.inquiry.update({
        where: { id: inquiry.id, leadStage: 'CONFIRMED' },
        data: { leadStage: 'PAYMENT_RECEIVED', status: 'Pending Curation' },
      });
    }
    const updated = await tx.booking.update({
      where: { id: booking.id, status: booking.status },
      data: {
        status: 'pending', stage: 'SUPPLIER_REQUESTED',
        details: JSON.stringify({ ...booking.details, needsReview: true }),
      },
      select: { id: true, itemName: true, status: true, userId: true },
    });
    await tx.leadActivity.create({ data: {
      inquiryId: inquiry.id, organizationId: inquiry.organizationId, type: 'HOTEL_DECLINED',
      title: 'Paid stay requires review',
      description: 'Contact the traveller about an alternative or arrange a refund.',
      performedBy: reservation.respondedBy || 'Hotel reception',
    } });
    return updated;
  }

  const reference = reservation.hotelConfirmationNumber?.trim();
  if (reservation.status !== 'Confirmed' || reservation.confirmationStage !== 'HOTEL_CONFIRMED' ||
      !reference || reference === 'HOTEL-CONFIRMED' || booking.details.needsReview ||
      reservation.confirmedRoomsCount !== reservation.roomsCount ||
      normalizeRoomCategoryKey(reservation.roomType) !== normalizeRoomCategoryKey(reservation.confirmedRoomType)) {
    throw new MarketplaceBookingConflict('The stay requires review before it can be confirmed.');
  }

  const claim = await tx.inquiry.updateMany({
    where: { id: inquiry.id, leadStage: 'PAYMENT_RECEIVED', organizationId: inquiry.organizationId, userId: inquiry.userId },
    data: { leadStage: 'CONFIRMED', status: 'Booked' },
  });
  if (!claim.count) throw new MarketplaceBookingConflict('This trip has changed.');
  return tx.booking.update({
    where: { id: booking.id, status: 'pending' },
    data: { stage: 'CONFIRMED', status: 'confirmed' },
    select: { id: true, itemName: true, status: true, userId: true },
  });
}

// Use the same reservation and inventory machinery as the reception portal.
// A partner listing has its own allotment and is handled by that operator.
export async function requestPaidStay(
  tx:Prisma.TransactionClient, inquiry:Inquiry, selection:RequestedService, amount:number, quoteId:string, hold?:RateHold|null,
) {
  const {travelStartDate:checkIn, travelEndDate:checkOut} = inquiry;
  if (!checkIn || !checkOut || selection.type !== 'HOTEL') return null;
  const hotelId = selection.id;
  const idempotencyKey = `marketplace:${quoteId}`;
  const existing = await tx.hotelReservation.findFirst({
    where:{inquiryId:inquiry.id,hotelId,checkIn,checkOut,roomsCount:selection.quantity},
  });
  if (existing) {
    // Matching dates alone cannot attach a prior supplier request to a new payment.
    return existing.idempotencyKey === idempotencyKey && existing.organizationId === inquiry.organizationId &&
      normalizeRoomCategoryKey(existing.roomType) === normalizeRoomCategoryKey(selection.roomCategory) &&
      ['Pending', 'Sent'].includes(existing.status) ? existing.id : null;
  }
  const hotel = await tx.hotel.findFirst({
    where:{id:hotelId,isActive:true,moderationStatus:'VERIFIED',visibilityScope:{not:'PRIVATE_TENANT'}},
    select:{name:true,organizationId:true,contactEmail:true,receptionEmail:true,taxRatePct:true},
  });
  if (!hotel || (hotel.organizationId && hotel.organizationId !== inquiry.organizationId)) return null;
  const roomType = selection.roomCategory || 'Standard';
  const roomsCount = selection.quantity;
  const reservationId = randomUUID();
  await reserveHotelInventoryOrThrow(tx,{hotelId,hotelName:hotel.name,roomType,checkIn,checkOut,roomsCount,
    partySize:inquiry.adultsCount+inquiry.childrenCount,rateHoldCodeOrId:hold?.id,quoteId,
    customerId:inquiry.userId ?? undefined,reservationId});
  const total = Number(inquiry.netPrice);
  const reservation = await tx.hotelReservation.create({data:{
    id:reservationId,
    inquiryId:inquiry.id,organizationId:inquiry.organizationId,hotelId,checkIn,checkOut,roomsCount,roomType,
    adults:inquiry.adultsCount,children:inquiry.childrenCount,guestName:inquiry.customerName,
    guestEmail:inquiry.email,guestPhone:inquiry.phone,mealPlan:'To be confirmed',
    paymentStatus:amount === total ? 'Paid' : 'Partially Paid',totalAmount:total,advanceReceived:amount,
    outstandingAmount:Number((total-amount).toFixed(2)),taxGstRate:hotel.taxRatePct ?? null,
    receptionEmail:hotel.receptionEmail || hotel.contactEmail,bookingSource:'DIRECT_WEBSITE',
    bookingReference:`KC-HTL-${randomBytes(8).toString('hex').toUpperCase()}`,
    secureToken:randomBytes(32).toString('hex'),tokenExpiresAt:new Date(Date.now()+48*3600000),
    confirmationDeadline:new Date(Date.now()+24*3600000),destination:inquiry.destination,
    idempotencyKey,status:'Pending',confirmationStage:'PENDING_RESPONSE',
  }});
  return reservation.id;
}

// Roll back the entire fulfilment attempt (including dispatch triggers) if
// capacity changed. The enclosing transaction still posts the captured funds.
export async function allocateCapturedTrip(tx:Prisma.TransactionClient, inquiry:Inquiry, amount:number,
  quoteId:string, bookingId:string, holdId?:string) {
  const review = {review:true,reservationId:null,serviceReservationId:null};
  const service = requestedService(inquiry.intentQuery);
  await tx.$queryRaw`SAVEPOINT inventory_fulfilment`;
  try {
    const selection = await checkTrip(tx,inquiry,quoteId,true);
    let hold = selection?.prior;
    if (holdId && hold?.id!==holdId) throw unavailable();
    // Links issued before exchange rollout may have no inventory metadata.
    // Never let an old link resurrect an expired or released checkout hold.
    if (!holdId && await tx.rateHold.findFirst({where:{quoteId}})) throw unavailable();
    let reservationId:string|null = null;
    let serviceReservationId:string|null = null;
    if (service?.type==='HOTEL') {
      reservationId = await requestPaidStay(tx,inquiry,service,amount,quoteId,hold);
      if (!reservationId) throw unavailable();
      if (hold) await tx.rateHold.update({where:{id:hold.id},data:{bookingId}});
    } else if (selection?.tracked && service) {
      if (!hold) {
        const created = await acquireHoldInTransaction(tx,{...selection.params,quoteId,heldByUserId:inquiry.userId});
        hold = await tx.rateHold.findUnique({where:{id:created.dbId}});
      }
      if (!hold) throw unavailable();
      serviceReservationId = await commitService(tx,hold,{name:inquiry.customerName,phone:inquiry.phone,
        userId:inquiry.userId ?? undefined,inquiryId:inquiry.id,pickup:service.pickup ?? inquiry.arrivalCity ?? undefined,
        drop:service.drop ?? inquiry.destination},bookingId);
    }
    await tx.$queryRaw`RELEASE SAVEPOINT inventory_fulfilment`;
    return {review:false,reservationId,serviceReservationId};
  } catch (error) {
    // Only recover a failed fulfilment. Never suppress a financial write or
    // an unknown provider/database error in the outer capture transaction.
    if (!(error instanceof InventoryForbiddenError || inventoryConflict(error))) throw error;
    await tx.$queryRaw`ROLLBACK TO SAVEPOINT inventory_fulfilment`;
    return review;
  }
}
