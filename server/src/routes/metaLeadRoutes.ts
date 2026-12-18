import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { MetaLeadAutomationService } from '../services/metaLeadService';
import { emailQueueService } from '../services/emailQueueService';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import prisma from '../lib/prisma';
import { canAccessTenantRecord, DEFAULT_TENANT_ID, resolveWriteTenantId, withStrictTenantScope } from '../lib/tenant';
import { verifyMetaHmacSignature } from '../lib/webhookSecurity';
import { buildCsvRow } from '../lib/csvUtils';
import { encryptSecretToken, maskSecretToken } from '../lib/cryptoTokens';

const router = Router();
const META_PORTAL_ROLES = ['admin', 'operations', 'sales', 'marketing'];
const META_BINDING_ADMIN_ROLES = ['admin', 'director', 'operations', 'agent'];

const META_VERIFY_TOKEN =
  process.env.META_VERIFY_TOKEN ||
  process.env.WHATSAPP_VERIFY_TOKEN ||
  (process.env.NODE_ENV === 'production' ? '' : 'kashmir_curators_meta_dev_token');

function verifyMetaWebhookSignature(req: Request) {
  return verifyMetaHmacSignature(req, process.env.META_APP_SECRET, {
    allowUnverifiedEnvFlag: 'ALLOW_UNVERIFIED_META_WEBHOOK',
  });
}

// ---------------------------------------------------------------------------
// Helper: Geographic Origin, Flag, Currency & Timezone Detection
// ---------------------------------------------------------------------------
export function detectLeadOrigin(phone: string): {
  origin: 'DOMESTIC' | 'INTERNATIONAL';
  countryCode: string;
  countryName: string;
  flag: string;
  currency: string;
  currencySymbol: string;
  exchangeRateToINR: number;
  timezoneOffsetHours: number;
  localTimeFormatted: string;
  isCallSafe: boolean;
} {
  const clean = (phone || '').replace(/[^0-9+]/g, '');
  
  let info = {
    origin: 'DOMESTIC' as 'DOMESTIC' | 'INTERNATIONAL',
    countryCode: 'IN',
    countryName: 'India',
    flag: '🇮🇳',
    currency: 'INR',
    currencySymbol: '₹',
    exchangeRateToINR: 1.0,
    timezoneOffsetHours: 5.5 // IST is UTC+5.5
  };

  if (clean.startsWith('+971') || clean.startsWith('971')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'AE',
      countryName: 'United Arab Emirates (Dubai/Abu Dhabi)',
      flag: '🇦🇪',
      currency: 'AED',
      currencySymbol: 'AED ',
      exchangeRateToINR: 23.4,
      timezoneOffsetHours: 4.0
    };
  } else if (clean.startsWith('+44') || clean.startsWith('44')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'GB',
      countryName: 'United Kingdom (London)',
      flag: '🇬🇧',
      currency: 'GBP',
      currencySymbol: '£',
      exchangeRateToINR: 108.5,
      timezoneOffsetHours: 0.0
    };
  } else if (clean.startsWith('+1') || (clean.startsWith('1') && clean.length === 11)) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'US',
      countryName: 'USA / Canada',
      flag: '🇺🇸',
      currency: 'USD',
      currencySymbol: '$',
      exchangeRateToINR: 86.0,
      timezoneOffsetHours: -5.0
    };
  } else if (clean.startsWith('+966') || clean.startsWith('966')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'SA',
      countryName: 'Saudi Arabia',
      flag: '🇸🇦',
      currency: 'SAR',
      currencySymbol: 'SAR ',
      exchangeRateToINR: 22.9,
      timezoneOffsetHours: 3.0
    };
  } else if (clean.startsWith('+65') || clean.startsWith('65')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'SG',
      countryName: 'Singapore',
      flag: '🇸🇬',
      currency: 'SGD',
      currencySymbol: 'S$',
      exchangeRateToINR: 64.2,
      timezoneOffsetHours: 8.0
    };
  } else if (clean.startsWith('+60') || clean.startsWith('60')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'MY',
      countryName: 'Malaysia',
      flag: '🇲🇾',
      currency: 'MYR',
      currencySymbol: 'RM ',
      exchangeRateToINR: 19.5,
      timezoneOffsetHours: 8.0
    };
  } else if (clean.startsWith('+61') || clean.startsWith('61')) {
    info = {
      origin: 'INTERNATIONAL',
      countryCode: 'AU',
      countryName: 'Australia',
      flag: '🇦🇺',
      currency: 'AUD',
      currencySymbol: 'A$',
      exchangeRateToINR: 55.4,
      timezoneOffsetHours: 10.0
    };
  }

  // Compute Client Local Time
  const now = new Date();
  const utcMs = now.getTime() + (now.getTimezoneOffset() * 60000);
  const clientTime = new Date(utcMs + (3600000 * info.timezoneOffsetHours));
  const hours = clientTime.getHours();
  const minutes = clientTime.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  const localTimeFormatted = `${displayHours}:${minutes} ${ampm}`;

  // Safe calling window: 9:00 AM to 9:30 PM local time
  const isCallSafe = hours >= 9 && hours < 21;

  return {
    ...info,
    localTimeFormatted,
    isCallSafe
  };
}

