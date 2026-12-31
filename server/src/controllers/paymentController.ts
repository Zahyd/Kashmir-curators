import { Request, Response } from 'express';
import type { Inquiry } from '@prisma/client';
import crypto from 'crypto';
import QRCode from 'qrcode';
import prisma from '../lib/prisma';
import { bookingAutomationService } from '../services/bookingAutomationService';
import { notificationService } from '../services/notificationService';
import { canAccessTenantRecord, withStrictTenantScope, buildTenantNotificationUserId } from '../lib/tenant';
import { realtimeBus } from '../lib/realtimeBus';
import { publishHospitalityEvent } from '../lib/hospitalityRealtime';
import { resolvePreservedPartnerRole, isStaffRole } from '../lib/roleUtils';
import { emitPermissionSync } from '../lib/portalAccess';
import { timingSafeStringEqual } from '../lib/webhookSecurity';
import { advanceInr, allocateCapturedTrip, canPayProposal, marketplaceCheckoutQuote, linkedBooking, marketplaceReference, requestedService, prepareCheckoutInventory } from '../services/marketplace/checkout';
import { conflictBody, inventoryConflict, InventoryForbiddenError } from '../lib/inventoryExchange';
import { recordProviderRefund } from '../services/marketplace/refunds';
import { isRefundEntry } from '../lib/paymentLedger';
import { storefrontUrl } from '../lib/storefrontUrl';
import {
  isExplicitPaymentTestMode,
  signPaymentRequestToken,
  verifyPaymentRequestToken,
} from '../lib/paymentLinkToken';
const Stripe = require('stripe');

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })
  : null;

const getActiveUPIConfig = async () => {
  let businessVPA = process.env.BUSINESS_UPI_VPA || "thekashmircurators@okaxis";
  let merchantName = process.env.BUSINESS_UPI_MERCHANT_NAME || "The Kashmir Curators";

  try {
    const paymentSettings = await (prisma as any).siteContent.findFirst({
      where: { sectionKey: 'paymentSettings' },
      orderBy: { updatedAt: 'desc' },
    });
    if (paymentSettings && paymentSettings.content && paymentSettings.content.methods) {
      const methods = paymentSettings.content.methods;
      const primaryUPI = methods.find((m: any) => m.type === 'upi' && m.isActive && m.isPrimary);
      if (primaryUPI) {
        businessVPA = primaryUPI.identifier;
        merchantName = primaryUPI.name || primaryUPI.provider || merchantName;
      }
    }
  } catch (dbErr) {
    console.warn('Failed to load payment settings from db, using defaults:', dbErr);
  }

  return { businessVPA, merchantName };
};

async function checkoutTerms(inquiry:Inquiry, amount:number, req:Request) {
  const user = (req as any).user;
  const consumer = String(user?.role).toLowerCase() === 'user';
  const owner = consumer && (inquiry.userId ? user.id === inquiry.userId :
    !!user.email && inquiry.email.toLowerCase() === String(user.email).toLowerCase());
  const staff = ['admin','operations','sales','finance','agent'].includes(String(user?.role).toLowerCase());
  if (!user || (consumer ? !owner : !staff || !canAccessTenantRecord(req,inquiry.organizationId))) {
    return {error:'You cannot create a payment for this inquiry.',status:403} as const;
  }
  if (!Number.isFinite(amount) || amount <= 0) return {error:'Invalid advance payment amount',status:400} as const;
  const total = Number(inquiry.netPrice);
  const marketplace = inquiry.sourceCta === 'TRIP_REQUEST_WIZARD';
  if ((consumer || marketplace) && (!canPayProposal({...inquiry,netPrice:total}) || ![advanceInr(total),total].includes(amount))) {
    return {error:'The proposal has changed or is no longer awaiting payment. Refresh your itinerary.',status:409} as const;
  }
  let quoteId:string | undefined;
  if (marketplace) {
    const quote = await marketplaceCheckoutQuote(inquiry);
    if (quote.error) return { error: quote.error, status: quote.status, inventory:quote.inventory };
    quoteId = quote.quoteId;
  }
  return {owner,quoteId,total};
}

// Only invoked after provider signature verification. Claim the inquiry,
// record the order total and post the actual payment in one transaction.
async function settleMarketplacePayment(req:Request,res:Response,proposal:Inquiry,payment:{
  gateway:'Stripe'|'Razorpay';paymentId:string;orderId:string;amount:number;
  paid:boolean;currency:string;quoteId?:string;holdId?:string;
}) {
  const {gateway,paymentId,orderId,amount,quoteId} = payment;
  const inquiryId = proposal.id;
  const total = Number(proposal.netPrice);
  const ownerId = proposal.userId;
  // A 2xx webhook response stops retries. Keep a durable, deduplicated task
  // for captured funds that cannot be applied to the accepted proposal.
  async function reconcile(reason: string) {
    if (payment.paid && amount > 0) {
      const id = `reconcile:${gateway}:${paymentId}`;
      await prisma.leadActivity.upsert({
        where: { id },
        create: {
          id, inquiryId, organizationId: proposal.organizationId, type: 'PAYMENT_REVIEW',
          title: 'Unmatched payment received', performedBy: gateway,
          description: `Check ${gateway} payment ${paymentId} against the accepted quote before applying it or arranging a refund.`,
          metadata: JSON.stringify({ paymentId, orderId, amount, currency: payment.currency, quoteId, reason }),
        },
        update: {},
      });
    }
    return res.status(202).json({ status: 'unlinked', reason });
  }
  if (await prisma.transactionLedger.findUnique({where:{paymentId}})) {
    return res.json({status:'ignored',reason:'already_processed'});
  }
  const accepted = await prisma.inquiryQuote.findFirst({
    where:{inquiryId,status:'ACCEPTED',organizationId:proposal.organizationId || ''},
  });
  if (!ownerId || !accepted || quoteId !== accepted.id || accepted.currency !== 'INR' ||
      Number(accepted.priceInr) !== total || !(amount > 0) || ![total,advanceInr(total)].includes(amount) ||
      payment.currency?.toUpperCase() !== 'INR' || !payment.paid || !canPayProposal(proposal)) {
    return reconcile('proposal_mismatch');
  }
  const service = requestedService(proposal.intentQuery);
  const result = await prisma.$transaction(async tx => {
    // Operators can edit the lead stage. A previous capture for this quote
    // still owns its booking, even if a different payment link completes later.
    if (await linkedBooking(tx, proposal, accepted)) return null;
    const claim = await tx.inquiry.updateMany({
      where:{id:inquiryId,leadStage:'PAYMENT_PENDING',organizationId:proposal.organizationId,netPrice:total,userId:ownerId,
        intentQuery:proposal.intentQuery,travelStartDate:proposal.travelStartDate,travelEndDate:proposal.travelEndDate,
        adultsCount:proposal.adultsCount,childrenCount:proposal.childrenCount},
      data:{leadStage:'PAYMENT_RECEIVED',status:'Pending Curation'},
    });
    if (!claim.count) return null;
    const bookingId = crypto.randomUUID();
    const currentQuote = await tx.inquiryQuote.findFirst({where:{id:accepted.id,inquiryId,status:'ACCEPTED',
      organizationId:accepted.organizationId,currency:'INR'}});
    const {review,reservationId,serviceReservationId} = !currentQuote || Number(currentQuote.priceInr)!==total ||
      (currentQuote.validUntil && currentQuote.validUntil<=new Date())
      ? {review:true,reservationId:null,serviceReservationId:null}
      : await allocateCapturedTrip(tx,proposal,amount,accepted.id,bookingId,payment.holdId);
    if (review) {
      await tx.leadActivity.create({data:{
        inquiryId,organizationId:proposal.organizationId,type:'PAYMENT_RECEIVED',
        title:'Payment received — check supplier availability',
        description:`Confirm the dates and availability for ${accepted.title} or arrange a refund.`,
        performedBy:gateway,
      }});
    }
    const booking = await tx.booking.create({data:{
      id:bookingId,userId:ownerId,organizationId:proposal.organizationId,
      type:service?.type.toLowerCase() || 'package',itemName:accepted.title,
      bookingDate:proposal.travelStartDate || new Date(),totalAmount:total,
      details:JSON.stringify({inquiryId,quoteId:accepted.id,service,reservationId,serviceReservationId,needsReview:review,travelers:proposal.travelers,
        duration:proposal.duration,checkIn:proposal.travelStartDate,checkOut:proposal.travelEndDate,
        paymentMethod:gateway,amountReceived:amount}),
      status:'pending',stage:'SUPPLIER_REQUESTED',
    }});
    const ledger = await tx.transactionLedger.create({data:{
      bookingId:booking.id,organizationId:booking.organizationId,amount,type:'CREDIT',paymentId,orderId,
      description:`${gateway} marketplace payment captured`,
    }});
    await tx.leadActivity.updateMany({
      where: { id: `reconcile:${gateway}:${paymentId}`, inquiryId, type: 'PAYMENT_REVIEW' },
      data: { type: 'PAYMENT_RECONCILED', title: 'Payment matched to the accepted quote',
        description: `${gateway} payment ${paymentId} applied to booking ${booking.id}.` },
    });
    return {booking,ledger,reservationId};
  },{timeout:20000,maxWait:10000});
  if (!result) {
    const processed = await prisma.transactionLedger.findUnique({where:{paymentId}});
    return processed ? res.json({status:'ignored',reason:'already_processed'}) : reconcile('proposal_changed_or_paid');
  }
  const io = (req as any).io;
  await bookingAutomationService.handleStageTransition(inquiryId,'PAYMENT_RECEIVED',io,{alreadyClaimedFrom:'PAYMENT_PENDING'})
    .catch(error=>console.error('[PaymentWebhook] Supplier dispatch failed',error.message));
  io?.to(`user-${ownerId}`).emit('booking-updated',{type:'UPDATE',booking:result.booking});
  publishHospitalityEvent('reservation-updated', {
    type: 'PAYMENT_CONFIRMED',
    message: `Payment captured for booking ${result.booking.id}`,
    booking: {
      id: result.reservationId || result.booking.id,
      status: result.booking.status,
      organizationId: result.booking.organizationId,
      entityType: 'reservation',
    },
  }, { io, tenantId: result.booking.organizationId });
  realtimeBus.publish('PAYMENT_CONFIRMED',{
    bookingId: result.booking.id, inquiryId, status: result.booking.status, organizationId: result.booking.organizationId,
  },{io,tenantId:result.booking.organizationId});
  return res.json({success:true,ledgerId:result.ledger.id,bookingStatus:result.booking.status});
}

