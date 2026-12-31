import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import {
  signPaymentRequestToken,
  verifyPaymentRequestToken,
} from '../src/lib/paymentLinkToken';
import { getRecentBookings } from '../src/controllers/bookingController';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const paymentRoutes = require('../src/routes/paymentRoutes').default;
const userRoutes = require('../src/routes/userRoutes').default;
const authRoutes = require('../src/routes/authRoutes').default;

function makeToken(role: string, id: string, email: string) {
  return jwt.sign({ id, email, role, name: id }, process.env.JWT_SECRET!, { algorithm: 'HS256' });
}

describe('Phase 1B: Payment QR Privacy, Signed Tokens, Anonymized Feed & DPDP', () => {
  describe('HMAC payment request tokens', () => {
    it('accepts valid token for matching paymentId and rejects tampering, wrong id, or expiry', () => {
      const now = 1_760_000_000_000;
      const tok = signPaymentRequestToken('TXN-KC-1234', 3600, now);
      assert.equal(verifyPaymentRequestToken('TXN-KC-1234', tok, now + 1000), true);
      assert.equal(verifyPaymentRequestToken('TXN-KC-9999', tok, now + 1000), false);
      assert.equal(verifyPaymentRequestToken('TXN-KC-1234', tok + '0', now + 1000), false);
      assert.equal(verifyPaymentRequestToken('TXN-KC-1234', tok, now + 4000 * 1000), false);
      assert.equal(verifyPaymentRequestToken('TXN-KC-1234', '', now), false);
    });
  });

  describe('HTTP security & DPDP endpoints', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json());
      app.use(tenantMiddleware);
      app.use('/api/payments', paymentRoutes);
      app.use('/api/users', userRoutes);
      app.use('/api/auth', authRoutes);
      app.get('/api/bookings/recent', getRecentBookings);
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

    beforeEach(async () => {
      resetTestState();
      const passwordHash = await bcrypt.hash('TravelerPass1!', 4);
      await inMemoryPrisma.user.create({
        data: {
          id: 'usr-dpdp-1',
          name: 'Amina SecretName',
          email: 'amina.dpdp@test.local',
          phone: '+919900112233',
          password: passwordHash,
          role: 'user',
        },
      });
      await inMemoryPrisma.inquiry.create({
        data: {
          id: 'inq-pay-1',
          userId: 'usr-dpdp-1',
          customerName: 'Amina SecretName',
          email: 'amina.dpdp@test.local',
          phone: '+919900112233',
          destination: 'Gulmarg Private Estate',
          duration: '3 Days',
          travelers: '2 Adults',
          netPrice: 35000,
          quoteData: JSON.stringify({
            version: 2,
            title: 'Gulmarg Plan',
            days: [{ day: 1, title: 'Arrive', hotelNetCost: 9876, internalNotes: 'HIDDEN_COST' }],
          }),
        },
      });
      await inMemoryPrisma.booking.create({
        data: {
          id: 'bkg-private-99',
          userId: 'usr-dpdp-1',
          type: 'hotel',
          itemName: 'Secret VIP Villa',
          bookingDate: new Date('2027-01-20T00:00:00Z'),
          totalAmount: 35000,
          status: 'confirmed',
          stage: 'CONFIRMED',
        },
      });
      await inMemoryPrisma.transactionLedger.create({
        data: {
          bookingId: 'inq-pay-1',
          amount: 10000,
          type: 'CREDIT',
          paymentId: 'TXN-KC-SEC-01',
          orderId: 'order_test_123',
          description: 'Pending advance deposit',
        },
      });
    });

    it('blocks unsigned payment requests, serves local PNG QR on valid token, and rejects unsafe QR payloads', async () => {
      const salesToken = makeToken('sales', 'sales-1', 'sales@kc.test');

      // Missing token -> 403
      const noTok = await fetch(`${baseUrl}/api/payments/request/TXN-KC-SEC-01`);
      assert.equal(noTok.status, 403);

      // Raw inquiry ID without valid token -> 403
      const rawInq = await fetch(`${baseUrl}/api/payments/request/inq-pay-1`);
      assert.equal(rawInq.status, 403);

      // Valid token for QR PNG -> 200 image/png
      const validTok = signPaymentRequestToken('TXN-KC-SEC-01');
      const qrRes = await fetch(`${baseUrl}/api/payments/qr/TXN-KC-SEC-01.png?t=${encodeURIComponent(validTok)}`);
      assert.equal(qrRes.status, 200);
      assert.equal(qrRes.headers.get('content-type'), 'image/png');
      const pngBytes = new Uint8Array(await qrRes.arrayBuffer());
      assert.equal(pngBytes[0], 0x89);
      assert.equal(pngBytes[1], 0x50); // 'P'
      assert.equal(pngBytes[2], 0x4e); // 'N'
      assert.equal(pngBytes[3], 0x47); // 'G'

      // Invalid token on QR PNG -> 403
      const badQr = await fetch(`${baseUrl}/api/payments/qr/TXN-KC-SEC-01.png?t=bad.token`);
      assert.equal(badQr.status, 403);

      // Authenticated local QR data URL rejects unsafe scheme & accepts upi://pay?
      const unauth = await fetch(`${baseUrl}/api/payments/qr-data-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: 'upi://pay?pa=merchant@okaxis&am=100' }),
      });
      assert.equal(unauth.status, 401);

      const unsafe = await fetch(`${baseUrl}/api/payments/qr-data-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${salesToken}` },
        body: JSON.stringify({ data: 'javascript:alert(1)' }),
      });
      assert.equal(unsafe.status, 400);

      const okDataUrl = await fetch(`${baseUrl}/api/payments/qr-data-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${salesToken}` },
        body: JSON.stringify({ data: 'upi://pay?pa=merchant@okaxis&am=100' }),
      });
      assert.equal(okDataUrl.status, 200);
      const qrJson = (await okDataUrl.json()) as { dataUrl: string };
      assert.ok(qrJson.dataUrl.startsWith('data:image/png;base64,'));
    });

    it('anonymizes /api/bookings/recent with zero names, database IDs, or private item titles', async () => {
      const res = await fetch(`${baseUrl}/api/bookings/recent`);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.equal(text.includes('Amina'), false);
      assert.equal(text.includes('SecretName'), false);
      assert.equal(text.includes('bkg-private-99'), false);
      assert.equal(text.includes('inq-pay-1'), false);
      assert.equal(text.includes('Secret VIP Villa'), false);
      const items = JSON.parse(text) as Array<{ id: string }>;
      assert.ok(items.length > 0);
      assert.ok(items[0].id.startsWith('anon-'));
    });

    it('exports DPDP personal data cleanly and irreversibly anonymizes on account deletion', async () => {
      const userToken = makeToken('user', 'usr-dpdp-1', 'amina.dpdp@test.local');

      const exportRes = await fetch(`${baseUrl}/api/users/me/export`, {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      assert.equal(exportRes.status, 200);
      const exportText = await exportRes.text();
      assert.equal(exportText.includes('password'), false);
      assert.equal(exportText.includes('9876'), false);
      assert.equal(exportText.includes('HIDDEN_COST'), false);
      const exported = JSON.parse(exportText);
      assert.equal(exported.profile.email, 'amina.dpdp@test.local');
      assert.equal(exported.bookings.length, 1);

      // Deletion requires confirm: DELETE and correct password
      const badConfirm = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({ confirm: 'NO', password: 'TravelerPass1!' }),
      });
      assert.equal(badConfirm.status, 400);

      const badPw = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({ confirm: 'DELETE', password: 'wrong' }),
      });
      assert.equal(badPw.status, 403);

      const delRes = await fetch(`${baseUrl}/api/auth/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({ confirm: 'DELETE', password: 'TravelerPass1!' }),
      });
      assert.equal(delRes.status, 200);

      const afterUser = await inMemoryPrisma.user.findUnique({ where: { id: 'usr-dpdp-1' } });
      assert.equal(afterUser?.name, 'Deleted User');
      assert.ok(String(afterUser?.email).endsWith('@anonymized.invalid'));
      assert.equal(afterUser?.phone, null);
    });
  });
});
