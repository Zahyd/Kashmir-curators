import { Request, Response } from 'express';
import { whatsappService, WhatsAppWorkflowEngine } from '../services/whatsappService';
import env from '../config/env';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/authMiddleware';
import { realtimeBus } from '../lib/realtimeBus';
import { verifyMetaHmacSignature } from '../lib/webhookSecurity';
import { DEFAULT_TENANT_ID, canAccessTenantRecord, withStrictTenantScope } from '../lib/tenant';
import { storefrontUrl } from '../lib/storefrontUrl';
import { signPaymentRequestToken } from '../lib/paymentLinkToken';
import { hasPaymentReview, linkedBooking, marketplaceCheckoutQuote } from '../services/marketplace/checkout';

/**
 * GET /api/whatsapp
 * Meta Hub Challenge verification webhook endpoint
 */
export const verifyWebhook = async (req: Request, res: Response): Promise<any> => {
  console.log('[WhatsApp Controller: Webhook Verification] Received Meta handshake challenge.');
  
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  
  const configVerifyToken = env.WHATSAPP_VERIFY_TOKEN;

  if (mode && token) {
    if (mode === 'subscribe' && token === configVerifyToken) {
      console.log('[WhatsApp Controller: Webhook Verification] SUCCESS: Handshake verified successfully.');
      return res.status(200).type('text/plain').send(String(challenge || ''));
    } else {
      console.warn('[WhatsApp Controller: Webhook Verification] WARNING: Handshake tokens mismatched.');
      return res.sendStatus(403);
    }
  }
  
  return res.sendStatus(400);
};

/**
 * POST /api/whatsapp
 * Handle inbound WhatsApp messages from customers
 */
export const receiveMessage = async (req: Request, res: Response): Promise<any> => {
  const sigCheck = verifyMetaHmacSignature(
    req,
    process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET,
    { allowUnverifiedEnvFlag: 'ALLOW_UNVERIFIED_META_WEBHOOK' }
  );
  if (!sigCheck.valid) {
    console.warn(`[WhatsApp Controller] Rejected inbound webhook: ${sigCheck.error}`);
    return res.status(sigCheck.statusCode || 401).json({ error: sigCheck.error || 'Webhook verification failed' });
  }

  // Acknowledge receipt to Meta instantly after cryptographic verification
  res.status(200).json({ success: true });

  // Run the pipeline asynchronously in the background
  try {
    const socketIo = realtimeBus.getIo((req as any).io);
    await whatsappService.runPipeline(socketIo, req.body);
  } catch (error: any) {
    console.error('[WhatsApp Controller: Inbound Lead] FAILED to process pipeline asynchronously:', error.message);
  }
};

/**
 * GET /api/whatsapp/conversations
 * Retrieve centralized team inbox conversations grouped by phone (tenant-isolated)
 */
export const getConversations = async (req: AuthRequest, res: Response): Promise<any> => {
  try {
    const tenantId = req.tenantId ?? null;
    const isExternalTenant = Boolean(tenantId && tenantId !== DEFAULT_TENANT_ID);
    const messages = await prisma.whatsAppMessage.findMany({
      ...(isExternalTenant
        ? {
            where: {
              inquiry: withStrictTenantScope({}, tenantId),
            },
          }
        : {}),
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        inquiry: {
          select: {
            id: true,
            customerName: true,
            destination: true,
            leadStage: true,
            priority: true,
            organizationId: true
          }
        }
      }
    });

    const filteredMessages = messages.filter((msg: any) =>
      !msg.inquiry || canAccessTenantRecord(req as any, msg.inquiry.organizationId)
    );

    // Group by customerPhone
    const conversationMap = new Map<string, any>();

    for (const msg of filteredMessages) {
      if (!conversationMap.has(msg.customerPhone)) {
        conversationMap.set(msg.customerPhone, {
          customerPhone: msg.customerPhone,
          customerName: msg.inquiry?.customerName || msg.senderName || msg.customerPhone,
          inquiryId: msg.inquiryId,
          inquiry: msg.inquiry,
          lastMessage: msg.content,
          lastMessageTime: msg.createdAt,
          lastDirection: msg.direction,
          status: msg.status
        });
      }
    }

    res.json(Array.from(conversationMap.values()));
  } catch (error) {
    console.error('getConversations error:', error);
    res.status(500).json({ error: 'Failed to retrieve WhatsApp conversations' });
  }
};