// ---------------------------------------------------------------------------
// 1. Meta Webhook Handshake Verification (GET /api/webhooks/meta-leads)
// ---------------------------------------------------------------------------
router.get('/', async (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = String(req.query['hub.verify_token'] || '').trim();
  const challenge = req.query['hub.challenge'];

  if (mode !== 'subscribe' || !token) {
    return res.status(403).json({ error: 'Verification token mismatch' });
  }

  let matchedPerPageToken = false;
  try {
    const p = prisma as any;
    if (p.metaPageBinding) {
      const binding = await p.metaPageBinding.findFirst({
        where: { isActive: true, verifyToken: token },
        select: { id: true },
      });
      matchedPerPageToken = Boolean(binding);
    }
  } catch {
    matchedPerPageToken = false;
  }

  if (!META_VERIFY_TOKEN && !matchedPerPageToken) {
    return res.status(503).json({ error: 'Meta webhook verify token is not configured on server' });
  }

  if ((META_VERIFY_TOKEN && token === META_VERIFY_TOKEN) || matchedPerPageToken) {
    console.log('[MetaLeadWebhook] Handshake verified successfully.');
    return res.status(200).send(challenge);
  }

  console.warn('[MetaLeadWebhook] Handshake failed: Token mismatch.');
  return res.status(403).json({ error: 'Verification token mismatch' });
});

// ---------------------------------------------------------------------------
// 2. Inbound Meta Lead Receiver (POST /api/webhooks/meta-leads)
//    Durable HMAC + WebhookEventLog idempotency + pg-boss enqueue
// ---------------------------------------------------------------------------
router.post('/', async (req: Request, res: Response) => {
  const sigCheck = verifyMetaWebhookSignature(req);
  if (!sigCheck.valid) {
    console.warn(`[MetaLeadWebhook] Rejected inbound webhook: ${sigCheck.error}`);
    return res.status(sigCheck.statusCode || 401).json({ error: sigCheck.error || 'Webhook verification failed' });
  }

  const p = prisma as any;
  const body = req.body || {};
  const rawBodyText = (req as any).rawBody
    ? Buffer.isBuffer((req as any).rawBody)
      ? (req as any).rawBody.toString('utf8')
      : String((req as any).rawBody)
    : JSON.stringify(body);
  const payloadHash = crypto.createHash('sha256').update(rawBodyText).digest('hex');

  let queued = 0;
  let duplicates = 0;

  try {
    if (body.object === 'page') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field !== 'leadgen') continue;

          const val = change.value || {};
          const rawLeadgenId = val.leadgen_id ? String(val.leadgen_id).trim() : '';
          const externalEventId = rawLeadgenId || `sha256:${payloadHash}`;
          const pageId = val.page_id ? String(val.page_id).trim() : (entry.id ? String(entry.id).trim() : '');

          const binding = pageId && p.metaPageBinding
            ? await p.metaPageBinding.findUnique({ where: { pageId }, select: { id: true, organizationId: true } }).catch(() => null)
            : null;
          const targetOrgId = binding?.organizationId || DEFAULT_TENANT_ID;

          const extractedPayload = {
            leadgen_id: rawLeadgenId || undefined,
            form_id: val.form_id ? String(val.form_id) : undefined,
            ad_id: val.ad_id ? String(val.ad_id) : undefined,
            page_id: pageId || undefined,
            created_time: val.created_time,
            organizationId: targetOrgId,
            fullName: val.full_name || val.fullName,
            phone: val.phone_number || val.phone,
            email: val.email,
            destination: val.destination,
            duration: val.duration,
            travelers: val.travelers,
            hotelPreference: val.hotel_preference || val.hotelPreference,
          };

          let eventLog: any = null;
          if (p.webhookEventLog) {
            const alreadyLogged = await p.webhookEventLog
              .findFirst({ where: { provider: 'META_LEADGEN', externalEventId } })
              .catch(() => null);
            if (alreadyLogged) {
              duplicates += 1;
              continue;
            }
            try {
              eventLog = await p.webhookEventLog.create({
                data: {
                  provider: 'META_LEADGEN',
                  externalEventId,
                  organizationId: targetOrgId,
                  payloadHash,
                  rawPayload: JSON.stringify(extractedPayload),
                  status: 'RECEIVED',
                },
              });
            } catch (err: any) {
              if (err?.code === 'P2002') {
                duplicates += 1;
                continue;
              }
              throw err;
            }
          }

          await emailQueueService.enqueueMetaLeadJob(eventLog?.id || externalEventId, extractedPayload);
          queued += 1;
        }
      }
    }

    return res.status(200).json({ status: 'EVENT_RECEIVED', queued, duplicates });
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Durable enqueue error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to persist inbound webhook event' });
  }
});

