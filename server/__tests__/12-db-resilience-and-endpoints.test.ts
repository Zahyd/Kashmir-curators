import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import express from 'express';
import http from 'node:http';
import {
  startTestServer,
  resetTestState,
  inMemoryPrisma,
  TestServerHandle,
} from './helpers/testHarness';
import {
  buildResilientDatabaseUrl,
  buildPgBossConnectionOptions,
  isTransientDbError,
  normalizeRawPostgresUrl,
  parseValidPostgresUrl,
  resolvePostgresConnectionCandidates,
  withDbRetry,
  checkDatabaseHealthWithClient,
} from '../src/lib/dbResilience';

function makeToken(role = 'user', id = 'tourist-resilience-1') {
  return jwt.sign(
    { id, email: `${id}@kashmircurators.com`, role, name: 'Test Traveler' },
    process.env.JWT_SECRET!
  );
}

describe('DB Connection Resilience & API Endpoint Robustness', () => {
  let srv: TestServerHandle;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    await srv.close();
  });

  beforeEach(() => {
    resetTestState();
  });

  it('tunes Neon PostgreSQL connection strings with connect_timeout, pool_timeout, and sslmode', () => {
    const tunedNeon = buildResilientDatabaseUrl(
      'postgresql://neondb_owner:pass@ep-demo-pooler.ap-southeast-1.aws.neon.tech/neondb'
    );
    assert.ok(tunedNeon);
    const parsed = new URL(tunedNeon!);
    assert.equal(parsed.searchParams.get('connect_timeout'), '30');
    assert.equal(parsed.searchParams.get('pool_timeout'), '30');
    assert.equal(parsed.searchParams.get('sslmode'), 'require');
    assert.equal(parsed.searchParams.get('pgbouncer'), 'true');
    assert.equal(parsed.searchParams.get('connection_limit'), '5');

    assert.equal(
      normalizeRawPostgresUrl(`psql 'postgresql://user:pass@localhost:5432/localdb'`),
      'postgresql://user:pass@localhost:5432/localdb'
    );

    const explicitUrl = buildResilientDatabaseUrl(
      'postgresql://user:pass@localhost:5432/localdb?connect_timeout=10&pool_timeout=15'
    );
    const parsedExplicit = new URL(explicitUrl!);
    assert.equal(parsedExplicit.searchParams.get('connect_timeout'), '10');
    assert.equal(parsedExplicit.searchParams.get('pool_timeout'), '15');
    assert.equal(parsedExplicit.searchParams.get('sslmode'), null);
  });

  it('retries transient P1001/ECONNRESET wake-up failures but rethrows non-transient errors immediately', async () => {
    assert.equal(isTransientDbError({ code: 'P1001' }), true);
    assert.equal(isTransientDbError({ code: 'P1017' }), true);
    assert.equal(isTransientDbError(new Error("Can't reach database server at neon.tech:5432")), true);
    assert.equal(isTransientDbError({ code: 'P2002', message: 'Unique constraint' }), false);

    let attempts = 0;
    const recovered = await withDbRetry(async () => {
      attempts += 1;
      if (attempts < 3) {
        const err = new Error('Server has closed the connection') as Error & { code: string };
        err.code = 'P1017';
        throw err;
      }
      return 'connected';
    }, 3, 5);
    assert.equal(recovered, 'connected');
    assert.equal(attempts, 3);

    let nonTransientAttempts = 0;
    await assert.rejects(async () => {
      await withDbRetry(async () => {
        nonTransientAttempts += 1;
        const err = new Error('Unique constraint failed') as Error & { code: string };
        err.code = 'P2002';
        throw err;
      }, 3, 5);
    }, /Unique constraint/);
    assert.equal(nonTransientAttempts, 1);
  });

  it('reports accurate health and schema readiness from checkDatabaseHealthWithClient', async () => {
    const allTables = [
      'Cab', 'DriverProfile', 'CabReservation', 'CabDispatchOffer', 'DriverPayout', 'DriverSosAlert',
      'InventoryAllotment', 'RateHold', 'InventoryChange', 'ListingSeasonalRate', 'RecoveryProposal',
      'Coupon', 'Cart', 'Invoice', 'Subscription', 'FxRate', 'TeamInvite', 'UserMfa',
      'CabReview', 'DriverReview', 'VendorListingReview', 'ReviewInvitation',
      'SupportTicket', 'SupportMessage', 'SupportAttachment', 'SupplierReliabilityExclusion',
      'SupplierConfirmationToken',
    ];
    const healthy = await checkDatabaseHealthWithClient({
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join('').includes('information_schema.tables')
          ? allTables.map((table_name) => ({ table_name }))
          : [{ '?column?': 1 }],
    });
    assert.equal(healthy.ok, true);
    assert.equal(healthy.schemaReady, true);
    assert.equal(healthy.missingTables, undefined);

    const pendingMigration = await checkDatabaseHealthWithClient({
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join('').includes('information_schema.tables')
          ? allTables.filter((t) => t !== 'InventoryChange').map((table_name) => ({ table_name }))
          : [{ '?column?': 1 }],
    });
    assert.equal(pendingMigration.ok, true);
    assert.equal(pendingMigration.schemaReady, false);
    assert.deepEqual(pendingMigration.missingTables, ['InventoryChange']);

    const unhealthy = await checkDatabaseHealthWithClient({
      $queryRaw: async () => {
        const err = new Error("Can't reach database server") as Error & { code: string };
        err.code = 'P1001';
        throw err;
      },
    });
    assert.equal(unhealthy.ok, false);
    assert.equal(unhealthy.schemaReady, false);
    assert.equal(unhealthy.error, 'Database unavailable (P1001)');
  });

  it('serves /api/bookings/my-trips alias and tolerates malformed legacy JSON booking details', async () => {
    const user = await inMemoryPrisma.user.create({
      data: {
        email: 'legacy-details@example.com',
        name: 'Legacy Traveler',
        role: 'user',
      },
    });
    await inMemoryPrisma.booking.create({
      data: {
        userId: user.id,
        type: 'cab',
        itemName: 'Srinagar Airport Transfer',
        bookingDate: new Date(),
        totalAmount: 1800,
        details: '{not-valid-json',
        status: 'confirmed',
      },
    });

    const userToken = makeToken('user', user.id);
    const myTripsRes = await srv.request('GET', '/api/bookings/my-trips', { token: userToken });
    assert.equal(myTripsRes.status, 200);
    assert.equal(Array.isArray(myTripsRes.body), true);
    assert.equal(myTripsRes.body.length, 1);
    assert.deepEqual(myTripsRes.body[0].details, {});

    const myRes = await srv.request('GET', '/api/bookings/my', { token: userToken });
    assert.equal(myRes.status, 200);
    assert.deepEqual(myRes.body[0].details, {});
  });

  it('rejects malformed or placeholder database hosts like "base" and falls back cleanly for pg-boss', () => {
    assert.equal(parseValidPostgresUrl('base'), null);
    assert.equal(parseValidPostgresUrl('postgresql://user:secret@base/neondb'), null);
    assert.ok(
      parseValidPostgresUrl('postgresql://neondb_owner:pw@ep-demo.aws.neon.tech/neondb?sslmode=require')
    );

    const resolved = resolvePostgresConnectionCandidates([
      { label: 'DATABASE_URL_UNPOOLED', value: 'postgresql://user:supersecret@base/neondb' },
      { label: 'DATABASE_URL', value: 'postgresql://user:pw@ep-demo-pooler.aws.neon.tech/neondb' },
    ]);

    assert.equal(resolved.skipped.length, 1);
    assert.equal(resolved.skipped[0].label, 'DATABASE_URL_UNPOOLED');
    assert.equal(resolved.skipped[0].reason.includes('supersecret'), false);
    assert.equal(resolved.candidates.length, 1);
    assert.equal(resolved.candidates[0].label, 'DATABASE_URL');

    const bossOpts = buildPgBossConnectionOptions(
      'postgresql://user%40mail:p%40ss%231@ep-demo-pooler.aws.neon.tech:5432/neondb?sslmode=require'
    );
    assert.equal(bossOpts.host, 'ep-demo-pooler.aws.neon.tech');
    assert.equal(bossOpts.port, 5432);
    assert.equal(bossOpts.database, 'neondb');
    assert.equal(bossOpts.user, 'user@mail');
    assert.equal(bossOpts.password, 'p@ss#1');
    assert.deepEqual(bossOpts.ssl, { rejectUnauthorized: true });

    const localOpts = buildPgBossConnectionOptions('postgresql://postgres:pw@localhost:5432/kashmir_local');
    assert.equal(localOpts.ssl, false);

    assert.equal(
      isTransientDbError(new Error('Error in PostgreSQL connection: Error { kind: Closed, cause: None }')),
      true
    );
    assert.equal(isTransientDbError(new Error('Booking status is closed')), false);
  });

  it('hardens teamVerifyOtp against brute force, masks public bookings/recent PII, and enforces token lookup/expiry on public hospitality routes', async () => {
    // 1. teamVerifyOtp invalidates OTP after 5 wrong guesses
    await inMemoryPrisma.user.create({
      data: {
        email: 'sec-ops@kashmircurators.com',
        name: 'Sec Ops',
        role: 'operations',
        employeeCode: 'SECOPS1',
      },
    });
    await inMemoryPrisma.verification.create({
      data: {
        identifier: 'SECOPS1',
        value: '741852',
        expiresAt: new Date(Date.now() + 300_000),
      },
    });

    for (let i = 0; i < 4; i++) {
      const attempt = await srv.request('POST', '/api/auth/team-verify-otp', {
        body: { code: 'SECOPS1', otp: '000000' },
      });
      assert.equal(attempt.status, 400);
    }
    const fifthAttempt = await srv.request('POST', '/api/auth/team-verify-otp', {
      body: { code: 'SECOPS1', otp: '000000' },
    });
    assert.equal(fifthAttempt.status, 429);

    // Original valid OTP is now invalidated
    const postLockoutValid = await srv.request('POST', '/api/auth/team-verify-otp', {
      body: { code: 'SECOPS1', otp: '741852' },
    });
    assert.equal(postLockoutValid.status, 400);

    // 2. Public /api/bookings/recent is fully anonymized (zero names, item names, or raw DB IDs)
    const traveler = await inMemoryPrisma.user.create({
      data: {
        email: 'aarav.kapoor@example.com',
        name: 'Aarav Kapoor',
        role: 'user',
      },
    });
    const recentBooking = await inMemoryPrisma.booking.create({
      data: {
        userId: traveler.id,
        type: 'hotel',
        itemName: 'Taj Dal View',
        bookingDate: new Date(),
        totalAmount: 24000,
        details: JSON.stringify({ travelers: '2' }),
        status: 'confirmed',
      },
    });
    const recentRes = await srv.request('GET', '/api/bookings/recent');
    assert.equal(recentRes.status, 200);
    assert.ok(recentRes.body.length >= 1);
    const serializedRecent = JSON.stringify(recentRes.body);
    assert.equal(serializedRecent.includes('Kapoor'), false);
    assert.equal(serializedRecent.includes('Aarav'), false);
    assert.equal(serializedRecent.includes('Aara***'), false);
    assert.equal(serializedRecent.includes('Taj Dal View'), false);
    assert.equal(serializedRecent.includes(recentBooking.id), false);
    assert.ok(String(recentRes.body[0].id).startsWith('anon-'));

    // 3. Public hospitality portal requires secureToken when set, masks guestPhone, and enforces 410 on expiry
    const hotel = await inMemoryPrisma.hotel.create({
      data: {
        name: 'Khyber Palace',
        location: 'Gulmarg',
        starRating: 5,
        pricePerNight: 28000,
        image: '/khyber.jpg',
        description: 'Luxury',
        amenities: '[]',
        roomTypes: '[]',
      },
    });
    const resRecord = await inMemoryPrisma.hotelReservation.create({
      data: {
        hotelId: hotel.id,
        guestName: 'Ananya Sharma',
        guestPhone: '+919876543210',
        checkIn: new Date(Date.now() + 86400_000),
        checkOut: new Date(Date.now() + 3 * 86400_000),
        roomType: 'Suite',
        roomsCount: 1,
        mealPlan: 'MAP',
        secureToken: 'tok-strict-lookup-991',
        tokenExpiresAt: new Date(Date.now() + 86400_000),
      },
    });

    // UUID guessing blocked when secureToken exists
    const uuidLookup = await srv.request('GET', `/api/hospitality/public/${resRecord.id}`);
    assert.equal(uuidLookup.status, 404);

    // Valid token succeeds with masked phone
    const tokenLookup = await srv.request('GET', `/api/hospitality/public/${resRecord.secureToken}`);
    assert.equal(tokenLookup.status, 200);
    assert.equal(tokenLookup.body.guestPhone, '+91****3210');

    // Expired token returns 410 on GET and reject/clarification
    await inMemoryPrisma.hotelReservation.update({
      where: { id: resRecord.id },
      data: { tokenExpiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredGet = await srv.request('GET', `/api/hospitality/public/${resRecord.secureToken}`);
    assert.equal(expiredGet.status, 410);
    const expiredReject = await srv.request('POST', `/api/hospitality/public/${resRecord.secureToken}/reject`, {
      body: { reason: 'Late response' },
    });
    assert.equal(expiredReject.status, 410);
  });

  it('verifies Meta webhook HMAC signatures, avoids orphan user binding on Razorpay webhooks, and stores CMS revisions in PostgreSQL', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const metaLeadRoutes = require('../src/routes/metaLeadRoutes').default;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { handleRazorpayWebhook } = require('../src/controllers/paymentController');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const {
      saveSiteContentSection,
      getRevisions,
      revertRevision,
    } = require('../src/controllers/siteContentController');

    const prevMetaSecret = process.env.META_APP_SECRET;
    process.env.META_APP_SECRET = 'test_meta_app_secret_123';

    const miniApp = express();
    miniApp.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    miniApp.use('/meta', metaLeadRoutes);
    miniApp.post('/razorpay-webhook', handleRazorpayWebhook);

    const miniServer = http.createServer(miniApp);
    await new Promise<void>((resolve) => miniServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (miniServer.address() as any).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      // Missing signature -> 401
      const noSig = await fetch(`${base}/meta`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ object: 'page', entry: [] }),
      });
      assert.equal(noSig.status, 401);

      // Valid HMAC SHA-256 signature -> 200
      const rawPayload = JSON.stringify({ object: 'page', entry: [] });
      const validSig =
        'sha256=' +
        crypto.createHmac('sha256', process.env.META_APP_SECRET!).update(rawPayload).digest('hex');
      const okSig = await fetch(`${base}/meta`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': validSig },
        body: rawPayload,
      });
      assert.equal(okSig.status, 200);

      // Unlinked Razorpay webhook returns 202 without binding to unrelated first user
      await inMemoryPrisma.user.create({
        data: { email: 'unrelated-admin@example.com', name: 'Unrelated Admin', role: 'admin' },
      });
      const prevRazorSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
      process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret';
      const webhookBody = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_orphan_999', order_id: 'ord_missing_999', amount: 50000 } } },
      });
      const rzpSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(webhookBody)
        .digest('hex');

      const orphanRes = await fetch(`${base}/razorpay-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': rzpSig },
        body: webhookBody,
      });
      assert.equal(orphanRes.status, 202);
      const orphanJson = (await orphanRes.json()) as any;
      assert.equal(orphanJson.status, 'unlinked');
      assert.equal((await inMemoryPrisma.booking.findMany()).length, 0);
      if (prevRazorSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET = prevRazorSecret;

      // CMS revision history persists in SiteContent table and reverts cleanly
      const makeMockRes = () => {
        let out: any = null;
        return {
          status() {
            return this;
          },
          json(data: any) {
            out = data;
            return this;
          },
          getOut: () => out,
        } as any;
      };
      await saveSiteContentSection(
        { params: { sectionKey: 'hero' }, body: { title: 'Version One Title' } } as any,
        makeMockRes()
      );
      await saveSiteContentSection(
        { params: { sectionKey: 'hero' }, body: { title: 'Version Two Title' } } as any,
        makeMockRes()
      );
      const revRes = makeMockRes();
      await getRevisions({} as any, revRes);
      const revisions = revRes.getOut();
      assert.ok(Array.isArray(revisions) && revisions.length >= 1);
      const revRow = await inMemoryPrisma.siteContent.findFirst({ where: { sectionKey: '__cms_revisions' } });
      assert.ok(revRow);
      const revertOut = makeMockRes();
      await revertRevision({ body: { revisionId: revisions[0].id } } as any, revertOut);
      assert.equal(revertOut.getOut().success, true);

      // Live landing summary aggregates active DB inventory cleanly & /api/agents/plans exposes canonical tier limits
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getLandingLiveSummary } = require('../src/controllers/siteContentController');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getAgentPlans } = require('../src/controllers/agentController');

      await inMemoryPrisma.package.create({
        data: {
          name: 'Test Alpine Escape',
          destination: 'Gulmarg',
          duration: '4N/5D',
          price: 21000,
          originalPrice: 25000,
          rating: 4.8,
          reviewCount: 10,
          image: 'https://example.com/pkg.jpg',
          highlights: '["Gondola"]',
          inclusions: '["Stay"]',
          exclusions: '[]',
          itinerary: '[]',
          bestSeason: 'Winter',
          difficulty: 'Easy',
          isActive: true,
        },
      });
      await inMemoryPrisma.hotel.create({
        data: {
          name: 'Test Nigeen Heritage',
          location: 'Srinagar',
          starRating: 5,
          rating: 4.9,
          pricePerNight: 5500,
          image: 'https://example.com/h.jpg',
          description: 'Heritage houseboat',
          amenities: '[]',
          roomTypes: '[]',
          isActive: true,
        },
      });
      await inMemoryPrisma.travelAdvisory.create({
        data: {
          location: 'NH44',
          status: 'Open',
          severity: 'NORMAL',
          message: 'Smooth traffic',
        },
      });

      const liveOut = makeMockRes();
      await getLandingLiveSummary({} as any, liveOut);
      const summary = liveOut.getOut();
      assert.equal(summary.packagesCount, 1);
      assert.equal(summary.hotelsCount, 1);
      assert.equal(summary.minPackagePrice, 21000);
      assert.equal(summary.minHotelPrice, 5500);
      assert.ok(Array.isArray(summary.advisories) && summary.advisories.length === 1);

      const plansOut = makeMockRes();
      await getAgentPlans({} as any, plansOut);
      const plansPayload = plansOut.getOut();
      assert.ok(Array.isArray(plansPayload.plans) && plansPayload.plans.length === 3);
      const starter = plansPayload.plans.find((p: any) => p.code === 'STARTER');
      assert.equal(starter.leadLimitPerMonth, 15);
    } finally {
      if (prevMetaSecret === undefined) delete process.env.META_APP_SECRET;
      else process.env.META_APP_SECRET = prevMetaSecret;
      await new Promise<void>((resolve) => miniServer.close(() => resolve()));
    }
  });
});
