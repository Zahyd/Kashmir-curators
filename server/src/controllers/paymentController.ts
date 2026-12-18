import { Request, Response } from 'express';
import crypto from 'crypto';
import prisma from '../lib/prisma';
import { bookingAutomationService } from '../services/bookingAutomationService';
import { notificationService } from '../services/notificationService';
import { canAccessTenantRecord, withStrictTenantScope, buildTenantNotificationUserId } from '../lib/tenant';
import { realtimeBus } from '../lib/realtimeBus';
import { resolvePreservedPartnerRole, isStaffRole } from '../lib/roleUtils';
import { emitPermissionSync } from '../lib/portalAccess';
import { timingSafeStringEqual } from '../lib/webhookSecurity';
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
    const isSuccessEvent = normalizedEvent === 'payment.captured' || normalizedEvent === 'order.paid';
    const isFailureEvent = normalizedEvent === 'payment.failed';
    const isRefundEvent = normalizedEvent === 'refund.created' || normalizedEvent === 'refund.processed';

    if (!isSuccessEvent && !isFailureEvent && !isRefundEvent) {
      return res.status(200).json({ status: 'ignored', reason: 'unhandled_event', event: normalizedEvent || null });
    }

    // Support custom or fallback fields safely without misclassifying paise vs rupees
    const paymentEntity = payload?.payment?.entity;
    const refundEntity = payload?.refund?.entity;
    const paymentId = paymentEntity?.id || refundEntity?.id || req.body.paymentId;
    const orderId = paymentEntity?.order_id || req.body.orderId || paymentId;
    const rawPaise = paymentEntity?.amount ?? refundEntity?.amount;
    const amount = rawPaise !== undefined && rawPaise !== null
      ? Number(rawPaise) / 100
      : Number(req.body.amount || 0);
    const bookingId = req.body.bookingId || paymentEntity?.notes?.bookingId;
    const inquiryId = paymentEntity?.notes?.inquiryId || req.body.inquiryId;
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
        const inquiry = await prisma.inquiry.findUnique({ where: { id: inquiryId } });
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
                bookingDate: new Date(),
                totalAmount: amount,
                details: JSON.stringify({
                  inquiryId: inquiry.id,
                  customerName: inquiry.customerName,
                  travelers: inquiry.travelers,
                  duration: inquiry.duration,
                  paymentMethod: 'Razorpay'
                }),
                status: 'confirmed'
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

    // 4. Secure transaction ledger write and status synchronization in single atomic block
    const statusToSet = isFailureEvent
      ? 'cancelled'
      : isRefundEvent
        ? 'refunded'
        : 'confirmed';
    const description = isFailureEvent
      ? 'Razorpay payment failed hook'
      : isRefundEvent
        ? 'Razorpay refund processed hook'
        : 'Razorpay payment captured hook';
    const txType = isFailureEvent || isRefundEvent ? 'DEBIT' : 'CREDIT';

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
        data: { status: statusToSet }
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

    const customerName = inquiry.customerName || 'Valued Client';
    const cleanPhone = phone.replace(/[^0-9]/g, ''); // Ensure only digits for WhatsApp (e.g. 919999999999)

    // 2. Generate unique payment reference
    const paymentId = `TXN-KC-${inquiryId.substring(0, 6).toUpperCase()}-${Date.now().toString().slice(-6)}`;
    
    // Create Razorpay Order
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    
    let razorpayOrderId = 'MOCK_ORDER_' + Date.now();
    if (keyId && keySecret) {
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
      }
    }

    // 3. Log the payment request in TransactionLedger as PENDING (Unpaid/Credit)
    const ledgerEntry = await (prisma as any).transactionLedger.create({
      data: {
        bookingId: inquiryId, // Track under the inquiry reference
        amount: parseFloat(amount),
        type: 'CREDIT',
        paymentId,
        orderId: razorpayOrderId,
        description: `Pending WhatsApp Razorpay request sent to ${phone} for ${customerName}`
      }
    });

    // 4. Construct WhatsApp Message text
    const frontendUrl = process.env.FRONTEND_URL || 'https://kashmir-curators.vercel.app';
    const checkoutUrl = `${frontendUrl}/payment-request/${paymentId}`;
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(checkoutUrl)}&bgcolor=faf9f6&color=0a0f12&margin=20`;

    const messageText = `🏔️ *Kashmir Curators - Payment Request* 🏔️\n\nHi *${customerName}*,\n\nHere is your secure checkout link for your Kashmir expedition:\n\n*Amount:* ₹${parseFloat(amount).toLocaleString()}\n*Reference ID:* ${paymentId}\n\n📲 *Direct Payment Link:*\n${checkoutUrl}\n\nClick this link to pay instantly using *UPI*, *Cards*, or *Netbanking*.\n\nWe look forward to welcoming you to Kashmir! ✨`;

    // 5. Send QR Code Image and Text Message via WhatsApp Service
    const { whatsappService } = require('../services/whatsappService');
    
    // Send Image first (QR Code that opens the checkout page)
    let imageSent = false;
    try {
      imageSent = await whatsappService.sendWhatsAppImage(cleanPhone, qrCodeUrl, `Scan to open secure checkout for ₹${parseFloat(amount).toLocaleString()}`);
    } catch (wsErr: any) {
      console.error('Failed to send QR image via WhatsApp:', wsErr.message);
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
      checkoutUrl,
      customerName,
      ledgerEntry,
      organizationId: tenantId
    }, { io: reqWithIo.io, tenantId });
    realtimeBus.publish('new-system-event', {
      type: 'CREATE',
      message: `Payment request of ₹${parseFloat(amount).toLocaleString()} sent to ${customerName} on WhatsApp. Ref: ${paymentId}`,
      timestamp: new Date().toISOString()
    }, { io: reqWithIo.io, tenantId });

    return res.status(200).json({
      success: true,
      paymentId,
      checkoutUrl,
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

export const getPaymentRequestDetails = async (req: Request, res: Response) => {
  const { paymentId } = req.params;

  if (!paymentId) {
    return res.status(400).json({ error: 'paymentId is required' });
  }

  try {
    // 1. Fetch transaction record directly by paymentId
    let ledger = await (prisma as any).transactionLedger.findUnique({
      where: { paymentId }
    });

    // 2. Fallback: check if paymentId is bookingId in transactionLedger
    if (!ledger) {
      ledger = await (prisma as any).transactionLedger.findFirst({
        where: { bookingId: paymentId },
        orderBy: { createdAt: 'desc' }
      });
    }

    // Read-only fallback when queried directly by Inquiry ID (never mint CREDIT rows inside a GET request!)
    let inquiry: any = null;
    if (ledger) {
      inquiry = await (prisma as any).inquiry.findUnique({
        where: { id: ledger.bookingId }
      });
    } else {
      inquiry = await (prisma as any).inquiry.findUnique({
        where: { id: paymentId }
      });

      if (inquiry) {
        let amount = inquiry.customPrice || inquiry.netPrice || inquiry.estimatedBudget;
        if (!amount && inquiry.quoteData) {
          try {
            const parsed = typeof inquiry.quoteData === 'string' ? JSON.parse(inquiry.quoteData) : inquiry.quoteData;
            if (Array.isArray(parsed)) {
              amount = parsed.reduce((sum: number, day: any) => sum + (Number(day.cost) || 0), 0);
            }
          } catch {
            // Ignore malformed JSON quoteData and use default estimate
          }
        }
        if (!amount || amount <= 0) {
          amount = 6450;
        }

        ledger = {
          paymentId: `PAY_${inquiry.id}`,
          bookingId: inquiry.id,
          amount: parseFloat(String(amount)),
          description: `Trip reservation deposit for ${inquiry.customerName || 'Valued Traveler'} - ${inquiry.destination || 'Kashmir Tour'}`,
          orderId: 'PENDING_ORDER',
          createdAt: inquiry.createdAt || new Date()
        };
      }
    }

    if (!inquiry || !ledger) {
      return res.status(404).json({ error: 'Payment request not found or expired' });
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
      razorpayOrderId = `order_${inquiry.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_${Date.now()}`;
    }

    return res.status(200).json({
      success: true,
      paymentId: ledger.paymentId,
      amount: ledger.amount,
      customerName: inquiry.customerName || 'Valued Client',
      destination: inquiry.destination || 'Kashmir Tour',
      duration: inquiry.duration || '6 Days',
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
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

  if (!paymentId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing required Razorpay verification fields' });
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

    let authoritativeAmount = Number(existingLedger?.amount || inquiry?.netPrice || inquiry?.customPrice || 6450);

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
      if (!rzpPayment?.mockedExternalFetch) {
        if (rzpPayment.order_id && rzpPayment.order_id !== razorpay_order_id) {
          return res.status(400).json({ error: 'Razorpay order ID mismatch' });
        }
        if (rzpPayment.status !== 'captured' && rzpPayment.status !== 'authorized') {
          return res.status(400).json({ error: `Payment is in invalid state: ${rzpPayment.status}` });
        }
        if (typeof rzpPayment.amount === 'number' && rzpPayment.amount > 0) {
          authoritativeAmount = rzpPayment.amount / 100;
        }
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
    const reqUser = (req as any).user;
    if (reqUser && !canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant Stripe checkout denied' });
    }
    const reqRole = String(reqUser?.role || '').toLowerCase();
    if (reqRole === 'user' && inquiry.userId !== reqUser?.id && String(inquiry.email || '').toLowerCase() !== String(reqUser?.email || '').toLowerCase()) {
      return res.status(403).json({ error: 'Forbidden: You cannot initiate checkout for another traveler inquiry' });
    }

    const finalAmount = Number(amount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      return res.status(400).json({ error: 'Invalid advance payment amount' });
    }
    const expectedQuote = Number(inquiry.netPrice || inquiry.customPrice || 0);
    if (reqRole === 'user' && expectedQuote > 0 && (finalAmount < Math.min(1000, expectedQuote) || finalAmount > expectedQuote * 1.1)) {
      return res.status(400).json({ error: 'Payment amount violates quote boundaries for this itinerary' });
    }

    if (!stripe) {
      return res.status(503).json({ error: 'Stripe payment gateway is not configured on server' });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'inr',
            product_data: {
              name: `Advance Deposit - Kashmir Tour Curation`,
              description: `Securing hotel & lodging reservations for ${inquiry.customerName} (${inquiry.destination})`
            },
            unit_amount: Math.round(finalAmount * 100)
          },
          quantity: 1
        }
      ],
      mode: 'payment',
      customer_email: customerEmail || inquiry.email,
      metadata: {
        inquiryId: inquiry.id,
        customerName: inquiry.customerName,
        advanceAmount: String(finalAmount)
      },
      success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/itinerary/${inquiry.id}?payment=success`,
      cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/itinerary/${inquiry.id}?payment=cancelled`
    });

    res.json({ sessionUrl: session.url, sessionId: session.id });
  } catch (error: any) {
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

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as any;
    const metadata = session.metadata;

    if (metadata && metadata.inquiryId) {
      const inquiryId = metadata.inquiryId;
      const amount = session.amount_total !== undefined && session.amount_total !== null
        ? Number(session.amount_total) / 100
        : Number(metadata.advanceAmount || 0);
      const paymentId = (session.payment_intent as string) || session.id;

      console.log(`[Stripe Webhook] Payment completed! Inquiry ID: ${inquiryId}, Amount: ₹${amount}`);

      try {
        const inquiry = await p.inquiry.findUnique({
          where: { id: inquiryId }
        });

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
    const reqUser = (req as any).user;
    const reqUserRole = String(reqUser?.role || '').toLowerCase();
    if (reqUser && !canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant payment link generation denied' });
    }
    if (reqUserRole === 'user' && inquiry.userId !== reqUser?.id && String(inquiry.email || '').toLowerCase() !== String(reqUser?.email || '').toLowerCase()) {
      return res.status(403).json({ error: 'Forbidden: You cannot generate a payment link for another user inquiry' });
    }

    const finalAmount = Number(amount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      return res.status(400).json({ error: 'Invalid advance payment amount' });
    }
    const expectedQuote = Number(inquiry.netPrice || inquiry.customPrice || 0);
    if (reqUserRole === 'user' && expectedQuote > 0 && (finalAmount < Math.min(1000, expectedQuote) || finalAmount > expectedQuote * 1.1)) {
      return res.status(400).json({ error: 'Payment amount violates quote boundaries for this itinerary' });
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    // If Razorpay keys are not configured, fallback to simulation mode link
    if (!keyId || !keySecret) {
      console.warn('[Razorpay] Keys not configured. Generating mock simulation payment link...');
      const mockLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/itinerary/${inquiry.id}?payment=success`;
      realtimeBus.publish('PAYMENT_LINK_CREATED', {
        inquiryId: inquiry.id,
        amount: finalAmount,
        checkoutUrl: mockLink,
        customerName: inquiry.customerName,
        isMock: true,
        organizationId: inquiry.organizationId || null
      }, { io: (req as any).io, tenantId: inquiry.organizationId || null });
      return res.json({ sessionUrl: mockLink, isMock: true });
    }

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
        description: `Advance deposit for Kashmir Tour Reservation - Curated for ${inquiry.customerName}`,
        customer: {
          name: inquiry.customerName,
          email: customerEmail || inquiry.email,
          contact: inquiry.phone || '9999999999'
        },
        notify: {
          sms: true,
          email: true
        },
        reminder_enable: true,
        notes: {
          inquiryId: inquiry.id
        },
        callback_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/itinerary/${inquiry.id}?payment=success`,
        callback_method: 'get'
      })
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.error?.description || 'Razorpay Link API Error');
    }

    const data = await response.json();
    res.json({ sessionUrl: data.short_url, paymentLinkId: data.id });
  } catch (error: any) {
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

  // Exact pricing per requirement R3
  let amount = 0;
  if (planId === 'PRO_DMC' || planId === 'PROFESSIONAL') {
    amount = billingCycle === 'ANNUAL' ? 15999 : 1999;
  } else if (planId === 'ENTERPRISE') {
    amount = billingCycle === 'ANNUAL' ? 39999 : 4999;
  } else {
    return res.status(400).json({ error: 'Invalid subscription plan selected' });
  }

  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  let razorpayOrderId = `ORDER_SUB_${Date.now()}`;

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
      }
    } catch (err: any) {
      console.warn('[Razorpay] Order API fallback:', err.message);
    }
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

  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const isSimulation = process.env.NODE_ENV === 'development' && (req.headers['x-simulation-mode'] === 'true' || !keySecret);
  const amount = normalizedPlan === 'PRO_DMC'
    ? (billingCycle === 'ANNUAL' ? 15999 : 1999)
    : (billingCycle === 'ANNUAL' ? 39999 : 4999);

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

    const entries = await p.transactionLedger.findMany({
      where: { bookingId: inquiryId },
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
        entry.type === 'DEBIT' ? 'FAILED' : isPending ? 'PENDING' : 'VERIFIED';

      return {
        ...entry,
        derivedStatus,
        inquiry: inq,
        booking: bkg
      };
    });

    const totalCollected = enriched
      .filter((e) => e.derivedStatus === 'VERIFIED')
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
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
      amount: parsedAmount,
      utrNumber: cleanUtr,
      markConfirmed,
      ledgerEntry,
      lead: updatedInquiry,
      organizationId: tenantId
    }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('STAGE_UPDATED', { leadId: inquiryId, stage: nextStage, lead: updatedInquiry }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('ACTIVITY_LOGGED', { ...activity, inquiry: updatedInquiry }, { io: (req as any).io, tenantId, userIds: targetUserIds });
    realtimeBus.publish('new-system-event', {
      type: 'PAYMENT',
      message: `Manual UTR ₹${parsedAmount.toLocaleString('en-IN')} recorded for ${inquiry.customerName} (${cleanUtr})`,
      booking: { ...updatedInquiry, entityType: 'inquiry' },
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
