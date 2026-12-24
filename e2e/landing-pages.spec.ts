import { test, expect, BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;

async function stubExternalAssets(context: BrowserContext) {
  await context.route('**/*fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await context.route('**/*fonts.gstatic.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'font/woff2', body: '' })
  );
  await context.route('**/*images.unsplash.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"/>',
    })
  );
}

test.describe('Main Travel OS Consumer Marketplace & B2B Landing Pages E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('renders Consumer Marketplace / with single /api/marketplace/home fetch, live operator cards, Flights handoff & zero WCAG AA errors', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });

    let marketplaceHomeCalls = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/marketplace/home')) marketplaceHomeCalls += 1;
    });

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Book Kashmir\.\s*Direct\./i })
    ).toBeVisible({ timeout: 15_000 });

    const header = page.locator('header').first();
    await expect(header).toHaveCSS('position','sticky');
    await expect(header).toHaveClass(/kc-floating/);
    await page.evaluate(() => window.scrollTo({top:450,behavior:'instant'}));
    await expect(header).not.toHaveClass(/kc-floating/);
    expect((await header.boundingBox())?.y).toBe(0);
    await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));

    await expect(
      page.getByText(/Royal Dal Sanctuary & Gulmarg Alpine 5N/i).first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Alpine Kashmir Travels/i).first()).toBeVisible();
    expect(marketplaceHomeCalls).toBe(1);
    await expect(page.getByText(/NH44 Srinagar Expressway/i).first()).toBeVisible();
    await expect(page.getByRole('heading',{name:/Explore Kashmir by Season/i})).toBeVisible();
    await expect(page.getByRole('heading',{name:/^Explore Kashmir$/i})).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Partner with us/i })
    ).toBeVisible();

    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
    expect(axe.violations).toEqual([]);

    await page.getByRole('button', { name: /^Flights$/i }).click();
    await expect(page).toHaveURL(/\/planner\?flights=true/);
    await expect(page.getByText(/Srinagar \(SXR\) Inbound Flight Results/i)).toBeVisible({
      timeout: 15_000,
    });

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('renders mobile 375px Consumer Marketplace homepage cleanly without horizontal overflow', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Book Kashmir\.\s*Direct\./i })
    ).toBeVisible({ timeout: 15_000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
    await expect(
      page.getByRole('navigation', { name: /Mobile marketplace quick navigation/i })
    ).toBeVisible();

    await ctx.close();
  });

  test('renders deduplicated /agent/landing with canonical plans, live Road Radar, AI Copilot demo, and inline application tracker', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/agent/landing');
    await expect(page.getByRole('heading', { name: /Direct Kashmir Net Tariffs/i })).toBeVisible({
      timeout: 15_000,
    });

    await expect(page.getByText(/Up to 15 active CRM leads per month/i)).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole('button', { name: /Live Road & Weather Radar/i }).click();
    await expect(page.getByText(/NH44 Srinagar Expressway/i)).toBeVisible();

    await page.getByRole('button', { name: /Live AI Copilot Demo/i }).click();
    await page.getByRole('button', { name: /Generate Real AI Draft/i }).click();
    await expect(page.getByText(/Day 1:/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByPlaceholder(/Enter Reference ID/i).fill('KCB2B-2026-E2E');
    await page.getByRole('button', { name: /^Track Application$/i }).click();
    await expect(page.getByText(/Himalayan Horizon Travels \(KCB2B-2026-E2E\)/i)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/DOCUMENTS_VERIFIED/)).toBeVisible();

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
