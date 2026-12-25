import crypto from 'crypto';
import prisma from '../lib/prisma';
import { CRMService } from './crmService';
import { WhatsAppWorkflowEngine } from './whatsappService';
import { broadcastSalesEvent } from '../routes/salesRoutes';
import { notificationService } from './notificationService';
import { realtimeBus } from '../lib/realtimeBus';
import { decryptSecretToken } from '../lib/cryptoTokens';
import { resolvePublicAppBaseUrl, storefrontUrl } from '../lib/storefrontUrl';
import { DEFAULT_TENANT_ID } from '../lib/tenant';

export interface MetaLeadFieldData {
  name: string;
  values: string[];
}

export interface MetaLeadPayload {
  leadgen_id?: string;
  form_id?: string;
  ad_id?: string;
  page_id?: string;
  created_time?: string | number;
  organizationId?: string | null;
  webhookEventId?: string | null;
  campaignAttribution?: string | null;
  fullName?: string;
  phone?: string;
  email?: string;
  destination?: string;
  duration?: string;
  travelers?: string;
  budgetTier?: string;
  hotelPreference?: string;
}

function parseMetaGraphFields(graphData: any, target: MetaLeadPayload): void {
  for (const field of graphData?.field_data || []) {
    const name = String(field?.name || '').toLowerCase();
    const val = String(field?.values?.[0] || '').trim();
    if (!val) continue;
    if (name.includes('name')) target.fullName = val;
    if (name.includes('phone') || name.includes('mobile')) target.phone = val;
    if (name.includes('email')) target.email = val;
    if (name.includes('duration') || name.includes('day') || name.includes('night')) target.duration = val;
    if (name.includes('destination') || name.includes('city') || name.includes('place')) target.destination = val;
    if (name.includes('hotel') || name.includes('stay') || name.includes('tier')) target.hotelPreference = val;
    if (name.includes('traveler') || name.includes('pax') || name.includes('adult')) target.travelers = val;
  }
}

export class MetaLeadAutomationService {
  /**
   * 1. Auto-pricing engine for Meta Inbound Leads
   */
  public static calculateInstantQuote(
    durationStr: string,
    hotelTier: string,
    _travelerCountStr: string,
    marginPct = 18
  ): {
    calculatedPrice: number;
    hotelDesc: string;
    vehicleDesc: string;
    durationDays: number;
  } {
    const daysMatch = (durationStr || '5').match(/\d+/);
    const days = daysMatch ? Math.min(14, Math.max(3, parseInt(daysMatch[0], 10))) : 5;
    const nights = days - 1;

    const hotelTierUpper = (hotelTier || '4_STAR').toUpperCase();
    let perNightHotel = 7500;
    let hotelDesc = '4-Star Mountain Boutique Resorts & Pine Chalets';

    if (hotelTierUpper.includes('5') || hotelTierUpper.includes('LUXURY') || hotelTierUpper.includes('ELITE')) {
      perNightHotel = 16500;
      hotelDesc = '5-Star Luxury Mountain Resort (Gulmarg) & Cedar Houseboat';
    } else if (hotelTierUpper.includes('3') || hotelTierUpper.includes('DELUXE') || hotelTierUpper.includes('STANDARD')) {
      perNightHotel = 4200;
      hotelDesc = '3-Star Premium Deluxe Hotels & Houseboat';
    }

    const perDayCab = 3850;
    const vehicleDesc = 'Dedicated Private Toyota Innova Crysta (Police Verified Chauffeur)';
    const houseboatAddon = 6500;

    const baseCost = nights * perNightHotel + days * perDayCab + houseboatAddon;
    const effectiveMargin = Number.isFinite(Number(marginPct)) ? Math.max(5, Math.min(60, Number(marginPct))) : 18;
    const margin = Math.round(baseCost * (effectiveMargin / 100));
    const finalPrice = Math.round((baseCost + margin) / 500) * 500;

    return {
      calculatedPrice: finalPrice,
      hotelDesc,
      vehicleDesc,
      durationDays: days,
    };
  }

