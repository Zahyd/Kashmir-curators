import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  inMemoryPrisma,
  resetTestState,
  startTestServer,
  TestServerHandle,
} from './helpers/testHarness';
import {
  findPortalAccessKeyByRawKey,
  hashPortalAccessKey,
  maskPortalAccessKey,
  normalizePortalAccessKey,
} from '../src/lib/portalKeyUtils';
import {
  canAccessScopedHotel,
  parsePermittedHotelIds,
  resolveScopedHotelWhere,
} from '../src/lib/propertyScope';
import { isReadOnlyPrismaOperation } from '../src/lib/dbResilience';
import { issueSseTicket } from '../src/lib/sseTickets';
import { cronService } from '../src/services/cronService';

const JWT_SECRET = process.env.JWT_SECRET!;

function signToken(payload: Record<string, any>): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '2h' });
}

async function createOrgFixture(id: string, name: string, slug: string) {
  return inMemoryPrisma.organization.create({
    data: { id, name, slug, status: 'ACTIVE', type: 'AGENCY' },
  });
}

async function createUserFixture(opts: {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId: string;
  employeeCode?: string;
  sessionVersion?: number;
}) {
  return inMemoryPrisma.user.create({
    data: {
      id: opts.id,
      email: opts.email,
      name: opts.name,
      role: opts.role,
      organizationId: opts.organizationId,
      employeeCode: opts.employeeCode || null,
      sessionVersion: opts.sessionVersion ?? 0,
      emailVerified: true,
    },
  });
}