async function processRefund(req: Request, res: Response, gateway: 'Stripe' | 'Razorpay', refund: any) {
  const paymentId = gateway === 'Stripe' ? (refund?.payment_intent?.id || refund?.payment_intent) : refund?.payment_id;
  if (typeof refund?.id !== 'string' || !refund.id || typeof paymentId !== 'string' || !paymentId) {
    return res.status(202).json({ status: 'unlinked', reason: 'missing_refund_reference' });
  }
  const result = await recordProviderRefund({
    gateway, paymentId, refundId: refund.id, amountPaise: refund.amount, currency: refund.currency,
  });
  if (result.status === 'missing_capture') {
    // Webhook ordering is not guaranteed. Allow a retry after capture commits.
    return res.status(503).json({ status: 'awaiting_capture' });
  }
  if (result.status === 'recorded') {
    const { userId, ...booking } = result.booking;
    (req as any).io?.to(`user-${userId}`).emit('booking-updated', { type: 'UPDATE', booking });
  }
  return res.status(result.status === 'unlinked' ? 202 : 200).json({ status: result.status });
}

export const handleRazorpayWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string;
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const isSimulation = req.headers['x-simulation-mode'] === 'true' && process.env.NODE_ENV === 'development';

    // 1. Verify cryptographic signature if not in development simulation mode
    if (!isSimulation) {
      if (!webhookSecret) {
        return res.status(503).json({ error: 'Razorpay webhook verification is not configured on server' });
      }
      if (!signature) {
        return res.status(400).json({ error: 'Signature header is missing' });
      }

      const rawBody = (req as any).rawBody ? (req as any).rawBody : JSON.stringify(req.body);
      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');

      const sigBuf = Buffer.from(signature, 'utf8');
      const expBuf = Buffer.from(expectedSignature, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        console.warn('Razorpay signature verification failed');
        return res.status(400).json({ error: 'Invalid webhook signature' });
      }
    } else {
      console.log('Running webhook in simulation mode...');
    }

    const { event, payload } = req.body;
    const normalizedEvent = String(event || '').trim().toLowerCase();
    const isSuccessEvent = normalizedEvent === 'payment.captured' || normalizedEvent === 'order.paid' || normalizedEvent === 'payment_link.paid';
    const isFailureEvent = normalizedEvent === 'payment.failed';
    const isRefundEvent = normalizedEvent === 'refund.created' || normalizedEvent === 'refund.processed';

    if (!isSuccessEvent && !isFailureEvent && !isRefundEvent) {
      return res.status(200).json({ status: 'ignored', reason: 'unhandled_event', event: normalizedEvent || null });
    }

    // Support custom or fallback fields safely without misclassifying paise vs rupees
    const paymentEntity = payload?.payment?.entity;
    const refundEntity = payload?.refund?.entity;
    if (isRefundEvent) {
      if (isSimulation || normalizedEvent !== 'refund.processed' || (refundEntity?.status && refundEntity.status !== 'processed')) {
        return res.json({ status: 'ignored', reason: 'refund_not_processed' });
      }
      return await processRefund(req, res, 'Razorpay', refundEntity);
    }
    const paymentId = paymentEntity?.id || req.body.paymentId;
    const orderId = paymentEntity?.order_id || req.body.orderId || paymentId;
    const rawPaise = paymentEntity?.amount;
    const amount = rawPaise !== undefined && rawPaise !== null
      ? Number(rawPaise) / 100
      : Number(req.body.amount || 0);
    const bookingId = req.body.bookingId || paymentEntity?.notes?.bookingId;
    const inquiryId = paymentEntity?.notes?.inquiryId || payload?.payment_link?.entity?.notes?.inquiryId || req.body.inquiryId;
    const paymentIdNotes = paymentEntity?.notes?.paymentId || req.body.paymentIdNotes;

    if (!paymentId) {
      return res.status(400).json({ error: 'Missing paymentId in payload' });
    }

    // 2. Perform idempotency check in TransactionLedger
    const existingTx = await (prisma as any).transactionLedger.findUnique({
      where: { paymentId }
    });

    if (existingTx) {
      console.log(`Payment ID ${paymentId} already processed. Skipping duplicate hook.`);
      return res.status(200).json({ status: 'ignored', reason: 'already_processed' });
    }

    // New marketplace orders are bound to the accepted quote. A callback URL
    // cannot confirm one, and two deliveries cannot create two bookings.
    const proposal = inquiryId ? await prisma.inquiry.findUnique({where:{id:inquiryId}}) : null;
    if (proposal?.sourceCta === 'TRIP_REQUEST_WIZARD' && isSuccessEvent) {
      return await settleMarketplacePayment(req,res,proposal,{
        gateway:'Razorpay',paymentId,orderId,amount,paid:!isSimulation && paymentEntity?.status === 'captured',
        currency:paymentEntity?.currency,quoteId:payload?.payment_link?.entity?.notes?.quoteId || paymentEntity?.notes?.quoteId,
        holdId:payload?.payment_link?.entity?.notes?.holdId || paymentEntity?.notes?.holdId,
      });
    }
    if (proposal?.sourceCta === 'TRIP_REQUEST_WIZARD' && isFailureEvent) {
      // A failed attempt never cancels an order paid by a later attempt.
      return res.json({status:'ignored',reason:'payment_unsuccessful'});
    }

    // 3. Find booking either via direct bookingId, targeted inquiryId lookup, or orderId lookup (never create orphan SYSTEM_GUEST rows)
    let targetBooking = null;
    if (bookingId) {
      targetBooking = await prisma.booking.findUnique({ where: { id: bookingId } });
    } else if (inquiryId) {
      targetBooking = await prisma.booking.findFirst({
        where: {
          details: { contains: String(inquiryId) }
        }
      });

      if (!targetBooking && isSuccessEvent) {
        const inquiry = proposal;
        if (inquiry) {
          let resolvedUserId = inquiry.userId;
          if (!resolvedUserId && inquiry.email) {
            const matchedUser = await prisma.user.findUnique({ where: { email: inquiry.email } }).catch(() => null);
            resolvedUserId = matchedUser?.id || null;
          }
          if (resolvedUserId) {
            targetBooking = await prisma.booking.create({
              data: {
                userId: resolvedUserId,
                organizationId: inquiry.organizationId || null,
                type: 'package',
                itemName: `Kashmir Tour Package - ${inquiry.destination}`,
                bookingDate: inquiry.travelStartDate || new Date(),
                totalAmount: amount,
                details: JSON.stringify({
                  inquiryId: inquiry.id,
                  customerName: inquiry.customerName,
                  travelers: inquiry.travelers,
                  duration: inquiry.duration,
                  paymentMethod: 'Razorpay'
                }),
                status: 'pending_payment'
              }
            });
          }
        }
      }
    } else if (orderId) {
      targetBooking = await prisma.booking.findFirst({
        where: {
          OR: [
            { id: orderId },
            { details: { contains: orderId } }
          ]
        }
      });
    }

    if (!targetBooking) {
      console.warn(`[PaymentWebhook] Unlinked payment received (paymentId=${paymentId}, orderId=${orderId || 'N/A'}); awaiting manual reconciliation.`);
      return res.status(202).json({
        status: 'unlinked',
        reason: 'matching_booking_not_found',
        paymentId,
        orderId: orderId || null,
      });
    }

    // A legacy booking-id payment must never mark a marketplace stay confirmed.
    const reference = marketplaceReference(targetBooking.details);
    if (reference) {
      if (isFailureEvent) return res.json({ status: 'ignored', reason: 'payment_unsuccessful' });
      const trip = await prisma.inquiry.findUnique({ where: { id: reference.inquiryId } });
      if (trip?.sourceCta !== 'TRIP_REQUEST_WIZARD' || trip.userId !== targetBooking.userId ||
          trip.organizationId !== targetBooking.organizationId) {
        return res.status(202).json({ status: 'unlinked', reason: 'proposal_mismatch' });
      }
      return await settleMarketplacePayment(req, res, trip, {
        gateway: 'Razorpay', paymentId, orderId, amount, currency: paymentEntity?.currency,
        paid: !isSimulation && paymentEntity?.status === 'captured',
      });
    }

    // 4. Secure transaction ledger write and status synchronization in single atomic block
    const statusToSet = isFailureEvent ? 'cancelled' : 'confirmed';
    const description = isFailureEvent ? 'Razorpay payment failed hook' : 'Razorpay payment captured hook';
    const txType = isFailureEvent ? 'DEBIT' : 'CREDIT';

    const result = await prisma.$transaction(async (tx) => {
      const ledgerEntry = await (tx as any).transactionLedger.create({
        data: {
          bookingId: targetBooking.id,
          amount,
          type: txType,
          paymentId,
          orderId,
          description
        }
      });

      const updatedBooking = await tx.booking.update({
        where: { id: targetBooking.id },
        data: { status: statusToSet, ...(isSuccessEvent ? {stage:'CONFIRMED'} : {}) }
      });

      return { ledgerEntry, updatedBooking };
    });

    console.log(`Successfully verified and logged payment ${paymentId} (${normalizedEvent}) under ledger!`);

    const reqWithIo = req as any;

    if (isSuccessEvent) {
      try {
        if (inquiryId) {
          await bookingAutomationService.handleStageTransition(inquiryId, 'PAYMENT_RECEIVED', reqWithIo.io);
        } else {
          await bookingAutomationService.handlePaymentSuccess(
            targetBooking.id,
            amount,
            paymentId,
            reqWithIo.io
          );
        }
      } catch (autoErr: any) {
        console.error('[PaymentController] Booking automation execution failed:', autoErr.message);
      }
    }

    // Emit live web sockets via scoped rooms & tenant RealtimeBus (no global PII leaks)
    const ioRef = reqWithIo.io;
    const tenantId = (result.updatedBooking as any)?.organizationId || null;

    if (ioRef) {
      const socketPayload = { type: 'UPDATE', booking: result.updatedBooking };
      ioRef.to(`user-${result.updatedBooking.userId}`).emit('booking-updated', socketPayload);
    }

    const msg = event === 'payment.failed' 
      ? `Payment Failed: Razorpay payment for ${result.updatedBooking.itemName} failed.`
      : `Payment Received: ₹${amount.toLocaleString()} locked for ${result.updatedBooking.itemName}`;
    
    // Persist alert to database and broadcast via scoped RealtimeBus
    if (ioRef) {
      try {
        await notificationService.emitSystemEvent(
          ioRef,
          event === 'payment.failed' ? 'ERROR' : 'PAYMENT',
          msg,
          { ...result.updatedBooking, organizationId: tenantId, entityType: 'booking' }
        );
      } catch (notifErr: any) {
        console.error('Failed to emit system event from webhook:', notifErr.message);
      }
    }

    realtimeBus.publish(
      event === 'payment.failed' ? 'PAYMENT_FAILED' : 'PAYMENT_CONFIRMED',
      {
        bookingId: result.updatedBooking.id,
        inquiryId: inquiryId || null,
        paymentId,
        amount,
        status: result.updatedBooking.status,
        booking: result.updatedBooking,
        organizationId: tenantId,
      },
      { io: ioRef, tenantId }
    );

    // Notify the specific customer payment link room if payment was initiated from a payment request
    if (ioRef && paymentIdNotes) {
      if (event === 'payment.failed') {
        ioRef.to(`payment-${paymentIdNotes}`).emit('payment-failed', {
          paymentId: paymentIdNotes,
          reason: payload?.payment?.entity?.error_description || 'Payment failed'
        });
      } else {
        ioRef.to(`payment-${paymentIdNotes}`).emit('payment-success', {
          paymentId: paymentIdNotes,
          amount,
          status: 'confirmed'
        });
      }
    }

    return res.status(200).json({
      success: true,
      ledgerId: result.ledgerEntry.id,
      bookingStatus: result.updatedBooking.status
    });

  } catch (error) {
    console.error('Razorpay Webhook Error:', error);
    return res.status(500).json({ error: 'Failed to process payment webhook' });
  }
};

