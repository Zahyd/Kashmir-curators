import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { inMemoryPrisma, resetTestState } from './helpers/testHarness';

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@partner.test`, role, name: id, ...extra },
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
    // Plain text fallback
  }
  return { status: res.status, body: parsed };
}

const { configureSocketServer } = require('../src/lib/socketSetup');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const { notificationService } = require('../src/services/notificationService');
const authRoutes = require('../src/routes/authRoutes').default;
const vendorRoutes = require('../src/routes/vendorRoutes').default;

describe('Partner Hub (/vendor) Backend Validation, Lifecycle, RBAC & Account Recovery', () => {
  let server: http.Server;
  let ioServer: SocketIOServer;
  let baseUrl = '';
  let originalSendCustomerEmail: any;
  const sentEmails: Array<{ to: string; subject: string; html: string }> = [];

  before(async () => {
    originalSendCustomerEmail = notificationService.sendCustomerEmail;
    notificationService.sendCustomerEmail = async (to: string, subject: string, html: string) => {
      sentEmails.push({ to, subject, html });
      return true;
    };

    const app = express();
    app.use(express.json());
    app.use(tenantMiddleware);

    ioServer = new SocketIOServer({ cors: { origin: '*' } });
    app.use((req: any, _res, next) => {
      req.io = ioServer;
      next();
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/vendors', vendorRoutes);

    server = http.createServer(app);
    ioServer.attach(server);
    configureSocketServer(ioServer);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    notificationService.sendCustomerEmail = originalSendCustomerEmail;
    ioServer.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
    sentEmails.length = 0;
  });

  it('validates all 6 category mappings, persists structured categoryDetails/gstin/payoutUpi, keeps role user until verified, and exposes my-application status even with 0 listings', async () => {
    // Reject invalid category explicitly
    const invalidCatRes = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
      companyName: 'Bad Category Co',
      type: 'INVALID_TYPE',
      contactPerson: 'Amina Jan',
      phone: '+919906000010',
      email: 'badcat@kashmir.test',
      password: 'Password123!',
      location: 'Srinagar',
    });
    assert.equal(invalidCatRes.status, 400);

    // Reject missing category-specific detail for CAB
    const badCabRes = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
      companyName: 'Chinar Cabs',
      type: 'CAB',
      contactPerson: 'Bilal Ahmad',
      phone: '+919906000011',
      email: 'badcab@kashmir.test',
      password: 'Password123!',
      location: 'Srinagar',
      categoryDetails: { vehicleType: 'Innova Crysta' }, // missing seatingCapacity
    });
    assert.equal(badCabRes.status, 400);

    const categoryPayloads = [
      {
        type: 'HOTEL',
        email: 'cat-hotel@kashmir.test',
        companyName: 'Cedar Pine Hotel',
        categoryDetails: { accommodationType: 'Luxury Resort', unitCount: 18 },
      },
      {
        type: 'HOMESTAY',
        email: 'cat-homestay@kashmir.test',
        companyName: 'Nigeen Walnut Houseboat',
        categoryDetails: { accommodationType: 'Heritage Houseboat', unitCount: 5 },
      },
      {
        type: 'CAB',
        email: 'cat-cab@kashmir.test',
        companyName: 'Zabarwan 4x4 Fleet',
        categoryDetails: { vehicleType: 'Toyota Innova Crysta', seatingCapacity: 6 },
      },
      {
        type: 'GUIDE',
        email: 'cat-guide@kashmir.test',
        companyName: 'Lidder Valley Guides',
        categoryDetails: { serviceOffered: 'Certified Mountain Guide', languages: 'English, Kashmiri' },
      },
      {
        type: 'ACTIVITY',
        email: 'cat-activity@kashmir.test',
        companyName: 'Dal Dawn Shikara Collective',
        categoryDetails: { serviceOffered: 'Dal / Nigeen Shikara Ride', sessionDuration: '2 hours' },
      },
      {
        type: 'RESTAURANT',
        email: 'cat-dining@kashmir.test',
        companyName: 'Saffron Copper Wazwan',
        categoryDetails: { serviceOffered: 'Traditional Kashmiri Wazwan', seatingCapacity: 48 },
      },
    ];

    for (const payload of categoryPayloads) {
      const res = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
        ...payload,
        contactPerson: 'Farooq Dar',
        phone: '+919419011223',
        password: 'PartnerPass123!',
        location: 'Srinagar',
        gstin: '01ABCDE1234F1Z5',
        payoutUpi: 'partner@okicici',
        description: 'Direct Kashmir curated service',
        // Intentionally omit basePrice so 0 VendorListing rows are created!
      });

      assert.equal(res.status, 201, `Expected 201 for ${payload.type}, got ${JSON.stringify(res.body)}`);
      assert.equal(res.body.user.role, 'user', 'Applicant role must remain user before Admin verification');
      assert.equal(res.body.supplier.type, payload.type);
      assert.equal(res.body.supplier.verificationStatus, 'PENDING');
      assert.equal(res.body.supplier.gstin, '01ABCDE1234F1Z5');
      assert.equal(res.body.supplier.payoutUpiOrBank, 'partner@okicici');
      assert.equal(res.body.portalAccess.partnerProfiles.supplier.status, 'PENDING');
      assert.equal(res.body.portalAccess.portals.vendor.allowed, false);

      // Must NOT access operational console endpoints while PENDING
      const opsRes = await reqJson(baseUrl, 'GET', '/api/vendors/my-listings', undefined, res.body.token);
      assert.equal(opsRes.status, 403);

      // MUST read own submitted application status cleanly
      const appRes = await reqJson(baseUrl, 'GET', '/api/vendors/my-application', undefined, res.body.token);
      assert.equal(appRes.status, 200);
      assert.equal(appRes.body.status, 'PENDING');
      assert.equal(appRes.body.application.companyName, payload.companyName);
      assert.deepEqual(appRes.body.application.categoryDetails, payload.categoryDetails);
    }
  });

  it('handles duplicate submissions gracefully with 409 and allows rejected applicants to resubmit via PUT /api/vendors/my-application', async () => {
    const onboardRes = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
      companyName: 'Aru Alpine Stay',
      type: 'HOMESTAY',
      contactPerson: 'Sana Mir',
      phone: '+919419022334',
      email: 'aru@kashmir.test',
      password: 'Password123!',
      location: 'Pahalgam',
      categoryDetails: { accommodationType: 'Village Homestay', unitCount: 4 },
    });
    assert.equal(onboardRes.status, 201);
    const { token, supplier } = onboardRes.body;

    // Duplicate unauthenticated onboard -> 409 ACCOUNT_EXISTS
    const dupOnboard = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
      companyName: 'Aru Alpine Stay Duplicate',
      type: 'HOMESTAY',
      contactPerson: 'Sana Mir',
      phone: '+919419022334',
      email: 'ARU@KASHMIR.TEST',
      password: 'Password123!',
      location: 'Pahalgam',
      categoryDetails: { accommodationType: 'Village Homestay', unitCount: 4 },
    });
    assert.equal(dupOnboard.status, 409);
    assert.equal(dupOnboard.body.code, 'ACCOUNT_EXISTS');

    // Duplicate authenticated register while PENDING -> 409 DUPLICATE_APPLICATION
    const dupReg = await reqJson(
      baseUrl,
      'POST',
      '/api/vendors/register',
      {
        companyName: 'Aru Alpine Stay Duplicate',
        type: 'HOMESTAY',
        contactPerson: 'Sana Mir',
        phone: '+919419022334',
        location: 'Pahalgam',
      },
      token
    );
    assert.equal(dupReg.status, 409);
    assert.equal(dupReg.body.code, 'DUPLICATE_APPLICATION');

    // Admin rejects with clear remark
    const adminUser = await inMemoryPrisma.user.create({
      data: { id: 'u-admin-hub', name: 'Director', email: 'admin@kc.test', role: 'admin', employeeCode: 'ADMIN001' },
    });
    const adminToken = makeToken('admin', adminUser.id);
    const rejectRes = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/${supplier.id}/verify`,
      { status: 'REJECTED', remarks: 'Please confirm room count and cottage registration.' },
      adminToken
    );
    assert.equal(rejectRes.status, 200);

    const rejectedApp = await reqJson(baseUrl, 'GET', '/api/vendors/my-application', undefined, token);
    assert.equal(rejectedApp.status, 200);
    assert.equal(rejectedApp.body.status, 'REJECTED');
    assert.equal(rejectedApp.body.application.remarks, 'Please confirm room count and cottage registration.');

    // Resubmit updated details cleanly
    const resubmitRes = await reqJson(
      baseUrl,
      'PUT',
      '/api/vendors/my-application',
      {
        companyName: 'Aru Alpine Heritage Cottages',
        type: 'HOMESTAY',
        contactPerson: 'Sana Mir',
        phone: '+919419022334',
        location: 'Pahalgam',
        gstin: '01RESUBMIT1234',
        categoryDetails: { accommodationType: 'Timber Cottage', unitCount: 6 },
      },
      token
    );
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.body.status, 'PENDING');
    assert.equal(resubmitRes.body.application.companyName, 'Aru Alpine Heritage Cottages');

    const userAfter = await inMemoryPrisma.user.findUnique({ where: { id: onboardRes.body.user.id } });
    assert.equal(userAfter.role, 'user', 'Resubmitting must never self-elevate role');
  });

  it('enforces live partner RBAC on operational routes and prevents non-supplier drivers from accessing vendor APIs', async () => {
    const onboardRes = await reqJson(baseUrl, 'POST', '/api/vendors/onboard', {
      companyName: 'Sonamarg Glacier Lodge',
      type: 'HOTEL',
      contactPerson: 'Imran Lone',
      phone: '+919419033445',
      email: 'glacier@kashmir.test',
      password: 'Password123!',
      location: 'Sonamarg',
      categoryDetails: { accommodationType: 'Boutique Hotel', unitCount: 24 },
    });
    const { token, supplier } = onboardRes.body;

    const adminUser = await inMemoryPrisma.user.create({
      data: { id: 'u-admin-rbac', name: 'Director', email: 'admin2@kc.test', role: 'admin' },
    });
    const adminToken = makeToken('admin', adminUser.id);

    // Driver role MUST be denied vendor endpoints
    const driverUser = await inMemoryPrisma.user.create({
      data: { id: 'u-drv-blocked', name: 'Driver', email: 'drv@kc.test', role: 'driver' },
    });
    const driverToken = makeToken('driver', driverUser.id);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/vendors/stats', undefined, driverToken)).status, 403);

    // Admin verifies supplier -> partner unlocks operational endpoints
    const verifyRes = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/${supplier.id}/verify`,
      { status: 'VERIFIED' },
      adminToken
    );
    assert.equal(verifyRes.status, 200);

    const statsAfterVerify = await reqJson(baseUrl, 'GET', '/api/vendors/stats', undefined, token);
    assert.equal(statsAfterVerify.status, 200);

    const meAfterVerify = await reqJson(baseUrl, 'GET', '/api/auth/me', undefined, token);
    assert.equal(meAfterVerify.status, 200);
    assert.equal(meAfterVerify.body.portalAccess.portals.vendor.allowed, true);
    assert.equal(meAfterVerify.body.portalAccess.portals.vendor.destination, '/vendor/portal');

    // Suspend supplier -> stale token immediately blocked on operational routes
    const suspendRes = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/${supplier.id}/verify`,
      { status: 'SUSPENDED', remarks: 'Seasonal audit hold' },
      adminToken
    );
    assert.equal(suspendRes.status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/vendors/stats', undefined, token)).status, 403);

    // Even if a user retains role='supplier', PENDING/REJECTED Supplier status blocks operational routes
    const staleRoleSupplier = await inMemoryPrisma.user.create({
      data: { id: 'u-sup-pending-db', name: 'Pending Supplier Role', email: 'pendingrole@kc.test', role: 'supplier' },
    });
    await inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-pending-db',
        companyName: 'Pending Lodge',
        contactPerson: 'Owner',
        email: 'pendingrole@kc.test',
        phone: '+919419088776',
        type: 'HOTEL',
        verificationStatus: 'PENDING',
        userId: staleRoleSupplier.id,
      },
    });
    const staleSupToken = makeToken('supplier', staleRoleSupplier.id);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/vendors/stats', undefined, staleSupToken)).status, 403);
  });

  it('supports non-enumerating password recovery with OTP verification, attempt throttling, and sign-in with new password', async () => {
    const partner = await inMemoryPrisma.user.create({
      data: {
        id: 'u-recover-vendor',
        name: 'Shikara Union Head',
        email: 'recover@kashmir.test',
        password: await bcrypt.hash('OldSecret123!', 10),
        role: 'supplier',
      },
    });
    await inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-recover-1',
        companyName: 'Nigeen Heritage Cruises',
        contactPerson: 'Shikara Union Head',
        email: partner.email,
        phone: '+919419099887',
        type: 'ACTIVITY',
        verificationStatus: 'VERIFIED',
        userId: partner.id,
      },
    });

    // Unknown email returns 200 without revealing account existence
    const unknownRes = await reqJson(baseUrl, 'POST', '/api/auth/forgot-password', {
      email: 'nobody@kashmir.test',
    });
    assert.equal(unknownRes.status, 200);
    assert.equal(sentEmails.length, 0);

    // Known partner email dispatches 6-digit code
    const forgotRes = await reqJson(baseUrl, 'POST', '/api/auth/forgot-password', {
      email: 'recover@kashmir.test',
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(unknownRes.body.message, forgotRes.body.message);
    assert.equal(sentEmails.length, 1);

    const codeMatch = sentEmails[0].html.match(/\b(\d{6})\b/);
    assert.ok(codeMatch, 'Expected 6-digit recovery code in email HTML');
    const firstCode = codeMatch[1];

    // 5 failed attempts invalidate the code cleanly and return 429
    for (let i = 0; i < 4; i++) {
      const badTry = await reqJson(baseUrl, 'POST', '/api/auth/reset-password', {
        email: 'recover@kashmir.test',
        code: '000000',
        newPassword: 'NewPassword123!',
      });
      assert.equal(badTry.status, 400);
    }
    const fifthTry = await reqJson(baseUrl, 'POST', '/api/auth/reset-password', {
      email: 'recover@kashmir.test',
      code: '000000',
      newPassword: 'NewPassword123!',
    });
    assert.equal(fifthTry.status, 429);

    // First code no longer works after invalidation
    const invalidatedTry = await reqJson(baseUrl, 'POST', '/api/auth/reset-password', {
      email: 'recover@kashmir.test',
      code: firstCode,
      newPassword: 'NewPassword123!',
    });
    assert.equal(invalidatedTry.status, 400);

    // Request a fresh code and reset password successfully
    await reqJson(baseUrl, 'POST', '/api/auth/forgot-password', {
      email: 'recover@kashmir.test',
    });
    assert.equal(sentEmails.length, 2);
    const secondCode = sentEmails[1].html.match(/\b(\d{6})\b/)?.[1];
    assert.ok(secondCode);

    const resetRes = await reqJson(baseUrl, 'POST', '/api/auth/reset-password', {
      email: 'recover@kashmir.test',
      code: secondCode,
      newPassword: 'UpdatedPartnerPass9!',
    });
    assert.equal(resetRes.status, 200);

    // Old password rejected, new password authenticates cleanly to /vendor/portal
    const oldLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'recover@kashmir.test',
      password: 'OldSecret123!',
    });
    assert.equal(oldLogin.status, 400);

    const newLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'recover@kashmir.test',
      password: 'UpdatedPartnerPass9!',
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.body.portalAccess.portals.vendor.destination, '/vendor/portal');
  });
});
