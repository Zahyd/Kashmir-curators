import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';

const { resetTestState, inMemoryPrisma } = require('./helpers/testHarness');
const agentRoutes = require('../src/routes/agentRoutes').default;
const marketplaceRoutes = require('../src/routes/marketplaceRoutes').default;
const organizationRoutes = require('../src/routes/organizationRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;

function sign(user: { id: string; role: string; email: string; organizationId?: string }) {
  return jwt.sign(
    { id: user.id, role: user.role, email: user.email, organizationId: user.organizationId, sessionVersion: 0 },
    process.env.JWT_SECRET || 'test-jwt-secret'
  );
}

describe('PR #13: Agent Storefront Packages, Moderation & Landing Marketplace Cards', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeEach(async () => {
    resetTestState();
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-alpha',
        name: 'Alpha Kashmir Travels',
        slug: 'alpha-kashmir',
        type: 'AGENCY',
        city: 'Srinagar',
        status: 'ACTIVE',
        tier: 'PRO_DMC',
        isMarketplaceVerified: true,
      },
    });
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-beta',
        name: 'Beta Valley Voyages',
        slug: 'beta-valley',
        type: 'AGENCY',
        city: 'Gulmarg',
        status: 'ACTIVE',
        tier: 'PRO_DMC',
        isMarketplaceVerified: true,
      },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-admin', name: 'Admin', email: 'admin@kc.test', role: 'admin', organizationId: 'kc-primary-dmc', sessionVersion: 0 },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-alpha', name: 'Alpha Agent', email: 'alpha@kc.test', role: 'agent', organizationId: 'org-alpha', sessionVersion: 0 },
    });
    await inMemoryPrisma.agentProfile.create({
      data: { id: 'ap-alpha', userId: 'u-alpha', organizationId: 'org-alpha', companyName: 'Alpha Kashmir Travels', status: 'APPROVED', plan: 'PRO_DMC' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-beta', name: 'Beta Agent', email: 'beta@kc.test', role: 'agent', organizationId: 'org-beta', sessionVersion: 0 },
    });
    await inMemoryPrisma.agentProfile.create({
      data: { id: 'ap-beta', userId: 'u-beta', organizationId: 'org-beta', companyName: 'Beta Valley Voyages', status: 'APPROVED', plan: 'PRO_DMC' },
    });

    const app = express();
    app.use(express.json());
    app.use('/api/agents', agentRoutes);
    app.use('/api/organizations', organizationRoutes);
    app.use('/api/packages', packageRoutes);
    app.use('/api/marketplace', marketplaceRoutes);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(() => {
    if (server?.listening) server.close();
  });

  it('forces PENDING moderation, enforces tenant isolation, and exposes verified competing offers + starting price on /marketplace/home', async () => {
    const adminTok = sign({ id: 'u-admin', role: 'admin', email: 'admin@kc.test', organizationId: 'kc-primary-dmc' });
    const alphaTok = sign({ id: 'u-alpha', role: 'agent', email: 'alpha@kc.test', organizationId: 'org-alpha' });
    const betaTok = sign({ id: 'u-beta', role: 'agent', email: 'beta@kc.test', organizationId: 'org-beta' });

    // 1. Alpha creates a package claiming VERIFIED — server MUST force PENDING
    const createRes = await fetch(`${baseUrl}/api/agents/packages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alphaTok}` },
      body: JSON.stringify({
        name: 'Alpha Gulmarg Escape 4N',
        destination: 'Gulmarg',
        duration: '4 Nights / 5 Days',
        price: 28000,
        moderationStatus: 'VERIFIED',
        visibilityScope: 'MARKETPLACE_SHARED',
        highlights: ['Gondola', '4x4 SUV'],
      }),
    });
    assert.equal(createRes.status, 201);
    const alphaPkg = await createRes.json();
    assert.equal(alphaPkg.moderationStatus, 'PENDING');
    assert.equal(alphaPkg.organizationId, 'org-alpha');

    // 2. Beta cannot modify or delete Alpha's package
    const crossPatch = await fetch(`${baseUrl}/api/agents/packages/${alphaPkg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${betaTok}` },
      body: JSON.stringify({ price: 1 }),
    });
    assert.equal(crossPatch.status, 404);

    // 3. Beta cannot toggle its own isMarketplaceVerified flag
    const selfVerify = await fetch(`${baseUrl}/api/organizations/org-beta`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${betaTok}` },
      body: JSON.stringify({ isMarketplaceVerified: false }),
    });
    assert.equal(selfVerify.status, 403);

    // 4. Beta creates a competing package on the same destination + night count
    const betaCreate = await fetch(`${baseUrl}/api/agents/packages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${betaTok}` },
      body: JSON.stringify({
        name: 'Beta Gulmarg Powder 4N',
        destination: 'Gulmarg',
        duration: '4 Nights / 5 Days',
        price: 24500,
        visibilityScope: 'MARKETPLACE_SHARED',
      }),
    });
    assert.equal(betaCreate.status, 201);
    const betaPkg = await betaCreate.json();

    // 5. Before Admin approves, neither package appears on /api/marketplace/home
    const homeBefore = await (await fetch(`${baseUrl}/api/marketplace/home`)).json();
    assert.equal((homeBefore.trendingPackages || []).length, 0);

    // 6. Admin verifies both packages -> live on homepage with startingPackagePriceInr & competing offers[]
    assert.equal((await fetch(`${baseUrl}/api/packages/${alphaPkg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ moderationStatus: 'VERIFIED' }),
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/packages/${betaPkg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ moderationStatus: 'VERIFIED' }),
    })).status, 200);

    const homeAfter = await (await fetch(`${baseUrl}/api/marketplace/home`)).json();
    assert.equal(homeAfter.trendingPackages.length, 2);
    assert.equal(homeAfter.trendingPackages[0].offerCount, 2);
    assert.equal(homeAfter.trendingPackages[0].offers[0].priceInr, 24500);
    const alphaAgent = homeAfter.agents.find((a: any) => a.id === 'org-alpha');
    assert.equal(alphaAgent.startingPackagePriceInr, 28000);
    const betaAgent = homeAfter.agents.find((a: any) => a.id === 'org-beta');
    assert.equal(betaAgent.startingPackagePriceInr, 24500);

    // 7. Editing price on a live VERIFIED package forces it back to PENDING review
    const reEdit = await fetch(`${baseUrl}/api/agents/packages/${alphaPkg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alphaTok}` },
      body: JSON.stringify({ price: 31000 }),
    });
    assert.equal(reEdit.status, 200);
    const updatedAlpha = await reEdit.json();
    assert.equal(updatedAlpha.moderationStatus, 'PENDING');
  });
});