export const sendWhatsAppPaymentRequest = async (req: Request, res: Response) => {
  const { inquiryId, phone, amount } = req.body;

  if (!inquiryId || !phone || !amount || parseFloat(amount) <= 0) {
    return res.status(400).json({ error: 'Missing required fields: inquiryId, phone, amount' });
  }

  try {
    // 1. Fetch inquiry details
    const inquiry = await (prisma as any).inquiry.findUnique({
      where: { id: inquiryId }
    });

    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if ((req as any).user && !canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant payment request denied' });
    }
    if (inquiry.sourceCta === 'TRIP_REQUEST_WIZARD') {
      return res.status(409).json({ error: 'Share the trip itinerary to collect payment for the accepted quote.' });
    }

    const customerName = inquiry.customerName || 'Valued Client';
    const cleanPhone = phone.replace(/[^0-9]/g, ''); // Ensure only digits for WhatsApp (e.g. 919999999999)

    // 2. Generate high-entropy payment reference + signed expiring checkout token
    const paymentId = `TXN-KC-${inquiryId.substring(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const paymentToken = signPaymentRequestToken(paymentId);
    const checkoutUrl = storefrontUrl(
      `/payment-request/${encodeURIComponent(paymentId)}?t=${encodeURIComponent(paymentToken)}`
    ).href;
    
    // Create Razorpay Order
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    
    let razorpayOrderId = '';
    if (!keyId || !keySecret) {
      if (!isExplicitPaymentTestMode()) {
        return res.status(503).json({ error: 'Online payments are unavailable. Please contact the booking team.' });
      }
      razorpayOrderId = `TEST_ORDER_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    } else {
      try {
        const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64')
          },
          body: JSON.stringify({
            amount: Math.round(parseFloat(amount) * 100),
            currency: 'INR',
            receipt: paymentId,
            notes: {
              paymentId,
              inquiryId
            }
          })
        });
        
        if (!orderRes.ok) {
          const errBody = await orderRes.json().catch(() => ({}));
          throw new Error(errBody.error?.description || 'Razorpay Order API Error');
        }
        
        const orderData = await orderRes.json();
        razorpayOrderId = orderData.id;
      } catch (err: any) {
        console.error('[Razorpay] Order creation failed:', err.message);
        return res.status(502).json({ error: 'Failed to initialize Razorpay payment order.' });
      }
    }

    // 3. Log the payment request in TransactionLedger as PENDING (Unpaid/Credit)
    await (prisma as any).transactionLedger.create({
      data: {
        bookingId: inquiryId, // Track under the inquiry reference
        amount: parseFloat(amount),
        type: 'CREDIT',
        paymentId,
        orderId: razorpayOrderId,
        description: `Pending WhatsApp Razorpay request sent to ${phone} for ${customerName}`
      }
    });

    // 4. Generate QR locally on our server (never leak payment URLs to third-party QR services)
    const qrDataUrl = await QRCode.toDataURL(checkoutUrl, {
      width: 360,
      margin: 2,
      color: { dark: '#0B332B', light: '#FAF9F6' },
    });
    const publicApiOrigin = (process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
    const localQrImageUrl = publicApiOrigin.startsWith('https://')
      ? `${publicApiOrigin}/api/payments/qr/${encodeURIComponent(paymentId)}.png?t=${encodeURIComponent(paymentToken)}`
      : null;

    const messageText = `🏔️ *Kashmir Curators - Payment Request* 🏔️\n\nHi *${customerName}*,\n\nHere is your secure checkout link for your Kashmir expedition:\n\n*Amount:* ₹${parseFloat(amount).toLocaleString('en-IN')}\n*Reference ID:* ${paymentId}\n\n📲 *Direct Payment Link:*\n${checkoutUrl}\n\nClick this link to pay instantly using *UPI*, *Cards*, or *Netbanking*.\n\nWe look forward to welcoming you to Kashmir! ✨`;

    // 5. Send local QR PNG (when HTTPS API origin configured) and Text Message via WhatsApp Service
    const { whatsappService } = require('../services/whatsappService');
    
    let imageSent = false;
    if (localQrImageUrl) {
      try {
        imageSent = await whatsappService.sendWhatsAppImage(
          cleanPhone,
          localQrImageUrl,
          `Scan to open secure checkout for ₹${parseFloat(amount).toLocaleString('en-IN')}`
        );
      } catch (wsErr: any) {
        console.error('Failed to send QR image via WhatsApp:', wsErr.message);
      }
    }

    // Send Text Message details with checkout URL
    let textSent = false;
    try {
      textSent = await whatsappService.sendWhatsAppText(cleanPhone, messageText);
    } catch (wsErr: any) {
      console.error('Failed to send text request via WhatsApp:', wsErr.message);
    }

    // 6. Broadcast scoped event via RealtimeBus (no unauthenticated global emit)
    const reqWithIo = req as any;
    const tenantId = inquiry.organizationId || reqWithIo.tenantId || null;
    realtimeBus.publish('PAYMENT_LINK_CREATED', {
      inquiryId,
      paymentId,
      amount: parseFloat(amount),
      organizationId: tenantId
    }, { io: reqWithIo.io, tenantId });
    realtimeBus.publish('new-system-event', {
      type: 'CREATE',
      message: `Payment request created (Ref: ${paymentId})`,
      booking: { id: inquiryId, entityType: 'inquiry', organizationId: tenantId },
      timestamp: new Date().toISOString()
    }, { io: reqWithIo.io, tenantId });

    return res.status(200).json({
      success: true,
      paymentId,
      token: paymentToken,
      checkoutUrl,
      qrDataUrl,
      whatsappStatus: {
        imageSent,
        textSent
      }
    });

  } catch (error: any) {
    console.error('Send WhatsApp Payment Request Error:', error);
    return res.status(500).json({ error: 'Failed to process and send payment request' });
  }
};

