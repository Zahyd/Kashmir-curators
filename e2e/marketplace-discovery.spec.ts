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

test.describe('Phase 4 Consumer Marketplace Discovery, Storefronts & Quote Comparison E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('supports /explore filtering, /operators/:slug storefront, wishlist persistence, comparison drawer, and TripRequestWizard', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    // 1. Navigate from Hero Search into /explore
    await page.goto('/');
    await page.getByLabel(/Destination/i).selectOption('Srinagar');
    await page.getByRole('button', { name: /^Explore$/i }).click();
    await expect(page).toHaveURL(/\/explore\?tab=packages.*destination=Srinagar/);

    await expect(
      page.getByText(/Royal Dal Sanctuary & Gulmarg Alpine 5N/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // 2. Toggle Wishlist & Comparison Bar
    const wishBtn = page
      .getByRole('button', { name: /Save Royal Dal Sanctuary & Gulmarg Alpine 5N to wishlist/i })
      .first();
    await wishBtn.click();
    await expect(wishBtn).toHaveAttribute('aria-pressed', 'true');

    const cmpBtn = page
      .getByRole('button', { name: /Compare Royal Dal Sanctuary & Gulmarg Alpine 5N/i })
      .first();
    await cmpBtn.click();
    await expect(page.getByText(/Comparing 1 Journey/i)).toBeVisible();
    await page.getByRole('button', { name: /Compare Side-by-Side/i }).click();
    await expect(page.getByText(/Side-by-Side Journey Comparison/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 3. Visit /wishlist
    await page.goto('/wishlist');
    await expect(page.getByText(/Saved Wishlist \(1\)/i)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Royal Dal Sanctuary & Gulmarg Alpine 5N/i })
    ).toBeVisible();

    // 4. Visit /experiences
    await page.goto('/experiences');
    await expect(
      page.getByText(/Sunrise Nigeen Wooden Shikara & Kahwa Trail/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // 5. Visit Operator Storefront (/operators/alpine-kashmir-travels) & submit direct quote brief
    await page.goto('/operators/alpine-kashmir-travels');
    await expect(
      page.getByRole('heading', { name: /Alpine Kashmir Travels/i })
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /Direct Quote Request/i }).click();

    await page.getByPlaceholder('e.g. Aarav Sharma').fill('Meera Guest');
    await page.getByPlaceholder('+91 98765 43210').fill('+919876501234');
    await page.getByRole('button', { name: /Send Quotation Brief/i }).click();
    await expect(page.getByText(/Quotation Brief Dispatched/i)).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
