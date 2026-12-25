import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma, ioSpy, ioEvents } from './helpers/testHarness';

const { optionalAuthenticate } = require('../src/middleware/authMiddleware');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const { invalidateStorefrontHostCache } = require('../src/lib/tenant');
const { appCache } = require('../src/lib/cache');
const organizationRoutes = require('../src/routes/organizationRoutes').default;
const siteContentRoutes = require('../src/routes/siteContentRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;
const blogRoutes = require('../src/routes/blogRoutes').default;
const curatorRoutes = require('../src/routes/curatorRoutes').default;
const seoRoutes = require('../src/routes/seoRoutes').default;
const inquiryRoutes = require('../src/routes/inquiryRoutes').default;
const metaLeadRoutes = require('../src/routes/metaLeadRoutes').default;
const crmRoutes = require('../src/routes/crmRoutes').default;
const salesRoutes = require('../src/routes/salesRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@test.local`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

function signMetaPayload(payload: unknown, secret: string): { raw: string; sig: string } {
  const raw = JSON.stringify(payload);
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  return { raw, sig };
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  token?: string,
  extraHeaders: Record<string, string> = {}
) {
  const rawBody = typeof body === 'string' ? body : body !== undefined ? JSON.stringify(body) : undefined;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(rawBody !== undefined ? { body: rawBody } : {}),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain XML/CSV/text
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

describe('Phase 3: Multi-Tenant Storefronts, Meta Leadgen & Unified CRM Pipelines', () => {
  let server: http.Server;
  let baseUrl = '';
  const prevMetaSecret = process.env.META_APP_SECRET;

  before(async () => {
    process.env.META_APP_SECRET = 'phase3-meta-webhook-test-secret';
    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use((req: any, _res, next) => {
      req.io = ioSpy;
      next();
    });
    app.use(optionalAuthenticate, tenantMiddleware);
    app.use('/api/organizations', organizationRoutes);
    app.use('/api/site-content', siteContentRoutes);
    app.use('/api/packages', packageRoutes);
    app.use('/api/content', blogRoutes);
    app.use('/api/curators', curatorRoutes);
    app.use('/api/inquiries', inquiryRoutes);
    app.use('/api/webhooks/meta-leads', metaLeadRoutes);
    app.use('/api/crm', crmRoutes);
    app.use('/api/sales', salesRoutes);
    app.use('/', seoRoutes);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (prevMetaSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = prevMetaSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
    invalidateStorefrontHostCache();
    appCache.clear();
  });

  it('resolves verified custom domains only, isolates tenant SiteContent/Packages/Blogs/SEO & hydrates white-label itinerary branding', async () => {
    await inMemoryPrisma.organization.create({
      data: {
        id: 'kc-primary-dmc',
        name: 'Kashmir Curators Core',
        slug: 'kashmir-curators',
        status: 'ACTIVE',
      },
    });
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-alpine-a',
        name: 'Alpine A Tours',
        slug: 'alpine-a',
        status: 'ACTIVE',
        domain: 'book.alpinea.test',
        domainVerifiedAt: new Date(),
        settings: JSON.stringify({
          branding: { agencyName: 'Alpine A Luxury', primaryColor: '#14532d', phone: '+919906000888' },
        }),
      },
    });
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-unverified-b',
        name: 'Unverified B',
        slug: 'unverified-b',
        status: 'ACTIVE',
        domain: 'spoof.unverifiedb.test',
        domainVerifiedAt: null,
      },
    });

    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-shared-1',
        name: 'Marketplace Valley Classic',
        destination: 'Srinagar',
        duration: '4N',
        price: 18000,
        originalPrice: 20000,
        image: '',
        highlights: '[]',
        inclusions: '[]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'All',
        difficulty: 'Easy',
        organizationId: 'kc-primary-dmc',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'VERIFIED',
      },
    });
    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-alpine-storefront',
        name: 'Alpine A Private Powder Tour',
        destination: 'Gulmarg',
        duration: '5N',
        price: 42000,
        originalPrice: 45000,
        image: '',
        highlights: '[]',
        inclusions: '[]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'Winter',
        difficulty: 'Moderate',
        organizationId: 'org-alpine-a',
        visibilityScope: 'STOREFRONT_ONLY',
        moderationStatus: 'VERIFIED',
      },
    });

    // Save custom hero content cleanly for Org A without touching platform hero
    const agentAToken = makeToken('agent', 'u-agent-a', { organizationId: 'org-alpine-a' });
    const saveCms = await reqJson(
      baseUrl,
      'POST',
      '/api/site-content/hero',
      { title: 'Welcome to Alpine A Custom Storefront' },
      agentAToken
    );
    assert.equal(saveCms.status, 200);

    // Public anonymous traffic via verified custom host receives Alpine A hero & Alpine A packages
    const verifiedCms = await reqJson(baseUrl, 'GET', '/api/site-content', undefined, undefined, {
      'x-storefront-host': 'book.alpinea.test',
    });
    assert.equal(verifiedCms.status, 200);
    assert.equal(verifiedCms.body.hero.title, 'Welcome to Alpine A Custom Storefront');

    const verifiedPkgs = await reqJson(baseUrl, 'GET', '/api/packages', undefined, undefined, {
      'x-storefront-host': 'book.alpinea.test',
    });
    assert.equal(verifiedPkgs.status, 200);
    assert.equal(verifiedPkgs.body.length, 1);
    assert.equal(verifiedPkgs.body[0].id, 'pkg-alpine-storefront');

    // Default marketplace traffic never receives cached Org A packages or hero override
    const defaultPkgs = await reqJson(baseUrl, 'GET', '/api/packages');
    assert.equal(defaultPkgs.status, 200);
    assert.equal(defaultPkgs.body.some((p: any) => p.id === 'pkg-alpine-storefront'), false);
    assert.equal(defaultPkgs.body.some((p: any) => p.id === 'pkg-shared-1'), true);

    const defaultCms = await reqJson(baseUrl, 'GET', '/api/site-content');
    assert.equal(defaultCms.status, 200);
    assert.notEqual(defaultCms.body.hero.title, 'Welcome to Alpine A Custom Storefront');

    // Unverified custom host spoofing does NOT resolve Org B storefront
    const unverifiedResolve = await reqJson(baseUrl, 'GET', '/api/organizations/storefronts/resolve', undefined, undefined, {
      'x-storefront-host': 'spoof.unverifiedb.test',
    });
    assert.equal(unverifiedResolve.status, 404);

    // Verified slug storefront resolution succeeds cleanly without secrets
    await inMemoryPrisma.hotel.create({ data: {
      id: 'alpine-property', organizationId: 'org-alpine-a', name: 'Alpine Hotel',
      receptionEmail: 'desk@alpine.test', bankAccountNumber: 'private-account',
    } });
    await inMemoryPrisma.hotel.create({ data: {
      id: 'hidden-property', organizationId: 'org-alpine-a', name: 'Private Hotel', visibilityScope: 'PRIVATE_TENANT',
    } });
    const publicOrg = await reqJson(baseUrl, 'GET', '/api/organizations/org-alpine-a');
    assert.equal(publicOrg.status, 200);
    assert.deepEqual(publicOrg.body.organization.hotels.map((h: any) => h.id), ['alpine-property']);
    const slugResolve = await reqJson(baseUrl, 'GET', '/api/organizations/storefronts/alpine-a');
    assert.equal(slugResolve.status, 200);
    assert.equal(slugResolve.body.storefront.branding.agencyName, 'Alpine A Luxury');
    assert.equal(slugResolve.body.packages.length, 1);
    assert.equal(slugResolve.body.hotels.find((h: any) => h.id === 'alpine-property').name, 'Alpine Hotel');
    assert.doesNotMatch(JSON.stringify(slugResolve.body.hotels), /desk@alpine|private-account|hidden-property/);

    // Scoped sitemap uses verified domain & tenant packages
    const sitemapRes = await reqJson(baseUrl, 'GET', '/sitemap.xml', undefined, undefined, {
      'x-storefront-host': 'book.alpinea.test',
    });
    assert.equal(sitemapRes.status, 200);
    assert.ok(String(sitemapRes.body).includes('https://book.alpinea.test/packages/pkg-alpine-storefront'));
    assert.equal(String(sitemapRes.body).includes('pkg-shared-1'), false);

    // Public itinerary hydrates operator branding from server Inquiry.organization
    await inMemoryPrisma.inquiry.create({
      data: {
        id: 'inq-white-label-1',
        organizationId: 'org-alpine-a',
        customerName: 'Zoya',
        email: 'zoya@example.com',
        phone: '+919900001122',
        destination: 'Gulmarg',
        duration: '5N',
        travelers: '2 Adults',
        budget: '42000',
        accommodation: 'Luxury Chalet',
      },
    });
    const publicItin = await reqJson(baseUrl, 'GET', '/api/inquiries/public/inq-white-label-1');
    assert.equal(publicItin.status, 200);
    assert.equal(publicItin.body.organizationBranding.companyName, 'Alpine A Luxury');
    assert.equal(publicItin.body.organizationBranding.primaryColor, '#14532d');
  });

  it('encrypts MetaPageBinding tokens, verifies signatures, routes by page_id, deduplicates leadgen_id replays, and isolates tenant feeds', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-op-a', name: 'Operator A', slug: 'op-a', status: 'ACTIVE' },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-op-b', name: 'Operator B', slug: 'op-b', status: 'ACTIVE' },
    });

    const agentAToken = makeToken('agent', 'u-op-a', { organizationId: 'org-op-a' });
    const agentBToken = makeToken('agent', 'u-op-b', { organizationId: 'org-op-b' });

    // Bind Meta Page 9988776655 to Operator B with encrypted token (never returned raw)
    const bindRes = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/meta-leads/bindings',
      {
        pageId: '9988776655',
        pageName: 'Kashmir Operator B Ads',
        pageAccessToken: 'EAAB_SECRET_PAGE_TOKEN_XYZ_1234',
        verifyToken: 'op_b_verify_secret',
        routingStrategy: 'ROUND_ROBIN',
        defaultPriceMarginPct: 20,
      },
      agentBToken
    );
    assert.equal(bindRes.status, 201);
    assert.equal(bindRes.body.tokenConfigured, true);
    assert.equal(String(bindRes.body.tokenMasked).includes('EAAB_SECRET'), false);

    // Operator A cannot hijack Operator B's existing pageId
    const hijackRes = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/meta-leads/bindings',
      { pageId: '9988776655', pageAccessToken: 'SPOOF' },
      agentAToken
    );
    assert.equal(hijackRes.status, 403);

    // Per-binding webhook verify handshake works
    const verifyRes = await reqJson(
      baseUrl,
      'GET',
      '/api/webhooks/meta-leads?hub.mode=subscribe&hub.verify_token=op_b_verify_secret&hub.challenge=CHALLENGE_OK'
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body, 'CHALLENGE_OK');

    // Invalid HMAC rejected cleanly with 403
    const webhookPayload = {
      object: 'page',
      entry: [
        {
          id: '9988776655',
          changes: [
            {
              field: 'leadgen',
              value: {
                leadgen_id: 'leadgen_op_b_001',
                page_id: '9988776655',
                form_id: 'form_gulmarg_1',
                full_name: 'Sana Mir',
                phone_number: '+971501122334',
                destination: 'Gulmarg',
                duration: '5 Days',
              },
            },
          ],
        },
      ],
    };

    const badSigRes = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/meta-leads',
      webhookPayload,
      undefined,
      { 'x-hub-signature-256': 'sha256=deadbeefdeadbeefdeadbeefdeadbeef' }
    );
    assert.equal(badSigRes.status, 401);

    // Valid signed Meta webhook routes lead to Operator B & records WebhookEventLog
    const { raw, sig } = signMetaPayload(webhookPayload, process.env.META_APP_SECRET!);
    const okRes = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/meta-leads',
      raw,
      undefined,
      { 'x-hub-signature-256': sig }
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.queued, 1);
    assert.equal(okRes.body.duplicates, 0);

    // Replaying exact leadgen_id deduplicates idempotently (0 new inquiries!)
    const replayRes = await reqJson(
      baseUrl,
      'POST',
      '/api/webhooks/meta-leads',
      raw,
      undefined,
      { 'x-hub-signature-256': sig }
    );
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.queued, 0);
    assert.equal(replayRes.body.duplicates, 1);

    const createdInquiries = await inMemoryPrisma.inquiry.findMany({ where: { externalLeadId: 'leadgen_op_b_001' } });
    assert.equal(createdInquiries.length, 1);
    assert.equal(createdInquiries[0].organizationId, 'org-op-b');
    assert.equal(createdInquiries[0].metaPageId, '9988776655');

    // Operator A cannot see Operator B's Meta leads or webhook events
    const salesAToken = makeToken('sales', 'u-sales-a', { organizationId: 'org-op-a' });
    const salesBToken = makeToken('sales', 'u-sales-b', { organizationId: 'org-op-b' });

    const feedA = await reqJson(baseUrl, 'GET', '/api/webhooks/meta-leads/leads', undefined, salesAToken);
    const feedB = await reqJson(baseUrl, 'GET', '/api/webhooks/meta-leads/leads', undefined, salesBToken);
    assert.equal(feedA.status, 200);
    assert.equal(feedB.status, 200);
    assert.equal(feedA.body.leads.length, 0);
    assert.equal(feedB.body.leads.length, 1);
  });

  it('unifies /api/crm and /api/sales stage transitions behind LeadPipelineService, rejects bogus stages, and removes synthetic flight mocks', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-crm-1', name: 'CRM Org 1', slug: 'crm-org-1', status: 'ACTIVE' },
    });
    await inMemoryPrisma.cab.create({
      data: {
        id: 'cab-crm-real',
        organizationId: 'org-crm-1',
        name: 'Innova Crysta Verified',
        type: 'SUV',
        capacity: 6,
        basePrice: 3600,
        pricePerKm: 24,
        plateNumber: 'JK-01-CRM-77',
        driverName: 'Aijaz Lone',
        driverPhone: '+919906777111',
        isActive: true,
        verificationStatus: 'APPROVED',
      },
    });
    const inquiry = await inMemoryPrisma.inquiry.create({
      data: {
        id: 'inq-pipeline-1',
        organizationId: 'org-crm-1',
        customerName: 'Kabir Sen',
        email: 'kabir@example.com',
        phone: '+919811223344',
        destination: 'Pahalgam',
        duration: '5N',
        travelers: '2 Adults',
        budget: '60000',
        netPrice: 60000,
        leadStage: 'QUOTE_SENT',
        status: 'Ready for Review',
        assignedTo: 'sales-crm-1@test.local',
      },
    });

    const salesToken = makeToken('sales', 'u-sales-crm-1', {
      email: 'sales-crm-1@test.local',
      organizationId: 'org-crm-1',
    });

    // Both /crm and /sales validate pipeline stages strictly (400 on bogus string)
    const bogusCrm = await reqJson(
      baseUrl,
      'PATCH',
      `/api/crm/leads/${inquiry.id}/stage`,
      { leadStage: 'FAKE_ARBITRARY_STAGE' },
      salesToken
    );
    assert.equal(bogusCrm.status, 400);

    const bogusSales = await reqJson(
      baseUrl,
      'PATCH',
      `/api/sales/leads/${inquiry.id}/stage`,
      { stage: 'FAKE_ARBITRARY_STAGE' },
      salesToken
    );
    assert.equal(bogusSales.status, 400);

    // Transition via /api/crm/leads/:id/stage triggers CONFIRMED -> Booked -> real CabReservation + zero synthetic 6E-502 events
    const confirmCrm = await reqJson(
      baseUrl,
      'PATCH',
      `/api/crm/leads/${inquiry.id}/stage`,
      { leadStage: 'CONFIRMED', priority: 'HIGH' },
      salesToken
    );
    assert.equal(confirmCrm.status, 200);
    assert.equal(confirmCrm.body.leadStage, 'CONFIRMED');
    assert.equal(confirmCrm.body.status, 'Booked');

    const cabAlloc = await inMemoryPrisma.cabReservation.findFirst({ where: { inquiryId: inquiry.id } });
    assert.ok(cabAlloc);
    assert.equal(cabAlloc.cabId, 'cab-crm-real');
    assert.equal(cabAlloc.vehicleRegNo, 'JK-01-CRM-77');

    const driverEvents = ioEvents.filter((e) => e.event === 'driver-trip-dispatched');
    assert.ok(driverEvents.length >= 1);
    assert.equal(JSON.stringify(driverEvents).includes('6E-502'), false);
  });
});
