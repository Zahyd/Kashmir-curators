import { test, expect, BrowserContext } from '@playwright/test';
import { createHmac } from 'node:crypto';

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

  test('a paid houseboat quote stays pending until the hotel confirms the reservation', async ({ page, request, browser }) => {
    const api = `${API_ORIGIN}/api`;
    const traveller = await request.post(`${api}/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    const staff = await request.post(`${api}/auth/team-login`, { data: { code: 'OPS001' } });
    expect(traveller.ok() && staff.ok()).toBe(true);
    const headers = { Authorization: `Bearer ${(await staff.json()).token}` };
    await stubExternalAssets(page.context());
    await page.addInitScript(token => localStorage.setItem('auth_token', token), (await traveller.json()).token);
    await page.goto('/explore?tab=stays&category=houseboat&checkIn=2099-04-02&checkOut=2099-04-05&rooms=2&adults=3');
    const stay = page.getByRole('article').filter({ hasText: 'Nigeen Royal Cedar Houseboat' });
    await stay.getByRole('button', { name: 'Get Assistance' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByLabel('Full name')).toHaveValue('Aarav Mehta');
    await expect(modal.getByLabel('Duration')).toHaveValue('3 nights');
    await expect(modal.getByLabel('Rooms')).toHaveValue('2');
    await modal.getByLabel('Phone').fill('+919811002233');
    await modal.getByRole('checkbox', { name: /I consent/ }).check();
    const submitted = page.waitForResponse(res => res.url().endsWith('/marketplace/quotes/request') && res.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Send request' }).click();
    const { inquiry } = await (await submitted).json();
    const offer = await request.post(`${api}/marketplace/inquiries/${inquiry.id}/quotes`, {
      headers, data: { title: 'Three nights on Nigeen Lake', priceInr: 72000 },
    });
    expect(offer.status()).toBe(201);
    const { quote } = await offer.json();
    await modal.getByRole('link', { name: 'Compare Quotes in My Trips' }).click();
    await page.getByRole('button', { name: 'Accept Operator Quote' }).click();
    await page.getByRole('link', { name: 'Review and pay' }).click();
    await expect(page.getByText('Three nights on Nigeen Lake')).toBeVisible();

    // Intercept only the external checkout. Test the actual callback and
    // signed webhook separately so the redirect alone can never mark it paid.
    const callback = new URL(`/itinerary/${inquiry.id}?payment=success`, page.url());
    await page.route('https://rzp.io/**', route => {
      const location = new URL(route.request().url()).searchParams.get('callback');
      if (location !== callback.href) return route.abort();
      return route.fulfill({ status: 302, headers: { location } });
    });
    const checkout = page.waitForRequest('https://rzp.io/test-checkout?*');
    await page.getByRole('button', { name: 'Pay deposit' }).click();
    const params = new URL((await checkout).url()).searchParams;
    const holdId = params.get('holdId');
    expect(holdId).toBeTruthy();
    expect(Object.fromEntries(params)).toEqual({
      amount: '1800000', currency: 'INR', inquiryId: inquiry.id, quoteId: quote.id, holdId, callback: callback.href,
    });
    await expect(page.getByText(/Waiting for payment verification/)).toBeVisible();
    const body = JSON.stringify({ event: 'payment_link.paid', payload: {
      payment: { entity: { id: 'pay_e2e_stay', amount: Number(params.get('amount')), currency: 'INR', status: 'captured' } },
      payment_link: { entity: { notes: { inquiryId: inquiry.id, quoteId: quote.id, holdId } } },
    } });
    const payment = await request.post(`${api}/payments/webhook`, {
      data: body, headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': createHmac('sha256', 'storefront-test-webhook').update(body).digest('hex'),
      },
    });
    expect(payment.status()).toBe(200);
    await page.getByRole('button', { name: 'Check status' }).click();
    await expect(page.getByText(/Payment received\. Booking confirmation is pending/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Pay deposit/ })).toHaveCount(0);

    const reservations = await request.get(`${api}/hospitality/reservations?source=DIRECT_WEBSITE`, { headers });
    const stayRequest = (await reservations.json()).find((r: { inquiryId: string }) => r.inquiryId === inquiry.id);
    expect(stayRequest).toMatchObject({ status: 'Sent', roomsCount: 2, advanceReceived: 18000, outstandingAmount: 54000 });
    const supplierEmail = await request.get(`${api}/e2e/reception-email/${stayRequest.id}`);
    expect(supplierEmail.status()).toBe(200);
    const { to, url } = await supplierEmail.json();
    expect(to).toBe('reception@nigeencedar.test');
    expect(url).toBe(`${callback.origin}/hospitality?tab=reception&token=${stayRequest.secureToken}`);
    const reception = await browser.newPage();
    try {
      await stubExternalAssets(reception.context());
      await reception.goto(url);
      await expect(reception.getByLabel('Confirmed rooms')).toHaveValue('2');
      await reception.getByLabel('Confirmed rooms').fill('1');
      await reception.getByPlaceholder('Hotel CRS Confirmation # *').fill('CEDAR-PARTIAL');
      await reception.getByRole('button', { name: 'Submit Reception Update' }).click();
      await expect(reception.getByText('ALTERNATIVE_OFFERED', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Check status' }).click();
      await expect(page.getByText(/Payment received\. Booking confirmation is pending/)).toBeVisible();
      await reception.getByLabel('Confirmed rooms').fill('2');
      await reception.getByPlaceholder('Hotel CRS Confirmation # *').fill('CEDAR-123');
      await reception.getByRole('button', { name: 'Submit Reception Update' }).click();
      await expect(reception.getByText('CEDAR-123').first()).toBeVisible();
      await expect(reception.getByRole('button', { name: 'Submit Reception Update' })).toHaveCount(0);
    } finally {
      await reception.close();
    }
    await page.getByRole('button', { name: 'Check status' }).click();
    await expect(page.getByText('Booking confirmed.')).toBeVisible();
    const cancelled = await request.patch(`${api}/hospitality/reservations/${stayRequest.id}`, {
      headers, data: { status: 'Cancelled' },
    });
    expect(cancelled.status()).toBe(200);
    await page.reload();
    await expect(page.getByText(/Your operator is reviewing availability/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Pay deposit|Pay in full/ })).toHaveCount(0);

    // Reconcile a simulated provider refund twice. It must be counted once,
    // and the traveller still needs to close the booking separately.
    const refund = JSON.stringify({ event: 'refund.processed', payload: {
      refund: { entity: {
        id: 'rf_e2e_stay', payment_id: 'pay_e2e_stay', amount: 1800000, currency: 'INR', status: 'processed',
      } },
    } });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await request.post(`${api}/payments/webhook`, {
        data: refund, headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': createHmac('sha256', 'storefront-test-webhook').update(refund).digest('hex'),
        },
      });
      expect(response.status()).toBe(200);
    }
    await page.goto('/profile?tab=trips');
    await expect(page.getByText('Payment under review', { exact: true })).toBeVisible();
    await expect(page.getByText('Refunded: ₹18,000', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel Booking', exact: true }).first().click();
    const cancellation = page.getByRole('dialog', { name: 'Cancel Reservation' });
    await expect(cancellation).toContainText('Three nights on Nigeen Lake');
    await cancellation.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(page.getByText('refunded', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'View quote and booking status' }).first().click();
    await expect(page.getByText(/This booking is closed\. Your payment has been refunded/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Pay deposit|Pay in full/ })).toHaveCount(0);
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
    await page.getByRole('tab', { name: /^Packages$/i }).click();
    await page.getByRole('combobox', { name: 'Destination' }).fill('Srinagar');
    await page.getByRole('button', { name: /^Search$/i }).click();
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
    await page.getByRole('checkbox',{name:/I consent/i}).check();
    await page.getByRole('button', { name: /Send request/i }).click();
    await expect(page.getByText(/Quote request sent/i)).toBeVisible({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