describe('Suite 17: Phase 1 Multi-Tenant Identity, Scope, Resilience & Ephemeral SSE Tickets', () => {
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

  it('1. Hashes PortalAccessKeys cleanly, masks outputs, and backfills legacy plaintext keys on lookup', async () => {
    assert.equal(normalizePortalAccessKey(' kc-hosp-alpha1 '), 'KC-HOSP-ALPHA1');
    assert.equal(maskPortalAccessKey('KC-HOSP-ALPHA1'), 'KC-HOSP-****');

    const legacy = await inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'key-legacy-1',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-LEGACY99',
        assignedName: 'Legacy Operator',
        propertyScope: 'ALL',
        status: 'ACTIVE',
      },
    });
    // Force legacy null hash to test automatic backfill during Expand phase
    legacy.accessKeyHash = null;

    const found = await findPortalAccessKeyByRawKey('kc-hosp-legacy99', inMemoryPrisma);
    assert.ok(found);
    assert.equal(found.id, 'key-legacy-1');
    assert.equal(found.accessKeyHash, hashPortalAccessKey('KC-HOSP-LEGACY99'));
  });

  it('2. Scopes PortalAccessKey generation/listing/mutation to caller tenant & returns accessKeyMasked', async () => {
    await createOrgFixture('org-alpha', 'Alpha DMC', 'alpha-dmc');
    await createOrgFixture('org-beta', 'Beta DMC', 'beta-dmc');

    const adminAlpha = await createUserFixture({
      id: 'admin-alpha',
      email: 'admin@alpha.test',
      name: 'Alpha Admin',
      role: 'admin',
      organizationId: 'org-alpha',
    });
    const adminBeta = await createUserFixture({
      id: 'admin-beta',
      email: 'admin@beta.test',
      name: 'Beta Admin',
      role: 'admin',
      organizationId: 'org-beta',
    });

    const tokenAlpha = signToken({
      id: adminAlpha.id,
      email: adminAlpha.email,
      role: 'admin',
      organizationId: 'org-alpha',
    });
    const tokenBeta = signToken({
      id: adminBeta.id,
      email: adminBeta.email,
      role: 'admin',
      organizationId: 'org-beta',
    });

    const genRes = await srv.request('POST', '/api/portal-keys', {
      token: tokenAlpha,
      body: {
        portalType: 'HOSPITALITY',
        assignedName: 'Alpha Desk Officer',
        propertyScope: 'hotel-a1',
      },
    });
    assert.equal(genRes.status, 201);
    const createdKey = genRes.body.keys?.[0] || genRes.body;
    assert.ok(createdKey?.id);
    assert.equal(createdKey.organizationId, 'org-alpha');
    assert.equal(createdKey.accessKeyHash, hashPortalAccessKey(createdKey.accessKey));

    // Alpha lists its keys with accessKeyMasked
    const listAlpha = await srv.request('GET', '/api/portal-keys', { token: tokenAlpha });
    assert.equal(listAlpha.status, 200);
    assert.equal(listAlpha.body.length, 1);
    assert.ok(String(listAlpha.body[0].accessKeyMasked).includes('****'));

    // Beta cannot see or toggle Alpha's portal key
    const listBeta = await srv.request('GET', '/api/portal-keys', { token: tokenBeta });
    assert.equal(listBeta.status, 200);
    assert.equal(listBeta.body.length, 0);

    const crossToggle = await srv.request('PATCH', `/api/portal-keys/${createdKey.id}/toggle`, {
      token: tokenBeta,
    });
    assert.equal(crossToggle.status, 403);
  });

  it('3. Enforces PortalAccessKey.propertyScope across hotels dashboard and hospitality reservations', async () => {
    await createOrgFixture('org-stays', 'Srinagar Stays', 'srinagar-stays');

    const hotel1 = await inMemoryPrisma.hotel.create({
      data: {
        id: 'hotel-dal-1',
        name: 'Dal Heritage Palace',
        location: 'Srinagar',
        price: 12000,
        description: 'Lakefront stay',
        images: '[]',
        amenities: '[]',
        organizationId: 'org-stays',
      },
    });
    const hotel2 = await inMemoryPrisma.hotel.create({
      data: {
        id: 'hotel-gul-2',
        name: 'Gulmarg Alpine Lodge',
        location: 'Gulmarg',
        price: 18000,
        description: 'Ski lodge',
        images: '[]',
        amenities: '[]',
        organizationId: 'org-stays',
      },
    });

    const resAllowed = await inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'hres-dal-1',
        reservationNo: 'RES-DAL-001',
        hotelId: hotel1.id,
        organizationId: 'org-stays',
        guestName: 'Aarav',
        checkInDate: new Date('2026-12-20T12:00:00Z'),
        checkOutDate: new Date('2026-12-23T11:00:00Z'),
        status: 'CONFIRMED',
        confirmationToken: 'tok-dal-1',
      },
    });
    const resForbidden = await inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'hres-gul-2',
        reservationNo: 'RES-GUL-002',
        hotelId: hotel2.id,
        organizationId: 'org-stays',
        guestName: 'Meera',
        checkInDate: new Date('2026-12-20T12:00:00Z'),
        checkOutDate: new Date('2026-12-23T11:00:00Z'),
        status: 'CONFIRMED',
        confirmationToken: 'tok-gul-2',
      },
    });

    await inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'key-scoped-dal',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-DALONLY',
        accessKeyHash: hashPortalAccessKey('KC-HOSP-DALONLY'),
        assignedName: 'Dal Desk',
        propertyScope: hotel1.id,
        organizationId: 'org-stays',
        status: 'ACTIVE',
      },
    });

    // Unit helpers
    assert.deepEqual(parsePermittedHotelIds(`${hotel1.id}, hotel-x`), [hotel1.id, 'hotel-x']);
    assert.equal(canAccessScopedHotel({ propertyScope: hotel1.id }, hotel1.id), true);
    assert.equal(canAccessScopedHotel({ propertyScope: hotel1.id }, hotel2.id), false);
    assert.equal(resolveScopedHotelWhere({}, { propertyScope: hotel1.id }, hotel2.id).denied, true);

    // HTTP Hospitality reservations filtered to allowed propertyScope only
    const listRes = await srv.request('GET', '/api/hospitality', {
      headers: { 'x-portal-key': 'KC-HOSP-DALONLY' },
    });
    assert.equal(listRes.status, 200);
    const rows = Array.isArray(listRes.body) ? listRes.body : listRes.body?.reservations || [];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, resAllowed.id);

    // Explicit query for unpermitted hotel returns zero records cleanly (never leaks other hotels)
    const deniedFilter = await srv.request('GET', `/api/hospitality?hotelId=${hotel2.id}`, {
      headers: { 'x-portal-key': 'KC-HOSP-DALONLY' },
    });
    assert.equal(deniedFilter.status, 200);
    const deniedRows = Array.isArray(deniedFilter.body) ? deniedFilter.body : deniedFilter.body?.reservations || [];
    assert.equal(deniedRows.length, 0);

    // Direct reservation lookup outside propertyScope returns 403
    const deniedDetail = await srv.request('GET', `/api/hospitality/${resForbidden.id}`, {
      headers: { 'x-portal-key': 'KC-HOSP-DALONLY' },
    });
    assert.equal(deniedDetail.status, 403);

    // Hotel operations dashboard rejects unauthorized hotelId query
    const deniedDash = await srv.request('GET', `/api/hotels/operations/dashboard?hotelId=${hotel2.id}`, {
      headers: { 'x-portal-key': 'KC-HOSP-DALONLY' },
    });
    assert.equal(deniedDash.status, 403);
  });

  it('4. Allows multi-org x-tenant-id switching via active OrganizationMembership while blocking non-members', async () => {
    await createOrgFixture('org-member-a', 'Member Org A', 'member-org-a');
    await createOrgFixture('org-member-b', 'Member Org B', 'member-org-b');
    await createOrgFixture('org-outsider-c', 'Outsider Org C', 'outsider-org-c');

    const operator = await createUserFixture({
      id: 'multi-org-ops',
      email: 'ops@multi.test',
      name: 'Multi Org Operator',
      role: 'operations',
      organizationId: 'org-member-a',
    });

    await inMemoryPrisma.organizationMembership.create({
      data: {
        userId: operator.id,
        organizationId: 'org-member-a',
        role: 'operations',
        status: 'ACTIVE',
        isDefault: true,
      },
    });
    await inMemoryPrisma.organizationMembership.create({
      data: {
        userId: operator.id,
        organizationId: 'org-member-b',
        role: 'operations',
        status: 'ACTIVE',
        isDefault: false,
      },
    });

    await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-a',
        userId: operator.id,
        organizationId: 'org-member-a',
        customerName: 'Guest A',
        customerEmail: 'a@test.com',
        customerPhone: '+919900000001',
        travelDate: new Date('2026-12-22T00:00:00Z'),
        travelersCount: 2,
        totalPrice: 25000,
        status: 'Confirmed',
      },
    });
    await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-b',
        userId: operator.id,
        organizationId: 'org-member-b',
        customerName: 'Guest B',
        customerEmail: 'b@test.com',
        customerPhone: '+919900000002',
        travelDate: new Date('2026-12-24T00:00:00Z'),
        travelersCount: 2,
        totalPrice: 35000,
        status: 'Confirmed',
      },
    });
    await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-c',
        userId: operator.id,
        organizationId: 'org-outsider-c',
        customerName: 'Guest C',
        customerEmail: 'c@test.com',
        customerPhone: '+919900000003',
        travelDate: new Date('2026-12-26T00:00:00Z'),
        travelersCount: 2,
        totalPrice: 45000,
        status: 'Confirmed',
      },
    });

    const token = signToken({
      id: operator.id,
      email: operator.email,
      role: 'operations',
      organizationId: 'org-member-a',
    });

    // Switching to Org B (member) returns Org B booking
    const switchB = await srv.request('GET', '/api/bookings', {
      token,
      headers: { 'x-tenant-id': 'org-member-b' },
    });
    assert.equal(switchB.status, 200);
    const listB = Array.isArray(switchB.body) ? switchB.body : switchB.body?.bookings || [];
    assert.equal(listB.length, 1);
    assert.equal(listB[0].id, 'bk-b');

    // Spoofing Org C (non-member) falls back safely to Org A & never returns Org C booking
    const spoofC = await srv.request('GET', '/api/bookings', {
      token,
      headers: { 'x-tenant-id': 'org-outsider-c' },
    });
    assert.equal(spoofC.status, 200);
    const listC = Array.isArray(spoofC.body) ? spoofC.body : spoofC.body?.bookings || [];
    assert.equal(listC.length, 1);
    assert.equal(listC[0].id, 'bk-a');

    // Organization membership stats allow active secondary org and block non-member org
    const orgBStatsRes = await srv.request('GET', '/api/organizations/org-member-b/stats', { token });
    assert.equal(orgBStatsRes.status, 200);

    const orgCStatsRes = await srv.request('GET', '/api/organizations/org-outsider-c/stats', { token });
    assert.equal(orgCStatsRes.status, 403);

    // Public organization detail strips sensitive users list for non-member callers
    const orgCPublicRes = await srv.request('GET', '/api/organizations/org-outsider-c', { token });
    assert.equal(orgCPublicRes.status, 200);
    assert.equal(orgCPublicRes.body?.organization?.users, undefined);
  });

  it('5. Classifies read-only Prisma operations safely & enforces Cron advisory lock mutual exclusion', async () => {
    for (const readOp of ['findUnique', 'findFirst', 'findMany', 'count', 'aggregate', 'groupBy']) {
      assert.equal(isReadOnlyPrismaOperation(readOp), true, `Expected ${readOp} to be read-only`);
    }
    for (const writeOp of ['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany', '$executeRaw']) {
      assert.equal(isReadOnlyPrismaOperation(writeOp), false, `Expected ${writeOp} NOT to be read-only`);
    }

    const originalQueryRaw = (inMemoryPrisma as any).$queryRaw;
    try {
      const queries: string[] = [];
      (inMemoryPrisma as any).$queryRaw = async (strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        queries.push(sql);
        if (sql.includes('pg_try_advisory_xact_lock')) return [{ locked: false }];
        return [{ unlocked: true }];
      };

      let ranWhenLocked = false;
      const skipped = await cronService.runWithAdvisoryLock('test-job-contended', async () => {
        ranWhenLocked = true;
      });
      assert.equal(skipped, false);
      assert.equal(ranWhenLocked, false);
      assert.equal(queries.some((q) => q.includes('pg_try_advisory_xact_lock')), true);

      queries.length = 0;
      (inMemoryPrisma as any).$queryRaw = async (strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        queries.push(sql);
        if (sql.includes('pg_try_advisory_xact_lock')) return [{ locked: true }];
        return [{ unlocked: true }];
      };

      let ranWhenFree = false;
      const ran = await cronService.runWithAdvisoryLock('test-job-free', async () => {
        ranWhenFree = true;
      });
      assert.equal(ran, true);
      assert.equal(ranWhenFree, true);
      assert.equal(queries.length, 1);
      (inMemoryPrisma as any).$queryRaw = async () => { throw new Error('lock database unavailable'); };
      await assert.rejects(cronService.runWithAdvisoryLock('test-job-offline', async () => {
        assert.fail('Never run a job without a verified lock');
      }), /lock database unavailable/);
    } finally {
      (inMemoryPrisma as any).$queryRaw = originalQueryRaw;
    }
  });

  it('6. Issues ephemeral 60s SSE tickets, rejects legacy query tokens, blocks tickets on REST routes & enforces sessionVersion', async () => {
    await createOrgFixture('org-sse', 'SSE Org', 'sse-org');
    const driverUser = await createUserFixture({
      id: 'drv-user-1',
      email: 'driver@sse.test',
      name: 'SSE Chauffeur',
      role: 'driver',
      organizationId: 'org-sse',
      sessionVersion: 1,
    });
    await inMemoryPrisma.driverProfile.create({
      data: {
        id: 'dp-sse-1',
        userId: driverUser.id,
        organizationId: 'org-sse',
        licenseNumber: 'JK01SSE99',
        vehicleRegNo: 'JK01XY1234',
        approvalStatus: 'APPROVED',
      },
    });

    const authJwt = signToken({
      id: driverUser.id,
      email: driverUser.email,
      role: 'driver',
      organizationId: 'org-sse',
      sessionVersion: 1,
    });

    // Exchange Bearer token for 60s SSE ticket
    const ticketRes = await srv.request('POST', '/api/auth/sse-ticket', { token: authJwt });
    assert.equal(ticketRes.status, 200);
    assert.equal(ticketRes.body.expiresInSeconds, 60);
    assert.ok(ticketRes.body.ticket);

    // Ticket is rejected if presented to standard REST API routes
    const restAttempt = await srv.request('GET', '/api/auth/me', {
      token: ticketRes.body.ticket,
    });
    assert.equal(restAttempt.status, 401);

    // Ticket connects cleanly to /api/driver/stream
    const ac = new AbortController();
    const streamRes = await fetch(
      `${srv.baseUrl}/api/driver/stream?ticket=${encodeURIComponent(ticketRes.body.ticket)}`,
      { signal: ac.signal }
    );
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/i);
    ac.abort();

    // Legacy ?token= and ?portalKey= on SSE stream are rejected with 401
    const legacyTokenAttempt = await srv.request(
      'GET',
      `/api/driver/stream?token=${encodeURIComponent(authJwt)}`
    );
    assert.equal(legacyTokenAttempt.status, 401);
    assert.equal(legacyTokenAttempt.body.code, 'SSE_QUERY_TOKEN_DEPRECATED');

    // Hospitality portal key ticket exchange
    await inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'key-sse-hosp',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-SSE888',
        accessKeyHash: hashPortalAccessKey('KC-HOSP-SSE888'),
        assignedName: 'SSE Desk',
        propertyScope: 'ALL',
        organizationId: 'org-sse',
        status: 'ACTIVE',
      },
    });

    const hospTicketRes = await srv.request('POST', '/api/auth/sse-ticket', {
      headers: { 'x-portal-key': 'KC-HOSP-SSE888' },
    });
    assert.equal(hospTicketRes.status, 200);
    assert.ok(hospTicketRes.body.ticket);

    const legacyPortalAttempt = await srv.request(
      'GET',
      '/api/hospitality/stream?portalKey=KC-HOSP-SSE888'
    );
    assert.equal(legacyPortalAttempt.status, 401);
    assert.equal(legacyPortalAttempt.body.code, 'SSE_QUERY_TOKEN_DEPRECATED');

    // sessionVersion bump invalidates previously minted SSE ticket
    await inMemoryPrisma.user.update({
      where: { id: driverUser.id },
      data: { sessionVersion: 2 },
    });
    const staleTicketRes = await srv.request(
      'GET',
      `/api/driver/stream?ticket=${encodeURIComponent(ticketRes.body.ticket)}`
    );
    assert.equal(staleTicketRes.status, 401);
    assert.equal(staleTicketRes.body.code, 'INVALID_SSE_TICKET');

    // Sanity check unit ticket issuer structure
    const minted = issueSseTicket({ id: 'u1', role: 'sales' });
    assert.equal(minted.expiresInSeconds, 60);
    assert.ok(minted.ticket.split('.').length === 3);

    // PortalAccessKey Bearer session resolves cleanly on GET /api/auth/me without 404
    const verifyPortalRes = await srv.request('POST', '/api/portal-keys/verify', {
      body: { accessKey: 'KC-HOSP-SSE888', portalType: 'HOSPITALITY' },
    });
    assert.equal(verifyPortalRes.status, 200);
    const portalMeRes = await srv.request('GET', '/api/auth/me', {
      token: verifyPortalRes.body.token,
    });
    assert.equal(portalMeRes.status, 200);
    assert.equal(portalMeRes.body.employeeCode, 'KC-HOSP-SSE888');
    assert.equal(portalMeRes.body.role, 'hospitality');
  });
});