/**
 * GET /api/whatsapp/messages/:phone
 * Retrieve full message thread for a customer phone
 */
export const getMessagesByPhone = async (req: AuthRequest, res: Response): Promise<any> => {
  const { phone } = req.params;
  const tenantId = req.tenantId ?? null;
  const isExternalTenant = Boolean(tenantId && tenantId !== DEFAULT_TENANT_ID);

  try {
    const messages = await prisma.whatsAppMessage.findMany({
      where: {
        customerPhone: phone as string,
        ...(isExternalTenant ? { inquiry: withStrictTenantScope({}, tenantId) } : {}),
      },
      include: {
        inquiry: { select: { organizationId: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100
    });

    const filtered = messages.filter((m: any) =>
      !m.inquiry || canAccessTenantRecord(req as any, m.inquiry.organizationId)
    );
    res.json(filtered);
  } catch (error) {
    console.error('getMessagesByPhone error:', error);
    res.status(500).json({ error: 'Failed to retrieve messages' });
  }
};

/**
 * POST /api/whatsapp/send
 * Agent dispatches human-approved message directly to customer
 */
export const sendMessage = async (req: AuthRequest, res: Response): Promise<any> => {
  const { phone, content, inquiryId } = req.body;

  if (!phone || !content) {
    return res.status(400).json({ error: 'phone and content are required' });
  }

  try {
    if (inquiryId) {
      const targetInq = await prisma.inquiry.findUnique({ where: { id: inquiryId }, select: { id: true, organizationId: true } }).catch(() => null);
      if (targetInq && !canAccessTenantRecord(req as any, (targetInq as any).organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant WhatsApp dispatch denied' });
      }
    }
    const agentName = req.user?.name || req.user?.email || 'Travel Specialist';
    const agentId = req.user?.id || null;

    // 1. Deliver message via WhatsApp Engine
    const delivered = await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(phone, content);

    // 2. Persist to WhatsAppMessage table
    const [savedMessage] = await prisma.$transaction([
      prisma.whatsAppMessage.create({
        data: {
          customerPhone: phone,
          direction: 'OUTBOUND',
          content,
          inquiryId: inquiryId || null,
          senderId: agentId,
          senderName: agentName,
          status: delivered ? 'SENT' : 'FAILED'
        }
      }),
      ...(inquiryId ? [
        prisma.leadActivity.create({
          data: {
            inquiryId,
            type: 'WHATSAPP_SENT',
            title: `WhatsApp message sent by ${agentName}`,
            description: content.slice(0, 150) + (content.length > 150 ? '...' : ''),
            performedBy: agentName
          }
        }),
        prisma.inquiry.update({
          where: { id: inquiryId },
          data: { lastContactedAt: new Date() }
        })
      ] : [])
    ]);

    // Broadcast message via tenant-scoped RealtimeBus
    let tenantId: string | null = (req as any).tenantId || null;
    if (!tenantId && inquiryId) {
      const inqOrg = await prisma.inquiry
        .findUnique({ where: { id: inquiryId }, select: { organizationId: true } })
        .catch(() => null);
      tenantId = (inqOrg as any)?.organizationId || null;
    }
    realtimeBus.publish('whatsapp-message-sent', savedMessage, {
      io: realtimeBus.getIo((req as any).io),
      tenantId,
    });

    res.status(201).json({ success: true, message: savedMessage });
  } catch (error: any) {
    console.error('sendMessage error:', error);
    res.status(500).json({ error: 'Failed to send WhatsApp message' });
  }
};

/**
 * POST /api/whatsapp/send-template
 * Send pre-approved Meta WhatsApp template (Itinerary Proposal, Payment Request, Voucher)
 */
export const sendTemplateMessage = async (req: AuthRequest, res: Response): Promise<any> => {
  const { phone, templateType, inquiryId, customData } = req.body;

  if (!phone || !templateType) {
    return res.status(400).json({ error: 'phone and templateType are required' });
  }

  try {
    let inquiry: any = null;
    if (inquiryId) {
      inquiry = await prisma.inquiry.findUnique({ where: { id: inquiryId } });
      if (inquiry && !canAccessTenantRecord(req as any, (inquiry as any).organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant WhatsApp template dispatch denied' });
      }
    }

    const customerName = inquiry?.customerName || customData?.name || 'Valued Traveler';
    const destination = inquiry?.destination || customData?.destination || 'Kashmir';
    let bodyText = '';
    const marketplace = inquiry?.sourceCta === 'TRIP_REQUEST_WIZARD';
    if (['PROPOSAL_DISPATCH', 'PAYMENT_REQUEST', 'BOOKING_CONFIRMATION'].includes(templateType) && !inquiry) {
      return res.status(404).json({ error: 'Select an existing inquiry before sharing a booking link.' });
    }
    if (marketplace) {
      const recipient = String(phone).replace(/\D/g, '');
      if (!recipient || recipient !== String(inquiry.phone).replace(/\D/g, '')) {
        return res.status(403).json({ error: 'Use the traveller’s contact number for this trip.' });
      }
      if (templateType === 'PAYMENT_REQUEST') {
        const quote = await marketplaceCheckoutQuote(inquiry);
        if (quote.error) return res.status(quote.status).json({ error: quote.error });
      } else if (templateType === 'BOOKING_CONFIRMATION') {
        const booking = await linkedBooking(prisma, inquiry);
        if (inquiry.leadStage !== 'CONFIRMED' || booking?.status !== 'confirmed' || !booking.paymentVerified ||
            booking.details.needsReview || await hasPaymentReview(prisma, inquiry.id)) {
          return res.status(409).json({ error: 'Check payment and supplier confirmation before sending this message.' });
        }
      }
    }
    const itineraryUrl = () => storefrontUrl(`/itinerary/${encodeURIComponent(inquiry.id)}`).href;

    switch (templateType) {
      case 'PROPOSAL_DISPATCH':
        bodyText = `Hello *${customerName}*! Your itinerary for *${destination}* is ready to review:\n${itineraryUrl()}`;
        break;

      case 'PAYMENT_REQUEST': {
        const payRef = String(customData?.paymentId || inquiryId);
        const link = marketplace ? itineraryUrl()
          : storefrontUrl(`/payment-request/${encodeURIComponent(payRef)}?t=${encodeURIComponent(signPaymentRequestToken(payRef))}`).href;
        bodyText = `Hello *${customerName}*! Review your trip to *${destination}* and pay your deposit here:\n${link}\n\nWe’ll confirm the booking after payment verification and supplier confirmation.`;
        break;
      }

      case 'BOOKING_CONFIRMATION':
        bodyText = `Dear *${customerName}*, your trip to *${destination}* is confirmed. View your itinerary here:\n${itineraryUrl()}`;
        break;

      default:
        bodyText = `Hello *${customerName}*, greetings from Kashmir Curators regarding your trip to *${destination}*.`;
    }

    const agentName = req.user?.name || req.user?.email || 'Operations Desk';

    if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
      return res.status(503).json({ error: 'WhatsApp delivery is not configured.' });
    }
    if (!await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(phone, bodyText)) {
      return res.status(502).json({ error: 'WhatsApp did not acknowledge the message. Check delivery before retrying.' });
    }

    const messageRecord = await prisma.whatsAppMessage.create({
      data: {
        customerPhone: phone,
        direction: 'OUTBOUND',
        messageType: 'template',
        templateName: templateType,
        content: bodyText,
        inquiryId: inquiryId || null,
        senderId: req.user?.id || null,
        senderName: agentName,
        status: 'SENT'
      }
    });

    if (inquiryId) {
      await prisma.leadActivity.create({
        data: {
          inquiryId,
          type: 'TEMPLATE_DISPATCHED',
          title: `Meta Template (${templateType}) sent to ${customerName}`,
          description: `Dispatched by ${agentName}`,
          performedBy: agentName
        }
      });
    }

    res.json({ success: true, message: messageRecord });
  } catch (error: any) {
    console.error('sendTemplateMessage error:', error);
    res.status(500).json({ error: 'Failed to dispatch template message' });
  }
};
