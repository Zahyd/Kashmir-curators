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

async function seedAuthSession(
  context: BrowserContext,
  token: string,
  extraStorage: Record<string, string> = {}
) {
  await context.addInitScript(
    ({ tok, extra }) => {
      localStorage.setItem('auth_token', tok);
      for (const [k, v] of Object.entries(extra)) {
        localStorage.setItem(k, v);
      }
    },
    { tok: token, extra: extraStorage }
  );
}

test.describe('Portal RBAC Routing, Profile Dropdown, Security & Accessibility E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('routes authenticated normal customer cleanly from profile dropdown to dedicated landing pages and blocks direct dashboard URLs', async ({
    browser,
    request,
  }, testInfo) => {
    const loginRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    expect(loginRes.ok()).toBe(true);
    const { token: custToken } = (await loginRes.json()) as { token: string };

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await seedAuthSession(ctx, custToken);
    const page = await ctx.newPage();

    const errors: string[] = [];
    const diag: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
      diag.push(`pageerror: ${err.message}\n${err.stack || ''}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') diag.push(`console.error: ${msg.text()}`);
    });
    page.on('requestfailed', (req) => {
      diag.push(`requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        diag.push(`http ${res.status()}: ${res.url()}`);
      }
    });

    await page.goto('/');
    const profileTrigger = page.getByTestId('navbar-profile-trigger');
    try {
      await expect(profileTrigger).toBeVisible({ timeout: 15_000 });
    } catch (err) {
      const tokenVal = await page.evaluate(() => localStorage.getItem('auth_token') ? 'present' : 'missing');
      const bodySnippet = await page.evaluate(() => (document.body?.innerText || '').slice(0, 300));
      const failShot = await page.screenshot({ fullPage: true });
      await testInfo.attach('failure-root-page', { body: failShot, contentType: 'image/png' });
      throw new Error(
        `${(err as Error).message}\n[Diag] url=${page.url()} token=${tokenVal} diag=${JSON.stringify(diag)} body=${JSON.stringify(bodySnippet)}`
      );
    }
    await profileTrigger.click();

    await expect(page.getByTestId('profile-dropdown-menu')).toBeVisible();
    await expect(page.getByTestId('dropdown-role-badge')).toHaveText(/Explorer/i);
    await expect(page.getByTestId('dropdown-portal-admin')).toHaveCount(0);
    await expect(page.getByTestId('dropdown-portal-sales')).toHaveCount(0);

    // Screenshot visual capture of verified Customer Dropdown
    const dropdownShot = await page.screenshot({ fullPage: false });
    expect(dropdownShot.byteLength).toBeGreaterThan(5000);
    await testInfo.attach('customer-profile-dropdown', {
      body: dropdownShot,
      contentType: 'image/png',
    });

    // 1. B2B Agent Portal -> /agent/landing
    await page.getByTestId('dropdown-portal-agent').click();
    await expect(page).toHaveURL(/\/agent\/landing/, { timeout: 15_000 });
    await expect(page.getByTestId('agent-landing-status-banner')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Direct Kashmir Net Tariffs/i })).toBeVisible({ timeout: 15_000 });

    // 2. Hospitality CRS Desk -> /hospitality/landing
    await page.getByTestId('navbar-profile-trigger').click();
    await page.getByTestId('dropdown-portal-hospitality').click();
    await expect(page).toHaveURL(/\/hospitality\/landing/, { timeout: 15_000 });
    await expect(page.getByTestId('hospitality-landing-status-banner')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Your Property\.\s*Our Marketplace\./i })).toBeVisible({ timeout: 15_000 });

    // 3. Chauffeur Cockpit -> /driver/landing
    await page.getByTestId('navbar-profile-trigger').click();
    await page.getByTestId('dropdown-portal-driver').click();
    await expect(page).toHaveURL(/\/driver\/landing/, { timeout: 15_000 });
    await expect(page.getByTestId('driver-landing-status-banner')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Verified Chauffeurs/i })).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('blocks authenticated normal customer from direct dashboard URLs and preserves landing page across browser reload', async ({
    browser,
    request,
  }) => {
    const loginRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    expect(loginRes.ok()).toBe(true);
    const { token: custToken } = (await loginRes.json()) as { token: string };

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await seedAuthSession(ctx, custToken);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // Direct URL bypass checks must redirect back to dedicated landing / auth gates
    for (const [blockedPath, expectedRegex] of [
      ['/agent', /\/agent\/landing/],
      ['/hospitality', /\/hospitality\/landing/],
      ['/driver', /\/driver\/landing/],
      ['/admin', /\/sales\/auth/],
      ['/sales/portal', /\/sales\/auth/],
    ] as const) {
      await page.goto(blockedPath);
      await expect(page).toHaveURL(expectedRegex, { timeout: 15_000 });
    }

    // Browser reload preserves landing page routing cleanly
    await page.goto('/agent/landing');
    await page.reload();
    await expect(page.getByRole('heading', { name: /Direct Kashmir Net Tariffs/i })).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('grants approved partners seamless dashboard entry and enforces real-time permission revocation', async ({
    browser,
    request,
  }) => {
    const agentLoginRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'agent001@zahidtravels.test', password: 'AgentPass123!' },
    });
    expect(agentLoginRes.ok()).toBe(true);
    const { token: agentToken } = (await agentLoginRes.json()) as { token: string };

    const adminLoginRes = await request.post(`${API_ORIGIN}/api/auth/team-login`, {
      data: { code: 'ADMIN001' },
    });
    expect(adminLoginRes.ok()).toBe(true);
    const { token: adminToken } = (await adminLoginRes.json()) as { token: string };

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await seedAuthSession(ctx, agentToken);
    const page = await ctx.newPage();

    await page.goto('/');
    await page.getByTestId('navbar-profile-trigger').click();
    await expect(page.getByTestId('dropdown-role-badge')).toHaveText(/B2B Agent/i);

    // Approved Agent enters /agent directly via dropdown; Hospitality & Driver stay on landing pages
    await expect(page.getByTestId('dropdown-portal-hospitality')).toHaveAttribute('href', '/hospitality/landing');
    await expect(page.getByTestId('dropdown-portal-driver')).toHaveAttribute('href', '/driver/landing');

    await page.getByTestId('dropdown-portal-agent').click();
    await expect(page).toHaveURL(/\/agent$/, { timeout: 10_000 });
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible({ timeout: 15_000 });

    // Admin revokes agent -> page automatically syncs via Socket.IO permissions-updated & leaves dashboard!
    const agentsListRes = await request.get(`${API_ORIGIN}/api/agents`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(agentsListRes.ok()).toBe(true);
    const agentsList = (await agentsListRes.json()) as Array<{ id: string; userId: string }>;
    const agentRec = agentsList.find((a) => a.userId === 'u-agent-001');
    expect(agentRec?.id).toBeTruthy();

    const revokeRes = await request.patch(`${API_ORIGIN}/api/agents/${agentRec!.id}/verify`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: 'REVOKED' },
    });
    expect(revokeRes.ok()).toBe(true);

    // After revocation, Socket.IO permissions-updated redirects the open /agent session immediately to /agent/landing,
    // and direct URL access to /agent remains blocked.
    await expect(page).toHaveURL(/\/agent\/landing/, { timeout: 10_000 });
    await expect(page.getByTestId('agent-landing-status-banner')).toBeVisible({ timeout: 10_000 });
    await page.goto('/agent');
    await expect(page).toHaveURL(/\/agent\/landing/, { timeout: 10_000 });
    await expect(page.getByTestId('agent-landing-status-banner')).toBeVisible();

    await ctx.close();
  });

  test('preserves legitimate multi-role ADMIN governance badge and operational portal access without regressions', async ({
    browser,
    request,
  }) => {
    const adminLoginRes = await request.post(`${API_ORIGIN}/api/auth/team-login`, {
      data: { code: 'ADMIN001' },
    });
    expect(adminLoginRes.ok()).toBe(true);
    const { token: adminToken, user: adminUser } = (await adminLoginRes.json()) as {
      token: string;
      user: { id: string; role: string; code: string };
    };

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await seedAuthSession(ctx, adminToken);
    const page = await ctx.newPage();

    await page.goto('/');
    await page.getByTestId('navbar-profile-trigger').click();
    await expect(page.getByTestId('dropdown-role-badge')).toHaveText(/ADMIN/i);
    await expect(page.getByTestId('dropdown-portal-agent')).toHaveAttribute('href', '/agent');
    await expect(page.getByTestId('dropdown-portal-hospitality')).toHaveAttribute('href', '/hospitality');
    await expect(page.getByTestId('dropdown-portal-driver')).toHaveAttribute('href', '/driver');
    await expect(page.getByTestId('dropdown-portal-sales')).toHaveAttribute('href', '/sales/portal');
    await expect(page.getByTestId('dropdown-portal-admin')).toHaveAttribute('href', '/admin');

    expect(adminUser.role).toBe('admin');
    await page.getByTestId('dropdown-portal-admin').click();
    await expect(page).toHaveURL(/\/admin/, { timeout: 10_000 });

    await ctx.close();
  });

  test('handles expired session fallback gracefully without dashboard exposure', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    await seedAuthSession(ctx, 'invalid.expired.token.value');
    const page = await ctx.newPage();

    await page.goto('/agent');
    await expect(page).toHaveURL(/\/agent\/landing/, { timeout: 10_000 });
    await expect(page.getByText('Agent Command Desk')).toHaveCount(0);

    await ctx.close();
  });

  test('passes keyboard navigation, WCAG axe-core accessibility scans, and 375px mobile responsive checks', async ({
    browser,
    request,
  }, testInfo) => {
    const loginRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    const { token: custToken } = (await loginRes.json()) as { token: string };

    // 1. Desktop Accessibility + Keyboard Interaction Audit
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(desktopCtx);
    await seedAuthSession(desktopCtx, custToken);
    const page = await desktopCtx.newPage();

    for (const route of ['/agent/landing', '/hospitality/landing', '/driver/landing']) {
      await page.goto(route);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .disableRules(['color-contrast'])
        .analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(
        seriousOrCritical,
        `Accessibility violations on ${route}: ${JSON.stringify(seriousOrCritical.map((v) => v.id))}`
      ).toEqual([]);
    }

    // Keyboard open & Escape close check on Navbar dropdown
    const trigger = page.getByTestId('navbar-profile-trigger');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('profile-dropdown-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('profile-dropdown-menu')).toHaveCount(0);
    await desktopCtx.close();

    // 2. Mobile Viewport (375x812) Drawer & Zero Horizontal Overflow Audit
    const mobileCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await stubExternalAssets(mobileCtx);
    await seedAuthSession(mobileCtx, custToken);
    const mobilePage = await mobileCtx.newPage();

    for (const mobileRoute of ['/hospitality/landing', '/driver/landing']) {
      await mobilePage.goto(mobileRoute);
      await mobilePage.waitForLoadState('domcontentloaded');
      await expect(mobilePage.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
      const overflowCheck = await mobilePage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflowCheck.scrollWidth).toBeLessThanOrEqual(overflowCheck.clientWidth + 4);
    }

    await mobilePage.getByRole('button', { name: /Toggle menu/i }).click();
    await expect(mobilePage.getByTestId('mobile-portal-agent')).toHaveAttribute('href', '/agent/landing');
    await expect(mobilePage.getByTestId('mobile-portal-hospitality')).toHaveAttribute('href', '/hospitality/landing');
    await expect(mobilePage.getByTestId('mobile-portal-driver')).toHaveAttribute('href', '/driver/landing');

    const mobileShot = await mobilePage.screenshot({ fullPage: false });
    expect(mobileShot.byteLength).toBeGreaterThan(5000);
    await testInfo.attach('mobile-drawer-portal-links', {
      body: mobileShot,
      contentType: 'image/png',
    });

    await mobileCtx.close();
  });
});
