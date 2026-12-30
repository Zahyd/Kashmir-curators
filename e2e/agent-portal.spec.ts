import { test, expect, BrowserContext, APIRequestContext } from '@playwright/test';

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;

async function seedAgentSession(context: BrowserContext, request: APIRequestContext) {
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
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
    })
  );

  const loginRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
    data: {
      email: 'agent001@zahidtravels.test',
      password: 'AgentPass123!'
    }
  });
  expect(loginRes.ok()).toBe(true);
  const { token } = (await loginRes.json()) as { token: string };

  await context.addInitScript(
    ({ jwt }) => {
      localStorage.setItem('auth_token', jwt);
    },
    { jwt: token }
  );

  return token;
}

test.describe('Kashmir Curators Agent Command Desk Real-Time E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('renders accurate live DB KPIs, connects real-time socket, creates persisted lead, and backs branding/team/supply/ledger by PostgreSQL', async ({
    browser,
    request
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const agentToken = await seedAgentSession(context, request);
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/agent');

    // Today Desk puts actionable leads & readiness above the fold at 1440px & 1366px
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('aside').getByText(/AGT-PARTNER-8647/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('agent-sync-status')).toContainText(/Synced/i, { timeout: 15_000 });
    await expect(page.getByTestId('today-task-row').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Faisal Lone').first()).toBeVisible();

    // Real-time live WebSocket sync WITHOUT page reload when a new lead is created via backend
    const createdLeadRes = await request.post(`${API_ORIGIN}/api/agents/leads`, {
      headers: { Authorization: `Bearer ${agentToken}` },
      data: {
        customerName: 'Aarav Realtime Push',
        phone: '+919988112233',
        destination: 'Gulmarg',
        duration: '5 Days',
        netPrice: 66000
      }
    });
    expect(createdLeadRes.ok()).toBe(true);

    // Without reloading, Today Desk receives WebSocket/SSE push and displays Aarav Realtime Push
    await expect(page.getByText('Aarav Realtime Push').first()).toBeVisible({ timeout: 10000 });

    // Navigate to Analytics & confirm canonical 11-stage funnel shows Claimed & Active = 1 (50%)
    await page.getByRole('button', { name: 'Analytics' }).click();
    await expect(page.getByText('Claimed & Active')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('50%').first()).toBeVisible();

    // Expand Agency Settings group for White-Label Branding & Team Seats
    await page.getByRole('button', { name: 'Agency Settings' }).click();
    await page.getByRole('button', { name: 'White-Label Brand' }).click();
    await page.getByPlaceholder('e.g. Zahid Travels').fill('Zahid Luxury Couture');
    await page.getByRole('button', { name: 'Save Agency Branding' }).click();
    await expect(page.getByText(/Saved to Database/i)).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: 'Team Seats' }).click();
    await page.getByRole('button', { name: 'Add Team Seat' }).click();
    await page.getByPlaceholder('e.g. Asif Mir').fill('Bilal Sofi');
    await page.getByPlaceholder('asif@youragency.com').fill('bilal@zahidtravels.test');
    await page.getByRole('button', { name: 'Save Team Seat' }).click();
    await expect(page.getByText('Bilal Sofi', { exact: true })).toBeVisible();

    // Navigate to B2B Marketplace -> verify live DB hotel & cab render + rate hold
    await page.getByRole('button', { name: 'B2B Marketplace' }).click();
    await expect(page.getByRole('heading', { name: 'Nigeen Royal Cedar Houseboat' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Toyota Innova Crysta/ })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Lock B2B Rate' }).first().click();
    await expect(page.getByText(/Held \(HOLD-/).first()).toBeVisible();

    // Navigate to Inventory Holds -> verify active hold persists cleanly
    await page.getByRole('button', { name: /Inventory Holds/ }).click();
    await expect(page.getByRole('heading', { name: 'Active Inventory Holds' })).toBeVisible();
    await expect(page.getByText(/HOLD-/).first()).toBeVisible();

    // Navigate to Financials -> verify honest separation and zero mock TXN-9041 placeholder rows
    await page.getByRole('button', { name: 'Financials' }).click();
    await expect(page.getByText('Commission & Settlement Ledger')).toBeVisible();
    await expect(page.getByText('Collected customer payments')).toBeVisible();
    await expect(page.getByText('Recognized revenue', { exact: true })).toBeVisible();
    await expect(page.getByText('TXN-9041')).toHaveCount(0);

    await context.close();
    expect(consoleErrors).toEqual([]);
  });

  test('keeps first actionable task above the fold at 1366x768 with zero overflow across 390px-1920px', async ({
    browser,
    request
  }) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await seedAgentSession(context, request);
    const page = await context.newPage();

    await page.goto('/agent');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible({ timeout: 15_000 });
    const firstRow = page.getByTestId('today-task-row').first();
    await expect(firstRow).toBeVisible({ timeout: 15_000 });

    const auditDir = process.env.AGENT_AUDIT_DIR;
    const viewports: Array<[number, number]> = [
      [1366, 768],
      [1440, 900],
      [1920, 1080],
      [768, 1024],
      [390, 844],
    ];

    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Unexpected horizontal overflow at ${width}x${height}`).toBe(false);

      if (width === 1366) {
        const box = await firstRow.boundingBox();
        expect(box, 'First task row must have bounding box at 1366x768').not.toBeNull();
        expect(box!.y + box!.height).toBeLessThanOrEqual(768);
        const sidebar = await page.locator('aside').boundingBox();
        expect(sidebar?.width).toBe(248);
      }

      if (auditDir) {
        await page.screenshot({ path: `${auditDir}/after-${width}x${height}.png`, fullPage: width === 1366 });
      }
    }

    // Two-action lead -> prefilled quotation path
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByTestId('today-task-row').first().getByRole('button', { name: 'Quote' }).click();
    await expect(page.getByRole('heading', { name: 'Quotes & Itineraries', level: 1 })).toBeVisible({ timeout: 15_000 });

    if (auditDir) {
      await page.getByRole('button', { name: 'Financials' }).click();
      await expect(page.getByText('Commission & Settlement Ledger')).toBeVisible();
      await page.screenshot({ path: `${auditDir}/after-financials-1366x768.png`, fullPage: true });
      await page.getByRole('button', { name: 'B2B Marketplace' }).click();
      await expect(page.getByRole('heading', { name: 'Nigeen Royal Cedar Houseboat' })).toBeVisible({ timeout: 15_000 });
      await page.screenshot({ path: `${auditDir}/after-supply-1366x768.png`, fullPage: false });
      await page.getByRole('button', { name: 'CRM Leads' }).click();
      await expect(page.getByRole('heading', { name: 'CRM Leads', level: 1 })).toBeVisible();
      await page.waitForTimeout(300);
      await expect(page.locator('aside').getByRole('button', { name: /CRM Leads/ })).toHaveAttribute('aria-current', 'page');
      await page.screenshot({ path: `${auditDir}/after-crm-1366x768.png`, fullPage: false });
    }

    await context.close();
  });
});
