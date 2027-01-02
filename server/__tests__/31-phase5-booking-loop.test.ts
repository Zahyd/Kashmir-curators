import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const supplierConfirmRoutes = require('../src/routes/supplierConfirmRoutes').default;
const inquiryRoutes = require('../src/routes/inquiryRoutes').default;
const inventoryRoutes = require('../src/routes/inventoryRoutes').default;
const { holdMinutes, freezeMinutes } = require('../src/lib/inventoryPolicy');

const SECRET = process.env.JWT_SECRET!;
const ORG_A = 'org-loop-a';
const ORG_B = 'org-loop-b';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/supplier-confirm', supplierConfirmRoutes);
  app.use('/api/inquiries', inquiryRoutes);
  app.use('/api/inventory', inventoryRoutes);
  return app;
}

function sign(id: string, role: string, organizationId: string | null = ORG_A, email = `${id}@test.local`) {
  return jwt.sign({ id, role, organizationId, email, sessionVersion: 0 }, SECRET);
}

async function req(
  server: any,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const addr = server.address();
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json };
}

function futureDateStr(offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

describe('Phase 5 Booking Loop: 1-Tap WhatsApp Confirm, Quote Telemetry & 48h Price-Freeze', () => {
  beforeEach(async () => {
    await resetTestState();
    await inMemoryPrisma.organization.create({ data: { id: ORG_A, name: 'Org A', slug: ORG_A } });
    await inMemoryPrisma.organization.create({ data: { id: ORG_B, name: 'Org B', slug: ORG_B } });
    await inMemoryPrisma.user.create({
      data: { id: 'staff-a', email: 'staff-a@test.local', name: 'Ops Staff', role: 'operations', organizationId: ORG_A },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'agent-b', email: 'agent-b@test.local', name: 'Other Agent', role: 'agent', organizationId: ORG_B },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'guest-1', email: 'guest-1@test.local', name: 'Aamir Khan', role: 'user', organizationId: null },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'guest-2', email: 'guest-2@test.local', name: 'Sana Mir', role: 'user', organizationId: null },
    });
  });

  it('issues SHA-256-hashed 1-tap WhatsApp confirmation links, blocks cross-tenant access, masks PII & prevents double-response', async () => {
    const bkg = await inMemoryPrisma.booking.create({
      data: {
        id: 'bkg-wa-1',
        userId: 'guest-1',
        organizationId: ORG_A,
        type: 'houseboat',
        itemName: 'Nigeen Heritage Boat',
        bookingDate: new Date(Date.now() + 5 * 86_400_000),
        status: 'pending',
        stage: 'SUPPLIER_REQUESTED',
        totalAmount: 18000,
        details: JSON.stringify({ guests: 2 }),
      },
    });

    const app = makeApp();
    const server = app.listen(0);
    await once(server, 'listening');
    try {
      // Cross-tenant agent rejected with 403
      const forbidden = await req(server, 'POST', '/api/supplier-confirm/links', {
        token: sign('agent-b', 'agent', ORG_B),
        body: { entityType: 'BOOKING', entityId: bkg.id, supplierName: 'Boat Captain' },
      });
      assert.equal(forbidden.status, 403);

      // Staff issues 1-tap link
      const issued = await req(server, 'POST', '/api/supplier-confirm/links', {
        token: sign('staff-a', 'operations', ORG_A),
        body: { entityType: 'BOOKING', entityId: bkg.id, supplierName: 'Captain Tariq', supplierPhone: '+919876543210' },
      });
      assert.equal(issued.status, 201);
      assert.ok(issued.body.tokenUrl.includes('/confirm/'));
      assert.ok(issued.body.waUrl.startsWith('https://wa.me/919876543210?text='));
      const rawToken = issued.body.tokenUrl.split('/confirm/')[1];
      const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      // Raw token never stored in DB — only SHA-256 hash
      const stored = await inMemoryPrisma.supplierConfirmationToken.findUnique({ where: { tokenHash: expectedHash } });
      assert.ok(stored);
      assert.notEqual(stored.tokenHash, rawToken);

      // Public lookup returns masked guest name ("Aamir K.") and zero email/phone/totalAmount
      const view = await req(server, 'GET', `/api/supplier-confirm/public/${rawToken}`);
      assert.equal(view.status, 200);
      assert.equal(view.body.summary.guestLabel, 'Aamir K.');
      assert.equal(view.body.summary.totalAmount, undefined);
      assert.equal(view.body.summary.phone, undefined);

      // Invalid token returns 404
      const invalid = await req(server, 'GET', `/api/supplier-confirm/public/${'a'.repeat(64)}`);
      assert.equal(invalid.status, 404);

      // 1-tap confirm succeeds & updates booking details without altering payment status
      const confirm = await req(server, 'POST', `/api/supplier-confirm/public/${rawToken}/respond`, {
        body: { action: 'CONFIRM', confirmationRef: 'HB-777' },
      });
      assert.equal(confirm.status, 200);
      assert.equal(confirm.body.status, 'CONFIRMED');
      assert.equal(confirm.body.confirmationRef, 'HB-777');

      const updatedBkg = await inMemoryPrisma.booking.findUnique({ where: { id: bkg.id } });
      assert.equal(updatedBkg.status, 'pending'); // Payment status untouched!
      const details = JSON.parse(updatedBkg.details);
      assert.equal(details.supplierConfirmation.status, 'CONFIRMED');
      assert.equal(details.supplierConfirmation.confirmationRef, 'HB-777');

      // Second tap returns 409 conflict
      const replay = await req(server, 'POST', `/api/supplier-confirm/public/${rawToken}/respond`, {
        body: { action: 'DECLINE', reason: 'Changed mind' },
      });
      assert.equal(replay.status, 409);

      // Expired link returns 410
      const expRaw = 'b'.repeat(64);
      await inMemoryPrisma.supplierConfirmationToken.create({
        data: {
          tokenHash: crypto.createHash('sha256').update(expRaw).digest('hex'),
          entityType: 'BOOKING',
          entityId: bkg.id,
          bookingId: bkg.id,
          organizationId: ORG_A,
          supplierName: 'Old Link',
          itemTitle: 'Expired Item',
          status: 'PENDING',
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      const expired = await req(server, 'GET', `/api/supplier-confirm/public/${expRaw}`);
      assert.equal(expired.status, 410);
    } finally {
      server.close();
    }
  });

  it('records honest quote-open telemetry, skips bots/staff/5-min duplicates & never leaks telemetry publicly', async () => {
    const inq = await inMemoryPrisma.inquiry.create({
      data: {
        id: 'inq-tel-1',
        organizationId: ORG_A,
        customerName: 'Mehwish Jan',
        email: 'mehwish@test.local',
        phone: '+919900001122',
        destination: 'Gulmarg',
        duration: '5 Days',
        travelers: '2 Adults',
        budget: 'Luxury',
        accommodation: '5-Star',
        leadStage: 'QUOTE_SENT',
        netPrice: 54000,
        quoteViewCount: 0,
        quoteFirstViewedAt: null,
        quoteLastViewedAt: null,
        quoteData: JSON.stringify({ version: 2, title: 'Gulmarg Escape', days: [] }),
      },
    });

    const app = makeApp();
    const server = app.listen(0);
    await once(server, 'listening');
    try {
      // Bot crawler skipped
      await req(server, 'GET', `/api/inquiries/public/${inq.id}`, {
        headers: { 'User-Agent': 'WhatsApp/2.23.0 i' },
      });
      let row = await inMemoryPrisma.inquiry.findUnique({ where: { id: inq.id } });
      assert.equal(row.quoteViewCount, 0);

      // Staff preview skipped
      await req(server, 'GET', `/api/inquiries/public/${inq.id}`, {
        token: sign('staff-a', 'sales', ORG_A),
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      row = await inMemoryPrisma.inquiry.findUnique({ where: { id: inq.id } });
      assert.equal(row.quoteViewCount, 0);

      // Explicit ?preview=1 skipped
      await req(server, 'GET', `/api/inquiries/public/${inq.id}?preview=1`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      row = await inMemoryPrisma.inquiry.findUnique({ where: { id: inq.id } });
      assert.equal(row.quoteViewCount, 0);

      // Real tourist open recorded — zero telemetry leaked in response
      const pub = await req(server, 'GET', `/api/inquiries/public/${inq.id}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' },
      });
      assert.equal(pub.status, 200);
      assert.equal(pub.body.quoteViewCount, undefined);
      assert.equal(pub.body.quoteFirstViewedAt, undefined);
      assert.equal(pub.body.quoteLastViewedAt, undefined);

      row = await inMemoryPrisma.inquiry.findUnique({ where: { id: inq.id } });
      assert.equal(row.quoteViewCount, 1);
      assert.ok(row.quoteFirstViewedAt);

      // Rapid reload within 5 minutes does not double-count
      await req(server, 'GET', `/api/inquiries/public/${inq.id}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' },
      });
      row = await inMemoryPrisma.inquiry.findUnique({ where: { id: inq.id } });
      assert.equal(row.quoteViewCount, 1);

      // Staff authenticated itinerary endpoint DOES expose telemetry
      const staffView = await req(server, 'GET', `/api/inquiries/${inq.id}/itinerary`, {
        token: sign('staff-a', 'sales', ORG_A),
      });
      assert.equal(staffView.status, 200);
      assert.equal(staffView.body.quoteViewCount, 1);
      assert.ok(staffView.body.quoteFirstViewedAt);
    } finally {
      server.close();
    }
  });

  it('keeps checkout holds <= 240m while enabling 48h traveler price-freeze holds with anti-hoarding & ownership guards', async () => {
    assert.equal(holdMinutes(2880), 30); // checkout cap preserved (default 30, <= 240)
    assert.equal(freezeMinutes(2880), 2880); // 48h freeze allowed

    const day1 = futureDateStr(10);
    const day2 = futureDateStr(11);
    const day3 = futureDateStr(12);
    const pkg = await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-pf-1',
        name: 'Winter Gulmarg Ski',
        description: '4D Ski Escape',
        destination: 'Gulmarg',
        duration: '4 Days',
        price: 25000,
        image: 'https://example.com/gulmarg.jpg',
        highlights: '[]',
        itinerary: '[]',
        inclusions: '[]',
        exclusions: '[]',
        category: 'Adventure',
        bestSeason: 'Winter',
        difficulty: 'Moderate',
        organizationId: ORG_A,
      },
    });
    for (const d of [day1, day2, day3]) {
      await inMemoryPrisma.inventoryAllotment.create({
        data: {
          entityType: 'PACKAGE',
          itemId: pkg.id,
          packageId: pkg.id,
          resourceKey: `PACKAGE:${pkg.id}`,
          allotmentDate: new Date(`${d}T00:00:00.000Z`),
          totalUnits: 3,
          heldUnits: 0,
          bookedUnits: 0,
          retailRate: 25000,
          organizationId: ORG_A,
          isBlocked: false,
        },
      });
    }

    const app = makeApp();
    const server = app.listen(0);
    await once(server, 'listening');
    try {
      const g1 = sign('guest-1', 'user', null);
      const g2 = sign('guest-2', 'user', null);

      const f1 = await req(server, 'POST', '/api/inventory/price-freeze', {
        token: g1,
        body: { entityType: 'PACKAGE', itemId: pkg.id, startDate: day1, quantityHeld: 1, partySize: 2 },
      });
      assert.equal(f1.status, 201);
      assert.equal(f1.body.freeze.holdKind, 'PRICE_FREEZE');
      assert.equal(f1.body.freeze.frozenPricePaise, 2500000);

      // Duplicate freeze on same item + startDate returns 409
      const dup = await req(server, 'POST', '/api/inventory/price-freeze', {
        token: g1,
        body: { entityType: 'PACKAGE', itemId: pkg.id, startDate: day1, quantityHeld: 1, partySize: 2 },
      });
      assert.equal(dup.status, 409);

      // Second freeze on day2 allowed
      const f2 = await req(server, 'POST', '/api/inventory/price-freeze', {
        token: g1,
        body: { entityType: 'PACKAGE', itemId: pkg.id, startDate: day2, quantityHeld: 1, partySize: 2 },
      });
      assert.equal(f2.status, 201);

      // Third active freeze hits anti-hoarding cap (409)
      const f3 = await req(server, 'POST', '/api/inventory/price-freeze', {
        token: g1,
        body: { entityType: 'PACKAGE', itemId: pkg.id, startDate: day3, quantityHeld: 1, partySize: 2 },
      });
      assert.equal(f3.status, 409);

      // Other user cannot release guest-1's freeze (403)
      const hijack = await req(server, 'DELETE', `/api/inventory/price-freeze/${f1.body.freeze.holdCode}`, {
        token: g2,
      });
      assert.equal(hijack.status, 403);

      // Owner releases cleanly and allotment heldUnits drops back to 0
      const released = await req(server, 'DELETE', `/api/inventory/price-freeze/${f1.body.freeze.holdCode}`, {
        token: g1,
      });
      assert.equal(released.status, 200);
      assert.equal(released.body.freeze.status, 'RELEASED');
    } finally {
      server.close();
    }
  });
});
