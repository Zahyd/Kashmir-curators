import { test, expect, BrowserContext } from '@playwright/test';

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

test.describe('Main Travel OS & B2B CRM Landing Pages E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('renders deduplicated / landing page with single site-content/live-summary fetches, real advisories/packages, and Planner flight handoff', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await ctx.addInitScript(() => {
      localStorage.setItem('has_seen_lead_curation_invite', 'true');
    });
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });

    let siteContentCalls = 0;
    let liveSummaryCalls = 0;
    page.on('request', (req) => {
      if (req.url().endsWith('/api/site-content')) siteContentCalls += 1;
      if (req.url().includes('/api/site-content/live-summary')) liveSummaryCalls += 1;
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Beyond the/i })).toBeVisible({ timeout: 15_000 });

    // 1. Verify unified provider deduplicated network fan-out
    expect(siteContentCalls).toBe(1);
    expect(liveSummaryCalls).toBe(1);

    // 2. Verify deduplicated Hero has no inline B2B persona card switcher clutter
    await expect(page.getByRole('button', { name: /For Luxury Travelers/i })).toHaveCount(0);

    // 3. Real seeded corridors & weather appear in TravelStatusWidget
    await expect(page.getByText(/NH44 Srinagar Expressway/i).first()).toBeVisible({ timeout: 10_000 });

    // 4. Clean DestinationsGrid without duplicate top selector pill strip
    await expect(page.getByText(/Signature Locations/i).first()).toBeVisible();
    await expect(page.getByText(/Royal Dal Sanctuary & Gulmarg Alpine 5N/i).first()).toBeVisible();

    // 5. Featured Package Quick Peek displays real DB itinerary
    const royalPackageCard = page
      .locator('div.group')
      .filter({ hasText: /Royal Dal Sanctuary & Gulmarg Alpine 5N/i })
      .first();
    await royalPackageCard.getByRole('button', { name: /Quick Peek/i }).click();
    await expect(page.getByText(/Srinagar Airport Meet & Nigeen Houseboat Check-in/i)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');

    // 6. B2B Margin Simulator uses live catalog & routes cleanly
    await expect(page.getByText(/Interactive B2B Quote Simulator/i)).toBeVisible();
    await page.getByRole('button', { name: /2\. White-Label Client View/i }).click();
    await expect(page.getByText(/YOUR AGENCY BRANDING ONLY/i)).toBeVisible();

    // 7. Flights tab hands off query params to /planner and queries real /api/flights/search
    await page.getByRole('button', { name: /^Flights$/i }).click();
    await expect(page.getByText(/Live DEL → SXR fare & flight schedule check/i)).toBeVisible();
    await page.getByRole('button', { name: /^Search$/i }).click();
    await expect(page).toHaveURL(/\/planner\?flights=true/);
    await expect(page.getByText(/Srinagar \(SXR\) Inbound Flight Results/i)).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('renders deduplicated /agent/landing with canonical plans, live Road Radar, AI Copilot demo, and inline application tracker', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await ctx.addInitScript(() => {
      localStorage.setItem('has_seen_lead_curation_invite', 'true');
    });
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/agent/landing');
    await expect(page.getByRole('heading', { name: /Direct Kashmir Net Tariffs/i })).toBeVisible({ timeout: 15_000 });

    // Canonical plan limit synced from /api/agents/plans (15 leads, not mismatched 10)
    await expect(page.getByText(/Up to 15 active CRM leads per month/i)).toBeVisible({ timeout: 10_000 });

    // Real Road Radar tab displays DB advisory instead of static mock
    await page.getByRole('button', { name: /Live Road & Weather Radar/i }).click();
    await expect(page.getByText(/NH44 Srinagar Expressway/i)).toBeVisible();

    // Live AI Copilot test drive hits POST /api/ai/curate
    await page.getByRole('button', { name: /Live AI Copilot Demo/i }).click();
    await page.getByRole('button', { name: /Generate Real AI Draft/i }).click();
    await expect(page.getByText(/Day 1:/i).first()).toBeVisible({ timeout: 15_000 });

    // Inline Application Status Tracker queries GET /api/agents/application-status/KCB2B-2026-E2E
    await page.getByPlaceholder(/Enter Reference ID/i).fill('KCB2B-2026-E2E');
    await page.getByRole('button', { name: /^Track Application$/i }).click();
    await expect(page.getByText(/Himalayan Horizon Travels \(KCB2B-2026-E2E\)/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/DOCUMENTS_VERIFIED/)).toBeVisible();

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
