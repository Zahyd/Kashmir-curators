import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { inMemoryPrisma, resetTestState, ioSpy } from './helpers/testHarness';

const { io: ioClient } = require(path.resolve(__dirname, '../../node_modules/socket.io-client'));

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@agency.test`, role, name: id, ...extra },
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
const { realtimeBus } = require('../src/lib/realtimeBus');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const authRoutes = require('../src/routes/authRoutes').default;
const agentRoutes = require('../src/routes/agentRoutes').default;
const cabRoutes = require('../src/routes/cabRoutes').default;
const driverRoutes = require('../src/routes/driverRoutes').default;
const vendorRoutes = require('../src/routes/vendorRoutes').default;
const advisoryRoutes = require('../src/routes/advisoryRoutes').default;
const disruptionRoutes = require('../src/routes/disruptionRoutes').default;
const organizationRoutes = require('../src/routes/organizationRoutes').default;
const portalAccessRoutes = require('../src/routes/portalAccessRoutes').default;
const paymentRoutes = require('../src/routes/paymentRoutes').default;
const userRoutes = require('../src/routes/userRoutes').default;

describe('Principal Security Audit, Portal Access Engine & Onboarding Lifecycle', () => {
  let server: http.Server;
  let ioServer: SocketIOServer;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(tenantMiddleware);

    ioServer = new SocketIOServer({ cors: { origin: '*' } });
    app.use((req: any, _res, next) => {
      req.io = ioServer;
      next();
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/agents', agentRoutes);
    app.use('/api/cabs', cabRoutes);
    app.use('/api/driver', driverRoutes);
    app.use('/api/vendors', vendorRoutes);
    app.use('/api/advisories', advisoryRoutes);
    app.use('/api/disruptions', disruptionRoutes);
    app.use('/api/organizations', organizationRoutes);
    app.use('/api/portal-keys', portalAccessRoutes);
    app.use('/api/payments', paymentRoutes);
    app.use('/api/users', userRoutes);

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
    realtimeBus.setIo(ioSpy);
    if (ioServer) {
      ioServer.disconnectSockets(true);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 1000);
        ioServer.close(() => {
          clearTimeout(t);
          resolve();
        });
      });
    } else if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    (server as any)?.closeAllConnections?.();
  });

  beforeEach(() => {
    resetTestState();
  });

  it('eliminates Better-Auth hospitality/ADMIN001 session fallback vulnerability', async () => {
    const plainUser = await inMemoryPrisma.user.create({
      data: {
        id: 'u-session-fallback-1',
        name: 'Normal Session User',
        email: 'session-cust@example.com',
        role: '',
        employeeCode: null,
      },
    });
    await inMemoryPrisma.session.create({
      data: {
        id: 'sess-1',
        token: 'ba-session-token-123',
        userId: plainUser.id,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const meRes = await reqJson(baseUrl, 'GET', '/api/auth/me', undefined, 'ba-session-token-123');
    assert.equal(meRes.status, 200);
    assert.notEqual(meRes.body.employeeCode, 'ADMIN001', 'Better-Auth fallback MUST NEVER invent ADMIN001');
    assert.notEqual(meRes.body.portalAccess?.role, 'hospitality', 'Null role MUST NEVER fall back to hospitality');
    assert.equal(meRes.body.portalAccess?.portals?.agent?.destination, '/agent/landing');
    assert.equal(meRes.body.portalAccess?.portals?.hospitality?.destination, '/hospitality/landing');
    assert.equal(meRes.body.portalAccess?.portals?.driver?.destination, '/driver/landing');
  });

  it('prevents customer self-escalation across onboarding, payments, advisories, disruptions, and organizations', async () => {
    const customer = await inMemoryPrisma.user.create({
      data: {
        id: 'u-sec-cust',
        name: 'Regular Traveler',
        email: 'zahid@gmail.com',
        password: await bcrypt.hash('Pass1234!', 10),
        role: 'user',
      },
    });
    const custToken = makeToken('user', customer.id);

    // 1. Advisory & Disruption operational endpoints deny regular customer with 403
    assert.equal((await reqJson(baseUrl, 'POST', '/api/advisories', { location: 'NH44', status: 'Closed', message: 'Spoof' }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/advisories/emergency-mode', { active: true }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/affected-bookings', undefined, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/disruptions/evaluate', {}, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/disruptions/resolve', {}, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/organizations', { name: 'Fake Org' }, custToken)).status, 403);

    // 2. Agent workspace endpoints deny regular customer with 403
    assert.equal((await reqJson(baseUrl, 'GET', '/api/agents/stats', undefined, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/agents/verify-license', { licenseNumber: 'JK-SPOOF-1' }, custToken)).status, 403);

    // 3. Partner self-registration keeps customer role === 'user' until Admin verifies
    const regAgent = await reqJson(baseUrl, 'POST', '/api/agents/register', { companyName: 'Test Tours', licenseNumber: 'JK-01' }, custToken);
    assert.equal(regAgent.status, 201);
    assert.equal(regAgent.body.profile.status, 'PENDING');

    const regDriver = await reqJson(baseUrl, 'POST', '/api/driver/apply', { licenseNumber: 'DL-001', vehicleRegNo: 'JK01C-9911' }, custToken);
    assert.equal(regDriver.status, 201);
    assert.equal(regDriver.body.driverProfile.approvalStatus, 'PENDING_APPROVAL');

    const regVendor = await reqJson(baseUrl, 'POST', '/api/vendors/register', { companyName: 'Houseboat Test', type: 'HOTEL', phone: '+919900001122' }, custToken);
    assert.equal(regVendor.status, 201);

    const dbCustomerAfterApplies = await inMemoryPrisma.user.findUnique({ where: { id: customer.id } });
    assert.equal(dbCustomerAfterApplies.role, 'user', 'Submitting partner applications MUST NOT elevate customer role before Admin approval');

    // Portal access routes unapproved applicant safely to dedicated landing pages
    const accessRes = await reqJson(baseUrl, 'GET', '/api/auth/portal-access', undefined, custToken);
    assert.equal(accessRes.status, 200);
    assert.equal(accessRes.body.portalAccess.portals.agent.allowed, false);
    assert.equal(accessRes.body.portalAccess.portals.agent.destination, '/agent/landing');
    assert.equal(accessRes.body.portalAccess.portals.hospitality.destination, '/hospitality/landing');
    assert.equal(accessRes.body.portalAccess.portals.driver.destination, '/driver/landing');
  });

  it('revalidates JWT against live DB on revocation, role change, portal key revocation, and user deletion', async () => {
    const adminUser = await inMemoryPrisma.user.create({
      data: { id: 'u-sec-admin', name: 'Director', email: 'director@kc.in', role: 'admin', employeeCode: 'ADMIN001' },
    });
    const adminToken = makeToken('admin', adminUser.id);

    const agentUser = await inMemoryPrisma.user.create({
      data: { id: 'u-sec-agent', name: 'Partner', email: 'partner@agency.in', role: 'agent' },
    });
    const agentProfile = await inMemoryPrisma.agentProfile.create({
      data: {
        id: 'ap-sec-1',
        userId: agentUser.id,
        companyName: 'Verified Agency',
        agentCode: 'AGT-SEC-101',
        status: 'APPROVED',
      },
    });
    const staleAgentToken = makeToken('agent', agentUser.id);

    // Initially authorized
    assert.equal((await reqJson(baseUrl, 'GET', '/api/agents/stats', undefined, staleAgentToken)).status, 200);

    // Admin revokes agent -> existing JWT is immediately blocked by live DB revalidation!
    const revokeRes = await reqJson(
      baseUrl,
      'PATCH',
      `/api/agents/${agentProfile.id}/verify`,
      { status: 'REVOKED' },
      adminToken
    );
    assert.equal(revokeRes.status, 200);

    const revokedStats = await reqJson(baseUrl, 'GET', '/api/agents/stats', undefined, staleAgentToken);
    assert.equal(revokedStats.status, 403, 'Stale JWT MUST fail immediately after admin revokes agent');

    const meAfterRevoke = await reqJson(baseUrl, 'GET', '/api/auth/me', undefined, staleAgentToken);
    assert.equal(meAfterRevoke.status, 200);
    assert.equal(meAfterRevoke.body.role, 'user', 'Revoked non-staff agent role downgraded cleanly');
    assert.equal(meAfterRevoke.body.portalAccess.portals.agent.destination, '/agent/landing');

    // PortalAccessKey JWT revocation takes immediate effect
    const hospKey = await inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'pak-sec-1',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-SEC01',
        assignedName: 'Reception Officer',
        designation: 'Front Desk',
        propertyScope: 'ALL',
        status: 'ACTIVE',
      },
    });
    const keyLogin = await reqJson(baseUrl, 'POST', '/api/portal-keys/verify', { accessKey: 'KC-HOSP-SEC01', portalType: 'HOSPITALITY' });
    assert.equal(keyLogin.status, 200);
    const keyJwt = keyLogin.body.token;
    assert.equal((await reqJson(baseUrl, 'GET', '/api/auth/portal-access', undefined, keyJwt)).status, 200);

    await reqJson(baseUrl, 'PATCH', `/api/portal-keys/${hospKey.id}/toggle`, {}, adminToken);
    const blockedKeyJwt = await reqJson(baseUrl, 'GET', '/api/auth/portal-access', undefined, keyJwt);
    assert.equal(blockedKeyJwt.status, 403, 'Revoked Portal Access Key JWT MUST fail immediately');

    // User deletion immediately invalidates active tokens
    const tempUser = await inMemoryPrisma.user.create({
      data: { id: 'u-del-1', name: 'Transient', email: 'transient@kc.in', role: 'user' },
    });
    const tempToken = makeToken('user', tempUser.id);
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/users/${tempUser.id}`, undefined, adminToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/auth/me', undefined, tempToken)).status, 401);
  });

  it('executes transactional, idempotent agency approval with audit log, notification, and realtime socket sync', async () => {
    const admin = await inMemoryPrisma.user.create({
      data: { id: 'u-tx-admin', name: 'Zahid', email: 'zahidreyaz44123@gmail.com', role: 'admin', employeeCode: 'ADMIN001' },
    });
    const adminToken = makeToken('admin', admin.id);

    const applicant = await inMemoryPrisma.user.create({
      data: { id: 'u-tx-app', name: 'Applicant One', email: 'applicant1@agency.in', role: 'user' },
    });
    const applicantToken = makeToken('user', applicant.id);

    // Connect Socket.IO client as applicant
    const clientSock = ioClient(baseUrl, {
      transports: ['websocket', 'polling'],
      auth: { token: applicantToken },
    });
    await new Promise<void>((resolve) => clientSock.on('connect', () => resolve()));

    const syncEvents: any[] = [];
    const syncEventPromise = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out waiting for AGENCY_APPLICATION_REVIEWED sync')), 5000);
      clientSock.on('permissions-updated', (payload) => {
        syncEvents.push(payload);
        if (payload?.reason === 'AGENCY_APPLICATION_REVIEWED') {
          clearTimeout(t);
          resolve(payload);
        }
      });
    });

    const applyRes = await reqJson(
      baseUrl,
      'POST',
      '/api/agents/apply',
      {
        agencyName: 'Glacier Crest DMC',
        authorizedPerson: 'Applicant One',
        email: 'applicant1@agency.in',
        phone: '+919906111222',
        location: 'Srinagar',
        tourismLicenseNo: 'JK-TR-2026-99',
        selectedPlan: 'PRO_DMC',
      },
      applicantToken
    );
    assert.equal(applyRes.status, 201);
    const appId = applyRes.body.application.id;

    // Admin approves
    const approveRes = await reqJson(
      baseUrl,
      'PATCH',
      `/api/agents/applications/${appId}/review`,
      { status: 'APPROVED', commissionPct: 14 },
      adminToken
    );
    assert.equal(approveRes.status, 200);

    const syncPayload = await syncEventPromise;
    assert.equal(syncPayload.role, 'agent');
    assert.equal(syncPayload.portalAccess.portals.agent.allowed, true);
    assert.equal(syncPayload.portalAccess.portals.agent.destination, '/agent');
    clientSock.disconnect();

    // Idempotent second approval MUST NOT create duplicate organizations
    const approveAgain = await reqJson(
      baseUrl,
      'PATCH',
      `/api/agents/applications/${appId}/review`,
      { status: 'APPROVED', commissionPct: 14 },
      adminToken
    );
    assert.equal(approveAgain.status, 200);
    const orgs = await inMemoryPrisma.organization.findMany({ where: { name: 'Glacier Crest DMC' } });
    assert.equal(orgs.length, 1, 'Repeated approval MUST be idempotent and reuse existing organization');

    // AuditLog & Notification persisted
    const auditLogs = await inMemoryPrisma.auditLog.findMany({ where: { action: 'REVIEW_AGENCY_APPLICATION' } });
    assert.ok(auditLogs.length >= 1);
    const notes = await inMemoryPrisma.notification.findMany({ where: { userId: applicant.id } });
    assert.ok(notes.some((n: any) => n.link === '/agent'));

    // Multi-role admin keeps full operational rights
    await inMemoryPrisma.agentProfile.create({
      data: { id: 'ap-zahid-multi', userId: admin.id, companyName: 'Zahid Admin Travels', agentCode: 'AGT-PARTNER-8647', status: 'APPROVED' },
    });
    const adminMe = await reqJson(baseUrl, 'GET', '/api/auth/me', undefined, adminToken);
    assert.equal(adminMe.body.role, 'admin');
    assert.equal(adminMe.body.portalAccess.isMultiRoleAdmin, true);
    assert.equal(adminMe.body.portalAccess.portals.agent.destination, '/agent');
    assert.equal(adminMe.body.portalAccess.portals.hospitality.destination, '/hospitality');
    assert.equal(adminMe.body.portalAccess.portals.driver.destination, '/driver');
    assert.equal(adminMe.body.portalAccess.portals.admin.destination, '/admin');
  });
});