  /**
   * 2. Resolve binding, query Meta Graph if configured, deduplicate per tenant, persist Inquiry & trigger workflow.
   */
  public static async processInboundMetaLead(rawLead: MetaLeadPayload): Promise<any> {
    const p = prisma as any;
    const cleanPageId = rawLead.page_id ? String(rawLead.page_id).trim() : null;
    const safeLeadgenId =
      rawLead.leadgen_id !== undefined && rawLead.leadgen_id !== null
        ? String(rawLead.leadgen_id).trim()
        : null;

    let binding: any = null;
    if (cleanPageId && p.metaPageBinding) {
      binding = await p.metaPageBinding
        .findUnique({
          where: { pageId: cleanPageId },
          include: {
            organization: {
              select: { id: true, name: true, slug: true, phone: true, domain: true, domainVerifiedAt: true, settings: true },
            },
          },
        })
        .catch(() => null);
    }

    if (binding && binding.isActive === false) {
      return {
        success: true,
        skipped: true,
        reason: 'META_PAGE_BINDING_INACTIVE',
        pageId: cleanPageId,
        organizationId: binding.organizationId,
      };
    }

    const resolvedOrgId =
      binding?.organizationId ||
      (rawLead.organizationId ? String(rawLead.organizationId) : null) ||
      DEFAULT_TENANT_ID;

    const resolvedOrg =
      binding?.organization ||
      (await prisma.organization
        .findUnique({
          where: { id: resolvedOrgId },
          select: { id: true, name: true, slug: true, phone: true, domain: true, domainVerifiedAt: true, settings: true },
        })
        .catch(() => null));

    // Fetch Meta Graph API using ONLY this operator's bound token (or legacy env token ONLY for primary DMC)
    const enrichedLead: MetaLeadPayload = { ...rawLead };
    if (safeLeadgenId && /^[a-zA-Z0-9_-]{1,64}$/.test(safeLeadgenId)) {
      const boundToken = binding?.encryptedPageToken ? decryptSecretToken(binding.encryptedPageToken) : null;
      const legacyPlatformToken =
        resolvedOrgId === DEFAULT_TENANT_ID
          ? process.env.META_PAGE_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN || null
          : null;
      const graphToken = boundToken || legacyPlatformToken;

      if (graphToken) {
        try {
          const graphUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(safeLeadgenId)}`;
          const graphRes = await fetch(graphUrl, {
            headers: { Authorization: `Bearer ${graphToken}` },
            signal: AbortSignal.timeout(8000),
          });
          if (graphRes.ok) {
            const graphData = await graphRes.json();
            parseMetaGraphFields(graphData, enrichedLead);
          }
        } catch (graphErr: any) {
          console.warn('[MetaLeadAutomation] Graph fetch notice:', graphErr?.message || graphErr);
        }
      }
    }

    // Strict per-tenant externalLeadId idempotency check
    if (safeLeadgenId) {
      const existingByLeadgen = await p.inquiry
        .findFirst({
          where: { organizationId: resolvedOrgId, externalLeadId: safeLeadgenId },
        })
        .catch(() => null);
      if (existingByLeadgen) {
        return {
          success: true,
          duplicate: true,
          inquiryId: existingByLeadgen.id,
          organizationId: resolvedOrgId,
          inquiry: existingByLeadgen,
        };
      }
    }

    const customerName = enrichedLead.fullName || 'Valued Traveler';
    const rawPhone = enrichedLead.phone || '';
    const cleanPhone = rawPhone.replace(/[^0-9+]/g, '');
    const email = enrichedLead.email || `meta-${safeLeadgenId || crypto.randomBytes(4).toString('hex')}@lead-inbox.local`;
    const destination = enrichedLead.destination || 'Srinagar, Gulmarg & Pahalgam';
    const duration = enrichedLead.duration || '5 Nights / 6 Days';
    const travelers = enrichedLead.travelers || '2 Adults';
    const hotelPreference = enrichedLead.hotelPreference || '4-Star Mountain Boutique';

    // Check recent contact overlap strictly inside the SAME tenant organization (never cross-tenant)
    let duplicateOfId: string | null = null;
    if (cleanPhone || enrichedLead.email) {
      const existingContact = await p.inquiry
        .findFirst({
          where: {
            organizationId: resolvedOrgId,
            OR: [
              ...(cleanPhone ? [{ phone: cleanPhone }] : []),
              ...(enrichedLead.email ? [{ email: { equals: email, mode: 'insensitive' } }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
        .catch(() => null);
      if (existingContact?.id) {
        duplicateOfId = existingContact.id;
      }
    }

    const quote = this.calculateInstantQuote(
      duration,
      hotelPreference,
      travelers,
      binding?.defaultPriceMarginPct ?? 18
    );

    const inquiry = await p.inquiry.create({
      data: {
        organizationId: resolvedOrgId,
        externalLeadId: safeLeadgenId || null,
        metaPageId: cleanPageId || null,
        metaFormId: enrichedLead.form_id ? String(enrichedLead.form_id) : null,
        metaAdId: enrichedLead.ad_id ? String(enrichedLead.ad_id) : null,
        campaignAttribution: enrichedLead.campaignAttribution || (cleanPageId ? `meta_page:${cleanPageId}` : 'meta_leadgen'),
        duplicateOfId,
        customerName,
        phone: cleanPhone || '',
        email,
        destination,
        duration,
        travelers,
        budget: `₹${quote.calculatedPrice.toLocaleString('en-IN')}`,
        netPrice: quote.calculatedPrice,
        accommodation: quote.hotelDesc,
        preferredAccommodation: quote.hotelDesc,
        transportPreference: quote.vehicleDesc,
        status: 'Pending Curation',
        leadStage: binding?.defaultPipelineStage || 'QUOTE_SENT',
        priority: 'HIGH',
        leadScore: 88,
        leadCategory: 'META_AD_CONVERT',
        sourceCta: 'META_INSTAGRAM_AD',
        notes: `Auto-quoted via Multi-Tenant Meta Lead Engine${cleanPageId ? ` (Page ${cleanPageId})` : ''}. Package value: ₹${quote.calculatedPrice.toLocaleString('en-IN')}.`,
      },
    });

    if (binding?.id && p.metaPageBinding) {
      await p.metaPageBinding
        .update({
          where: { id: binding.id },
          data: { lastWebhookAt: new Date() },
        })
        .catch(() => null);
    }

    // Tenant-scoped round-robin routing (respecting binding routingStrategy)
    let assignedStaff: any = null;
    if ((binding?.routingStrategy || 'ROUND_ROBIN') !== 'UNASSIGNED') {
      try {
        assignedStaff = await CRMService.assignLeadRoundRobin(inquiry.id);
      } catch (err: any) {
        console.warn('[MetaLeadAutomation] Round-robin warning:', err.message);
      }
    }

    const operatorBrandName = resolvedOrg?.name || 'Kashmir Curators';
    const conciergeName = assignedStaff?.name || `${operatorBrandName} Concierge Desk`;
    const conciergeCode = assignedStaff?.employeeCode || assignedStaff?.code || 'CONCIERGE';

    const path = `/itinerary/${encodeURIComponent(inquiry.id)}`;
    const proposalUrl = resolvedOrg?.domain && resolvedOrg.domainVerifiedAt
      ? new URL(path, resolvePublicAppBaseUrl(null, resolvedOrg)).href
      : storefrontUrl(path).href;

    const whatsAppMessage =
      `🏔️ *GREETINGS FROM ${operatorBrandName.toUpperCase()}* 🏔️\n\n` +
      `Dear *${customerName}*,\n` +
      `We received your travel inquiry! Here is your bespoke Kashmir travel blueprint:\n\n` +
      `📍 *Curated Circuit*: ${destination}\n` +
      `⏳ *Duration*: ${duration} (Private Customized Tour)\n` +
      `🏨 *Stays*: ${quote.hotelDesc}\n` +
      `🚗 *Chauffeur Transport*: ${quote.vehicleDesc}\n\n` +
      `💰 *Estimated Package Price*: *₹${quote.calculatedPrice.toLocaleString('en-IN')}*\n\n` +
      `👉 *View Complete Interactive Itinerary & Photos*:\n${proposalUrl}\n\n` +
      `👤 *Assigned Curator*: *${conciergeName}* (${conciergeCode})\n` +
      `Reply *'CALL'* or *'CHAT'* to connect with ${conciergeName} right now!`;

    if (cleanPhone) {
      try {
        await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(cleanPhone, whatsAppMessage);
      } catch (waErr: any) {
        console.warn('[MetaLeadAutomation] WhatsApp dispatch notice:', waErr.message);
      }
    }

    try {
      const ioRef = realtimeBus.getIo();
      broadcastSalesEvent(
        'NEW_INQUIRY',
        {
          ...inquiry,
          organizationId: resolvedOrgId,
          assignedTo: conciergeCode,
          assignedToName: conciergeName,
          source: 'META_INSTAGRAM_AD',
          quoteAmount: quote.calculatedPrice,
        },
        ioRef,
        resolvedOrgId
      );

      broadcastSalesEvent(
        'LEAD_AUTO_QUOTED',
        {
          leadId: inquiry.id,
          organizationId: resolvedOrgId,
          customerName,
          phone: cleanPhone,
          price: quote.calculatedPrice,
          concierge: conciergeName,
        },
        ioRef,
        resolvedOrgId
      );

      if (ioRef) {
        realtimeBus.publish(
          'new-system-event',
          {
            type: 'CREATE',
            message: `Meta Ad Lead: ${customerName} auto-quoted ₹${quote.calculatedPrice.toLocaleString('en-IN')}`,
            booking: { ...inquiry, entityType: 'inquiry' },
            timestamp: new Date().toISOString(),
          },
          { io: ioRef, tenantId: resolvedOrgId }
        );
      }
    } catch (sseErr: any) {
      console.warn('[MetaLeadAutomation] Realtime broadcast notice:', sseErr.message);
    }

    return {
      success: true,
      inquiryId: inquiry.id,
      organizationId: resolvedOrgId,
      duplicateOfId,
      quoteAmount: quote.calculatedPrice,
      proposalUrl,
      assignedTo: assignedStaff?.email || conciergeName,
      inquiry,
    };
  }

  /**
   * 3. Durable webhook worker execution updating WebhookEventLog status atomically
   */
  public static async processWebhookEvent(
    webhookEventId: string,
    payload: MetaLeadPayload
  ): Promise<any> {
    const p = prisma as any;
    try {
      if (p.webhookEventLog) {
        await p.webhookEventLog
          .updateMany({
            where: { id: webhookEventId, status: { in: ['RECEIVED', 'FAILED'] } },
            data: { status: 'PROCESSING' },
          })
          .catch(() => null);
      }

      const result = await this.processInboundMetaLead({ ...payload, webhookEventId });

      if (p.webhookEventLog) {
        await p.webhookEventLog
          .update({
            where: { id: webhookEventId },
            data: {
              organizationId: result?.organizationId || payload.organizationId || null,
              status: result?.duplicate ? 'DUPLICATE' : 'PROCESSED',
              processedAt: new Date(),
              errorMessage: null,
            },
          })
          .catch(() => null);
      }

      return result;
    } catch (err: any) {
      if (p.webhookEventLog) {
        await p.webhookEventLog
          .update({
            where: { id: webhookEventId },
            data: {
              status: 'FAILED',
              errorMessage: String(err?.message || err).slice(0, 500),
            },
          })
          .catch(() => null);
      }
      throw err;
    }
  }
}
