import fs from 'node:fs';
import path from 'node:path';
import { test, expect, BrowserContext, Page, TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;
const SHOTS_DIR = process.env.VENDOR_SHOTS_DIR || '';

async function captureArtifact(page: Page, name: string, testInfo: TestInfo) {
  const shot = await page.screenshot({ fullPage: true });
  await testInfo.attach(name, { body: shot, contentType: 'image/png' });
  if (SHOTS_DIR) {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOTS_DIR, `${name}.png`), shot);
  }
}

async function stubExternalAssets(context: BrowserContext) {
  await context.route('**/*fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await context.route('**/*fonts.gstatic.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'font/woff2', body: '' })
  );
}

test.describe('Kashmir Curators Partner Hub (/vendor) E2E (Desktop & Mobile)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('renders Travel OS-aligned Sign in to Partner Hub default view cleanly with zero accessibility violations on desktop', async ({
    browser,
  }, testInfo) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });

    await page.goto('/vendor');

    await expect(page.getByRole('heading', { name: /Sign in to Partner Hub/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('link', { name: /Back to traveler site/i })).toBeVisible();
    await expect(page.getByLabel(/Email address/i)).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sign in$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Forgot password\?/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Become a partner/i })).toBeVisible();
    await expect(page.getByText(/KASHMIR CONNECT/i)).toHaveCount(0);

    // Verify authentic bundled Kashmir photograph loads cleanly on desktop
    const photo = page.locator('aside img');
    await expect(photo).toBeVisible();
    const imgLoaded = await photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
    expect(imgLoaded).toBe(true);

    // Toggle between Daylight Mode and Night Mode via the Navbar preferences menu
    const prefsMenu = page.getByRole('button', { name: /Language & display currency/i });
    await expect(prefsMenu).toBeVisible();

    // Keyboard navigation focus check
    await page.getByLabel(/Email address/i).focus();
    await expect(page.getByLabel(/Email address/i)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: /Forgot password\?/i })).toBeFocused();

    // Axe WCAG 2 A/AA check in approved DDS default Light Mode (Porcelain) and Obsidian Dark Mode
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.locator('header')).toHaveCSS('background-color', /rgba?\(250,\s*249,\s*246/);
    const axeLight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axeLight.violations).toEqual([]);
    await captureArtifact(page, 'vendor-desktop-signin-light', testInfo);

    await prefsMenu.click();
    await page.getByRole('menuitem', { name: /Dark theme/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    const axeNight = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axeNight.violations).toEqual([]);

    await captureArtifact(page, 'vendor-desktop-signin', testInfo);
    await prefsMenu.click();
    await page.getByRole('menuitem', { name: /Light theme/i }).click();

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('verifies all 6 categories, explicit selection, conditional fields, preserved state across steps, review summary, pending status, and duplicate handling', async ({
    browser,
  }, testInfo) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/vendor');
    await page.getByRole('button', { name: /Become a partner/i }).click();

    await expect(page.getByRole('heading', { name: /Choose your business category/i })).toBeVisible();

    // Explicit category required before leaving Step 1
    await page.getByRole('button', { name: /Continue to details/i }).click();
    await expect(page.getByRole('alert')).toContainText(/Select one business category/i);

    // Check all 6 plain labels + conditional fields path
    const expectedCategoryConditionalFields: Array<[string, RegExp]> = [
      ['Hotels & resorts', /Accommodation type/i],
      ['Homestays & houseboats', /Accommodation type/i],
      ['Guides & tour operators', /Service offered/i],
      ['Activities & shikara rides', /Service offered/i],
      ['Wazwan & dining', /Service offered/i],
      ['Chauffeurs & taxis', /Passenger seating capacity/i],
    ];

    for (const [label, fieldLabelRegex] of expectedCategoryConditionalFields) {
      const radio = page.getByRole('radio', { name: new RegExp(label, 'i') });
      await expect(radio).toBeVisible();
      await radio.click();
      await expect(radio).toHaveAttribute('aria-checked', 'true');
      await page.getByRole('button', { name: /Continue to details/i }).click();
      await expect(page.getByText(fieldLabelRegex).first()).toBeVisible();
      await page.getByRole('button', { name: /Back to category/i }).click();
    }

    await captureArtifact(page, 'vendor-desktop-step1-categories', testInfo);

    // Select Chauffeurs & taxis (CAB) and fill shared + conditional fields
    await page.getByRole('radio', { name: /Chauffeurs & taxis/i }).click();
    await page.getByRole('button', { name: /Continue to details/i }).click();

    await page.getByLabel(/Business name/i).fill('Zabarwan 4x4 Transfers');
    await page.getByLabel(/Contact person/i).fill('Fayaz Ahmad');
    await page.getByLabel(/Phone or WhatsApp/i).fill('+91 94190 55667');
    await page.getByLabel(/Business email/i).fill('zabarwan-e2e@kashmir.test');
    await page.getByLabel(/Account password/i).fill('PartnerPass123!');

    await page.getByRole('combobox', { name: /Vehicle type/i }).click();
    await page.getByRole('option', { name: /Toyota Innova Crysta/i }).click();
    await page.getByLabel(/Passenger seating capacity/i).fill('6');

    // Advance to Step 3 Review, step backward & confirm entered values remain preserved
    await page.getByRole('button', { name: /Review application/i }).click();
    await expect(page.getByRole('heading', { name: /Step 3: Review and submit/i })).toBeVisible();
    await expect(page.getByText('Zabarwan 4x4 Transfers')).toBeVisible();
    await expect(page.locator('section').getByText('Chauffeurs & taxis', { exact: true })).toBeVisible();
    await expect(page.getByText('Toyota Innova Crysta')).toBeVisible();
    await expect(page.getByText('6 seats')).toBeVisible();

    await captureArtifact(page, 'vendor-desktop-step3-review', testInfo);

    await page.getByRole('button', { name: /Edit details/i }).click();
    await expect(page.getByLabel(/Business name/i)).toHaveValue('Zabarwan 4x4 Transfers');
    await expect(page.getByLabel(/Passenger seating capacity/i)).toHaveValue('6');

    await page.getByRole('button', { name: /Review application/i }).click();
    await page.getByRole('button', { name: /Submit application/i }).click();

    // Post-submit: shows real PENDING application status and next-steps copy
    await expect(page.getByTestId('partner-application-status-card')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('partner-application-status-badge')).toContainText(/Pending review/i);
    await expect(page.getByText(/1 to 2 business days/i)).toBeVisible();

    await captureArtifact(page, 'vendor-desktop-status-pending', testInfo);

    // Reload preserves real server status view and keeps /vendor/portal protected
    await page.reload();
    await expect(page.getByTestId('partner-application-status-card')).toBeVisible({ timeout: 15_000 });
    await page.goto('/vendor/portal');
    await expect(page).toHaveURL(/\/vendor$/);

    // Sign out and attempt duplicate submission with same email -> graceful 409 conflict guidance
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.getByRole('button', { name: /Become a partner/i }).click();
    await page.getByRole('radio', { name: /Hotels & resorts/i }).click();
    await page.getByRole('button', { name: /Continue to details/i }).click();
    await page.getByLabel(/Business name/i).fill('Duplicate Check Hotel');
    await page.getByLabel(/Contact person/i).fill('Fayaz Ahmad');
    await page.getByLabel(/Phone or WhatsApp/i).fill('+91 94190 55667');
    await page.getByLabel(/Business email/i).fill('zabarwan-e2e@kashmir.test');
    await page.getByLabel(/Account password/i).fill('PartnerPass123!');
    await page.getByRole('combobox', { name: /Accommodation type/i }).click();
    await page.getByRole('option', { name: /Luxury Resort/i }).click();
    await page.getByRole('button', { name: /Review application/i }).click();
    await page.getByRole('button', { name: /Submit application/i }).click();

    await expect(page.getByRole('alert')).toContainText(/already exists/i);
    await expect(page.getByRole('button', { name: /Sign in with zabarwan-e2e@kashmir\.test/i })).toBeVisible();

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('routes existing verified vendors, chauffeurs, B2B agents, and rejected applicants accurately on desktop & mobile, and verifies phone recovery flow', async ({
    browser,
    request,
  }, testInfo) => {
    // 1. Mobile (390x844): form first, zero horizontal overflow, Axe clean, recovery & login -> /vendor/portal
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await stubExternalAssets(mobileCtx);
    const mobilePage = await mobileCtx.newPage();

    const mobileErrors: string[] = [];
    mobilePage.on('pageerror', (err) => mobileErrors.push(err.message));

    await mobilePage.goto('/vendor');
    await expect(mobilePage.getByRole('heading', { name: /Sign in to Partner Hub/i })).toBeVisible({
      timeout: 15_000,
    });

    // Verify form renders above image panel on phone and no horizontal overflow
    const layoutMetrics = await mobilePage.evaluate(() => {
      const formSec = document.querySelector('main section');
      const asidePanel = document.querySelector('main aside');
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        formTop: formSec ? formSec.getBoundingClientRect().top : 0,
        asideTop: asidePanel ? asidePanel.getBoundingClientRect().top : 0,
      };
    });
    expect(layoutMetrics.scrollWidth).toBeLessThanOrEqual(layoutMetrics.innerWidth);
    expect(layoutMetrics.formTop).toBeLessThan(layoutMetrics.asideTop);

    const mobileAxe = await new AxeBuilder({ page: mobilePage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(mobileAxe.violations).toEqual([]);

    await captureArtifact(mobilePage, 'vendor-mobile-signin', testInfo);

    // Mobile account recovery flow
    await mobilePage.getByRole('button', { name: /Forgot password\?/i }).click();
    await expect(mobilePage.getByRole('heading', { name: /Recover Partner Hub access/i })).toBeVisible();
    await mobilePage.locator('#recovery-email').fill('vendor001@kashmirhotels.test');
    await mobilePage.getByRole('button', { name: /Send recovery code/i }).click();
    await expect(mobilePage.locator('#recovery-code')).toBeVisible({ timeout: 10_000 });

    const codeRes = await request.get(`${API_ORIGIN}/api/e2e/recovery-code?email=vendor001@kashmirhotels.test`);
    expect(codeRes.ok()).toBe(true);
    const { code } = (await codeRes.json()) as { code: string };

    await mobilePage.locator('#recovery-code').fill(code);
    await mobilePage.locator('#recovery-new-password').fill('RecoveredVendor99!');
    await mobilePage.getByRole('button', { name: /Update password/i }).click();
    await mobilePage.getByRole('button', { name: /Return to Sign in/i }).click();

    // Sign in with recovered password as verified vendor -> redirects to /vendor/portal
    await mobilePage.getByLabel(/Email address/i).fill('vendor001@kashmirhotels.test');
    await mobilePage.getByLabel('Password', { exact: true }).fill('RecoveredVendor99!');
    await mobilePage.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(mobilePage).toHaveURL(/\/vendor\/portal$/, { timeout: 15_000 });
    await expect(mobilePage.getByText('Partner Console • Kashmir Curators')).toBeVisible({ timeout: 15_000 });
    await expect(mobilePage.getByText(/Vikram Malhotra|PAY-1788401/i)).toHaveCount(0);
    await captureArtifact(mobilePage, 'vendor-mobile-console', testInfo);

    expect(mobileErrors).toEqual([]);
    await mobileCtx.close();

    // 2. Desktop role redirects & rejected application resubmission
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(deskCtx);
    const deskPage = await deskCtx.newPage();

    // Chauffeur signs in -> /driver
    await deskPage.goto('/vendor');
    await deskPage.getByLabel(/Email address/i).fill('driver001@kashmircabs.test');
    await deskPage.getByLabel('Password', { exact: true }).fill('DriverPass123!');
    await deskPage.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(deskPage).toHaveURL(/\/driver/, { timeout: 15_000 });

    // Agent signs in -> /agent
    await deskPage.evaluate(() => localStorage.removeItem('auth_token'));
    await deskPage.goto('/vendor');
    await deskPage.getByLabel(/Email address/i).fill('agent001@zahidtravels.test');
    await deskPage.getByLabel('Password', { exact: true }).fill('AgentPass123!');
    await deskPage.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(deskPage).toHaveURL(/\/agent/, { timeout: 15_000 });

    // Rejected vendor signs in -> sees Changes requested + remarks + edits & resubmits -> Pending review
    await deskPage.evaluate(() => localStorage.removeItem('auth_token'));
    await deskPage.goto('/vendor');
    await deskPage.getByLabel(/Email address/i).fill('rejectedvendor@kashmir.test');
    await deskPage.getByLabel('Password', { exact: true }).fill('RejectedPass123!');
    await deskPage.getByRole('button', { name: /^Sign in$/i }).click();

    await expect(deskPage.getByTestId('partner-application-status-badge')).toContainText(/Changes requested/i, {
      timeout: 15_000,
    });
    await expect(deskPage.getByText(/Upload updated tourism registration number/i)).toBeVisible();

    await deskPage.getByRole('button', { name: /Edit & resubmit application/i }).click();
    await expect(deskPage.getByRole('radio', { name: /Homestays & houseboats/i })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await deskPage.getByRole('button', { name: /Continue to details/i }).click();
    await deskPage.getByLabel(/GSTIN or license/i).fill('JK-TD-REG-2026-881');
    await deskPage.getByRole('button', { name: /Review application/i }).click();
    await deskPage.getByRole('button', { name: /Save and resubmit/i }).click();

    await expect(deskPage.getByTestId('partner-application-status-badge')).toContainText(/Pending review/i, {
      timeout: 15_000,
    });
    await deskCtx.close();
  });
});
