import { test, expect, BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;

async function stubExternalAssets(context: BrowserContext) {
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await context.route('https://images.unsplash.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>' })
  );
}

test.describe('Hospitality CRS Landing (/hospitality/landing)', () => {
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    test(`renders cleanly with zero overflow at ${width}x${height}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height } });
      await stubExternalAssets(ctx);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));

      await page.goto('/hospitality/landing');
      await expect(page.getByRole('heading', { level: 1, name: /Your Property\.\s*Our Marketplace\./i })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        'content',
        /\/images\/kashmir\/hospitality-share\.jpg$/
      );

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('supports interactive tour, calendar, calculator, gallery handoff, FAQs, and light/dark WCAG AA checks', async ({
    browser,
  }, testInfo) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/hospitality/landing');
    await expect(page.getByRole('heading', { level: 1, name: /Your Property\.\s*Our Marketplace\./i })).toBeVisible({
      timeout: 15_000,
    });

    // Hero photo carousel & demo calendar
    await page.getByRole('button', { name: 'Next property photo' }).click();
    await expect(page.getByText('Lidder River, Pahalgam')).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: /Sat 16 January/i }).click();
    await expect(page.getByText('Fully booked')).toBeVisible();

    // Interactive CRS Platform Tour
    await page.getByRole('tab', { name: 'Room inventory' }).click();
    await page.getByRole('button', { name: 'Block room 103 for maintenance' }).click();
    await expect(page.getByRole('button', { name: 'Reopen room 103' })).toBeVisible();

    await page.getByRole('tab', { name: 'Reception confirmations' }).click();
    await page.getByRole('button', { name: /Confirm sample stay/i }).click();
    await page.getByRole('tab', { name: 'Digital vouchers' }).click();
    await expect(page.getByText(/Ready for dispatch/i)).toBeVisible();

    // Earnings calculator accuracy
    await page.getByLabel(/Platform commission/i).fill('15');
    await page.getByRole('button', { name: 'Annual' }).click();
    await expect(page.locator('.crs-statement')).toContainText('₹2,49,69,600');
    await expect(page.locator('.crs-statement')).toContainText('₹37,45,440');
    await expect(page.locator('.crs-statement')).toContainText('₹2,12,24,160');

    // Onboarding timeline & FAQ accordion
    await page.getByRole('button', { name: /Verify your business/i }).click();
    await expect(page.getByText(/The partner team reviews your application/i)).toBeVisible();
    await page.getByRole('button', { name: /Which properties can apply\?/i }).click();
    await expect(page.getByText(/Select Homestays & houseboats/i)).toBeVisible();

    // Scroll back to top and run WCAG 2 A/AA axe-core audit in Light & Dark modes
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    const axeLight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axeLight.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('hospitality-landing-light-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    await page.getByTestId('navbar-profile-trigger').click();
    await page.getByRole('menuitem', { name: /Use dark theme/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('[data-aria-hidden="true"]')).toHaveCount(0);
    await page.waitForTimeout(200);
    const axeDark = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axeDark.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await testInfo.attach('hospitality-landing-dark-1440', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });

    // Category-aware handoff to Partner Hub application
    await page.getByRole('link', { name: /Heritage houseboats.*List Your Property/i }).click();
    await expect(page).toHaveURL(/\/vendor\?mode=apply&category=HOMESTAY/);

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('enforces role-aware actions for tourists (account switch dialog) and hospitality staff (CRS Desk link)', async ({
    browser,
    request,
  }) => {
    const custLogin = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    expect(custLogin.ok()).toBe(true);
    const { token: custToken } = (await custLogin.json()) as { token: string };

    const touristCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(touristCtx);
    await touristCtx.addInitScript((tok: string) => {
      localStorage.setItem('authToken', tok);
      localStorage.setItem('token', tok);
    }, custToken);
    const touristPage = await touristCtx.newPage();
    await touristPage.goto('/hospitality/landing');
    await expect(touristPage.getByTestId('hospitality-landing-status-banner')).toBeVisible({ timeout: 15_000 });
    await touristPage.getByRole('button', { name: /Partner Sign In/i }).click();
    await expect(touristPage.getByRole('heading', { name: /Use a property access key/i })).toBeVisible();
    await touristPage.getByRole('button', { name: /Stay signed in/i }).click();
    await touristCtx.close();

    const adminLogin = await request.post(`${API_ORIGIN}/api/auth/team-login`, {
      data: { code: 'ADMIN001' },
    });
    expect(adminLogin.ok()).toBe(true);
    const { user: adminUser, token: adminToken } = (await adminLogin.json()) as {
      user: { id: string; code: string; name: string; role: string; email?: string };
      token: string;
    };

    const staffCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(staffCtx);
    await staffCtx.addInitScript(
      ({ authUser, jwt }) => {
        localStorage.setItem('team_user', JSON.stringify({ ...authUser, loginTime: new Date().toISOString() }));
        localStorage.setItem('teamToken', jwt);
      },
      { authUser: adminUser, jwt: adminToken }
    );
    const staffPage = await staffCtx.newPage();
    await staffPage.goto('/hospitality/landing');
    await expect(staffPage.getByRole('link', { name: /Open CRS Desk/i }).first()).toBeVisible({ timeout: 15_000 });
    await staffCtx.close();
  });
});
