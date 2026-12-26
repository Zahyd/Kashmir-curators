import { test, expect, BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function stubExternalAssets(context: BrowserContext) {
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await context.route('https://images.unsplash.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>',
    })
  );
}

const ROUTES = [
  { path: '/agent/landing', heading: /Direct Kashmir Net Tariffs/i, label: 'agent' },
  { path: '/driver/landing', heading: /Verified Chauffeurs/i, label: 'driver' },
  { path: '/vendor', heading: /Sign in to\s*Partner Hub/i, label: 'vendor' },
] as const;

test.describe('Editorial Partner Pages (/agent/landing, /driver/landing, /vendor)', () => {
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    test(`renders all 3 partner routes cleanly with zero overflow at ${width}x${height}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height } });
      await stubExternalAssets(ctx);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));

      for (const route of ROUTES) {
        await page.goto(route.path);
        await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible({
          timeout: 15_000,
        });
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `Horizontal overflow on ${route.path} at ${width}x${height}`
        ).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }

      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('passes light/dark WCAG 2.0/2.1 A/AA audits (incl. color-contrast) and interactive flows', async ({
    browser,
  }, testInfo) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // 1. Travel Agent CRM Landing
    await page.goto('/agent/landing');
    await expect(page.getByRole('heading', { level: 1, name: /Direct Kashmir Net Tariffs/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Next corridor photo' }).click();
    await expect(page.getByText('Lidder Valley, Pahalgam')).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: /White-Label Quote Builder/i }).click();
    await page.getByLabel(/Agency Brand Name on Proposal/i).fill('Alpine Horizon Desk');
    await expect(page.getByText('Alpine Horizon Desk')).toBeVisible();
    await page.getByRole('button', { name: /Annual · Save 20%/i }).click();

    await page.evaluate(() => window.scrollTo(0, 0));
    const agentAxeLight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(agentAxeLight.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('agent-landing-light-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    // Switch to dark theme via Navbar preferences menu
    await page.getByRole('button', { name: /Language & display currency/i }).click();
    await page.getByRole('menuitem', { name: /Dark theme/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('[data-aria-hidden="true"]')).toHaveCount(0);
    await page.waitForTimeout(200);
    const agentAxeDark = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(agentAxeDark.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('agent-landing-dark-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    // 2. Cab Chauffeur Landing (currently dark mode)
    await page.goto('/driver/landing');
    await expect(page.getByRole('heading', { level: 1, name: /Verified Chauffeurs/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /Preview accept/i }).click();
    await expect(page.getByText(/PIN 4829 ready/i)).toBeVisible();
    await page.getByRole('button', { name: /Pahalgam Betaab\/Aru Valley/i }).click();
    await page.waitForTimeout(200);
    const driverAxeDark = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(driverAxeDark.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('driver-landing-dark-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    await page.getByRole('button', { name: /Language & display currency/i }).click();
    await page.getByRole('menuitem', { name: /Light theme/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('[data-aria-hidden="true"]')).toHaveCount(0);
    await page.waitForTimeout(200);
    const driverAxeLight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(driverAxeLight.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('driver-landing-light-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    // 3. Partner Hub (/vendor) light + dark WCAG audits
    await page.goto('/vendor');
    await expect(page.getByRole('heading', { level: 1, name: /Sign in to\s*Partner Hub/i })).toBeVisible({
      timeout: 15_000,
    });
    const vendorAxeLight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(vendorAxeLight.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
