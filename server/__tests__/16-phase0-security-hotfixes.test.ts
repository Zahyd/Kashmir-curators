import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma, ioSpy } from './helpers/testHarness';
import { sanitizeCsvCell, buildCsvRow } from '../src/lib/csvUtils';
import { extractTenantId, DEFAULT_TENANT_ID, ensureDefaultOrganization } from '../src/lib/tenant';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const { centralizedErrorHandler } = require('../src/middleware/errorHandler');
const { handleStripeWebhook } = require('../src/controllers/paymentController');
const { notificationService } = require('../src/services/notificationService');
const authRoutes = require('../src/routes/authRoutes').default;
const userRoutes = require('../src/routes/userRoutes').default;
const organizationRoutes = require('../src/routes/organizationRoutes').default;
const agentRoutes = require('../src/routes/agentRoutes').default;
const vendorRoutes = require('../src/routes/vendorRoutes').default;
const driverRoutes = require('../src/routes/driverRoutes').default;
const bookingRoutes = require('../src/routes/bookingRoutes').default;
const crmRoutes = require('../src/routes/crmRoutes').default;
const paymentRoutes = require('../src/routes/paymentRoutes').default;
const whatsappRoutes = require('../src/routes/whatsappRoutes').default;
const metaLeadRoutes = require('../src/routes/metaLeadRoutes').default;
const hotelReservationRoutes = require('../src/routes/hotelReservationRoutes').default;
const portalAccessRoutes = require('../src/routes/portalAccessRoutes').default;

function signToken(user: {
  id: string;
  email: string;
  role: string;
  name?: string;
  organizationId?: string | null;
  sessionVersion?: number;
}) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name || user.id,
      organizationId: user.organizationId ?? null,
      sessionVersion: user.sessionVersion ?? 0,
    },
    process.env.JWT_SECRET!
  );
}

