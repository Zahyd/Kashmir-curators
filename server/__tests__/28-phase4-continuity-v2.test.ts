import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const phase3Routes = require('../src/routes/phase3Routes').default;
const disruptionRoutes = require('../src/routes/disruptionRoutes').default;

function makeToken(role: string, id: string, organizationId?: string) {
  return jwt.sign(
    { id, role, email: `${id}@test.local`, name: id, organizationId, sessionVersion: 0 },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(base: string, method: string, urlPath: string, token?: string, body?: unknown) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, headers: res.headers, body: (await res.json().catch(() => ({}))) as any };
}

describe('Phase 4 Pillar 1: Continuity v2 RBAC & FX P2021 503 Guard', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(tenantMiddleware);
    app.use('/api/platform', phase3Routes);
    app.use('/api/disruptions', disruptionRoutes);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    (server as any)?.closeAllConnections?.();
  });

  beforeEach(() => {
    resetTestState();
  });

  it('returns 503 SCHEMA_NOT_READY on FxRate P2021 and preserves 500 for unrelated errors', async () => {
    const target = inMemoryPrisma.fxRate as any;
    const origFindMany = target.findMany;
    try {
      target.findMany = async () => {
        const err = new Error('The table `public.FxRate` does not exist') as Error & { code: string };
        err.code = 'P2021';
        throw err;
      };
      const missing = await reqJson(baseUrl, 'GET', '/api/platform/fx/rates');
      assert.equal(missing.status, 503);
      assert.equal(missing.body.code, 'SCHEMA_NOT_READY');
      assert.equal(missing.headers.get('retry-after'), '30');

      target.findMany = async () => {
        throw new Error('Unexpected database panic');
      };
      const other = await reqJson(baseUrl, 'GET', '/api/platform/fx/rates');
      assert.equal(other.status, 500);
      assert.equal(other.body.code, undefined);
    } finally {
      target.findMany = origFindMany;
    }
  });

  it('scopes my-proposals, agent-proposals, and supplier-proposals strictly by owner, org, and role without leaking sensitive fields', async () => {
    const orgA = randomUUID();
    const orgB = randomUUID();
    await inMemoryPrisma.organization.create({ data: { id: orgA, name: 'Org A', slug: 'org-a', type: 'AGENCY', status: 'ACTIVE' } });
    await inMemoryPrisma.organization.create({ data: { id: orgB, name: 'Org B', slug: 'org-b', type: 'AGENCY', status: 'ACTIVE' } });

    await inMemoryPrisma.user.create({ data: { id: 'trav-a', email: 'trava@t.local', name: 'Traveller A', role: 'user', organizationId: orgA } });
    await inMemoryPrisma.user.create({ data: { id: 'trav-b', email: 'travb@t.local', name: 'Traveller B', role: 'user', organizationId: orgB } });
    await inMemoryPrisma.user.create({ data: { id: 'agt-a', email: 'agta@t.local', name: 'Agent A', role: 'agent', organizationId: orgA } });
    await inMemoryPrisma.agentProfile.create({ data: { id: 'ap-a', userId: 'agt-a', organizationId: orgA, companyName: 'Agency A', status: 'APPROVED', commissionPct: 10 } });
    await inMemoryPrisma.user.create({ data: { id: 'sup-a', email: 'supa@t.local', name: 'Sup A', role: 'supplier', organizationId: orgA } });
    await inMemoryPrisma.supplier.create({ data: { id: 's-a', userId: 'sup-a', organizationId: orgA, companyName: 'Sup Co', contactPerson: 'Owner', email: 'supa@t.local', phone: '999', type: 'HOTEL', verificationStatus: 'VERIFIED' } });
    await inMemoryPrisma.user.create({ data: { id: 'sup-b', email: 'supb@t.local', name: 'Sup B', role: 'supplier', organizationId: orgB } });
    await inMemoryPrisma.supplier.create({ data: { id: 's-b', userId: 'sup-b', organizationId: orgB, companyName: 'Other Co', contactPerson: 'Other', email: 'supb@t.local', phone: '888', type: 'HOTEL', verificationStatus: 'VERIFIED' } });

    const adv = await inMemoryPrisma.travelAdvisory.create({ data: { id: 'adv-1', location: 'Gulmarg', status: 'Closed', message: 'Snow', isVerified: true, source: 'Traffic Police' } });
    const inqA = await inMemoryPrisma.inquiry.create({ data: { id: 'inq-a', organizationId: orgA, userId: 'trav-a', agentId: 'agt-a', customerName: 'Private Guest Name', phone: '+919999999999', email: 'trava@t.local', destination: 'Gulmarg', duration: '3D', travelers: '2', budget: '50000', accommodation: '4-star', leadStage: 'CONFIRMED', status: 'confirmed' } });
    const bkgA = await inMemoryPrisma.booking.create({ data: { id: 'bkg-a', userId: 'trav-a', organizationId: orgA, type: 'hotel', itemName: 'Original Alpine Hotel', bookingDate: new Date('2099-02-01'), totalAmount: 10000, status: 'confirmed', details: '{}' } });
    const impA = await inMemoryPrisma.disruptionImpact.create({ data: { id: 'imp-a', advisoryId: adv.id, organizationId: orgA, bookingId: bkgA.id, inquiryId: inqA.id, affectedDestination: 'Gulmarg', status: 'DETECTED' } });
    await inMemoryPrisma.hotel.create({ data: { id: 'htl-rep-a', name: 'Replacement Cedar Stay', location: 'Srinagar', starRating: 4, pricePerNight: 11000, description: 'Safe', amenities: '[]', roomTypes: '[]', image: '', organizationId: orgA } });

    await inMemoryPrisma.recoveryProposal.create({
      data: {
        id: 'prop-a',
        impactId: impA.id,
        bookingId: bkgA.id,
        organizationId: orgA,
        supplierId: 's-a',
        entityType: 'HOTEL',
        itemId: 'htl-rep-a',
        hotelId: 'htl-rep-a',
        quantity: 1,
        partySize: 2,
        startDate: new Date('2099-02-01'),
        endDate: new Date('2099-02-02'),
        priceSnapshot: { currency: 'INR', days: [{ date: '2099-02-01', unitPaise: 1100000 }], totalPaise: 1100000 },
        originalPricePaise: BigInt(1000000),
        priceDeltaPaise: BigInt(100000),
        createdById: 'ops-1',
        status: 'PROPOSED',
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });

    // Traveller A sees own proposal with server-computed priceDeltaPaise and zero PII/secrets
    const travARes = await reqJson(baseUrl, 'GET', '/api/disruptions/my-proposals', makeToken('user', 'trav-a', orgA));
    assert.equal(travARes.status, 200);
    assert.equal(travARes.body.proposals.length, 1);
    assert.equal(travARes.body.proposals[0].originalPricePaise, 1000000);
    assert.equal(travARes.body.proposals[0].priceDeltaPaise, 100000);
    assert.equal(travARes.body.proposals[0].replacementTitle, 'Replacement Cedar Stay');
    assert.doesNotMatch(JSON.stringify(travARes.body), /Private Guest Name|\+919999999999|holdCode|holdId|netRate|approvedById|supplierConfirmedById|recoveredById/);

    // Traveller B sees zero proposals
    const travBRes = await reqJson(baseUrl, 'GET', '/api/disruptions/my-proposals', makeToken('user', 'trav-b', orgB));
    assert.equal(travBRes.status, 200);
    assert.equal(travBRes.body.proposals.length, 0);

    // Agent A sees assigned inquiry's proposal; traveller cannot call agent-proposals
    const agtARes = await reqJson(baseUrl, 'GET', '/api/disruptions/agent-proposals', makeToken('agent', 'agt-a', orgA));
    assert.equal(agtARes.status, 200);
    assert.equal(agtARes.body.proposals.length, 1);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/agent-proposals', makeToken('user', 'trav-a', orgA))).status, 403);

    // Agent cannot call staff-only affected-bookings or proposal creation
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/affected-bookings', makeToken('agent', 'agt-a', orgA))).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', `/api/disruptions/${impA.id}/proposals`, makeToken('agent', 'agt-a', orgA), {})).status, 403);

    // Owning Supplier A sees proposal; Supplier B (Org B) sees zero
    const supARes = await reqJson(baseUrl, 'GET', '/api/disruptions/supplier-proposals', makeToken('supplier', 'sup-a', orgA));
    assert.equal(supARes.status, 200);
    assert.equal(supARes.body.proposals.length, 1);
    const supBRes = await reqJson(baseUrl, 'GET', '/api/disruptions/supplier-proposals', makeToken('supplier', 'sup-b', orgB));
    assert.equal(supBRes.status, 200);
    assert.equal(supBRes.body.proposals.length, 0);

    // Unauthenticated callers rejected
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/my-proposals')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/agent-proposals')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/disruptions/supplier-proposals')).status, 401);
  });
});
