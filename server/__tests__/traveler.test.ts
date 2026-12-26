import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { startTestServer, inMemoryPrisma, resetTestState, type TestServerHandle } from './helpers/testHarness';

let appCtx: TestServerHandle;

async function createAndLoginUser(id: string, email: string, name: string) {
  const password = 'TestPassword123!';
  const hash = await bcrypt.hash(password, 10);
  await inMemoryPrisma.user.create({
    data: { id, email, name, password: hash, role: 'user', phone: '+919800000001' },
  });
  const loginRes = await appCtx.request('POST', '/api/auth/login', {
    body: { email, password },
  });
  assert.equal(loginRes.status, 200);
  return { user: loginRes.body.user, token: loginRes.body.token };
}

describe('Traveler Destination Commerce OS API', () => {
  before(async () => {
    appCtx = await startTestServer();
  });

  beforeEach(() => {
    resetTestState();
  });

  after(async () => {
    await appCtx.close();
  });

  it('rejects unauthenticated requests to /api/traveler endpoints', async () => {
    for (const path of ['/api/traveler/rewards', '/api/traveler/payments/ledger', '/api/traveler/notifications']) {
      const res = await appCtx.request('GET', path);
      assert.equal(res.status, 401);
    }
  });

  it('enforces strict ownership isolation across bookings, tracking, and notifications', async () => {
    const a = await createAndLoginUser('u-a', 'a@test.com', 'Traveller A');
    const b = await createAndLoginUser('u-b', 'b@test.com', 'Traveller B');

    const bk = await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-a-1',
        userId: a.user.id,
        type: 'cab',
        itemName: 'Srinagar Airport Transfer',
        bookingDate: new Date('2027-01-10T10:00:00Z'),
        status: 'confirmed',
        totalAmount: 2500,
        details: JSON.stringify({ pickupLocation: 'SXR', dropLocation: 'Dal Lake' }),
      },
    });
    const notif = await inMemoryPrisma.notification.create({
      data: {
        id: 'n-a-1',
        userId: a.user.id,
        title: 'Private Alert',
        message: 'Only for A',
        type: 'info',
      },
    });

    assert.equal((await appCtx.request('GET', `/api/traveler/trips/${bk.id}/details`, { token: b.token })).status, 403);
    assert.equal((await appCtx.request('GET', `/api/traveler/trips/${bk.id}/tracking`, { token: b.token })).status, 403);
    assert.equal(
      (await appCtx.request('PUT', `/api/traveler/trips/${bk.id}/companions`, { token: b.token, body: { companions: [] } })).status,
      403
    );
    assert.equal((await appCtx.request('PATCH', `/api/traveler/notifications/${notif.id}/read`, { token: b.token })).status, 403);

    const aNotifs = await appCtx.request('GET', '/api/traveler/notifications', { token: a.token });
    assert.equal(aNotifs.status, 200);
    assert.equal(aNotifs.body.notifications.length, 1);
    const bNotifs = await appCtx.request('GET', '/api/traveler/notifications', { token: b.token });
    assert.equal(bNotifs.status, 200);
    assert.equal(bNotifs.body.notifications.length, 0);
  });

  it('issues rewards server-side, blocks ineligible claims, prevents duplicates, and blocks profile vault forgery', async () => {
    const a = await createAndLoginUser('u-rew', 'rew@test.com', 'Rewards User');

    // Ineligible before any confirmed trip
    const denyRes = await appCtx.request('POST', '/api/traveler/rewards/shikara/claim', { token: a.token });
    assert.equal(denyRes.status, 403);

    // Attempt forging claimedVouchers + javascript: URL via PUT /api/auth/profile
    const forgeRes = await appCtx.request('PUT', '/api/auth/profile', {
      token: a.token,
      body: {
        uploadedDocuments: JSON.stringify({
          docs: [
            { id: 'bad', name: 'XSS', url: 'javascript:alert(1)', type: 'Other', uploadedAt: 'now' },
            { id: 'ok', name: 'ID', url: 'https://example.com/id.pdf', type: 'Passport', uploadedAt: 'now' },
          ],
          claimedVouchers: { upgrade: { code: 'FORGED-9999', serverIssued: true } },
        }),
      },
    });
    assert.equal(forgeRes.status, 200);
    const afterForge = JSON.parse(forgeRes.body.user.uploadedDocuments);
    assert.equal(afterForge.claimedVouchers, undefined);
    assert.equal(afterForge.docs.length, 1);
    assert.equal(afterForge.docs[0].id, 'ok');

    // Add confirmed booking & claim legitimately
    await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-rew-1',
        userId: a.user.id,
        type: 'hotel',
        itemName: 'Nigeen Cedar Suite',
        bookingDate: new Date('2027-02-01T10:00:00Z'),
        status: 'confirmed',
        totalAmount: 48000,
        details: JSON.stringify({}),
      },
    });

    const claim1 = await appCtx.request('POST', '/api/traveler/rewards/shikara/claim', { token: a.token });
    assert.equal(claim1.status, 201);
    assert.match(claim1.body.claim.code, /^KC-SHIK-[A-F0-9]{8}$/);
    assert.equal(claim1.body.claim.serverIssued, true);

    const claim2 = await appCtx.request('POST', '/api/traveler/rewards/shikara/claim', { token: a.token });
    assert.equal(claim2.status, 409);
  });

  it('returns honest unavailable tracking without simulated driver data and labels seasonal weather estimates', async () => {
    const a = await createAndLoginUser('u-trk', 'trk@test.com', 'Tracking User');
    const bk = await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-trk-1',
        userId: a.user.id,
        type: 'hotel',
        itemName: 'Gulmarg Lodge',
        bookingDate: new Date('2027-01-12T10:00:00Z'),
        status: 'confirmed',
        totalAmount: 30000,
        details: JSON.stringify({}),
      },
    });

    const track = await appCtx.request('GET', `/api/traveler/trips/${bk.id}/tracking`, { token: a.token });
    assert.equal(track.status, 200);
    assert.equal(track.body.available, false);
    assert.equal(track.body.reason, 'NO_CAB_LINKED');
    assert.equal(track.body.driver, null);
    assert.equal(track.body.location, null);

    const weather = await appCtx.request('GET', '/api/weather/alerts');
    assert.equal(weather.status, 200);
    assert.ok(Array.isArray(weather.body) && weather.body.length > 0);
    for (const entry of weather.body) {
      assert.equal(entry.dataSource, 'SEASONAL_ESTIMATE');
      assert.equal(entry.isLiveTelemetry, false);
    }

    const card = await appCtx.request('POST', '/api/safety-card/generate', {
      token: a.token,
      body: { bookingId: bk.id },
    });
    assert.equal(card.status, 201);
    assert.equal(card.body.assignedDriver, null);
  });

  it('revokes all active sessions when sessionVersion increments', async () => {
    const a = await createAndLoginUser('u-sec', 'sec@test.com', 'Security User');
    const okBefore = await appCtx.request('GET', '/api/traveler/sessions', { token: a.token });
    assert.equal(okBefore.status, 200);

    const revoke = await appCtx.request('POST', '/api/traveler/sessions/revoke-all', { token: a.token });
    assert.equal(revoke.status, 200);

    const deniedAfter = await appCtx.request('GET', '/api/traveler/sessions', { token: a.token });
    assert.equal(deniedAfter.status, 401);
  });

  it('computes server-authoritative ledger totals and persists support messages & inquiry feedback', async () => {
    const a = await createAndLoginUser('u-led', 'led@test.com', 'Ledger User');
    const bk = await inMemoryPrisma.booking.create({
      data: {
        id: 'bk-led-1',
        userId: a.user.id,
        type: 'package',
        itemName: 'Dal & Gulmarg 4N',
        bookingDate: new Date('2027-03-01T10:00:00Z'),
        status: 'confirmed',
        totalAmount: 60000,
        details: JSON.stringify({ amountReceived: 20000, amountRefunded: 0 }),
      },
    });
    const inq = await inMemoryPrisma.inquiry.create({
      data: {
        id: 'inq-led-1',
        userId: a.user.id,
        customerName: 'Ledger User',
        email: 'led@test.com',
        phone: '+919800000001',
        destination: 'Srinagar',
        duration: '4N',
        travelers: '2',
        budget: '60000',
        accommodation: 'Houseboat',
      },
    });

    const ledger = await appCtx.request('GET', '/api/traveler/payments/ledger', { token: a.token });
    assert.equal(ledger.status, 200);
    assert.equal(ledger.body.summary.totalBookedInr, 60000);
    assert.equal(ledger.body.summary.totalVerifiedPaidInr, 20000);
    assert.equal(ledger.body.summary.totalOutstandingInr, 40000);

    const supportRes = await appCtx.request('POST', '/api/traveler/support', {
      token: a.token,
      body: { message: 'Need early check-in request', category: 'BOOKING', bookingRef: bk.id },
    });
    assert.equal(supportRes.status, 201);
    const threadRes = await appCtx.request('GET', '/api/traveler/support', { token: a.token });
    assert.equal(threadRes.body.messages.length, 1);

    const fbRes = await appCtx.request('POST', `/api/traveler/inquiries/${inq.id}/feedback`, {
      token: a.token,
      body: { feedback: 'Can we upgrade to Nigeen Lake?' },
    });
    assert.equal(fbRes.status, 200);
    assert.equal(fbRes.body.inquiry.feedback, 'Can we upgrade to Nigeen Lake?');
  });
});