describe('Phase 0 Security, Tenant Isolation, Financial & Webhook Integrity', () => {
  let server: http.Server;
  let baseUrl = '';

  async function reqJson(
    method: string,
    urlPath: string,
    options: {
      body?: any;
      rawBody?: string;
      token?: string;
      headers?: Record<string, string>;
    } = {}
  ) {
    const headers: Record<string, string> = {
      ...(options.headers || {}),
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.body !== undefined || options.rawBody !== undefined) {
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      ...(options.rawBody !== undefined
        ? { body: options.rawBody }
        : options.body !== undefined
          ? { body: JSON.stringify(options.body) }
          : {}),
    });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // plain text / csv
    }
    return { status: res.status, headers: res.headers, body: parsed, rawText: text };
  }

  before(async () => {
    const app = express();
    app.set('io', ioSpy);
    app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use(tenantMiddleware);
    app.use((req: any, _res, next) => {
      req.io = ioSpy;
      next();
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/users', userRoutes);
    app.use('/api/organizations', organizationRoutes);
    app.use('/api/agents', agentRoutes);
    app.use('/api/vendors', vendorRoutes);
    app.use('/api/driver', driverRoutes);
    app.use('/api/bookings', bookingRoutes);
    app.use('/api/crm', crmRoutes);
    app.use('/api/payments', paymentRoutes);
    app.use('/api/whatsapp', whatsappRoutes);
    app.use('/api/webhooks/meta-leads', metaLeadRoutes);
    app.use('/api/hospitality', hotelReservationRoutes);
    app.use('/api/portal-keys', portalAccessRoutes);
    app.use(centralizedErrorHandler);

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    (server as any)?.closeAllConnections?.();
  });

  beforeEach(async () => {
    resetTestState();
    await ensureDefaultOrganization();
  });

  it('prevents unauthenticated and org-bound tenant spoofing, stats leaks, and self-service tier escalation', async () => {
    const orgA = await inMemoryPrisma.organization.create({
      data: {
        name: 'Saffron Stays',
        slug: 'saffron-stays',
        type: 'AGENCY',
        email: 'ops@saffronstays.test',
        phone: '+919906001122',
        address: 'Boulevard Road, Srinagar',
        settings: JSON.stringify({ planLimit: 50, webhookSecret: 'sec-123' }),
      },
    });
    const orgB = await inMemoryPrisma.organization.create({
      data: { name: 'Pine Crest', slug: 'pine-crest', type: 'AGENCY' },
    });

    const memberA = await inMemoryPrisma.user.create({
      data: { email: 'owner@saffron.test', name: 'Owner A', role: 'agent', organizationId: orgA.id },
    });
    const tokenA = signToken(memberA);
    const superAdmin = await inMemoryPrisma.user.create({
      data: { email: 'root@kashmircurators.com', name: 'Root', role: 'admin', organizationId: null },
    });
    const superAdminToken = signToken(superAdmin);

    // Unauthenticated caller spoofing x-tenant-id is pinned to DEFAULT_TENANT_ID
    assert.equal(extractTenantId({ headers: { 'x-tenant-id': orgA.id } } as any), DEFAULT_TENANT_ID);
    const currentAnon = await reqJson('GET', '/api/organizations/current', {
      headers: { 'x-tenant-id': orgA.id },
    });
    assert.equal(currentAnon.status, 200);
    assert.equal(currentAnon.body.organization.id, DEFAULT_TENANT_ID);

    // Org-bound admin cannot pivot to foreign tenant; platform admin can
    assert.equal(
      extractTenantId({ headers: { 'x-tenant-id': orgB.id }, user: { role: 'admin', organizationId: orgA.id } } as any),
      orgA.id
    );
    assert.equal(
      extractTenantId({ headers: { 'x-tenant-id': orgB.id }, user: { role: 'admin', organizationId: null } } as any),
      orgB.id
    );

    // Stats endpoint requires auth + matching tenant
    const statsAnon = await reqJson('GET', `/api/organizations/${orgA.id}/stats`);
    assert.equal(statsAnon.status, 401);
    const statsCross = await reqJson('GET', `/api/organizations/${orgB.id}/stats`, { token: tokenA });
    assert.equal(statsCross.status, 403);
    const statsOwn = await reqJson('GET', `/api/organizations/${orgA.id}/stats`, { token: tokenA });
    assert.equal(statsOwn.status, 200);

    // Public organization detail redacts secrets while own member / superadmin receives full details
    const pubDetail = await reqJson('GET', `/api/organizations/${orgA.id}`);
    assert.equal(pubDetail.status, 200);
    assert.equal(pubDetail.body.organization.email, undefined);
    assert.equal(pubDetail.body.organization.phone, undefined);
    assert.equal(pubDetail.body.organization.settings, undefined);

    const adminDetail = await reqJson('GET', `/api/organizations/${orgA.id}`, { token: superAdminToken });
    assert.equal(adminDetail.status, 200);
    assert.equal(adminDetail.body.organization.email, 'ops@saffronstays.test');

    // Member cannot escalate tier/status/domain via PATCH, and non-branding settings survive branding edits
    const privPatch = await reqJson('PATCH', `/api/organizations/${orgA.id}`, {
      token: tokenA,
      body: { tier: 'ENTERPRISE', status: 'ACTIVE', domain: 'evil.com' },
    });
    assert.equal(privPatch.status, 403);

    const brandingPatch = await reqJson('PATCH', `/api/organizations/${orgA.id}`, {
      token: tokenA,
      body: {
        settings: {
          branding: { primaryColor: '#1B4332' },
          planLimit: 9999,
        },
      },
    });
    assert.equal(brandingPatch.status, 200);
    const savedOrg = await inMemoryPrisma.organization.findUnique({ where: { id: orgA.id } });
    const parsedSettings = JSON.parse(savedOrg.settings);
    assert.equal(parsedSettings.planLimit, 50);
    assert.equal(parsedSettings.branding?.primaryColor, '#1B4332');

    // Already org-bound non-staff user cannot spawn additional organizations
    const dupOrgCreate = await reqJson('POST', '/api/organizations', {
      token: tokenA,
      body: { name: 'Shadow Agency', type: 'AGENCY', tier: 'ENTERPRISE' },
    });
    assert.equal(dupOrgCreate.status, 403);
  });

  it('enforces sessionVersion revocation, strict missing-DB-user rejection, Google OAuth checks, and fail-closed partner guards', async () => {
    const admin = await inMemoryPrisma.user.create({
      data: { email: 'admin-sec@kashmir.com', name: 'Admin', role: 'admin', organizationId: null },
    });
    const adminToken = signToken(admin);

    const partnerUser = await inMemoryPrisma.user.create({
      data: { email: 'pending-agent@agency.test', name: 'Pending Agent', role: 'agent', sessionVersion: 0 },
    });
    const v0Token = signToken(partnerUser);

    // 1. Agent without AgentProfile gets 403 on workspace routes
    const missingProfileStats = await reqJson('GET', '/api/agents/stats', { token: v0Token });
    assert.equal(missingProfileStats.status, 403);

    await inMemoryPrisma.agentProfile.create({
      data: { userId: partnerUser.id, companyName: 'Test Co', agentCode: 'KC-P0-1', status: 'PENDING' },
    });
    const pendingProfileStats = await reqJson('GET', '/api/agents/stats', { token: v0Token });
    assert.equal(pendingProfileStats.status, 403);

    // 2. Vendor without verified Supplier gets 403 on vendor operational routes
    const vendorUser = await inMemoryPrisma.user.create({
      data: { email: 'pending-vendor@stays.test', name: 'Pending Vendor', role: 'vendor' },
    });
    const vendorToken = signToken(vendorUser);
    const missingSupplierRes = await reqJson('GET', '/api/vendors/bookings', { token: vendorToken });
    assert.equal(missingSupplierRes.status, 403);

    // 3. Role change increments sessionVersion and revokes older JWTs immediately
    const roleChangeRes = await reqJson('PATCH', `/api/users/${partnerUser.id}`, {
      token: adminToken,
      body: { role: 'user' },
    });
    assert.equal(roleChangeRes.status, 200);

    const revokedMe = await reqJson('GET', '/api/auth/me', { token: v0Token });
    assert.equal(revokedMe.status, 401);

    const updatedUser = await inMemoryPrisma.user.findUnique({ where: { id: partnerUser.id } });
    assert.equal(updatedUser.sessionVersion, 1);
    const v1Token = signToken(updatedUser);
    const activeMe = await reqJson('GET', '/api/auth/me', { token: v1Token });
    assert.equal(activeMe.status, 200);

    // 4. Password recovery OTP rotation also bumps sessionVersion and invalidates prior JWTs
    let capturedRecoveryCode = '';
    const origSendEmail = notificationService.sendCustomerEmail;
    notificationService.sendCustomerEmail = async (_to: string, _subj: string, html: string) => {
      const m = String(html).match(/>(\d{6})</);
      if (m) capturedRecoveryCode = m[1];
      return true;
    };
    try {
      const forgotRes = await reqJson('POST', '/api/auth/forgot-password', {
        body: { email: partnerUser.email },
      });
      assert.equal(forgotRes.status, 200);
      assert.match(capturedRecoveryCode, /^\d{6}$/);

      const resetRes = await reqJson('POST', '/api/auth/reset-password', {
        body: { email: partnerUser.email, code: capturedRecoveryCode, newPassword: 'StrongPassword99!' },
      });
      assert.equal(resetRes.status, 200);
    } finally {
      notificationService.sendCustomerEmail = origSendEmail;
    }
    const postResetMe = await reqJson('GET', '/api/auth/me', { token: v1Token });
    assert.equal(postResetMe.status, 401);

    // 5. STRICT_DB_USER_LOOKUP rejects deleted/unknown user IDs even if JWT is validly signed
    process.env.STRICT_DB_USER_LOOKUP = 'true';
    try {
      const ghostToken = signToken({ id: 'ghost-deleted-id', email: 'ghost@test.com', role: 'admin' });
      const ghostRes = await reqJson('GET', '/api/auth/me', { token: ghostToken });
      assert.equal(ghostRes.status, 401);
    } finally {
      delete process.env.STRICT_DB_USER_LOOKUP;
    }

    // 6. Google OAuth rejects wrong audience / unverified email cleanly
    const origFetch = global.fetch;
    const origClientId = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = 'expected-client-id.apps.googleusercontent.com';
    global.fetch = (async (url: any, init?: any) => {
      if (String(url).includes('oauth2.googleapis.com/tokeninfo')) {
        return new Response(
          JSON.stringify({
            aud: 'attacker-client-id.apps.googleusercontent.com',
            email: 'victim@example.com',
            email_verified: 'true',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return origFetch(url, init);
    }) as any;
    try {
      const badAudRes = await reqJson('POST', '/api/auth/google-login', {
        body: { accessToken: 'fake-access-token' },
      });
      assert.equal(badAudRes.status, 401);
    } finally {
      global.fetch = origFetch;
      if (origClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = origClientId;
    }
  });

  it('scopes vendor bookings, forces PENDING moderation on new vendor listings, and enforces balance-checked payouts', async () => {
    const orgA = await inMemoryPrisma.organization.create({
      data: { name: 'Vendor A Org', slug: 'vendor-a-org', type: 'HOTEL_OPERATOR' },
    });
    const orgB = await inMemoryPrisma.organization.create({
      data: { name: 'Vendor B Org', slug: 'vendor-b-org', type: 'HOTEL_OPERATOR' },
    });

    const vendorA = await inMemoryPrisma.user.create({
      data: { email: 'vendor-a@hotel.test', name: 'Vendor A', role: 'vendor', organizationId: orgA.id },
    });
    await inMemoryPrisma.supplier.create({
      data: {
        userId: vendorA.id,
        companyName: 'Hotel A',
        email: vendorA.email,
        phone: '999',
        verificationStatus: 'VERIFIED',
      },
    });
    const vendorAToken = signToken(vendorA);

    const vendorUnlinked = await inMemoryPrisma.user.create({
      data: { email: 'unlinked@hotel.test', name: 'Unlinked Vendor', role: 'vendor' },
    });
    await inMemoryPrisma.supplier.create({
      data: {
        userId: vendorUnlinked.id,
        companyName: 'NoHotel Co',
        email: vendorUnlinked.email,
        phone: '888',
        verificationStatus: 'VERIFIED',
      },
    });
    const unlinkedToken = signToken(vendorUnlinked);

    const hotelA = await inMemoryPrisma.hotel.create({
      data: {
        name: 'Gulmarg Cedar Villa',
        location: 'Gulmarg',
        starRating: 5,
        pricePerNight: 12000,
        image: '/a.jpg',
        description: 'A',
        amenities: '[]',
        roomTypes: '[]',
        contactEmail: vendorA.email,
        organizationId: orgA.id,
      },
    });
    const hotelB = await inMemoryPrisma.hotel.create({
      data: {
        name: 'Foreign Secret Lodge',
        location: 'Pahalgam',
        starRating: 5,
        pricePerNight: 15000,
        image: '/b.jpg',
        description: 'B',
        amenities: '[]',
        roomTypes: '[]',
        contactEmail: 'other@hotel.test',
        organizationId: orgB.id,
      },
    });

    await inMemoryPrisma.hotelReservation.create({
      data: {
        bookingRef: 'KC-RES-A1',
        secureToken: 'private-reception-link',
        guestIdNumber: 'private-id-number',
        hotelId: hotelA.id,
        hotelName: hotelA.name,
        guestName: 'Guest A',
        checkIn: new Date(),
        checkOut: new Date(),
        roomType: 'Deluxe',
        totalAmount: 10000,
        hotelDues: 10000,
        status: 'Confirmed',
        organizationId: orgA.id,
      },
    });
    await inMemoryPrisma.hotelReservation.create({
      data: {
        bookingRef: 'KC-RES-B1',
        hotelId: hotelB.id,
        hotelName: hotelB.name,
        guestName: 'Secret Guest B',
        checkIn: new Date(),
        checkOut: new Date(),
        roomType: 'Suite',
        totalAmount: 25000,
        hotelDues: 25000,
        status: 'Confirmed',
        organizationId: orgB.id,
      },
    });

    // Cross-tenant isolation in GET /api/vendors/bookings
    const bookingsRes = await reqJson('GET', '/api/vendors/bookings', { token: vendorAToken });
    assert.equal(bookingsRes.status, 200);
    assert.equal(bookingsRes.body.reservations.length, 1);
    assert.equal(bookingsRes.body.reservations[0].hotelId, hotelA.id);
    assert.equal(bookingsRes.body.reservations[0].secureToken, undefined);
    assert.equal(bookingsRes.body.reservations[0].guestIdNumber, undefined);
    const stats = await reqJson('GET', '/api/vendors/stats', { token: vendorAToken });
    assert.equal(stats.status, 200);
    assert.equal(stats.body.recentBookings[0].hotelId, hotelA.id);
    assert.equal(stats.body.recentBookings[0].secureToken, undefined);

    // Creating a vendor listing ignores client status override and forces PENDING moderation
    const listingRes = await reqJson('POST', '/api/vendors/listings', {
      token: vendorAToken,
      body: {
        title: 'Shikara Sunrise Tour',
        category: 'ACTIVITY',
        location: 'Dal Lake',
        basePrice: 2500,
        verificationStatus: 'VERIFIED',
      },
    });
    assert.equal(listingRes.status, 201);
    assert.equal(listingRes.body.verificationStatus, 'PENDING');

    // Unlinked vendor cannot hijack hotelA or any global hotel for payout
    const noHotelPayout = await reqJson('POST', '/api/vendors/payout-request', {
      token: unlinkedToken,
      body: { amount: 1000, hotelId: hotelA.id },
    });
    assert.equal(noHotelPayout.status, 400);

    // Balance-checked vendor payout: > ₹10,000 fails, ₹6,000 succeeds, then > remaining ₹4,000 fails
    const overdrawRes = await reqJson('POST', '/api/vendors/payout-request', {
      token: vendorAToken,
      body: { amount: 15000, hotelId: hotelA.id },
    });
    assert.equal(overdrawRes.status, 400);

    const okPayoutRes = await reqJson('POST', '/api/vendors/payout-request', {
      token: vendorAToken,
      body: { amount: 6000, hotelId: hotelA.id },
    });
    assert.equal(okPayoutRes.status, 201);

    const secondOverdrawRes = await reqJson('POST', '/api/vendors/payout-request', {
      token: vendorAToken,
      body: { amount: 5000, hotelId: hotelA.id },
    });
    assert.equal(secondOverdrawRes.status, 400);
  });

  it('prevents driver cross-tenant hijacking, double-credit trip replay, and concurrent payout overdraft races', async () => {
    const orgA = await inMemoryPrisma.organization.create({
      data: { name: 'Fleet A', slug: 'fleet-a', type: 'FLEET_PARTNER' },
    });
    const orgB = await inMemoryPrisma.organization.create({
      data: { name: 'Fleet B', slug: 'fleet-b', type: 'FLEET_PARTNER' },
    });

    const driverUserA = await inMemoryPrisma.user.create({
      data: { email: 'drv-a@fleet.test', name: 'Driver A', role: 'driver', organizationId: orgA.id },
    });
    const dpA = await inMemoryPrisma.driverProfile.create({
      data: {
        userId: driverUserA.id,
        licenseNumber: 'JK01-P0-A1',
        vehicleRegNo: 'JK01-AA-1111',
        status: 'AVAILABLE',
        approvalStatus: 'APPROVED',
        availableBalance: 2000,
        earnings: 2000,
        upiId: 'drivera@okaxis',
        organizationId: orgA.id,
      },
    });
    const drvAToken = signToken(driverUserA);

    const resA = await inMemoryPrisma.cabReservation.create({
      data: {
        bookingRef: 'CAB-A-1',
        pickupLocation: 'SXR Airport',
        dropLocation: 'Gulmarg',
        tripType: 'airport',
        totalCost: 3000,
        offeredFare: 3000,
        status: 'IN_PROGRESS',
        driverProfileId: dpA.id,
        organizationId: orgA.id,
      },
    });
    const resB = await inMemoryPrisma.cabReservation.create({
      data: {
        bookingRef: 'CAB-B-1',
        pickupLocation: 'Pahalgam',
        dropLocation: 'Srinagar',
        tripType: 'outstation',
        totalCost: 4000,
        offeredFare: 4000,
        status: 'SEARCHING',
        organizationId: orgB.id,
      },
    });

    // Cross-tenant cockpit isolation and cross-tenant accept denial
    const cockpitRes = await reqJson('GET', '/api/driver/cockpit-state', { token: drvAToken });
    assert.equal(cockpitRes.status, 200);
    assert.equal(cockpitRes.body.openRequests.some((r: any) => r.reservationId === resB.id), false);

    const crossAccept = await reqJson('POST', `/api/driver/bookings/${resB.id}/accept`, {
      token: drvAToken,
      body: { message: 'Hijack' },
    });
    assert.equal(crossAccept.status, 403);

    // Completing the same trip twice credits earnings strictly once (2000 + 3000 = 5000)
    const comp1 = await reqJson('POST', `/api/driver/bookings/${resA.id}/transition`, {
      token: drvAToken,
      body: { stage: 'COMPLETED' },
    });
    assert.equal(comp1.status, 200);

    const comp2 = await reqJson('POST', `/api/driver/bookings/${resA.id}/transition`, {
      token: drvAToken,
      body: { stage: 'COMPLETED' },
    });
    assert.equal(comp2.status, 200);

    const profileAfterReplay = await inMemoryPrisma.driverProfile.findUnique({ where: { id: dpA.id } });
    assert.equal(profileAfterReplay.availableBalance, 5000);
    assert.equal(profileAfterReplay.earnings, 5000);

    // Concurrent payout race for full ₹5,000 allows strictly one withdrawal and blocks the second
    const [p1, p2] = await Promise.all([
      reqJson('POST', '/api/driver/payout', { token: drvAToken, body: { amount: 5000 } }),
      reqJson('POST', '/api/driver/payout', { token: drvAToken, body: { amount: 5000 } }),
    ]);
    const statuses = [p1.status, p2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 400]);

    const finalProfile = await inMemoryPrisma.driverProfile.findUnique({ where: { id: dpA.id } });
    assert.equal(finalProfile.availableBalance, 0);
  });

  it('keeps payment request GET read-only, verifies checkout HMAC & replays, and enforces webhook allowlists', async () => {
    const inquiry = await inMemoryPrisma.inquiry.create({
      data: {
        customerName: 'Zoya Khan',
        email: 'zoya@test.com',
        phone: '+919800001122',
        destination: 'Pahalgam',
        duration: '4 Days',
        travelers: '2',
        budget: '50000',
        accommodation: '5*',
        netPrice: 45000,
      },
    });
    await inMemoryPrisma.transactionLedger.create({
      data: {
        bookingId: inquiry.id,
        amount: 45000,
        type: 'PAYMENT_LINK_GENERATED',
        paymentId: 'pay_req_phase0_1',
        orderId: 'order_phase0_1',
        description: 'Hosted checkout link',
      },
    });

    const origSecret = process.env.RAZORPAY_KEY_SECRET;
    const origKeyId = process.env.RAZORPAY_KEY_ID;
    const origWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_123';
    delete process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_wh_secret_123';

    try {
      const { signPaymentRequestToken } = require('../src/lib/paymentLinkToken');
      const reqToken = signPaymentRequestToken('pay_req_phase0_1');

      // Unsigned GET /api/payments/request/:paymentId is blocked with 403
      const unsignedGet = await reqJson('GET', '/api/payments/request/pay_req_phase0_1');
      assert.equal(unsignedGet.status, 403);

      // Signed GET /api/payments/request/:paymentId is strictly read-only (must NOT create CREDIT entries)
      const getReq = await reqJson('GET', `/api/payments/request/pay_req_phase0_1?t=${encodeURIComponent(reqToken)}`);
      assert.equal(getReq.status, 200);
      assert.equal(getReq.body.amount, 45000);
      const creditsBeforeVerify = await inMemoryPrisma.transactionLedger.findMany({
        where: { bookingId: inquiry.id, type: 'CREDIT' },
      });
      assert.equal(creditsBeforeVerify.length, 0);

      // Tampered checkout signature fails
      const badVerify = await reqJson('POST', '/api/payments/request/pay_req_phase0_1/verify', {
        body: {
          token: reqToken,
          razorpay_order_id: 'order_phase0_1',
          razorpay_payment_id: 'pay_real_100',
          razorpay_signature: 'deadbeef',
        },
      });
      assert.equal(badVerify.status, 400);

      // Valid HMAC checkout signature credits once and stays idempotent on replay
      const validSig = crypto
        .createHmac('sha256', 'rzp_test_secret_123')
        .update('order_phase0_1|pay_real_100')
        .digest('hex');
      const okVerify = await reqJson('POST', '/api/payments/request/pay_req_phase0_1/verify', {
        body: {
          token: reqToken,
          razorpay_order_id: 'order_phase0_1',
          razorpay_payment_id: 'pay_real_100',
          razorpay_signature: validSig,
        },
      });
      assert.equal(okVerify.status, 200);
      assert.equal(okVerify.body.status, 'confirmed');

      const replayVerify = await reqJson('POST', '/api/payments/request/pay_req_phase0_1/verify', {
        body: {
          token: reqToken,
          razorpay_order_id: 'order_phase0_1',
          razorpay_payment_id: 'pay_real_100',
          razorpay_signature: validSig,
        },
      });
      assert.equal(replayVerify.status, 200);
      assert.equal(replayVerify.body.alreadyVerified, true);

      // Razorpay webhook: valid signature with uncaptured `payment.authorized` or `refund.processed` does NOT credit
      const authPayload = JSON.stringify({
        event: 'payment.authorized',
        payload: { payment: { entity: { id: 'pay_unsettled_1', amount: 4500000, email: 'zoya@test.com' } } },
      });
      const authSig = crypto.createHmac('sha256', 'rzp_wh_secret_123').update(authPayload).digest('hex');
      const whAuthRes = await reqJson('POST', '/api/payments/webhook', {
        rawBody: authPayload,
        headers: { 'x-razorpay-signature': authSig, 'Content-Type': 'application/json' },
      });
      assert.equal(whAuthRes.status, 200);
      assert.equal(whAuthRes.body.status, 'ignored');
      assert.equal(whAuthRes.body.reason, 'unhandled_event');

      const unsettledLedger = await inMemoryPrisma.transactionLedger.findUnique({
        where: { paymentId: 'pay_unsettled_1' },
      });
      assert.equal(unsettledLedger, null);

      // Stripe webhook fails closed (503) when unconfigured on server
      const stripeRes = await reqJson('POST', '/api/payments/stripe/webhook', {
        rawBody: JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' }),
        headers: { 'Content-Type': 'application/json' },
      });
      assert.equal(stripeRes.status, 503);
    } finally {
      if (origSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = origSecret;
      if (origKeyId !== undefined) process.env.RAZORPAY_KEY_ID = origKeyId;
      if (origWebhookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET = origWebhookSecret;
    }
  });

  it('verifies Meta/WhatsApp and inbound email webhook signatures, CRM assignment scoping, CSV neutralization, and Sentry CORS headers', async () => {
    const origMetaSecret = process.env.META_APP_SECRET;
    const origInboundSecret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
    process.env.META_APP_SECRET = 'meta_sec_test_123';
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = 'inbound_sec_test_123';

    try {
      // 1. WhatsApp webhook rejects missing/invalid signature and accepts valid SHA-256 HMAC
      const waMissing = await reqJson('POST', '/api/whatsapp', { body: { entry: [] } });
      assert.equal(waMissing.status, 401);

      const waRaw = JSON.stringify({ entry: [] });
      const waSig = 'sha256=' + crypto.createHmac('sha256', 'meta_sec_test_123').update(waRaw).digest('hex');
      const waValid = await reqJson('POST', '/api/whatsapp', {
        rawBody: waRaw,
        headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': waSig },
      });
      assert.equal(waValid.status, 200);

      // 2. Inbound email webhook rejects unauthenticated request and accepts valid x-webhook-secret
      const emailReject = await reqJson('POST', '/api/hospitality/webhooks/inbound-email', {
        body: { from: 'hotel@test.com', subject: 'Confirmed', text: 'Booking confirmed KC-HTL-1' },
      });
      assert.equal(emailReject.status, 401);

      const emailAccept = await reqJson('POST', '/api/hospitality/webhooks/inbound-email', {
        headers: { 'x-webhook-secret': 'inbound_sec_test_123' },
        body: { from: 'hotel@test.com', subject: 'Re: Inquiry', text: 'Confirmation pending check' },
      });
      assert.equal(emailAccept.status, 200);
      assert.ok(emailAccept.body.result.inboundLogId);

      // 3. Cross-tenant CRM lead assignment is blocked
      const orgA = await inMemoryPrisma.organization.create({
        data: { name: 'CRM Org A', slug: 'crm-org-a', type: 'AGENCY' },
      });
      const orgB = await inMemoryPrisma.organization.create({
        data: { name: 'CRM Org B', slug: 'crm-org-b', type: 'AGENCY' },
      });
      const salesA = await inMemoryPrisma.user.create({
        data: { email: 'sales-a@org-a.test', name: 'Sales A', role: 'sales', organizationId: orgA.id },
      });
      const salesB = await inMemoryPrisma.user.create({
        data: { email: 'sales-b@org-b.test', name: 'Sales B', role: 'sales', organizationId: orgB.id },
      });
      const leadA = await inMemoryPrisma.inquiry.create({
        data: {
          customerName: '=CMD("evil")',
          email: 'lead@test.com',
          phone: '+919900001122',
          destination: 'Gulmarg',
          duration: '3 Days',
          travelers: '2',
          budget: '35000',
          accommodation: '4*',
          sourceCta: 'META_AD',
          organizationId: orgA.id,
        },
      });

      const assignCrossOrg = await reqJson('POST', `/api/crm/leads/${leadA.id}/assign`, {
        token: signToken(salesA),
        body: { agentEmail: salesB.email, agentName: salesB.name },
      });
      assert.equal(assignCrossOrg.status, 403);

      // 4. Meta leads CSV export neutralizes formula injection payloads
      const superAdminToken = signToken({
        id: 'admin-csv-check',
        email: 'root-csv@kashmir.com',
        role: 'admin',
        organizationId: null,
      });
      const csvRes = await reqJson('GET', '/api/webhooks/meta-leads/export.csv', { token: superAdminToken });
      assert.equal(csvRes.status, 200);
      assert.ok(csvRes.rawText.includes(`"'=CMD(""evil"")"`));

      // Direct unit assertions for csvUtils and index.ts CORS headers
      assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'${'+SUM(A1:A2)'}"`);
      assert.equal(buildCsvRow(['@cmd', '-1+2', '\t=1']), `"'@cmd","'-1+2","'\t=1"`);

      const serverIndexSrc = fs.readFileSync(path.join(__dirname, '../src/index.ts'), 'utf8');
      assert.ok(serverIndexSrc.includes("'sentry-trace'"));
      assert.ok(serverIndexSrc.includes("'baggage'"));
    } finally {
      if (origMetaSecret === undefined) delete process.env.META_APP_SECRET;
      else process.env.META_APP_SECRET = origMetaSecret;
      if (origInboundSecret === undefined) delete process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
      else process.env.INBOUND_EMAIL_WEBHOOK_SECRET = origInboundSecret;
    }
  });
});
