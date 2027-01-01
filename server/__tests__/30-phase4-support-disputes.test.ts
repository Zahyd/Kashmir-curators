import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const supportRoutes = require('../src/routes/supportRoutes').default;
const travelerRoutes = require('../src/routes/travelerRoutes').default;
const { syncLegacySupportMessagesForUser } = require('../src/services/supportService');

const SECRET = process.env.JWT_SECRET!;
const ORG = 'org-sup-a';
const ORG_B = 'org-sup-b';

function makeApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/support', supportRoutes);
  app.use('/api/traveler', travelerRoutes);
  return app;
}

function sign(id: string, role: string, organizationId = ORG) {
  return jwt.sign({ id, role, organizationId, sessionVersion: 0 }, SECRET);
}

async function req(server: any, method: string, path: string, token?: string, body?: unknown) {
  const addr = server.address();
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, body: json, text };
}

// Valid minimal PNG magic header + padding (>12 bytes)
const VALID_PNG_B64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]).toString('base64');

describe('Phase 4 Pillar 3: Support, Disputes, Chargeback Export & Reliability Appeals', () => {
  beforeEach(async () => {
    resetTestState();
    await inMemoryPrisma.organization.create({ data: { id: ORG, name: 'Org A', slug: 'org-a', isMarketplaceVerified: true } });
    await inMemoryPrisma.organization.create({ data: { id: ORG_B, name: 'Org B', slug: 'org-b', isMarketplaceVerified: true } });

    await inMemoryPrisma.user.create({
      data: {
        id: 'u-guest',
        email: 'guest@test.local',
        name: 'Guest One',
        role: 'user',
        organizationId: ORG,
        uploadedDocuments: JSON.stringify({
          docs: [{ id: 'doc-keep', name: 'Passport', url: 'https://example.com/p.pdf' }],
          supportMessages: [
            {
              id: 'SUP-LEGACY1',
              sender: 'traveler',
              category: 'PAYMENT',
              bookingRef: 'bkg-1',
              message: 'My advance payment did not show up.',
              status: 'RECEIVED_BY_DESK',
              createdAt: '2026-12-01T10:00:00.000Z',
            },
          ],
        }),
      },
    });
    await inMemoryPrisma.user.create({ data: { id: 'u-other', email: 'other@test.local', name: 'Other Guest', role: 'user', organizationId: ORG } });
    await inMemoryPrisma.user.create({ data: { id: 'u-ops', email: 'ops@test.local', name: 'Ops Agent', role: 'operations', organizationId: ORG } });
    await inMemoryPrisma.user.create({ data: { id: 'u-fin', email: 'fin@test.local', name: 'Finance Officer', role: 'finance', organizationId: ORG } });
    await inMemoryPrisma.user.create({ data: { id: 'u-sup', email: 'sup@test.local', name: 'Hotel Partner', role: 'supplier', organizationId: ORG } });
    await inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-1',
        userId: 'u-sup',
        organizationId: ORG,
        companyName: 'Cedar Stay Co',
        contactPerson: 'Owner',
        email: 'sup@test.local',
        phone: '9999999999',
        type: 'HOTEL',
        verificationStatus: 'VERIFIED',
      },
    });
    await inMemoryPrisma.hotel.create({
      data: {
        id: 'h-1',
        organizationId: ORG,
        name: 'Cedar Stay',
        location: 'Srinagar',
        starRating: 4,
        pricePerNight: 5000,
        description: 'Test',
        image: '',
        amenities: '[]',
        roomTypes: '[]',
      },
    });
    await inMemoryPrisma.booking.create({
      data: {
        id: 'bkg-1',
        userId: 'u-guest',
        organizationId: ORG,
        type: 'hotel',
        itemName: 'Cedar Stay',
        bookingDate: new Date('2026-12-10T00:00:00.000Z'),
        details: JSON.stringify({
          cancellationPolicy: 'Free up to 7 days',
          amountReceived: 5000,
          securityPin: 'SECRET_PIN_999',
          driverPhone: '+919999900000',
        }),
        totalAmount: 5000,
        status: 'confirmed',
        stage: 'CONFIRMED',
      },
    });
    await inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'res-1',
        hotelId: 'h-1',
        organizationId: ORG,
        guestName: 'Guest One',
        guestEmail: 'guest@test.local',
        guestPhone: '+918888877777',
        guestIdType: 'AADHAAR',
        guestIdNumber: '1234-5678-9012',
        secureToken: 'SUPER_SECRET_TOKEN_XYZ',
        contractRate: 3000,
        profitMargin: 2000,
        checkIn: new Date('2026-12-10'),
        checkOut: new Date('2026-12-12'),
        roomType: 'Deluxe',
        status: 'Rejected',
        confirmationStage: 'REJECTED_UNAVAILABLE',
        lifecycleStatus: 'HOTEL_DECLINED',
        totalAmount: 5000,
      },
    });
    await inMemoryPrisma.transactionLedger.create({
      data: {
        organizationId: ORG,
        bookingId: 'bkg-1',
        paymentId: 'pay_test_1',
        orderId: 'ord_test_1',
        type: 'CREDIT',
        amount: 5000,
        description: 'Captured payment for guest@test.local',
      },
    });
  });

  it('bridges legacy vault messages idempotently without losing docs or duplicating tickets', async () => {
    const first = await syncLegacySupportMessagesForUser('u-guest');
    const second = await syncLegacySupportMessagesForUser('u-guest');
    assert.equal(first.migrated, 1);
    assert.equal(second.migrated, 0);

    const user = await inMemoryPrisma.user.findUnique({ where: { id: 'u-guest' } });
    const parsedVault = JSON.parse(user.uploadedDocuments);
    assert.equal(parsedVault.docs.length, 1);
    assert.equal(parsedVault.docs[0].id, 'doc-keep');

    const tickets = await inMemoryPrisma.supportTicket.findMany({ where: { createdById: 'u-guest' } });
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0].category, 'PAYMENT');
    assert.equal(tickets[0].priority, 'HIGH');
  });

  it('enforces internal note isolation, attachment validation, SLA, reopening rules & redacted chargeback export RBAC', async () => {
    const server = makeApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const guestTok = sign('u-guest', 'user');
      const otherTok = sign('u-other', 'user');
      const opsTok = sign('u-ops', 'operations');
      const finTok = sign('u-fin', 'finance');

      // Bad attachment (fake PNG / SVG payload) rejected
      const badAtt = await req(server, 'POST', '/api/support/tickets', guestTok, {
        category: 'CHARGEBACK',
        subject: 'Dispute charge',
        body: 'Requesting evidence review.',
        bookingId: 'bkg-1',
        hotelReservationId: 'res-1',
        attachments: [{ fileName: 'evil.svg', mimeType: 'image/svg+xml', dataBase64: Buffer.from('<svg/>').toString('base64') }],
      });
      assert.equal(badAtt.status, 400);
      assert.equal(badAtt.body.code, 'INVALID_ATTACHMENT');

      // Valid ticket with verified PNG magic bytes
      const created = await req(server, 'POST', '/api/support/tickets', guestTok, {
        category: 'CHARGEBACK',
        subject: 'Bank dispute claim',
        body: 'I need confirmation details for my bank.',
        bookingId: 'bkg-1',
        hotelReservationId: 'res-1',
        attachments: [{ fileName: '../receipt.png', mimeType: 'image/png', dataBase64: VALID_PNG_B64 }],
      });
      assert.equal(created.status, 201);
      const tId = created.body.ticket.id;
      assert.equal(created.body.ticket.priority, 'URGENT');
      const attId = created.body.messages[0].attachments[0].id;
      assert.equal(created.body.messages[0].attachments[0].fileName, 'receipt.png');

      // Other customer denied ticket & attachment
      assert.equal((await req(server, 'GET', `/api/support/tickets/${tId}`, otherTok)).status, 403);
      assert.equal((await req(server, 'GET', `/api/support/attachments/${attId}`, otherTok)).status, 403);

      // Owner downloads attachment with nosniff + attachment disposition
      const dl = await req(server, 'GET', `/api/support/attachments/${attId}`, guestTok);
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
      assert.match(dl.headers.get('content-disposition') || '', /^attachment; filename="receipt\.png"/);

      // Customer CANNOT post internal note
      const badNote = await req(server, 'POST', `/api/support/tickets/${tId}/messages`, guestTok, {
        body: 'Trying to spoof internal note',
        isInternal: true,
      });
      assert.equal(badNote.status, 403);
      assert.equal(badNote.body.code, 'INTERNAL_NOTE_FORBIDDEN');

      // Staff posts internal note with sensitive secret text
      const staffNote = await req(server, 'POST', `/api/support/tickets/${tId}/messages`, opsTok, {
        body: 'SECRET_INTERNAL_INVESTIGATION_NOTE',
        isInternal: true,
      });
      assert.equal(staffNote.status, 201);

      // Customer thread NEVER sees internal note
      const guestView = await req(server, 'GET', `/api/support/tickets/${tId}`, guestTok);
      assert.equal(guestView.status, 200);
      assert.doesNotMatch(JSON.stringify(guestView.body), /SECRET_INTERNAL_INVESTIGATION_NOTE/);

      // Legacy /api/traveler/support also NEVER leaks internal note
      const legacyView = await req(server, 'GET', '/api/traveler/support', guestTok);
      assert.equal(legacyView.status, 200);
      assert.doesNotMatch(JSON.stringify(legacyView.body), /SECRET_INTERNAL_INVESTIGATION_NOTE/);

      // Operations & customer DENIED chargeback export; finance ALLOWED
      assert.equal((await req(server, 'GET', `/api/support/tickets/${tId}/chargeback-evidence`, opsTok)).status, 403);
      assert.equal((await req(server, 'GET', `/api/support/tickets/${tId}/chargeback-evidence`, guestTok)).status, 403);

      const evJson = await req(server, 'GET', `/api/support/tickets/${tId}/chargeback-evidence?format=json`, finTok);
      assert.equal(evJson.status, 200);
      const serialized = JSON.stringify(evJson.body);
      assert.doesNotMatch(serialized, /SECRET_INTERNAL_INVESTIGATION_NOTE/);
      assert.doesNotMatch(serialized, /SUPER_SECRET_TOKEN_XYZ/);
      assert.doesNotMatch(serialized, /1234-5678-9012/);
      assert.doesNotMatch(serialized, /SECRET_PIN_999/);
      assert.doesNotMatch(serialized, /profitMargin|contractRate/);
      assert.match(serialized, /pay_test_1/);

      const evHtml = await req(server, 'GET', `/api/support/tickets/${tId}/chargeback-evidence?format=html`, finTok);
      assert.equal(evHtml.status, 200);
      assert.match(evHtml.headers.get('content-type') || '', /text\/html/);
      assert.doesNotMatch(evHtml.text, /SECRET_INTERNAL_INVESTIGATION_NOTE/);

      // Closing & reopening rules
      const noResNote = await req(server, 'PATCH', `/api/support/tickets/${tId}`, opsTok, { status: 'RESOLVED' });
      assert.equal(noResNote.status, 400);
      const closed = await req(server, 'PATCH', `/api/support/tickets/${tId}`, opsTok, {
        status: 'CLOSED',
        resolutionNote: 'Evidence package delivered to bank.',
      });
      assert.equal(closed.status, 200);
      const illegalJump = await req(server, 'PATCH', `/api/support/tickets/${tId}`, opsTok, { status: 'RESOLVED' });
      assert.equal(illegalJump.status, 409);
      const reopened = await req(server, 'PATCH', `/api/support/tickets/${tId}`, opsTok, {
        status: 'OPEN',
        reason: 'Bank requested clarification',
      });
      assert.equal(reopened.status, 200);
      assert.equal(reopened.body.ticket.reopenedCount, 1);
    } finally {
      server.close();
    }
  });

  it('enforces supplier reliability appeal integrity (no auto score change until authorized OVERTURNED)', async () => {
    const server = makeApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const supTok = sign('u-sup', 'supplier');
      const opsTok = sign('u-ops', 'operations');

      const appeal = await req(server, 'POST', '/api/support/appeals', supTok, {
        subject: 'Snowstorm forced decline on res-1',
        body: 'Road was blocked by snowfall; see police bulletin.',
        hotelReservationId: 'res-1',
        appealEvidence: 'J&K traffic alert bulletin #42',
      });
      assert.equal(appeal.status, 201);
      const tId = appeal.body.ticket.id;

      // Submitting appeal creates ZERO reliability exclusions automatically
      assert.equal(await inMemoryPrisma.supplierReliabilityExclusion.count({}), 0);

      // Supplier cannot self-adjudicate
      const selfAttempt = await req(server, 'POST', `/api/support/tickets/${tId}/resolve-appeal`, supTok, {
        outcome: 'OVERTURNED',
        reason: 'Approving my own appeal request',
      });
      assert.equal(selfAttempt.status, 403);

      // Staff OVERTURNED creates exactly one exclusion record
      const resolved = await req(server, 'POST', `/api/support/tickets/${tId}/resolve-appeal`, opsTok, {
        outcome: 'OVERTURNED',
        reason: 'Verified official highway closure overlapped stay dates.',
      });
      assert.equal(resolved.status, 200);
      assert.equal(resolved.body.ticket.appealOutcome, 'OVERTURNED');
      assert.equal(await inMemoryPrisma.supplierReliabilityExclusion.count({}), 1);

      // Duplicate adjudication blocked 409
      const dup = await req(server, 'POST', `/api/support/tickets/${tId}/resolve-appeal`, opsTok, {
        outcome: 'UPHELD',
        reason: 'Trying to overwrite settled decision.',
      });
      assert.equal(dup.status, 409);
    } finally {
      server.close();
    }
  });
});
