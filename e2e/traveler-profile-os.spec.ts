import { test, expect, type APIRequestContext, type BrowserContext } from '@playwright/test';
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

async function loginTourist(request: APIRequestContext) {
  const res = await request.post(`${API_ORIGIN}/api/auth/login`, {
    data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { token: string; user: { id: string; name: string; email: string } };
}

test.describe('Traveler Destination Commerce OS (/profile)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('redirects unauthenticated visitors cleanly to /auth', async ({ page }) => {
    await stubExternalAssets(page.context());
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/auth\?redirect=%2Fprofile|\/auth\?redirect=\/profile/, { timeout: 15_000 });
  });

  test('renders 5-item mobile bottom nav with zero overflow across 360px–1920px viewports', async ({ page, request }) => {
    const { token } = await loginTourist(request);
    await stubExternalAssets(page.context());
    await page.addInitScript((t) => localStorage.setItem('auth_token', t), token);

    const viewports = [
      { width: 360, height: 800, mobile: true },
      { width: 390, height: 844, mobile: true },
      { width: 768, height: 1024, mobile: true },
      { width: 1024, height: 768, mobile: false },
      { width: 1440, height: 900, mobile: false },
      { width: 1920, height: 1080, mobile: false },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/profile');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Aarav/i })).toBeVisible();

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);

      if (vp.mobile) {
        const nav = page.getByRole('navigation', { name: 'Mobile primary navigation' });
        await expect(nav).toBeVisible();
        const items = nav.getByRole('button');
        await expect(items).toHaveCount(5);
      } else {
        await expect(page.getByRole('complementary', { name: 'Traveler workspace navigation' })).toBeVisible();
      }
    }
  });

  test('shows honest API failure states instead of "No Bookings Found" or false "Highways Operational"', async ({ page, request }) => {
    const { token } = await loginTourist(request);
    await stubExternalAssets(page.context());
    await page.addInitScript((t) => localStorage.setItem('auth_token', t), token);

    await page.route('**/api/bookings/my', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Bookings temporarily unavailable' }) })
    );
    await page.route('**/api/advisories', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Advisories offline' }) })
    );

    await page.goto('/profile?tab=trips');
    await expect(page.getByRole('alert')).toContainText(/Could not load your bookings/i);
    await expect(page.getByText(/No Bookings Found/i)).toHaveCount(0);

    await page.goto('/profile?tab=updates');
    await expect(
      page.getByRole('region', { name: 'Published travel advisories' }).getByRole('alert')
    ).toContainText(/Advisory feed unavailable/i);
    await expect(page.getByText(/Highways Operational/i)).toHaveCount(0);
    await expect(page.getByText(/NH-44/i)).toHaveCount(0);
  });

  test('handles confirmed overlapping journeys, standalone cab details without hardcoded 5-day itinerary, and passes WCAG 2.2 AA', async ({ page, request }) => {
    const { token } = await loginTourist(request);
    await stubExternalAssets(page.context());
    await page.addInitScript((t) => localStorage.setItem('auth_token', t), token);

    const now = Date.now();
    const bookingsFixture = [
      {
        id: 'bk-overlap-active',
        type: 'cab',
        itemName: 'Airport Innova Transfer',
        bookingDate: new Date(now).toISOString(),
        status: 'confirmed',
        totalAmount: 3200,
        details: { pickupLocation: 'Srinagar Airport', dropLocation: 'Dal Lake' },
        createdAt: new Date(now - 86_400_000).toISOString(),
      },
      {
        id: 'bk-overlap-future',
        type: 'hotel',
        itemName: 'Gulmarg Alpine Lodge',
        bookingDate: new Date(now + 14 * 86_400_000).toISOString(),
        status: 'confirmed',
        totalAmount: 42000,
        details: { destination: 'Gulmarg' },
        createdAt: new Date(now - 86_400_000).toISOString(),
      },
    ];

    await page.route('**/api/bookings/my', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bookingsFixture) })
    );
    await page.route('**/api/traveler/trips/bk-overlap-active/details', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          booking: bookingsFixture[0],
          itineraryDays: [],
          acceptedQuote: null,
          hotelReservations: [],
          cabReservations: [],
          payments: [],
          companions: [],
        }),
      })
    );
    await page.route('**/api/traveler/trips/bk-overlap-active/tracking', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          available: false,
          reason: 'DRIVER_UNASSIGNED',
          status: 'confirmed',
          driver: null,
          route: { pickupLocation: 'Srinagar Airport', dropLocation: 'Dal Lake', pickupLat: null, pickupLng: null, dropLat: null, dropLng: null },
          location: null,
          isStale: true,
          lastUpdatedAt: null,
        }),
      })
    );

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Airport Innova Transfer' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('In progress now')).toBeVisible();

    // Open trip workspace for standalone cab — verify NO hardcoded 5-day itinerary or Stays tab
    await page.getByRole('button', { name: 'Open trip' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Stays' })).toHaveCount(0);
    await expect(dialog.getByText(/No cab dispatch record linked yet/i)).toBeVisible();
    await expect(dialog.getByText(/Mughal Heritage Gardens/i)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Open honest chauffeur status modal — verify NO simulated Hilal Ahmad / JK-01-X-7721
    await page.getByRole('button', { name: 'Chauffeur' }).click();
    await expect(page.getByText(/No chauffeur has been assigned/i)).toBeVisible();
    await expect(page.getByText(/Hilal Ahmad/i)).toHaveCount(0);
    await expect(page.getByText(/JK-01-X-7721/i)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // WCAG 2.2 AA axe-core check in light & dark mode (after dialogs unmount and transitions settle)
    const lightScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(lightScan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.waitForTimeout(300);
    const darkScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(darkScan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  test('syncs profile updates across two independent browser contexts', async ({ browser, request }) => {
    const { token } = await loginTourist(request);
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    try {
      await stubExternalAssets(ctx1);
      await stubExternalAssets(ctx2);
      const p1 = await ctx1.newPage();
      const p2 = await ctx2.newPage();
      await p1.addInitScript((t) => localStorage.setItem('auth_token', t), token);
      await p2.addInitScript((t) => localStorage.setItem('auth_token', t), token);

      await p1.goto('/profile?tab=account');
      await p1.getByLabel('Mobile / WhatsApp').fill('+919876543210');
      await p1.getByRole('button', { name: 'Save changes' }).click();
      await expect(p1.getByText('Profile saved.')).toBeVisible();

      await p2.goto('/profile?tab=account');
      await expect(p2.getByLabel('Mobile / WhatsApp')).toHaveValue('+919876543210');
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });
});
