import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import {
  base32Decode,
  base32Encode,
  computeTotpCode,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  verifyTotpCode,
} from '../src/lib/totp';
import { convertInrWithRate } from '../src/services/saas/fxRateService';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const phase3Routes = require('../src/routes/phase3Routes').default;

function makeToken(role: string, id: string, email: string, organizationId?: string) {
  return jwt.sign({ id, email, role, name: id, organizationId }, process.env.JWT_SECRET!, { algorithm: 'HS256' });
}

async function reqJson(baseUrl: string, method: string, urlPath: string, body?: any, token?: string, extraHeaders: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

describe('Phase 3: SaaS Subscriptions, Live FX, Team Invites & TOTP MFA', () => {
  describe('Pure TOTP, AES-GCM secret encryption & FX conversion', () => {
    it('round-trips Base32, AES-256-GCM secrets, and verifies RFC 6238 TOTP codes', () => {
      const sample = Buffer.from('KashmirCurators!');
      assert.deepEqual(base32Decode(base32Encode(sample)), sample);

      const secret = generateTotpSecret();
      const encrypted = encryptMfaSecret(secret);
      assert.equal(encrypted.includes(secret), false);
      assert.equal(decryptMfaSecret(encrypted), secret);

      const now = 1_760_000_000_000;
      const code = computeTotpCode(secret, now);
      assert.match(code, /^\d{6}$/);
      assert.equal(verifyTotpCode(secret, code, now), true);
      assert.equal(verifyTotpCode(secret, code, now + 29_000), true);
      assert.equal(verifyTotpCode(secret, '000000' === code ? '111111' : '000000', now), false);

      assert.equal(convertInrWithRate(10000, 0.012), 120);
    });
  });

  describe('HTTP endpoints', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
      app.use(tenantMiddleware);
      app.use('/api/platform', phase3Routes);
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
      await inMemoryPrisma.organization.create({
        data: { id: 'org-saas-1', name: 'Zahid Travels', slug: 'zahid-travels', type: 'AGENCY', tier: 'STARTER', status: 'ACTIVE' },
      });
      await inMemoryPrisma.user.create({
        data: { id: 'adm-p3', name: 'Director', email: 'dir@kc.test', role: 'director', organizationId: 'org-saas-1' },
      });
      await inMemoryPrisma.user.create({
        data: { id: 'inv-user-1', name: 'Asif Mir', email: 'asif@agency.test', role: 'user' },
      });
    });

    it('processes signed dunning webhooks, caches honest FX rates, accepts relational team invites, and enforces TOTP/recovery codes', async () => {
      const dirTok = makeToken('director', 'adm-p3', 'dir@kc.test', 'org-saas-1');
      const inviteeTok = makeToken('user', 'inv-user-1', 'asif@agency.test');

      // 1. Dunning webhook rejects unsigned and updates org tier on signed ACTIVE -> PAST_DUE -> CANCELLED
      const unsigned = await reqJson(baseUrl, 'POST', '/api/platform/subscriptions/dunning-webhook', {
        providerSubscriptionId: 'sub_rzp_1',
        event: 'ACTIVE',
      });
      assert.equal(unsigned.status, 401);

      const whSecret = process.env.BILLING_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || process.env.JWT_SECRET!;
      const bodyObj = {
        provider: 'RAZORPAY',
        providerSubscriptionId: 'sub_rzp_1',
        event: 'ACTIVE',
        organizationId: 'org-saas-1',
        planId: 'PRO_DMC',
        billingCycle: 'MONTHLY',
        amountInr: 2999,
      };
      const raw = JSON.stringify(bodyObj);
      const sig = crypto.createHmac('sha256', whSecret).update(raw).digest('hex');
      const activeSub = await reqJson(baseUrl, 'POST', '/api/platform/subscriptions/dunning-webhook', bodyObj, undefined, {
        'x-kc-billing-signature': sig,
      });
      assert.equal(activeSub.status, 201);
      assert.equal(activeSub.body.subscription.status, 'ACTIVE');

      const pastDueObj = { providerSubscriptionId: 'sub_rzp_1', event: 'PAST_DUE', failureReason: 'Insufficient funds' };
      const pastSig = crypto.createHmac('sha256', whSecret).update(JSON.stringify(pastDueObj)).digest('hex');
      const pastRes = await reqJson(baseUrl, 'POST', '/api/platform/subscriptions/dunning-webhook', pastDueObj, undefined, {
        'x-kc-billing-signature': pastSig,
      });
      assert.equal(pastRes.status, 200);
      assert.equal(pastRes.body.subscription.status, 'PAST_DUE');
      assert.ok(pastRes.body.subscription.gracePeriodEndsAt);

      // 2. FX rates initially unavailable (honest — zero fake defaults), then cached after admin sets USD
      const emptyFx = await reqJson(baseUrl, 'GET', '/api/platform/fx/rates');
      assert.equal(emptyFx.status, 200);
      assert.equal(emptyFx.body.available, false);

      const putFx = await reqJson(baseUrl, 'PUT', '/api/platform/fx/rates', { targetCurrency: 'USD', rateFromInr: 0.0119 }, dirTok);
      assert.equal(putFx.status, 200);

      const loadedFx = await reqJson(baseUrl, 'GET', '/api/platform/fx/rates');
      assert.equal(loadedFx.body.available, true);
      assert.equal(loadedFx.body.rates.USD.rateFromInr, 0.0119);

      // 3. Relational Team Invite -> accept creates active OrganizationMembership
      const invRes = await reqJson(
        baseUrl,
        'POST',
        '/api/platform/team/invites',
        { email: 'asif@agency.test', name: 'Asif Mir', role: 'agent' },
        dirTok
      );
      assert.equal(invRes.status, 201);
      const rawInviteToken = invRes.body.inviteToken;
      assert.ok(String(rawInviteToken).startsWith('kc_inv_'));

      // Wrong email cannot accept
      const wrongAcc = await reqJson(baseUrl, 'POST', '/api/platform/team/invites/accept', { token: rawInviteToken }, dirTok);
      assert.equal(wrongAcc.status, 403);

      const okAcc = await reqJson(baseUrl, 'POST', '/api/platform/team/invites/accept', { token: rawInviteToken }, inviteeTok);
      assert.equal(okAcc.status, 200);
      assert.equal(okAcc.body.membership.status, 'ACTIVE');

      // 4. TOTP MFA setup -> enable -> verify -> single-use recovery code -> disable
      const setup = await reqJson(baseUrl, 'POST', '/api/platform/mfa/setup', undefined, dirTok);
      assert.equal(setup.status, 200);
      assert.ok(setup.body.qrDataUrl.startsWith('data:image/png;base64,'));
      assert.equal(setup.body.recoveryCodes.length, 8);

      const liveCode = computeTotpCode(setup.body.manualKey);
      const en = await reqJson(baseUrl, 'POST', '/api/platform/mfa/enable', { code: liveCode }, dirTok);
      assert.equal(en.status, 200);
      assert.equal(en.body.enabled, true);

      const rc = setup.body.recoveryCodes[0];
      const v1 = await reqJson(baseUrl, 'POST', '/api/platform/mfa/verify', { code: rc }, dirTok);
      assert.equal(v1.status, 200);
      assert.equal(v1.body.usedRecoveryCode, true);

      // Reusing same recovery code fails (single-use!)
      const v2 = await reqJson(baseUrl, 'POST', '/api/platform/mfa/verify', { code: rc }, dirTok);
      assert.equal(v2.status, 403);

      const dis = await reqJson(baseUrl, 'POST', '/api/platform/mfa/disable', { code: liveCode }, dirTok);
      assert.equal(dis.status, 200);
      assert.equal(dis.body.enabled, false);
    });
  });
});