// ---------------------------------------------------------------------------
// 2b. Operator Multi-Tenant Meta Page Bindings & Webhook Telemetry Logs
// ---------------------------------------------------------------------------
router.get('/bindings', authenticateToken, authorizeRoles(...META_BINDING_ADMIN_ROLES), async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const bindings = await p.metaPageBinding.findMany({
      where: withStrictTenantScope({}, req.tenantId),
      orderBy: { createdAt: 'desc' },
    });

    return res.json(
      bindings.map((b: any) => ({
        id: b.id,
        organizationId: b.organizationId,
        pageId: b.pageId,
        pageName: b.pageName,
        adAccountId: b.adAccountId,
        tokenConfigured: Boolean(b.encryptedPageToken),
        tokenMasked: maskSecretToken(b.encryptedPageToken),
        defaultPipelineStage: b.defaultPipelineStage,
        routingStrategy: b.routingStrategy,
        defaultPriceMarginPct: b.defaultPriceMarginPct,
        isActive: b.isActive,
        lastWebhookAt: b.lastWebhookAt,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      }))
    );
  } catch (error: any) {
    console.error('[MetaLeadWebhook] List bindings error:', error.message);
    return res.status(500).json({ error: 'Failed to load Meta page bindings' });
  }
});

router.post('/bindings', authenticateToken, authorizeRoles(...META_BINDING_ADMIN_ROLES), async (req: any, res: Response) => {
  try {
    const {
      pageId,
      pageName,
      adAccountId,
      pageAccessToken,
      verifyToken,
      defaultPipelineStage,
      routingStrategy,
      defaultPriceMarginPct,
      isActive,
    } = req.body || {};

    const cleanPageId = String(pageId || '').trim();
    if (!cleanPageId || !/^[a-zA-Z0-9_-]{3,80}$/.test(cleanPageId)) {
      return res.status(400).json({ error: 'Valid numeric/alphanumeric Meta pageId is required' });
    }

    const p = prisma as any;
    const targetOrgId = resolveWriteTenantId(req) || DEFAULT_TENANT_ID;
    const existing = await p.metaPageBinding.findUnique({ where: { pageId: cleanPageId } });
    if (existing && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Meta Page ID is already bound to another organization' });
    }

    const encrypted = pageAccessToken !== undefined ? encryptSecretToken(pageAccessToken) : existing?.encryptedPageToken || null;
    const allowedStrategies = new Set(['ROUND_ROBIN', 'DIRECT_OWNER', 'UNASSIGNED']);
    const normalizedStrategy = routingStrategy ? String(routingStrategy).trim().toUpperCase() : existing?.routingStrategy || 'ROUND_ROBIN';
    if (!allowedStrategies.has(normalizedStrategy)) {
      return res.status(400).json({ error: 'Invalid routingStrategy' });
    }

    const saved = existing
      ? await p.metaPageBinding.update({
          where: { id: existing.id },
          data: {
            ...(pageName !== undefined ? { pageName: pageName ? String(pageName) : null } : {}),
            ...(adAccountId !== undefined ? { adAccountId: adAccountId ? String(adAccountId) : null } : {}),
            encryptedPageToken: encrypted,
            ...(verifyToken !== undefined ? { verifyToken: verifyToken ? String(verifyToken) : null } : {}),
            ...(defaultPipelineStage !== undefined ? { defaultPipelineStage: String(defaultPipelineStage).toUpperCase() } : {}),
            routingStrategy: normalizedStrategy,
            ...(defaultPriceMarginPct !== undefined ? { defaultPriceMarginPct: Number(defaultPriceMarginPct) } : {}),
            ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
          },
        })
      : await p.metaPageBinding.create({
          data: {
            organizationId: targetOrgId,
            pageId: cleanPageId,
            pageName: pageName ? String(pageName) : null,
            adAccountId: adAccountId ? String(adAccountId) : null,
            encryptedPageToken: encrypted,
            verifyToken: verifyToken ? String(verifyToken) : null,
            defaultPipelineStage: defaultPipelineStage ? String(defaultPipelineStage).toUpperCase() : 'QUOTE_SENT',
            routingStrategy: normalizedStrategy,
            defaultPriceMarginPct: defaultPriceMarginPct !== undefined ? Number(defaultPriceMarginPct) : 18,
            isActive: isActive !== undefined ? Boolean(isActive) : true,
          },
        });

    return res.status(existing ? 200 : 201).json({
      id: saved.id,
      organizationId: saved.organizationId,
      pageId: saved.pageId,
      pageName: saved.pageName,
      tokenConfigured: Boolean(saved.encryptedPageToken),
      tokenMasked: maskSecretToken(saved.encryptedPageToken),
      defaultPipelineStage: saved.defaultPipelineStage,
      routingStrategy: saved.routingStrategy,
      defaultPriceMarginPct: saved.defaultPriceMarginPct,
      isActive: saved.isActive,
    });
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Save binding error:', error.message);
    return res.status(500).json({ error: 'Failed to save Meta page binding' });
  }
});