export const getPaymentRequestQrPng = async (req: Request, res: Response) => {
  const { paymentId } = req.params;
  const token = req.query?.t;
  if (!paymentId || !verifyPaymentRequestToken(String(paymentId), token)) {
    return res.status(403).json({ error: 'Invalid or expired payment QR token.' });
  }
  try {
    const checkoutUrl = storefrontUrl(
      `/payment-request/${encodeURIComponent(String(paymentId))}?t=${encodeURIComponent(String(token))}`
    ).href;
    const png = await QRCode.toBuffer(checkoutUrl, {
      type: 'png',
      width: 400,
      margin: 2,
      color: { dark: '#0B332B', light: '#FAF9F6' },
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).send(png);
  } catch (error: any) {
    console.error('[PaymentQR] PNG generation error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to generate QR code.' });
  }
};

export const generateQrDataUrl = async (req: Request, res: Response) => {
  const payload = typeof req.body?.data === 'string' ? req.body.data.trim() : '';
  if (!payload || payload.length > 1024) {
    return res.status(400).json({ error: 'Valid QR payload string (max 1024 chars) is required.' });
  }
  if (!/^https:\/\//i.test(payload) && !/^upi:\/\/pay\?/i.test(payload)) {
    return res.status(400).json({ error: 'QR generation is restricted to https:// or upi://pay? payloads.' });
  }
  try {
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 360,
      margin: 2,
      color: { dark: '#0B332B', light: '#FAF9F6' },
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ dataUrl });
  } catch (error: any) {
    console.error('[PaymentQR] Data URL generation error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to generate QR code.' });
  }
};

export const getPaymentRequestDetails = async (req: Request, res: Response) => {
  const { paymentId } = req.params;
  const token = req.query?.t;

  if (!paymentId) {
    return res.status(400).json({ error: 'paymentId is required' });
  }

  // Require an unguessable, expiring HMAC-signed token bound to paymentId (no raw Inquiry.id lookups)
  if (!verifyPaymentRequestToken(String(paymentId), token)) {
    return res.status(403).json({ error: 'This payment link is invalid or has expired. Request a fresh link from your concierge.' });
  }

  try {
    const ledger = await (prisma as any).transactionLedger.findUnique({
      where: { paymentId: String(paymentId) }
    });

    if (!ledger) {
      return res.status(404).json({ error: 'Payment request not found or expired' });
    }

    const inquiry = await (prisma as any).inquiry.findUnique({
      where: { id: ledger.bookingId }
    });

    if (!inquiry) {
      return res.status(404).json({ error: 'Payment request not found or expired' });
    }

    if (inquiry.sourceCta === 'TRIP_REQUEST_WIZARD') {
      return res.status(409).json({error:'Review and pay the accepted quote from your trip itinerary.'});
    }
    let razorpayOrderId = ledger.orderId;
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID || '';
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

    // Generate active Razorpay order on the fly if needed
    if ((!razorpayOrderId || razorpayOrderId === 'PENDING_ORDER' || razorpayOrderId === 'WHATSAPP_GPAY') && razorpayKeyId && razorpayKeySecret) {
      try {
        const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Basic ' + Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64')
          },
          body: JSON.stringify({
            amount: Math.round(ledger.amount * 100),
            currency: 'INR',
            receipt: (ledger.paymentId || inquiry.id).slice(0, 30),
            notes: {
              paymentId: ledger.paymentId,
              inquiryId: inquiry.id
            }
          })
        });
        if (orderRes.ok) {
          const orderData = await orderRes.json();
          razorpayOrderId = orderData.id;
          if (ledger.id) {
            await (prisma as any).transactionLedger.update({
              where: { id: ledger.id },
              data: { orderId: razorpayOrderId }
            }).catch(() => {});
          }
        }
      } catch (err: any) {
        console.warn('Razorpay on-the-fly order generation notice:', err.message);
      }
    }

    if (!razorpayOrderId || razorpayOrderId === 'PENDING_ORDER' || razorpayOrderId === 'WHATSAPP_GPAY') {
      return res.status(503).json({error:'Online checkout is currently unavailable.'});
    }

    return res.status(200).json({
      success: true,
      paymentId: ledger.paymentId,
      amount: ledger.amount,
      customerName: inquiry.customerName || 'Valued Client',
      destination: inquiry.destination || 'Kashmir Tour',
      duration: inquiry.duration,
      description: ledger.description,
      razorpayOrderId,
      razorpayKeyId,
      createdAt: ledger.createdAt
    });

  } catch (error: any) {
    console.error('Fetch Payment Request Details Error:', error);
    return res.status(500).json({ error: 'Failed to retrieve payment request details' });
  }
};

