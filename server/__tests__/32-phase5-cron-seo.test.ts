import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const cronRoutes = require('../src/routes/cronRoutes').default;
const seoRoutes = require('../src/routes/seoRoutes').default;
const { cronService } = require('../src/services/cronService');

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/internal/cron', cronRoutes);
  app.use('/', seoRoutes);
  return app;
}

describe('Phase 5 Ops & SEO: Protected Cron Endpoint & Expanded Sitemap', () => {
  const originalSecret = process.env.CRON_SECRET;
  const originalRunSweep = cronService.runSweep;

  beforeEach(async () => {
    await resetTestState();
    delete process.env.CRON_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
    cronService.runSweep = originalRunSweep;
  });

  it('fails closed when CRON_SECRET is missing or short, rejects invalid secret, and runs sweep when authorized', async () => {
    let calledWith: string | null = null;
    cronService.runSweep = async (job: string) => {
      calledWith = job;
      return { 'expire-rate-holds': true };
    };

    const app = makeApp();
    const server = app.listen(0);
    await once(server, 'listening');
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}/api/internal/cron/run`;

    try {
      // Unset secret -> 503
      const disabled = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(disabled.status, 503);
      assert.equal((await disabled.json()).code, 'CRON_DISABLED');

      // Short secret -> 503
      process.env.CRON_SECRET = 'too-short';
      const tooShort = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'too-short' },
        body: '{}',
      });
      assert.equal(tooShort.status, 503);

      // Strong secret configured, wrong header -> 401
      process.env.CRON_SECRET = 'super-strong-cron-secret-2027-kashvoya';
      const bad = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'wrong-secret-value-2027-kashvoya' },
        body: JSON.stringify({ job: 'holds' }),
      });
      assert.equal(bad.status, 401);
      assert.equal(calledWith, null);

      // Invalid job selector -> 400
      const invalidJob = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': process.env.CRON_SECRET },
        body: JSON.stringify({ job: 'drop-db' }),
      });
      assert.equal(invalidJob.status, 400);

      // Valid authorized request -> 200
      const ok = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': process.env.CRON_SECRET },
        body: JSON.stringify({ job: 'holds' }),
      });
      assert.equal(ok.status, 200);
      const payload = await ok.json();
      assert.equal(payload.ok, true);
      assert.equal(payload.job, 'holds');
      assert.equal(calledWith, 'holds');
    } finally {
      server.close();
    }
  });

  it('serves expanded sitemap.xml with published blogs and protects confirm links in robots.txt', async () => {
    await inMemoryPrisma.blogPost.create({
      data: {
        title: 'Gurez Autumn Guide',
        slug: 'gurez-autumn-guide',
        excerpt: 'Offbeat guide',
        content: 'Full guide',
        author: 'Kashvoya Desk',
        published: true,
      },
    });
    await inMemoryPrisma.blogPost.create({
      data: {
        title: 'Unpublished Draft',
        slug: 'secret-draft',
        excerpt: 'Draft',
        content: 'Draft',
        author: 'Kashvoya Desk',
        published: false,
      },
    });

    const app = makeApp();
    const server = app.listen(0);
    await once(server, 'listening');
    const addr = server.address() as { port: number };
    try {
      const smRes = await fetch(`http://127.0.0.1:${addr.port}/sitemap.xml`);
      assert.equal(smRes.status, 200);
      const xml = await smRes.text();
      assert.ok(xml.includes('/community</loc>'));
      assert.ok(xml.includes('/travel-status</loc>'));
      assert.ok(xml.includes('/blog</loc>'));
      assert.ok(xml.includes('/blog/gurez-autumn-guide</loc>'));
      assert.ok(!xml.includes('secret-draft'));

      const robotsRes = await fetch(`http://127.0.0.1:${addr.port}/robots.txt`);
      assert.equal(robotsRes.status, 200);
      const robots = await robotsRes.text();
      assert.ok(robots.includes('Disallow: /confirm/'));
      assert.ok(robots.includes('Disallow: /hotel/confirm/'));
      assert.ok(robots.includes('Disallow: /reception/confirm/'));
      assert.ok(robots.includes('Sitemap:'));
    } finally {
      server.close();
    }
  });
});
