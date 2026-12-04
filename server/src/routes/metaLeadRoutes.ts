import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { MetaLeadAutomationService } from '../services/metaLeadService';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import prisma from '../lib/prisma';
import { withStrictTenantScope } from '../lib/tenant';

const router = Router();
const META_PORTAL_ROLES = ['admin', 'operations', 'sales', 'marketing'];

const META_VERIFY_TOKEN =
  process.env.META_VERIFY_TOKEN ||
  process.env.WHATSAPP_VERIFY_TOKEN ||
  (process.env.NODE_ENV === 'production' ? '' : 'kashmir_curators_meta_dev_token');
const META_PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN;

function verifyMetaWebhookSignature(req: Request): { valid: boolean; statusCode?: number; error?: string } {
  const appSecret = process.env.META_APP_SECRET;
  const allowUnverified = process.env.ALLOW_UNVERIFIED_META_WEBHOOK === 'true';

  if (!appSecret) {
    if (process.env.NODE_ENV === 'production' && !allowUnverified) {
      return { valid: false, statusCode: 503, error: 'META_APP_SECRET is not configured for webhook verification' };
    }
    return { valid: true };
  }

  const signatureHeader = String(req.headers['x-hub-signature-256'] || '').trim();
  if (!signatureHeader.startsWith('sha256=')) {
    return { valid: false, statusCode: 401, error: 'Missing or malformed x-hub-signature-256 header' };
  }

  const rawBody = (req as any).rawBody
    ? Buffer.isBuffer((req as any).rawBody)
      ? (req as any).rawBody
      : Buffer.from(String((req as any).rawBody), 'utf8')
    : Buffer.from(JSON.stringify(req.body || {}), 'utf8');

  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const providedHex = signatureHeader.slice('sha256='.length);

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(providedHex, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false, statusCode: 401, error: 'Invalid Meta webhook signature' };
  }

  return { valid: true };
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
router.get('/', (req: Request, res: Response) => {
  if (!META_VERIFY_TOKEN) {
    return res.status(503).json({ error: 'Meta webhook verify token is not configured on server' });
  }
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  console.log(`[MetaLeadWebhook] Handshake request received. Mode: ${mode}`);

  if (mode === 'subscribe' && token === META_VERIFY_TOKEN) {
    console.log('[MetaLeadWebhook] Handshake verified successfully.');
    return res.status(200).send(challenge);
  }

  console.warn('[MetaLeadWebhook] Handshake failed: Token mismatch.');
  return res.status(403).json({ error: 'Verification token mismatch' });
});

// ---------------------------------------------------------------------------
// 2. Inbound Meta Lead Receiver (POST /api/webhooks/meta-leads)
// ---------------------------------------------------------------------------
router.post('/', async (req: Request, res: Response) => {
  const sigCheck = verifyMetaWebhookSignature(req);
  if (!sigCheck.valid) {
    console.warn(`[MetaLeadWebhook] Rejected inbound webhook: ${sigCheck.error}`);
    return res.status(sigCheck.statusCode || 401).json({ error: sigCheck.error || 'Webhook verification failed' });
  }

  // Acknowledge Meta immediately after cryptographic verification to prevent retry storms
  res.status(200).json({ status: 'EVENT_RECEIVED' });

  try {
    const body = req.body;
    console.log('[MetaLeadWebhook] Inbound webhook event received:', body?.object || 'unknown');

    if (body.object === 'page') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === 'leadgen') {
            const leadgenId = change.value?.leadgen_id;
            console.log(`[MetaLeadWebhook] Received leadgen_id: ${leadgenId}`);

            const extractedData: any = {
              leadgen_id: leadgenId,
              form_id: change.value?.form_id,
              page_id: change.value?.page_id,
              created_time: change.value?.created_time
            };

            // If Meta Graph token is configured, validate leadgenId and query via Bearer header
            const safeLeadgenId = typeof leadgenId === 'string' || typeof leadgenId === 'number'
              ? String(leadgenId).trim()
              : '';
            if (META_PAGE_ACCESS_TOKEN && /^[a-zA-Z0-9_-]{1,64}$/.test(safeLeadgenId)) {
              try {
                const graphUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(safeLeadgenId)}`;
                const graphRes = await fetch(graphUrl, {
                  headers: { Authorization: `Bearer ${META_PAGE_ACCESS_TOKEN}` },
                });
                if (graphRes.ok) {
                  const graphData = await graphRes.json();
                  for (const field of graphData.field_data || []) {
                    const name = (field.name || '').toLowerCase();
                    const val = field.values?.[0] || '';
                    if (name.includes('name')) extractedData.fullName = val;
                    if (name.includes('phone')) extractedData.phone = val;
                    if (name.includes('email')) extractedData.email = val;
                    if (name.includes('duration') || name.includes('day') || name.includes('night')) extractedData.duration = val;
                    if (name.includes('destination') || name.includes('city') || name.includes('place')) extractedData.destination = val;
                    if (name.includes('hotel') || name.includes('stay') || name.includes('tier')) extractedData.hotelPreference = val;
                    if (name.includes('traveler') || name.includes('pax')) extractedData.travelers = val;
                  }
                }
              } catch (graphErr: any) {
                console.error('[MetaLeadWebhook] Meta Graph fetch error:', graphErr.message);
              }
            }

            // Run automated pipeline: create lead, quote on WhatsApp, route to sales team
            await MetaLeadAutomationService.processInboundMetaLead(extractedData);
          }
        }
      }
    }
  } catch (error: any) {
    console.error('[MetaLeadWebhook] Error processing leadgen event:', error.message);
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
      return [
        `"${lead.id}"`,
        `"${new Date(lead.createdAt).toISOString()}"`,
        `"${(lead.customerName || 'Anonymous Traveler').replace(/"/g, '""')}"`,
        `"${lead.phone || ''}"`,
        `"${lead.email || ''}"`,
        `"${geo.origin}"`,
        `"${geo.countryName}"`,
        `"${(lead.destination || 'Kashmir Tour').replace(/"/g, '""')}"`,
        `"${lead.duration || '5N/6D'}"`,
        `"${lead.travelers || '2'}"`,
        `"${lead.netPrice || lead.budget || 0}"`,
        `"${lead.leadStage || 'CLAIMED'}"`,
        `"${lead.status || 'Active'}"`,
        `"${lead.assignedTo || 'Unassigned'}"`,
        `"${lead.sourceCta || 'META_AD'}"`
      ].join(',');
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
router.post('/simulate', authenticateToken, authorizeRoles('admin', 'DIRECTOR'), async (req: Request, res: Response) => {
  try {
    const {
      type = 'DOMESTIC', // 'DOMESTIC' | 'INTERNATIONAL'
      fullName,
      phone,
      email,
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