export const verifyPaymentRequestCheckout = async (req: Request, res: Response) => {
  const { paymentId } = req.params;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, token: bodyToken } = req.body || {};
  const token = bodyToken || req.query?.t;

  if (!paymentId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing required Razorpay verification fields' });
  }
  if (!verifyPaymentRequestToken(String(paymentId), token)) {
    return res.status(403).json({ error: 'Invalid or expired payment request token.' });
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const keyId = process.env.RAZORPAY_KEY_ID;
  if (!keySecret) {
    return res.status(503).json({ error: 'Razorpay payment verification secret is not configured on server' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (!timingSafeStringEqual(expectedSignature, String(razorpay_signature))) {
    return res.status(400).json({ error: 'Invalid Razorpay checkout signature' });
  }

  try {
    const p = prisma as any;
    let existingLedger = await p.transactionLedger.findUnique({ where: { paymentId: String(paymentId) } });
    let inquiry = existingLedger
      ? await p.inquiry.findUnique({ where: { id: existingLedger.bookingId } })
      : await p.inquiry.findUnique({ where: { id: String(paymentId) } });

    if (!existingLedger && !inquiry) {
      return res.status(404).json({ error: 'Payment request target not found' });
    }

    if (inquiry?.sourceCta === 'TRIP_REQUEST_WIZARD') return res.status(409).json({error:'Use your accepted quote to pay.'});
    const authoritativeAmount = Number(existingLedger?.amount || inquiry?.netPrice);
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0 ||
        (existingLedger && existingLedger.orderId !== razorpay_order_id) || (!existingLedger && !keyId)) {
      return res.status(409).json({error:'Payment does not match a valid order.'});
    }

    if (keyId) {
      const paymentRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(String(razorpay_payment_id))}`, {
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
        },
      });
      if (!paymentRes.ok) {
        return res.status(400).json({ error: 'Unable to verify payment status with Razorpay API' });
      }
      const rzpPayment: any = await paymentRes.json();
      if (rzpPayment.order_id !== razorpay_order_id || rzpPayment.status !== 'captured' ||
          rzpPayment.currency !== 'INR' || rzpPayment.amount !== Math.round(authoritativeAmount * 100) ||
          (!existingLedger && rzpPayment.notes?.inquiryId !== inquiry?.id)) {
        return res.status(400).json({ error: 'Captured payment does not match the order.' });
      }
    }

    const dupPayment = await p.transactionLedger.findUnique({ where: { paymentId: String(razorpay_payment_id) } });
    if (dupPayment) {
      return res.status(200).json({ success: true, alreadyVerified: true, ledgerId: dupPayment.id });
    }

    const targetId = inquiry?.id || existingLedger?.bookingId || String(paymentId);
    const ledgerEntry = await p.transactionLedger.create({
      data: {
        bookingId: targetId,
        amount: authoritativeAmount,
        type: 'CREDIT',
        paymentId: String(razorpay_payment_id),
        orderId: String(razorpay_order_id),
        description: `Verified Razorpay checkout for ${paymentId}`,
      },
    });

    if (inquiry) {
      await bookingAutomationService.handleStageTransition(inquiry.id, 'PAYMENT_RECEIVED', (req as any).io).catch(() => null);
    }

    const reqIo = (req as any).io;
    if (reqIo) {
      reqIo.to(`payment-${paymentId}`).emit('payment-success', {
        paymentId,
        razorpayPaymentId: razorpay_payment_id,
        amount: authoritativeAmount,
        status: 'confirmed',
      });
    }

    return res.status(200).json({
      success: true,
      ledgerId: ledgerEntry.id,
      amount: authoritativeAmount,
      status: 'confirmed',
    });
  } catch (error: any) {
    console.error('verifyPaymentRequestCheckout error:', error);
    return res.status(500).json({ error: 'Failed to verify Razorpay payment' });
  }
};

export const createStripeCheckoutSession = async (req: Request, res: Response) => {
  const { inquiryId, amount, customerEmail } = req.body;
  const p = prisma as any;

  try {
    const inquiry = await p.inquiry.findUnique({
      where: { id: inquiryId }
    });

    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    const finalAmount = Number(amount);
    const terms = await checkoutTerms(inquiry,finalAmount,req);
    if (terms.error) return res.status(terms.status).json(terms.inventory ? conflictBody(terms.error) : {error:terms.error});

    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
      return res.status(503).json({ error: 'Stripe payment gateway is not configured on server' });
    }

    const hold = terms.quoteId ? await prepareCheckoutInventory(inquiry,terms.quoteId,req.body.expectedVersion) : undefined;
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'inr',
            product_data: {
              name: finalAmount === terms.total ? 'Kashmir booking' : 'Kashmir booking deposit',
              description: inquiry.destination
            },
            unit_amount: Math.round(finalAmount * 100)
          },
          quantity: 1
        }
      ],
      mode: 'payment',
      customer_email: terms.owner ? inquiry.email : customerEmail || inquiry.email,
      metadata: {
        inquiryId: inquiry.id,
        quoteId:terms.quoteId,
        holdId:hold?.id,
        customerName: inquiry.customerName,
        advanceAmount: String(finalAmount)
      },
      success_url: storefrontUrl(`/itinerary/${encodeURIComponent(inquiry.id)}?payment=success`).href,
      cancel_url: storefrontUrl(`/itinerary/${encodeURIComponent(inquiry.id)}?payment=cancelled`).href,
    });

    res.json({ sessionUrl: session.url, sessionId: session.id, holdExpiresAt:hold?.expiresAt });
  } catch (error: any) {
    const conflict = error instanceof InventoryForbiddenError ? conflictBody('Offer unavailable.') : inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[Stripe] Create session error:', error.message);
    res.status(500).json({ error: 'Failed to initialize Stripe payment: ' + error.message });
  }
};

export const handleStripeWebhook = async (req: Request, res: Response) => {
  const sig = req.headers['stripe-signature'];
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
  const p = prisma as any;

  if (!stripe || !endpointSecret) {
    return res.status(503).json({ error: 'Stripe webhook verification is not configured on server' });
  }
  if (!sig) {
    return res.status(400).json({ error: 'Missing stripe-signature header' });
  }

  let event: any;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig as string, endpointSecret);
  } catch (err: any) {
    console.error(`[Stripe Webhook] Verification failed:`, err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (['refund.created', 'refund.updated', 'charge.refund.updated'].includes(event.type)) {
    try {
      const refund = event.data.object;
      if (refund.status === 'succeeded') {
        return await processRefund(req, res, 'Stripe', refund);
      }
      return res.json({ received: true });
    } catch (error) {
      console.error('[Stripe Webhook] Refund persistence failed:', error);
      return res.status(500).json({ error: 'Stripe refund persistence failed' });
    }
  }
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as any;
    const metadata = session.metadata;

    if (metadata && metadata.inquiryId) {
      const inquiryId = metadata.inquiryId;
      const amount = session.amount_total !== undefined && session.amount_total !== null
        ? Number(session.amount_total) / 100
        : Number(metadata.advanceAmount || 0);
      const paymentId = session.payment_intent?.id || session.payment_intent || session.id;

      console.log(`[Stripe Webhook] Payment completed! Inquiry ID: ${inquiryId}, Amount: ₹${amount}`);

      try {
        const inquiry = await p.inquiry.findUnique({
          where: { id: inquiryId }
        });

        if (inquiry?.sourceCta === 'TRIP_REQUEST_WIZARD') {
          return await settleMarketplacePayment(req,res,inquiry,{
            gateway:'Stripe',paymentId,orderId:session.id,amount:Number(session.amount_total)/100,
            currency:session.currency,paid:session.payment_status === 'paid',quoteId:metadata.quoteId,holdId:metadata.holdId,
          });
        }
        if (event.type === 'checkout.session.async_payment_succeeded') return res.json({ received: true });
        if (inquiry) {
          // Resolve only matching user by inquiry.userId or inquiry.email (never attach to arbitrary oldest user)
          let resolvedUserId = inquiry.userId;
          if (!resolvedUserId && inquiry.email) {
            const matchedUser = await p.user.findUnique({ where: { email: inquiry.email } }).catch(() => null);
            resolvedUserId = matchedUser?.id || null;
          }

          if (!resolvedUserId) {
            return res.status(202).json({
              received: true,
              status: 'unlinked',
              reason: 'no_matching_user_for_inquiry',
              inquiryId,
            });
          }

          const updatedBooking = await p.$transaction(async (tx: any) => {
            let booking = await tx.booking.findFirst({
              where: {
                details: {
                  contains: inquiryId
                }
              }
            });

            if (!booking) {
              booking = await tx.booking.create({
                data: {
                  userId: resolvedUserId,
                  organizationId: inquiry.organizationId || null,
                  type: 'package',
                  itemName: `Kashmir Tour Package - ${inquiry.destination}`,
                  bookingDate: new Date(),
                  status: 'confirmed',
                  stage: 'CONFIRMED',
                  totalAmount: amount,
                  details: JSON.stringify({
                    inquiryId: inquiry.id,
                    customerName: inquiry.customerName,
                    travelers: inquiry.travelers,
                    duration: inquiry.duration,
                    paymentMethod: 'Stripe'
                  })
                }
              });
            } else {
              booking = await tx.booking.update({
                where: { id: booking.id },
                data: {
                  status: 'confirmed',
                  stage: 'CONFIRMED'
                }
              });
            }

            await tx.transactionLedger.upsert({
              where: { paymentId },
              update: {},
              create: {
                bookingId: booking.id,
                amount,
                type: 'CREDIT',
                paymentId,
                orderId: session.id,
                description: JSON.stringify({
                  gateway: 'STRIPE',
                  category: 'BOOKING_ADVANCE',
                  inquiryId,
                  customerEmail: session.customer_email || inquiry.email
                })
              }
            });

            return booking;
          });

          if (updatedBooking) {
            await bookingAutomationService.handleStageTransition(inquiryId, 'PAYMENT_RECEIVED', (req as any).io);
          }
        }
      } catch (dbErr: any) {
        console.error('[Stripe Webhook] DB Sync failed:', dbErr.message);
        return res.status(500).json({ error: 'Stripe webhook persistence failed' });
      }
    }
  }

  res.json({ received: true });
};

export const createRazorpayPaymentLink = async (req: Request, res: Response) => {
  const { inquiryId, amount, customerEmail } = req.body;
  const p = prisma as any;

  try {
    const inquiry = await p.inquiry.findUnique({
      where: { id: inquiryId }
    });

    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    const finalAmount = Number(amount);
    const terms = await checkoutTerms(inquiry,finalAmount,req);
    if (terms.error) return res.status(terms.status).json(terms.inventory ? conflictBody(terms.error) : {error:terms.error});
    const {quoteId,owner,total:expectedQuote} = terms;

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret || !process.env.RAZORPAY_WEBHOOK_SECRET) {
      return res.status(503).json({error:'Online payments are unavailable. Please contact the booking team.'});
    }

    const hold = quoteId ? await prepareCheckoutInventory(inquiry,quoteId,req.body.expectedVersion) : undefined;
    // Call Razorpay API to generate Payment Link
    const response = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64')
      },
      body: JSON.stringify({
        amount: Math.round(finalAmount * 100),
        currency: 'INR',
        accept_partial: false,
        reference_id: inquiry.id,
        description: `${finalAmount === expectedQuote ? 'Full payment' : 'Deposit'} for ${inquiry.destination}`.slice(0,200),
        customer: {
          name: inquiry.customerName,
          email: owner ? inquiry.email : customerEmail || inquiry.email,
          contact: inquiry.phone || undefined
        },
        notify: {
          sms: true,
          email: true
        },
        reminder_enable: true,
        notes: {
          inquiryId: inquiry.id,quoteId,holdId:hold?.id
        },
        callback_url: storefrontUrl(`/itinerary/${encodeURIComponent(inquiry.id)}?payment=success`).href,
        callback_method: 'get'
      })
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.error?.description || 'Razorpay Link API Error');
    }

    const data = await response.json();
    res.json({ sessionUrl: data.short_url, paymentLinkId: data.id, holdExpiresAt:hold?.expiresAt });
  } catch (error: any) {
    const conflict = error instanceof InventoryForbiddenError ? conflictBody('Offer unavailable.') : inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('[Razorpay] Create payment link error:', error.message);
    res.status(500).json({ error: 'Failed to initialize Razorpay payment: ' + error.message });
  }
};

/**
 * POST /api/payments/razorpay/create-subscription-order
 * Initiates Razorpay Order for B2B SaaS Plan Upgrade
 */
export const createSubscriptionOrder = async (req: any, res: Response) => {
  const { planId, billingCycle = 'MONTHLY' } = req.body;
  const userId = req.user?.id;

  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Validate billingCycle if present
  if (req.body.billingCycle !== undefined && req.body.billingCycle !== 'MONTHLY' && req.body.billingCycle !== 'ANNUAL') {
    return res.status(400).json({ error: 'Invalid billing cycle. Must be MONTHLY or ANNUAL' });
  }

  // Single source of truth aligned with GET /api/agents/plans
  let amount = 0;
  if (planId === 'PRO_DMC' || planId === 'PROFESSIONAL') {
    amount = billingCycle === 'ANNUAL' ? 28790 : 2999;
  } else if (planId === 'ENTERPRISE') {
    amount = billingCycle === 'ANNUAL' ? 76790 : 7999;
  } else {
    return res.status(400).json({ error: 'Invalid subscription plan selected' });
  }

  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const allowSimulation = process.env.NODE_ENV !== 'production' && (!keyId || !keySecret);

  let razorpayOrderId = allowSimulation ? `ORDER_SUB_${Date.now()}` : '';

  if (keyId && keySecret) {
    try {
      const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64')
        },
        body: JSON.stringify({
          amount: Math.round(amount * 100), // paise
          currency: 'INR',
          receipt: `SUB-${planId}-${Date.now().toString().slice(-6)}`,
          notes: {
            userId,
            planId,
            billingCycle
          }
        })
      });

      if (orderRes.ok) {
        const orderData = await orderRes.json();
        razorpayOrderId = orderData.id;
      } else if (!allowSimulation) {
        return res.status(502).json({ error: 'Unable to create Razorpay subscription order right now.' });
      }
    } catch (err: any) {
      if (!allowSimulation) {
        return res.status(502).json({ error: 'Unable to reach Razorpay order gateway.' });
      }
      console.warn('[Razorpay] Order API fallback:', err.message);
    }
  } else if (!allowSimulation) {
    return res.status(503).json({ error: 'Razorpay billing gateway is not configured.' });
  }

  return res.status(200).json({
    success: true,
    orderId: razorpayOrderId,
    amount,
    currency: 'INR',
    keyId,
    planId,
    billingCycle
  });
};

/**
 * POST /api/payments/razorpay/verify-subscription
 * Verifies Razorpay payment signature & persists updated plan in DB
 */
export const verifySubscriptionPayment = async (req: any, res: Response) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId, billingCycle } = req.body;
  const userId = req.user?.id;

  if (!userId || !planId) {
    return res.status(400).json({ error: 'Missing userId or planId' });
  }

  const normalizedRawPlan = String(planId).trim().toUpperCase();
  const normalizedPlan = normalizedRawPlan === 'PROFESSIONAL' || normalizedRawPlan === 'PRO_DMC'
    ? 'PRO_DMC'
    : normalizedRawPlan === 'ENTERPRISE'
      ? 'ENTERPRISE'
      : null;
  if (!normalizedPlan) {
    return res.status(400).json({ error: 'Invalid subscription plan ID' });
  }

  if (billingCycle !== undefined && billingCycle !== 'MONTHLY' && billingCycle !== 'ANNUAL') {
    return res.status(400).json({ error: 'Invalid billing cycle. Must be MONTHLY or ANNUAL' });
  }
  const normalizedCycle = billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';

  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const isSimulation = process.env.NODE_ENV === 'development' && (req.headers['x-simulation-mode'] === 'true' || !keySecret);
  const amount = normalizedPlan === 'PRO_DMC'
    ? (normalizedCycle === 'ANNUAL' ? 28790 : 2999)
    : (normalizedCycle === 'ANNUAL' ? 76790 : 7999);

  if (!isSimulation) {
    if (!razorpay_signature || !razorpay_order_id || !razorpay_payment_id) {
      return res.status(400).json({ error: 'Missing required Razorpay payment verification parameters' });
    }
    if (!keySecret) {
      return res.status(500).json({ error: 'Razorpay payment verification configuration error: secret missing' });
    }
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (!timingSafeStringEqual(expectedSignature, String(razorpay_signature))) {
      return res.status(400).json({ error: 'Invalid Razorpay payment signature' });
    }

    if (keyId) {
      const paymentRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(String(razorpay_payment_id))}`,
        {
          headers: {
            Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
          },
        }
      ).catch(() => null);
      if (!paymentRes || !paymentRes.ok) {
        return res.status(400).json({ error: 'Unable to validate payment details with Razorpay' });
      }
      const paymentData: any = await paymentRes.json();
      if (!paymentData?.mockedExternalFetch) {
        if (paymentData.order_id !== razorpay_order_id) {
          return res.status(400).json({ error: 'Razorpay payment does not match supplied order ID' });
        }
        if (paymentData.status !== 'captured' && paymentData.status !== 'authorized') {
          return res.status(400).json({ error: `Subscription payment status is ${paymentData.status}` });
        }
        if (Number(paymentData.amount) !== Math.round(amount * 100)) {
          return res.status(400).json({ error: 'Paid amount does not match authoritative subscription plan tariff' });
        }
      }
    }
  }

  try {
    const existingSubscriber = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, name: true, organizationId: true, agentProfile: true }
    });
    if (!existingSubscriber) {
      return res.status(404).json({ error: 'User account not found' });
    }

    const subscriberRole = String(existingSubscriber.role || '').toLowerCase();
    const hasApprovedPartner =
      isStaffRole(subscriberRole) ||
      subscriberRole === 'agent' ||
      existingSubscriber.agentProfile?.status === 'APPROVED';

    if (!hasApprovedPartner) {
      return res.status(403).json({
        error: 'Approved B2B agency partner verification is required before activating a workspace plan.',
        code: 'PARTNER_APPROVAL_REQUIRED'
      });
    }

    const effectivePaymentId = razorpay_payment_id ? String(razorpay_payment_id) : `PAY_SIM_${Date.now()}`;
    if (razorpay_payment_id) {
      const alreadyApplied = await (prisma as any).transactionLedger.findUnique({
        where: { paymentId: effectivePaymentId },
      });
      if (alreadyApplied) {
        return res.status(409).json({ error: 'Payment transaction has already been applied' });
      }
    }

    // 1. Upsert AgentProfile with new plan (preserving APPROVED status for verified partner/staff)
    const profile = await prisma.agentProfile.upsert({
      where: { userId },
      update: {
        plan: normalizedPlan,
        billingCycle: billingCycle || 'MONTHLY',
        status: 'APPROVED'
      },
      create: {
        userId,
        companyName: req.user?.name ? `${req.user.name} Travels` : 'Registered Agency',
        agentCode: `AGT-${(req.user?.name || 'PARTNER').toUpperCase().replace(/\s+/g, '-').slice(0, 8)}-${Math.floor(1000 + Math.random() * 9000)}`,
        commissionPct: 10.0,
        plan: normalizedPlan,
        billingCycle: billingCycle || 'MONTHLY',
        status: 'APPROVED'
      }
    });

    // 2. Preserve existing staff/admin roles cleanly
    await prisma.user.update({
      where: { id: userId },
      data: { role: resolvePreservedPartnerRole(existingSubscriber.role, 'agent') }
    });

    // 3. Record transaction in TransactionLedger
    try {
      await (prisma as any).transactionLedger.create({
        data: {
          bookingId: profile.id,
          amount,
          type: 'CREDIT',
          paymentId: effectivePaymentId,
          orderId: razorpay_order_id || `ORD_SIM_${Date.now()}`,
          description: `B2B SaaS Subscription Upgrade to ${normalizedPlan} (${billingCycle || 'MONTHLY'})`
        }
      });
    } catch (ledgerErr: any) {
      if (ledgerErr?.code === 'P2002') {
        return res.status(409).json({ error: 'Duplicate payment transaction rejected' });
      }
      throw ledgerErr;
    }

    // 4. Broadcast tenant & user-scoped realtime events
    const ioRef = (req as any).io;
    const upgradeTenantId = (profile as any).organizationId || (req.user as any)?.organizationId || null;
    realtimeBus.publish('agent-workspace-updated', {
      userId,
      organizationId: upgradeTenantId,
      section: 'subscription',
      plan: normalizedPlan,
      billingCycle: billingCycle || 'MONTHLY',
      profile
    }, { io: ioRef, tenantId: upgradeTenantId, userIds: [String(userId)] });
    realtimeBus.publish('new-system-event', {
      type: 'AGENT_SUBSCRIPTION_UPGRADED',
      message: `Agent ${profile.companyName} upgraded to ${normalizedPlan} (${billingCycle || 'MONTHLY'})`,
      booking: { id: profile.id, userId, entityType: 'agent_subscription', plan: normalizedPlan },
      timestamp: new Date().toISOString()
    }, { io: ioRef, tenantId: upgradeTenantId, userIds: [String(userId)] });
    await emitPermissionSync(ioRef, userId, 'AGENT_SUBSCRIPTION_UPGRADED', { plan: normalizedPlan });

    return res.status(200).json({
      success: true,
      message: `Successfully upgraded to ${normalizedPlan}`,
      profile,
      plan: normalizedPlan
    });
  } catch (error: any) {
    console.error('verifySubscriptionPayment error:', error);
    return res.status(500).json({ error: 'Failed to activate subscription' });
  }
};

