import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { inMemoryPrisma, resetTestState } from './helpers/testHarness';

const { scrubSentryEvent, scrubSentryBreadcrumb, scrubUrlQuery, scrubStringSecrets, REDACTED } = require('../src/lib/sentryScrub');
const { vaultStorageService } = require('../src/services/vaultStorageService');
const { buildPgBossConnectionOptions } = require('../src/lib/dbResilience');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const siteContentRoutes = require('../src/routes/siteContentRoutes').default;
const faqRoutes = require('../src/routes/faqRoutes').default;
const testimonialRoutes = require('../src/routes/testimonialRoutes').default;
const whatsappRoutes = require('../src/routes/whatsappRoutes').default;
const mediaRoutes = require('../src/routes/mediaRoutes').default;
const safetyCardRoutes = require('../src/routes/safetyCardRoutes').default;
const vaultRoutes = require('../src/routes/vaultRoutes').default;
const envConfig = require('../src/config/env').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@test.local`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(baseUrl: string, method: string, urlPath: string, body?: any, token?: string) {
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
    // plain text
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

describe('DevSecOps Security Audit: Sentry Scrubbing, Path Traversal, XSS & Route RBAC/IDOR', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(tenantMiddleware);
    app.use('/api/site-content', siteContentRoutes);
    app.use('/api/faqs', faqRoutes);
    app.use('/api/testimonials', testimonialRoutes);
    app.use('/api/whatsapp', whatsappRoutes);
    app.use('/api/media', mediaRoutes);
    app.use('/api/safety-card', safetyCardRoutes);
    app.use('/api/vault', vaultRoutes);

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
  });

  it('scrubs JWTs, portal keys, emails, DB URLs, headers, cookies, and PII from Sentry events & breadcrumbs', () => {
    const rawJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjEyMyJ9.s3cr3tS1gnatur3ValueHere';
    const rawDb = 'postgresql://prod_user:superSecretPass123@ep-neon.aws.neon.tech/neondb?sslmode=require';

    const scrubbedStr = scrubStringSecrets(`Bearer ${rawJwt} failed against ${rawDb} key=KC-HOSP-ALPHA1 user@test.com`);
    assert.ok(!scrubbedStr.includes(rawJwt));
    assert.ok(!scrubbedStr.includes('superSecretPass123'));
    assert.ok(!scrubbedStr.includes('KC-HOSP-ALPHA1'));
    assert.ok(!scrubbedStr.includes('user@test.com'));
    for (const path of [
      '/api/hospitality/public/private-link/confirm-booking',
      '/api/hospitality/reservations/public/private-link',
      '/hospitality?tab=reception&token=private-link',
      '/hotel/confirm/private-link',
      '/api/hospitality/stream?ticket=private-link',
    ]) {
      assert.ok(!scrubUrlQuery(path).includes('private-link'));
      assert.ok(!scrubStringSecrets(`GET ${path}`).includes('private-link'));
      const traced = scrubSentryEvent({ transaction: path, spans: [{ description: path, data: { url: path } }] });
      assert.ok(!JSON.stringify(traced).includes('private-link'));
    }

    assert.equal(
      scrubUrlQuery('/api/auth/callback?token=secret123&portalKey=KC-DRV-11&tab=trips'),
      '/api/auth/callback?token=%5BFiltered%5D&portalKey=%5BFiltered%5D&tab=trips'
    );

    const event = scrubSentryEvent({
      user: {
        id: 'u-1',
        segment: 'customer',
        email: 'sensitive@customer.com',
        ip_address: '203.0.113.10',
      },
      request: {
        url: 'https://kashmir-curators-api.onrender.com/api/bookings?access_token=tok123&page=1',
        headers: {
          authorization: `Bearer ${rawJwt}`,
          'x-portal-key': 'KC-HOSP-ALPHA1',
          'x-correlation-id': 'corr-991',
        },
        cookies: { session: 'raw-session-cookie' },
        data: {
          password: 'PlainPassword!',
          customerPhone: '+919811002233',
          razorpaySignature: 'sig_abc',
          destination: 'Gulmarg',
        },
      },
      extra: {
        database_url: rawDb,
        correlationId: 'corr-991',
      },
      breadcrumbs: [
        scrubSentryBreadcrumb({
          category: 'http',
          message: `Calling user@example.com with Bearer ${rawJwt}`,
          data: { url: '/api/auth/login?token=abc', status_code: 200 },
        }),
      ],
    });

    assert.equal(event.user?.id, 'u-1');
    assert.equal(event.user?.segment, 'customer');
    assert.equal((event.user as any).email, undefined);
    assert.equal((event.user as any).ip_address, undefined);
    assert.equal(event.request?.cookies, undefined);
    assert.equal(event.request?.headers?.authorization, REDACTED);
    assert.equal(event.request?.headers?.['x-portal-key'], REDACTED);
    assert.equal(event.request?.headers?.['x-correlation-id'], 'corr-991');
    assert.equal((event.request?.data as any).password, REDACTED);
    assert.equal((event.request?.data as any).customerPhone, REDACTED);
    assert.equal((event.request?.data as any).razorpaySignature, REDACTED);
    assert.equal((event.request?.data as any).destination, 'Gulmarg');
    assert.equal((event.extra as any).database_url, REDACTED);
    assert.equal((event.extra as any).correlationId, 'corr-991');
  });

  it('prevents CWE-22 path traversal in vaultStorageService and rejects invalid vault categories/MIMEs', async () => {
    await assert.rejects(
      () => vaultStorageService.saveDocument('../../etc' as any, 'passwd', Buffer.from('x'), 'text/plain'),
      /Invalid vault document category/
    );

    const saved = await vaultStorageService.saveDocument(
      'AGENT_LICENSE',
      '../../evil/../../license.pdf',
      Buffer.from('%PDF-1.4'),
      'application/pdf'
    );
    assert.ok(saved.fileUrl.startsWith('/api/vault/file/AGENT_LICENSE/'));
    assert.ok(!saved.filename.includes('..'));
    assert.ok(!saved.filename.includes('/'));

    const storedPath = path.resolve(process.cwd(), 'uploads', 'vault', 'AGENT_LICENSE', saved.filename);
    if (fs.existsSync(storedPath)) {
      fs.unlinkSync(storedPath);
    }

    const user = await inMemoryPrisma.user.create({
      data: { id: 'u-vault-cust', email: 'vault@test.local', name: 'Vault User', role: 'user' },
    });
    const token = makeToken('user', user.id);

    const form = new FormData();
    form.append('category', '../outside');
    form.append('file', new Blob(['hello'], { type: 'application/pdf' }), 'doc.pdf');
    const badCatRes = await fetch(`${baseUrl}/api/vault/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    assert.equal(badCatRes.status, 400);
  });

  it('enforces TLS certificate verification by default in pg-boss Postgres connection options', () => {
    const strictOpts = buildPgBossConnectionOptions('postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=require');
    assert.deepEqual(strictOpts.ssl, { rejectUnauthorized: true });

    const noVerifyOpts = buildPgBossConnectionOptions('postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=no-verify');
    assert.deepEqual(noVerifyOpts.ssl, { rejectUnauthorized: false });
  });

  it('returns plain-text Meta WhatsApp webhook challenge to prevent Reflected XSS', async () => {
    const verifyToken = envConfig.WHATSAPP_VERIFY_TOKEN || 'kashmir_connect_verify_token';
    const xssPayload = '<script>alert(1)</script>';
    const res = await fetch(
      `${baseUrl}/api/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verifyToken)}&hub.challenge=${encodeURIComponent(xssPayload)}`
    );
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('text/plain'));
  });

  it('blocks customers (role=user) from CMS mutations and Team WhatsApp inbox endpoints while allowing authorized roles', async () => {
    const customer = await inMemoryPrisma.user.create({
      data: { id: 'u-cust-sec', email: 'cust@test.local', name: 'Cust', role: 'user' },
    });
    const admin = await inMemoryPrisma.user.create({
      data: { id: 'u-admin-sec', email: 'admin@test.local', name: 'Admin', role: 'admin' },
    });
    const agent = await inMemoryPrisma.user.create({
      data: { id: 'u-agent-sec', email: 'agent@test.local', name: 'Agent', role: 'agent' },
    });

    const custToken = makeToken('user', customer.id);
    const adminToken = makeToken('admin', admin.id);
    const agentToken = makeToken('agent', agent.id);

    // Normal customer must receive 403 on all protected CMS, WhatsApp, and media-listing endpoints
    assert.equal((await reqJson(baseUrl, 'POST', '/api/site-content/hero', { content: {} }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/site-content/batch', { sections: [] }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/faqs', { question: 'Q', answer: 'A' }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/testimonials', { name: 'X', text: 'Y' }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/whatsapp/conversations', undefined, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/whatsapp/send', { phone: '123', content: 'hi' }, custToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/media', undefined, custToken)).status, 403);

    // Authorized admin & agent succeed on legitimate scopes
    assert.equal((await reqJson(baseUrl, 'GET', '/api/media', undefined, adminToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/whatsapp/conversations', undefined, agentToken)).status, 200);
  });

  it('enforces ownership IDOR checks on media deletion and trip safety card generation', async () => {
    const owner = await inMemoryPrisma.user.create({
      data: {
        id: 'u-owner-1',
        email: 'owner@test.local',
        name: 'Owner',
        role: 'user',
        uploadedDocuments: JSON.stringify([{ id: 'media-owned-1', url: 'https://cdn.test/owned.pdf' }]),
      },
    });
    const attacker = await inMemoryPrisma.user.create({
      data: { id: 'u-attacker-1', email: 'attacker@test.local', name: 'Attacker', role: 'user' },
    });

    await inMemoryPrisma.media.create({
      data: {
        id: 'media-owned-1',
        filename: 'owned.pdf',
        originalName: 'owned.pdf',
        url: 'https://cdn.test/owned.pdf',
        mimeType: 'application/pdf',
      },
    });

    const ownerBooking = await inMemoryPrisma.booking.create({
      data: {
        id: 'booking-owner-1',
        userId: owner.id,
        type: 'package',
        itemName: 'Gulmarg Escape',
        bookingDate: new Date(),
        totalAmount: 45000,
        status: 'confirmed',
      },
    });

    const ownerToken = makeToken('user', owner.id);
    const attackerToken = makeToken('user', attacker.id);

    // Cross-user IDOR on safety card generation blocked
    const idorSafety = await reqJson(
      baseUrl,
      'POST',
      '/api/safety-card/generate',
      { bookingId: ownerBooking.id },
      attackerToken
    );
    assert.equal(idorSafety.status, 403);

    // Owner succeeds generating safety card (HTTP 201 Created / 200 OK)
    const ownSafety = await reqJson(
      baseUrl,
      'POST',
      '/api/safety-card/generate',
      { bookingId: ownerBooking.id },
      ownerToken
    );
    assert.ok(ownSafety.status === 200 || ownSafety.status === 201);

    // Cross-user IDOR on media deletion blocked
    const idorMediaDel = await reqJson(baseUrl, 'DELETE', '/api/media/media-owned-1', undefined, attackerToken);
    assert.equal(idorMediaDel.status, 403);

    // Owner self-deletion succeeds cleanly (Profile.tsx compatibility)
    const ownMediaDel = await reqJson(baseUrl, 'DELETE', '/api/media/media-owned-1', undefined, ownerToken);
    assert.equal(ownMediaDel.status, 204);
  });
});
