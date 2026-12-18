import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma, ioSpy } from './helpers/testHarness';

const { optionalAuthenticate } = require('../src/middleware/authMiddleware');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const { appCache } = require('../src/lib/cache');
const marketplaceRoutes = require('../src/routes/marketplaceRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@test.local`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  token?: string
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { status: res.status, body: parsed };
}

describe('Phase 4: Consumer Marketplace, Collections, Wishlist & Quote Comparison', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.io = ioSpy;
      next();
    });
    app.use(optionalAuthenticate, tenantMiddleware);
    app.use('/api/marketplace', marketplaceRoutes);
    app.use('/api/packages', packageRoutes);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
    appCache.clear();
  });

  it('serves verified-only /home & paginated /catalog with real zero-review honesty and sanitized /operators/:slug storefronts', async () => {
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-verified-op',
        name: 'Dal Pine Journeys',
        slug: 'dal-pine-journeys',
        status: 'ACTIVE',
        isMarketplaceVerified: true,
        city: 'Srinagar',
        settings: JSON.stringify({
          apiKey: 'SUPER_SECRET_B2B_KEY',
          branding: { agencyName: 'Dal Pine Luxury', operatingSince: '2014' },
        }),
      },
    });

    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-verified-zero-rev',
        name: 'Srinagar Dal & Pahalgam Escape',
        destination: 'Srinagar',
        duration: '4N/5D',
        price: 28500,
        originalPrice: 32000,
        category: 'Holiday Packages',
        image: 'https://images.unsplash.com/photo-1597074866923-dc0589150358?w=800',
        highlights: '["Private Shikara","Boutique Stay"]',
        inclusions: '["Breakfast","Airport Transfers"]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'Spring',
        difficulty: 'Easy',
        rating: 0,
        reviewCount: 0,
        organizationId: 'org-verified-op',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'VERIFIED',
      },
    });

    // Pending or private package MUST never appear in public marketplace catalog
    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-pending-hidden',
        name: 'Unmoderated Pending Package',
        destination: 'Gulmarg',
        duration: '3N/4D',
        price: 15000,
        originalPrice: 18000,
        image: '',
        highlights: '[]',
        inclusions: '[]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'Winter',
        difficulty: 'Easy',
        organizationId: 'org-verified-op',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'PENDING',
      },
    });

    await inMemoryPrisma.vendorListing.create({
      data: {
        id: 'exp-shikara-1',
        vendorId: 'u-v-1',
        organizationId: 'org-verified-op',
        title: 'Sunrise Nigeen Wooden Shikara Trail',
        category: 'ACTIVITY',
        location: 'Srinagar',
        description: 'Quiet dawn backwater shikara.',
        basePrice: 1800,
        images: '["https://images.unsplash.com/photo-1597074866923-dc0589150358?w=600"]',
        amenitiesOrFeatures: '["Local Guide","Kahwa"]',
        verificationStatus: 'VERIFIED',
        visibilityScope: 'MARKETPLACE_SHARED',
        rating: 0,
        reviewCount: 0,
        isActive: true,
      },
    });

    const homeRes = await reqJson(baseUrl, 'GET', '/api/marketplace/home');
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.body.trendingPackages.length, 1);
    assert.equal(homeRes.body.trendingPackages[0].id, 'pkg-verified-zero-rev');
    assert.equal(homeRes.body.trendingPackages[0].rating, null);
    assert.equal(homeRes.body.trendingPackages[0].isNewListing, true);
    assert.equal(homeRes.body.experiences.length, 1);
    assert.equal(homeRes.body.operators.length, 1);
    assert.equal(JSON.stringify(homeRes.body).includes('SUPER_SECRET_B2B_KEY'), false);

    const catRes = await reqJson(baseUrl, 'GET', '/api/marketplace/catalog?tab=packages&destination=Srinagar&page=1&limit=10');
    assert.equal(catRes.status, 200);
    assert.equal(catRes.body.total, 1);
    assert.equal(catRes.body.items[0].id, 'pkg-verified-zero-rev');

    const opRes = await reqJson(baseUrl, 'GET', '/api/marketplace/operators/dal-pine-journeys');
    assert.equal(opRes.status, 200);
    assert.equal(opRes.body.operator.name, 'Dal Pine Luxury');
    assert.equal(opRes.body.packages.length, 1);
    assert.equal(opRes.body.experiences.length, 1);
    assert.equal(JSON.stringify(opRes.body).includes('SUPER_SECRET_B2B_KEY'), false);
  });

  it('persists ownership-isolated Wishlist, merges guest items, deduplicates TripRequests, and restricts Admin Collections + Quote acceptance', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'kc-primary-dmc', name: 'Kashmir Curators Core', slug: 'kashmir-curators', status: 'ACTIVE', isMarketplaceVerified: true },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-op-q1', name: 'Pine Summit Tours', slug: 'pine-summit', status: 'ACTIVE', isMarketplaceVerified: true },
    });

    await inMemoryPrisma.user.create({
      data: { id: 'u-tourist-1', email: 'tourist1@test.local', name: 'Riya Tourist', role: 'user' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-tourist-2', email: 'tourist2@test.local', name: 'Other Tourist', role: 'user' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-agent-q1', email: 'agentq1@test.local', name: 'Op Agent', role: 'agent', organizationId: 'org-op-q1' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-admin-c', email: 'adminc@test.local', name: 'Admin', role: 'admin' },
    });

    const tourist1Token = makeToken('user', 'u-tourist-1', { email: 'tourist1@test.local' });
    const tourist2Token = makeToken('user', 'u-tourist-2', { email: 'tourist2@test.local' });
    const opAgentToken = makeToken('agent', 'u-agent-q1', { organizationId: 'org-op-q1' });
    const adminToken = makeToken('admin', 'u-admin-c');

    // Admin collection RBAC
    const forbidCol = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/admin/collections',
      { slug: 'winter-hero', title: 'Winter Collection', sectionType: 'SEASONAL_BANNER', configJson: {} },
      tourist1Token
    );
    assert.equal(forbidCol.status, 403);

    const okCol = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/admin/collections',
      { slug: 'winter-hero', title: 'Winter Collection', sectionType: 'SEASONAL_BANNER', sortOrder: 1, isActive: true, configJson: { highlight: 'Gulmarg' } },
      adminToken
    );
    assert.equal(okCol.status, 201);

    // Wishlist merge + ownership check
    const mergeRes = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/wishlist/merge',
      { items: [{ itemType: 'PACKAGE', itemId: 'pkg-1', titleSnapshot: 'Royal Dal', priceSnapshot: 24000 }] },
      tourist1Token
    );
    assert.equal(mergeRes.status, 200);
    assert.equal(mergeRes.body.items.length, 1);

    const otherList = await reqJson(baseUrl, 'GET', '/api/marketplace/wishlist', undefined, tourist2Token);
    assert.equal(otherList.status, 200);
    assert.equal(otherList.body.items.length, 0);

    // Quote request + deduplication
    const qReq1 = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/quotes/request',
      {
        customerName: 'Riya Tourist',
        phone: '+919876543210',
        email: 'tourist1@test.local',
        destination: 'Gulmarg',
        duration: '5N/6D',
        adultsCount: 2,
        budget: '50000',
        targetOperatorSlug: 'pine-summit',
        consentAccepted: true,
      },
      tourist1Token
    );
    assert.equal(qReq1.status, 201);
    const inqId = qReq1.body.inquiry.id;

    const qReqDup = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/quotes/request',
      {
        customerName: 'Riya Tourist',
        phone: '+919876543210',
        destination: 'Gulmarg',
        targetOperatorSlug: 'pine-summit',
        consentAccepted: true,
      },
      tourist1Token
    );
    assert.equal(qReqDup.status, 200);
    assert.equal(qReqDup.body.deduplicated, true);

    // Operator submits quote -> Tourist 2 blocked (403) -> Tourist 1 accepts (200)
    const submitQuoteRes = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/inquiries/${inqId}/quotes`,
      { title: 'Gulmarg Powder 5N Proposal', priceInr: 46500, inclusions: ['Ski Gondola', 'Breakfast'] },
      opAgentToken
    );
    assert.equal(submitQuoteRes.status, 201);
    const quoteId = submitQuoteRes.body.quote.id;

    const hijackAccept = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/quotes/${quoteId}/accept`,
      {},
      tourist2Token
    );
    assert.equal(hijackAccept.status, 403);

    const okAccept = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/quotes/${quoteId}/accept`,
      {},
      tourist1Token
    );
    assert.equal(okAccept.status, 200);
    assert.equal(okAccept.body.quote.status, 'ACCEPTED');

    // Consent-gated analytics
    const noConsent = await reqJson(baseUrl, 'POST', '/api/marketplace/analytics/event', {
      eventType: 'SEARCH',
      consentGranted: false,
    });
    assert.equal(noConsent.status, 202);
    assert.equal(noConsent.body.recorded, false);

    const yesConsent = await reqJson(baseUrl, 'POST', '/api/marketplace/analytics/event', {
      eventType: 'SEARCH',
      sessionId: 'sess-test-123',
      consentGranted: true,
      metadata: { tab: 'packages', email: 'should_be_stripped@test.com' },
    });
    assert.equal(yesConsent.status, 201);
    assert.equal(yesConsent.body.recorded, true);
  });
});