router.delete('/bindings/:id', authenticateToken, authorizeRoles(...META_BINDING_ADMIN_ROLES), async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const existing = await p.metaPageBinding.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) return res.status(404).json({ error: 'Meta page binding not found' });
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant binding deletion denied' });
    }
    await p.metaPageBinding.delete({ where: { id: existing.id } });
    return res.json({ success: true });
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Delete binding error:', error.message);
    return res.status(500).json({ error: 'Failed to remove Meta page binding' });
  }
});

router.get('/events', authenticateToken, authorizeRoles(...META_PORTAL_ROLES), async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const events = await p.webhookEventLog.findMany({
      where: withStrictTenantScope({ provider: 'META_LEADGEN' }, req.tenantId),
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json(events);
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Events query error:', error.message);
    return res.status(500).json({ error: 'Failed to fetch Meta webhook event logs' });
  }
});

// ---------------------------------------------------------------------------
// 3. Raw Meta Leads Feed (GET /api/webhooks/meta-leads/leads)
// ---------------------------------------------------------------------------
router.get('/leads', authenticateToken, authorizeRoles(...META_PORTAL_ROLES), async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { origin, search, stage, page, limit } = req.query;
    const tenantId = (req as any).tenantId;

    const leads = await p.inquiry.findMany({
      where: withStrictTenantScope({
        OR: [
          { sourceCta: { contains: 'META' } },
          { leadCategory: 'META_AD_CONVERT' },
          { notes: { contains: 'Meta' } }
        ]
      }, tenantId),
      orderBy: { createdAt: 'desc' },
      take: 250
    });

    const enrichedLeads = leads.map((lead: any) => {
      const geo = detectLeadOrigin(lead.phone || '');
      const valINR = lead.netPrice || parseInt(String(lead.budget || '0').replace(/[^0-9]/g, ''), 10) || 0;
      const convertedVal = Math.round(valINR / geo.exchangeRateToINR);

      return {
        ...lead,
        geo,
        valINR,
        convertedVal,
        convertedDisplay: `${geo.currencySymbol}${convertedVal.toLocaleString()}`
      };
    }).filter((lead: any) => {
      if (origin === 'DOMESTIC' && lead.geo.origin !== 'DOMESTIC') return false;
      if (origin === 'INTERNATIONAL' && lead.geo.origin !== 'INTERNATIONAL') return false;
      if (stage && stage !== 'ALL' && lead.leadStage !== stage) return false;
      if (search && typeof search === 'string' && search.trim()) {
        const q = search.trim().toLowerCase();
        const matches = 
          (lead.customerName || '').toLowerCase().includes(q) ||
          (lead.phone || '').includes(q) ||
          (lead.destination || '').toLowerCase().includes(q) ||
          (lead.geo.countryName || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    const domesticCount = enrichedLeads.filter((l: any) => l.geo.origin === 'DOMESTIC').length;
    const internationalCount = enrichedLeads.filter((l: any) => l.geo.origin === 'INTERNATIONAL').length;
    const totalPipelineINR = enrichedLeads.reduce((sum: number, l: any) => sum + (l.valINR || 0), 0);

    const hasPagination = page !== undefined || limit !== undefined;
    const parsedPage = Math.max(1, parseInt(String(page || '1'), 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(String(limit || '25'), 10) || 25));
    const pagedLeads = hasPagination
      ? enrichedLeads.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit)
      : enrichedLeads;

    res.json({
      success: true,
      total: enrichedLeads.length,
      domesticCount,
      internationalCount,
      totalPipelineINR,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.max(1, Math.ceil(enrichedLeads.length / parsedLimit)),
      leads: pagedLeads
    });
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Fetch leads error:', error);
    res.status(500).json({ error: 'Failed to fetch raw meta leads' });
  }
});

// ---------------------------------------------------------------------------
// 4. 1-Click Raw CSV Export (GET /api/webhooks/meta-leads/export.csv)
// ---------------------------------------------------------------------------
router.get('/export.csv', authenticateToken, authorizeRoles(...META_PORTAL_ROLES), async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const leads = await p.inquiry.findMany({
      where: withStrictTenantScope({
        OR: [
          { sourceCta: { contains: 'META' } },
          { leadCategory: 'META_AD_CONVERT' },
          { notes: { contains: 'Meta' } }
        ]
      }, (req as any).tenantId),
      orderBy: { createdAt: 'desc' }
    });

    const headers = [
      'Lead ID',
      'Created Date',
      'Traveler Name',
      'Phone',
      'Email',
      'Origin',
      'Country',
      'Destination Circuit',
      'Duration',
      'Travelers Count',
      'Package Budget (INR)',
      'Lead Stage',
      'Status',
      'Assigned Concierge',
      'Source Campaign'
    ];

    const rows = leads.map((lead: any) => {
      const geo = detectLeadOrigin(lead.phone || '');
      return buildCsvRow([
        lead.id,
        new Date(lead.createdAt).toISOString(),
        lead.customerName || 'Anonymous Traveler',
        lead.phone || '',
        lead.email || '',
        geo.origin,
        geo.countryName,
        lead.destination || 'Kashmir Tour',
        lead.duration || '5N/6D',
        lead.travelers || '2',
        lead.netPrice || lead.budget || 0,
        lead.leadStage || 'CLAIMED',
        lead.status || 'Active',
        lead.assignedTo || 'Unassigned',
        lead.sourceCta || 'META_AD'
      ]);
    });

    const csvContent = [headers.join(','), ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="Kashmir_Curators_Meta_Leads_${Date.now()}.csv"`);
    return res.status(200).send(csvContent);
  } catch (error: any) {
    console.error('[MetaLeadWebhook] CSV Export error:', error);
    res.status(500).json({ error: 'Failed to generate CSV export' });
  }
});

// ---------------------------------------------------------------------------
// 5. Test & Simulation Endpoint (Domestic or International)
// ---------------------------------------------------------------------------
router.post('/simulate', authenticateToken, authorizeRoles('admin', 'director', 'operations'), async (req: Request, res: Response) => {
  try {
    const {
      type = 'DOMESTIC', // 'DOMESTIC' | 'INTERNATIONAL'
      fullName,
      phone,
      email,
      pageId,
      destination = 'Srinagar, Gulmarg & Pahalgam',
      duration = '6 Days / 5 Nights',
      travelers = '2 Adults',
      hotelPreference = '5-Star Mountain Boutique'
    } = req.body;

    let defaultName = fullName;
    let defaultPhone = phone;
    let defaultEmail = email;

    if (type === 'INTERNATIONAL') {
      defaultName = fullName || 'Tariq Al-Mansoor (Dubai VIP)';
      defaultPhone = phone || '+971501234567';
      defaultEmail = email || 'tariq.almansoor@dubai-travelers.ae';
    } else {
      defaultName = fullName || 'Rohan Kapoor (Mumbai HNW)';
      defaultPhone = phone || '+919820123456';
      defaultEmail = email || 'rohan.kapoor@mumbai-hnw.in';
    }

    const result = await MetaLeadAutomationService.processInboundMetaLead({
      page_id: pageId ? String(pageId) : undefined,
      organizationId: resolveWriteTenantId(req) || DEFAULT_TENANT_ID,
      fullName: defaultName,
      phone: defaultPhone,
      email: defaultEmail,
      destination,
      duration,
      travelers,
      hotelPreference
    });

    res.json({
      success: true,
      message: `${type === 'INTERNATIONAL' ? '✈️ International (Dubai/Abroad)' : '🇮🇳 Domestic (India)'} Meta Lead simulated and ingested!`,
      data: result
    });
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Simulation error:', error);
    res.status(500).json({ error: 'Failed to simulate Meta lead' });
  }
});

// ---------------------------------------------------------------------------
// 6. Live Telemetry (GET /api/webhooks/meta-leads/telemetry)
// ---------------------------------------------------------------------------
router.get('/telemetry', authenticateToken, authorizeRoles(...META_PORTAL_ROLES), async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const allMetaLeads = await p.inquiry.findMany({
      where: withStrictTenantScope({
        OR: [
          { sourceCta: { contains: 'META' } },
          { leadCategory: 'META_AD_CONVERT' },
          { notes: { contains: 'Meta' } }
        ]
      }, (req as any).tenantId),
      select: {
        id: true,
        phone: true,
        netPrice: true,
        budget: true,
        leadStage: true,
        status: true,
        createdAt: true,
        lastContactedAt: true,
        activities: {
          select: { createdAt: true },
          orderBy: { createdAt: 'asc' },
          take: 1
        }
      }
    });

    let domesticCount = 0;
    let internationalCount = 0;
    let autoQuotedCount = 0;
    let confirmedCount = 0;
    let totalPipelineValue = 0;
    const responseSecondsList: number[] = [];

    for (const lead of allMetaLeads) {
      const geo = detectLeadOrigin(lead.phone || '');
      if (geo.origin === 'DOMESTIC') domesticCount++;
      else internationalCount++;

      if (lead.leadStage === 'QUOTE_SENT') autoQuotedCount++;
      if (lead.leadStage === 'CONFIRMED' || lead.status === 'Booked') confirmedCount++;

      const val = lead.netPrice || parseInt(String(lead.budget || '0').replace(/[^0-9]/g, ''), 10) || 0;
      totalPipelineValue += val;

      const firstActivityMs = lead.activities?.[0]?.createdAt ? new Date(lead.activities[0].createdAt).getTime() : null;
      const contactedMs = lead.lastContactedAt ? new Date(lead.lastContactedAt).getTime() : null;
      const earliestMs = firstActivityMs && contactedMs ? Math.min(firstActivityMs, contactedMs) : (firstActivityMs || contactedMs);
      if (earliestMs) {
        responseSecondsList.push(Math.max(0, (earliestMs - new Date(lead.createdAt).getTime()) / 1000));
      }
    }

    const avgResponseSeconds = responseSecondsList.length > 0
      ? Math.round((responseSecondsList.reduce((a, b) => a + b, 0) / responseSecondsList.length) * 10) / 10
      : null;

    res.json({
      totalMetaLeads: allMetaLeads.length,
      domesticCount,
      internationalCount,
      autoQuotedCount,
      confirmedCount,
      totalPipelineValue,
      avgResponseSeconds,
      conversionRatePct: allMetaLeads.length > 0 ? Math.round((confirmedCount / allMetaLeads.length) * 100) : 0
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch Meta telemetry' });
  }
});

export default router;