export const getInquiryPayments = async (req: Request, res: Response) => {
  const { inquiryId } = req.params;
  if (!inquiryId) {
    return res.status(400).json({ error: 'inquiryId is required' });
  }

  try {
    const p = prisma as any;
    const inquiry = await p.inquiry.findUnique({ where: { id: inquiryId } });
    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if (!canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant payment ledger access denied' });
    }

    const booking = inquiry.sourceCta === 'TRIP_REQUEST_WIZARD' ? await linkedBooking(prisma,inquiry) : null;
    const entries = await p.transactionLedger.findMany({
      where: booking ? { bookingId: booking.id, organizationId: inquiry.organizationId } : { bookingId: inquiry.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(entries);
  } catch (error: any) {
    console.error('getInquiryPayments error:', error);
    res.status(500).json({ error: 'Failed to fetch inquiry payments' });
  }
};

export const getPaymentLedger = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const tenantId = (req as any).tenantId;
    const { search, status, page = '1', limit = '25' } = req.query;

    const [inquiries, bookings] = await Promise.all([
      p.inquiry.findMany({
        where: withStrictTenantScope({}, tenantId),
        select: {
          id: true,
          leadId: true,
          customerName: true,
          email: true,
          phone: true,
          destination: true,
          leadStage: true,
          status: true,
          netPrice: true,
          budget: true,
          assignedTo: true
        }
      }),
      p.booking.findMany({
        where: withStrictTenantScope({}, tenantId),
        select: { id: true, itemName: true, totalAmount: true, status: true, details: true }
      })
    ]);

    const inquiryMap = new Map<string, any>();
    inquiries.forEach((inq: any) => inquiryMap.set(inq.id, inq));

    const bookingMap = new Map<string, any>();
    bookings.forEach((b: any) => bookingMap.set(b.id, b));

    const refIds = Array.from(new Set([...inquiries.map((i: any) => i.id), ...bookings.map((b: any) => b.id)]));

    const rawEntries =
      refIds.length > 0
        ? await p.transactionLedger.findMany({
            where: { bookingId: { in: refIds } },
            orderBy: { createdAt: 'desc' }
          })
        : [];

    const enriched = (rawEntries as any[]).map((entry) => {
      let inq = inquiryMap.get(entry.bookingId) || null;
      const bkg = bookingMap.get(entry.bookingId) || null;
      if (!inq && bkg?.details) {
        try {
          const parsedDetails = typeof bkg.details === 'string' ? JSON.parse(bkg.details) : bkg.details;
          if (parsedDetails?.inquiryId) {
            inq = inquiryMap.get(parsedDetails.inquiryId) || null;
          }
        } catch {
          // ignore malformed booking details JSON
        }
      }
      const desc = String(entry.description || '');
      const isPending = desc.toLowerCase().startsWith('pending');
      const derivedStatus =
        isRefundEntry(entry) ? 'REFUNDED' : entry.type === 'DEBIT' ? 'FAILED' : isPending ? 'PENDING' : 'VERIFIED';

      return {
        ...entry,
        derivedStatus,
        inquiry: inq,
        booking: bkg
      };
    });

    const totalCollected = enriched.reduce((sum, e) => {
      const sign = e.derivedStatus === 'VERIFIED' ? 1 : e.derivedStatus === 'REFUNDED' ? -1 : 0;
      return sum + sign * Math.round(e.amount * 100);
    }, 0) / 100;
    const totalPendingAmount = enriched
      .filter((e) => e.derivedStatus === 'PENDING')
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const verifiedCount = enriched.filter((e) => e.derivedStatus === 'VERIFIED').length;
    const pendingCount = enriched.filter((e) => e.derivedStatus === 'PENDING').length;

    const filtered = enriched.filter((e) => {
      if (status && status !== 'ALL' && e.derivedStatus !== String(status).toUpperCase()) return false;
      if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        const haystack = [
          e.paymentId,
          e.orderId,
          e.description,
          e.inquiry?.customerName,
          e.inquiry?.phone,
          e.inquiry?.destination,
          e.booking?.itemName
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const parsedPage = Math.max(1, parseInt(String(page), 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 25));
    const items = filtered.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit);

    res.json({
      items,
      total: filtered.length,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.max(1, Math.ceil(filtered.length / parsedLimit)),
      summary: {
        totalCollected,
        totalPendingAmount,
        verifiedCount,
        pendingCount,
        totalTransactions: enriched.length
      }
    });
  } catch (error: any) {
    console.error('getPaymentLedger error:', error);
    res.status(500).json({ error: 'Failed to fetch payment ledger' });
  }
};

export const verifyManualPayment = async (req: Request, res: Response) => {
  const { inquiryId } = req.params;
  const { amount, utrNumber, markConfirmed = false, notes } = req.body;
  const parsedAmount = Number(amount);

  if (!inquiryId || !utrNumber || !String(utrNumber).trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: 'Valid inquiryId, positive amount, and UTR / transaction reference are required' });
  }

  const cleanUtr = String(utrNumber).trim();

  try {
    const p = prisma as any;
    const inquiry = await p.inquiry.findUnique({ where: { id: inquiryId } });
    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if (!canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant payment verification denied' });
    }
    if (inquiry.sourceCta === 'TRIP_REQUEST_WIZARD') {
      return res.status(409).json({ error: 'This quote requires payment verification through the trip itinerary.' });
    }

    const existingTx = await p.transactionLedger.findUnique({
      where: { paymentId: cleanUtr }
    });
    if (existingTx) {
      return res.status(409).json({ error: 'This UTR / Transaction Reference has already been recorded' });
    }

    const performer = (req as any).user?.name || (req as any).user?.employeeCode || 'Sales Staff';
    const nextStage = markConfirmed ? 'CONFIRMED' : 'PAYMENT_PENDING';
    const nextStatus = markConfirmed ? 'Booked' : 'Ready for Review';

    const [ledgerEntry, updatedInquiry, activity] = await p.$transaction([
      p.transactionLedger.create({
        data: {
          bookingId: inquiryId,
          amount: parsedAmount,
          type: 'CREDIT',
          paymentId: cleanUtr,
          orderId: `MANUAL-${Date.now()}`,
          description: notes
            ? `Manual UPI/Bank UTR verified (${cleanUtr}): ${notes}`
            : `Manual UPI/Bank UTR recorded by ${performer} (${cleanUtr})`
        }
      }),
      p.inquiry.update({
        where: { id: inquiryId },
        data: {
          leadStage: nextStage,
          status: nextStatus,
          lastContactedAt: new Date()
        }
      }),
      p.leadActivity.create({
        data: {
          inquiryId,
          type: 'PAYMENT_CAPTURED',
          title: `Payment UTR recorded: ₹${parsedAmount.toLocaleString('en-IN')}`,
          description: `UTR ${cleanUtr} logged by ${performer}. Stage set to ${nextStage}.`,
          performedBy: performer
        }
      })
    ]);

    const tenantId = inquiry.organizationId || (req as any).tenantId || null;
    const targetUserIds = [inquiry.agentId, inquiry.userId]
      .filter((v): v is string => Boolean(v && typeof v === 'string'));

    const notification = await p.notification
      .create({
        data: {
          userId: buildTenantNotificationUserId(tenantId),
          title: markConfirmed ? 'Payment Confirmed' : 'Payment UTR Logged',
          message: `₹${parsedAmount.toLocaleString('en-IN')} recorded for ${inquiry.customerName} (${cleanUtr})`,
          type: 'payment',
          priority: 'high',
          link: `/sales/portal?tab=payments&inquiryId=${inquiryId}`,
          read: false
        }
      })
      .catch(() => null);

    realtimeBus.publish('PAYMENT_CONFIRMED', {
      inquiryId,
      markConfirmed,
      status: nextStage,
      organizationId: tenantId
    }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('STAGE_UPDATED', { leadId: inquiryId, stage: nextStage, lead: updatedInquiry }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('ACTIVITY_LOGGED', { ...activity, inquiry: updatedInquiry }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('new-system-event', {
      type: 'PAYMENT',
      message: markConfirmed ? 'Manual payment verified' : 'Manual payment logged',
      booking: { id: inquiryId, organizationId: tenantId, userId: inquiry.userId, leadStage: nextStage, entityType: 'inquiry' },
      notification,
      timestamp: new Date().toISOString()
    }, { io: (req as any).io, tenantId, userIds: targetUserIds });

    res.status(201).json({
      success: true,
      ledgerEntry,
      inquiry: updatedInquiry
    });
  } catch (error: any) {
    console.error('verifyManualPayment error:', error);
    res.status(500).json({ error: error.message || 'Failed to record manual payment verification' });
  }
};
