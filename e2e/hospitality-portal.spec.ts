import { test, expect, BrowserContext, Page, APIRequestContext } from '@playwright/test';

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;
const PORTAL_URL = '/hospitality';

const MOCK_FALLBACK_STRINGS = [
  'NEFT-JKB-894102',
  'Chinar Heritage Stays LLP',
  '0021040100008941',
  'JAKA0RESIDENCY',
  'chinarstays@jkb',
];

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

function attachErrorListeners(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return {
    consoleErrors,
    pageErrors,
    assertZeroErrors() {
      expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

async function loginTeamApi(request: APIRequestContext, code: string) {
  const res = await request.post(`${API_ORIGIN}/api/auth/team-login`, {
    data: { code },
  });
  expect(res.ok(), `team-login failed for ${code}: ${res.status()}`).toBe(true);
  return (await res.json()) as {
    user: { id: string; code: string; name: string; role: string; email?: string };
    token: string;
  };
}

async function loginPortalKeyApi(request: APIRequestContext, accessKey: string) {
  const res = await request.post(`${API_ORIGIN}/api/hospitality/verify-access`, {
    data: { accessKey, portalType: 'HOSPITALITY' },
  });
  expect(res.ok(), `verify-access failed for ${accessKey}: ${res.status()}`).toBe(true);
  return (await res.json()) as {
    token: string;
    session: {
      id: string;
      accessKey: string;
      assignedName: string;
      portalType: string;
      role?: string;
      propertyScope: string;
      loginTime: string;
    };
  };
}

async function seedTeamHospitalitySession(
  context: BrowserContext,
  request: APIRequestContext,
  code: string
) {
  await stubExternalAssets(context);
  const { user, token } = await loginTeamApi(request, code);
  await context.addInitScript(
    ({ authUser, jwt }) => {
      localStorage.setItem(
        'team_user',
        JSON.stringify({
          ...authUser,
          loginTime: new Date().toISOString(),
        })
      );
      localStorage.setItem('teamToken', jwt);
    },
    { authUser: user, jwt: token }
  );
  return { user, token };
}

async function seedPortalKeySession(
  context: BrowserContext,
  request: APIRequestContext,
  accessKey: string
) {
  await stubExternalAssets(context);
  const { token, session } = await loginPortalKeyApi(request, accessKey);
  await context.addInitScript(
    ({ sess, jwt }) => {
      localStorage.setItem('hospitality_session', JSON.stringify(sess));
      localStorage.setItem('hospitality_token', jwt);
      localStorage.setItem('teamToken', jwt);
    },
    { sess: session, jwt: token }
  );
  return { token, session };
}

async function assertZeroMockFallbackStrings(page: Page) {
  for (const mockStr of MOCK_FALLBACK_STRINGS) {
    await expect(page.getByText(mockStr)).toHaveCount(0);
  }
}

function futureDateStr(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().split('T')[0];
}

test.describe('Kashmir Connect /hospitality Production E2E Suite (4-Tier)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${API_ORIGIN}/api/e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  // =========================================================================
  // TIER 1: Feature Coverage (Gate, 8 Sections, Live DB & KPIs, Zero Mocks)
  // =========================================================================

  test('T1.1: enforces Hospitality Auth Gate, unlocks via KC-HOSP-E2E001, persists across reload, locks cleanly, and supports team bypass', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    // 1. Unauthenticated /hospitality must lock at Hospitality Auth Gate
    await page.goto(PORTAL_URL);
    await expect(page.getByRole('heading', { name: /Hospitality Portal Access/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Unlock Hospitality Desk/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toHaveCount(0);

    // 2. Unlock via UI gate with KC-HOSP-E2E001
    await page.getByPlaceholder(/KC-HOSP/i).fill('KC-HOSP-E2E001');
    const [verifyRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/hospitality/verify-access') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Unlock Hospitality Desk/i }).click(),
    ]);
    expect(verifyRes.status()).toBe(200);

    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Amina Hospitality Desk/i).first()).toBeVisible();
    await expect(page.getByText('KC-HOSP-E2E001').first()).toBeVisible();

    // 3. Reload persists unlocked portal
    await page.reload();
    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });

    // 4. Lock desk session returns cleanly to Auth Gate
    await page.getByRole('button', { name: /^Lock$/i }).click();
    await expect(page.getByRole('heading', { name: /Hospitality Portal Access/i })).toBeVisible({ timeout: 10_000 });
    errors.assertZeroErrors();
    await ctx.close();

    // 5. Team Bypass verification for ADMIN001, OPS001, FIN001, SALES001
    for (const code of ['ADMIN001', 'OPS001', 'FIN001', 'SALES001']) {
      const teamCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await seedTeamHospitalitySession(teamCtx, request, code);
      const teamPage = await teamCtx.newPage();
      const teamErrs = attachErrorListeners(teamPage);

      await teamPage.goto(PORTAL_URL);
      await expect(teamPage.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });
      await expect(teamPage.getByRole('heading', { name: /Hospitality Portal Access/i })).toHaveCount(0);
      teamErrs.assertZeroErrors();
      await teamCtx.close();
    }
  });

  test('T1.2: renders all 8 sidebar sections with live DB fixtures, accurate HTTP 200 KPIs, and zero mock fallback strings', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(ctx, request, 'ADMIN001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    // Intercept KPI summary to verify HTTP 200 & real DB totals (no PrismaClientValidationError)
    const kpiPromise = page.waitForResponse(
      (res) => res.url().includes('/api/hospitality/operations/kpi-summary') && res.request().method() === 'GET'
    );
    await page.goto(`${PORTAL_URL}?tab=overview`);
    const kpiRes = await kpiPromise;
    expect(kpiRes.status()).toBe(200);
    const kpiJson = await kpiRes.json();
    expect(kpiJson.totalReservations).toBeGreaterThanOrEqual(4);
    expect(kpiJson.pendingHotelResponses).toBeGreaterThanOrEqual(1);
    expect(kpiJson.hotelConfirmed).toBeGreaterThanOrEqual(1);
    expect(kpiJson.guestCheckedIn).toBeGreaterThanOrEqual(1);
    expect(kpiJson.alternativeOffered).toBeGreaterThanOrEqual(1);
    expect(typeof kpiJson.totalRevenue).toBe('number');
    expect(typeof kpiJson.outstandingHotelPayments).toBe('number');

    const sectionChecks = [
      {
        tab: 'overview',
        heading: /Unified Hotel Operations/i,
        markers: [/Meera Deshmukh/i, /Vikramaditya Singh/i, /Ananya Chatterjee/i, /Kabir Malhotra/i],
      },
      {
        tab: 'reception',
        heading: /Hotel Reception Confirmation Portal/i,
        markers: [/Meera Deshmukh/i, /Vikramaditya Singh/i, /CRS-NRCH-8812/i],
      },
      {
        tab: 'dispatch',
        heading: /Live Hotel Booking & Voucher Dispatch Desk/i,
        markers: [/Meera Deshmukh/i, /Nigeen Royal Cedar Houseboat/i],
      },
      {
        tab: 'attendance',
        heading: /Employee Operations, Working Hours & Live Presence/i,
        markers: [/Ops Manager 001/i, /OPS001/i],
      },
      {
        tab: 'hotels',
        heading: /Partner Hotels & Houseboats/i,
        markers: [/Nigeen Royal Cedar Houseboat/i, /Khyber Alpine Heritage Resort/i],
      },
      {
        tab: 'accommodations',
        heading: /Accommodations & Live Inventory Matrix/i,
        markers: [/Royal Cedar Suite/i, /101/],
      },
      {
        tab: 'tariffs',
        heading: /Seasonal Tariffs & Contract Multipliers/i,
        markers: [/Winter Ski Peak|Tulip & Spring Bloom/i],
      },
      {
        tab: 'settlement',
        heading: /Settlement Ledger & Supplier Bank Dues/i,
        markers: [/NEFT-E2E-774101/i, /NEFT-E2E-PEND01/i],
      },
    ];

    for (const sec of sectionChecks) {
      await page.goto(`${PORTAL_URL}?tab=${sec.tab}`);
      await expect(page.getByRole('heading', { name: sec.heading }).first()).toBeVisible({ timeout: 20_000 });
      for (const marker of sec.markers) {
        await expect(page.getByText(marker).first()).toBeVisible({ timeout: 15_000 });
      }
      await assertZeroMockFallbackStrings(page);
    }

    // Verify bank settings modal also contains zero mock strings
    const bankBtn = page.getByRole('button', { name: /Configure Bank|Bank Account|Bank Details/i }).first();
    if (await bankBtn.isVisible().catch(() => false)) {
      await bankBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await assertZeroMockFallbackStrings(page);
      await dialog.getByRole('button', { name: /Cancel|Close/i }).first().click();
    }

    errors.assertZeroErrors();
    await ctx.close();
  });

  test('T1.3: supports collapsible sidebar persistence, Ctrl+K palette, Alt+1..8 shortcuts, ?tab= sync, and external reception ?token= link', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(ctx, request, 'ADMIN001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    await page.goto(PORTAL_URL);
    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });

    // Collapsible sidebar persists across reload
    const collapseBtn = page.getByRole('button', { name: /Collapse/i }).first();
    await collapseBtn.click();
    expect(await page.evaluate(() => localStorage.getItem('hospitality_sidebar_collapsed'))).toBe('true');
    await page.reload();
    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => localStorage.getItem('hospitality_sidebar_collapsed'))).toBe('true');
    const expandBtn = page.getByRole('button', { name: /Expand/i }).first();
    await expect(expandBtn).toBeVisible({ timeout: 10_000 });
    await expandBtn.click();

    // Ctrl+K command palette navigates cleanly
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByText(/Hotels & Houseboats Directory/i).first().click();
    await expect(page).toHaveURL(/tab=hotels/);
    await expect(page.getByRole('heading', { name: /Partner Hotels & Houseboats/i })).toBeVisible();

    // Alt+2 hotkey switches to reception
    await page.keyboard.press('Alt+2');
    await expect(page).toHaveURL(/tab=reception/);
    await expect(page.getByRole('heading', { name: /Hotel Reception Confirmation Portal/i })).toBeVisible();

    errors.assertZeroErrors();
    await ctx.close();

    // External partner link without authentication session
    const extCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(extCtx);
    const extPage = await extCtx.newPage();
    const extErrors = attachErrorListeners(extPage);

    await extPage.goto(`${PORTAL_URL}?tab=reception&token=e2e-hosp-token-pending`);
    await expect(extPage.getByRole('heading', { name: /Hotel Reception Confirmation Portal/i })).toBeVisible({ timeout: 15_000 });
    await expect(extPage.getByText(/Meera Deshmukh/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(extPage.getByText(/Shikara pickup/i).first()).toBeVisible();
    extErrors.assertZeroErrors();
    await extCtx.close();
  });

  // =========================================================================
  // TIER 2: Boundary, Error & Full CRUD Persistence Across Reloads
  // =========================================================================

  test('T2.1: executes full Reservations/Dispatch & Reception lifecycle (Create, Edit, Confirm CRS, Clarification, Check-In, Check-Out -> Room DIRTY, Delete) with reload persistence', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(ctx, request, 'OPS001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    // 1. Create reservation via Dispatch Desk
    await page.goto(`${PORTAL_URL}?tab=dispatch`);
    await expect(page.getByRole('heading', { name: /Live Hotel Booking & Voucher Dispatch Desk/i })).toBeVisible({ timeout: 15_000 });

    const newBookingBtn = page.getByRole('button', { name: /New Booking|Create Reservation|Send.*Booking|Dispatch Booking/i }).first();
    if (await newBookingBtn.isVisible().catch(() => false)) {
      await newBookingBtn.click();
    }

    const bookingScope = (await page.getByRole('dialog').isVisible().catch(() => false))
      ? page.getByRole('dialog')
      : page.locator('form').filter({ hasText: /Quick Booking Request Dispatch/i }).first();

    // Verify explicit property selection is required when All Properties is active
    const submitDispatchBtn = bookingScope
      .getByRole('button', { name: /Confirm Dispatch & Email/i })
      .first();
    await expect(submitDispatchBtn).toBeDisabled();
    await bookingScope.getByRole('combobox', { name: /Dispatch target property/i }).click();
    await page.getByRole('option', { name: /Nigeen Royal Cedar Houseboat/i }).first().click();

    await bookingScope.getByPlaceholder(/Guest.*Name|e\.g\. Aarav/i).first().fill('Tariq Lone');
    await bookingScope.getByPlaceholder(/Phone|WhatsApp|\+91/i).first().fill('+919876543210');
    const dateInputs = bookingScope.locator('input[type="date"]');
    if ((await dateInputs.count()) >= 2) {
      await dateInputs.nth(0).fill(futureDateStr(3));
      await dateInputs.nth(1).fill(futureDateStr(6));
    }

    const createPromise = page.waitForResponse(
      (res) => res.url().includes('/api/hospitality') && res.request().method() === 'POST' && !res.url().includes('verify-access')
    );
    await bookingScope
      .getByRole('button', { name: /Email|Save|Create|Confirm Dispatch|Dispatch Voucher/i })
      .filter({ hasNotText: /New Booking|WhatsApp/i })
      .first()
      .click();
    const createRes = await createPromise;
    expect(createRes.status()).toBe(201);
    const createdBooking = await createRes.json();
    expect(createdBooking.guestName).toBe('Tariq Lone');
    expect(createdBooking.roomType).toBe('Standard');
    expect(createdBooking.receptionEmailSent).toBe(true);
    expect(createdBooking.status).toBe('Sent');
    expect(createdBooking.hotel).not.toHaveProperty('bankAccountNumber');
    expect(createdBooking.emailDispatches).toMatchObject([
      { emailType: 'CONFIRMATION_REQUEST', status: 'SENT', provider: 'GMAIL_SMTP', messageId: expect.stringMatching(/^e2e-/) },
    ]);

    // Reload persistence check
    await page.reload();
    await expect(page.getByText('Tariq Lone').first()).toBeVisible({ timeout: 15_000 });

    // 2. Edit/Amend reservation via Overview or Dispatch
    await page.goto(`${PORTAL_URL}?tab=overview`);
    await expect(page.getByText('Tariq Lone').first()).toBeVisible({ timeout: 15_000 });
    const editRes = await page.request.patch(`${API_ORIGIN}/api/hospitality/${createdBooking.id}`, {
      headers: { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('teamToken') || '')}` },
      data: { specialRequests: 'E2E Amended Heated Blanket Requested' },
    });
    expect(editRes.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText('Tariq Lone').first()).toBeVisible({ timeout: 15_000 });

    // 3. Reception Confirm Booking with CRS # on pending Meera Deshmukh
    await page.goto(`${PORTAL_URL}?tab=reception`);
    await expect(page.getByText('Meera Deshmukh').first()).toBeVisible({ timeout: 15_000 });

    const opsToken = await page.evaluate(() => localStorage.getItem('teamToken') || '');
    const confirmRes = await page.request.post(`${API_ORIGIN}/api/hospitality/res-hosp-pending/confirm`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: {
        hotelConfirmationNumber: 'CRS-E2E-9001',
        confirmedRoomType: 'Royal Cedar Suite',
        confirmedTariff: 10000,
        receptionNotes: 'Verified for E2E reception flow',
      },
    });
    expect(confirmRes.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText('CRS-E2E-9001').first()).toBeVisible({ timeout: 15_000 });

    // Clarification reply via public token
    const clarifyRes = await page.request.post(`${API_ORIGIN}/api/hospitality/public/e2e-hosp-token-pending/clarification`, {
      data: { question: 'Shikara dock gate 2 confirmed for 11:00 AM' },
    });
    expect(clarifyRes.ok()).toBe(true);

    // 4. Assign clean room 101 & Check-In Vikramaditya Singh -> Check-Out Ananya Chatterjee (room 102 -> DIRTY)
    const assignRes = await page.request.post(`${API_ORIGIN}/api/hospitality/res-hosp-confirmed/assign-room`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: { roomId: 'rm-hb-101', roomNumber: '101' },
    });
    expect(assignRes.ok()).toBe(true);

    const checkInRes = await page.request.post(`${API_ORIGIN}/api/hospitality/res-hosp-confirmed/check-in`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: { assignedRoomNumber: '101', guestIdType: 'Passport', guestIdNumber: 'Z9988771' },
    });
    expect(checkInRes.ok()).toBe(true);

    const checkOutRes = await page.request.post(`${API_ORIGIN}/api/hospitality/res-hosp-checkedin/check-out`, {
      headers: { Authorization: `Bearer ${opsToken}` },
    });
    expect(checkOutRes.ok()).toBe(true);

    // Verify room 102 transitioned to DIRTY and turnover housekeeping task exists
    const roomsAfterRes = await page.request.get(`${API_ORIGIN}/api/hotels/operations/rooms?hotelId=h-houseboat-1`, {
      headers: { Authorization: `Bearer ${opsToken}` },
    });
    expect(roomsAfterRes.ok()).toBe(true);
    const roomsAfter = (await roomsAfterRes.json()) as Array<{ id: string; roomNumber: string; housekeeping: string; status: string }>;
    const room102 = roomsAfter.find((r) => r.roomNumber === '102');
    expect(room102?.housekeeping).toBe('DIRTY');
    expect(room102?.status).toBe('AVAILABLE');

    const hkAfterRes = await page.request.get(`${API_ORIGIN}/api/hotels/operations/housekeeping?hotelId=h-houseboat-1`, {
      headers: { Authorization: `Bearer ${opsToken}` },
    });
    expect(hkAfterRes.ok()).toBe(true);
    const hkAfter = (await hkAfterRes.json()) as Array<{ roomNumber: string; taskType: string; status: string }>;
    expect(hkAfter.some((t) => t.roomNumber === '102' && t.status === 'DIRTY')).toBe(true);

    // 5. Delete Tariq Lone and verify removal persists across reload
    const delRes = await page.request.delete(`${API_ORIGIN}/api/hospitality/${createdBooking.id}`, {
      headers: { Authorization: `Bearer ${opsToken}` },
    });
    expect([200, 204]).toContain(delRes.status());

    await page.goto(`${PORTAL_URL}?tab=overview`);
    await expect(page.getByText('Meera Deshmukh').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Tariq Lone')).toHaveCount(0);

    errors.assertZeroErrors();
    await ctx.close();
  });

  test('checks in a two-room party together and sends both rooms to housekeeping', async ({ page, request }) => {
    const { token } = await seedTeamHospitalitySession(page.context(), request, 'OPS001');
    const headers = { Authorization: `Bearer ${token}` };
    const hotelId = 'h-hotel-gulmarg-1';
    const created = await request.post(`${API_ORIGIN}/api/hospitality/reservations`, {
      headers, data: {
        hotelId, guestName: 'Two Room Party', roomType: 'Alpine Luxury Room', roomsCount: 2,
        checkIn: futureDateStr(10), checkOut: futureDateStr(12), dispatchEmailImmediately: false,
      },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const confirmed = await request.post(`${API_ORIGIN}/api/hospitality/reservations/${id}/confirm`, {
      headers, data: { hotelConfirmationNumber: 'CRS-TWO', confirmedRoomsCount: 2 },
    });
    expect(confirmed.status()).toBe(200);
    await page.goto(`${PORTAL_URL}?tab=overview`);
    const row = page.getByRole('row').filter({ hasText: 'Two Room Party' });
    await row.getByRole('button', { name: 'Check-In', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Room 1 of 2').selectOption('201');
    await expect(dialog.getByLabel('Room 2 of 2').locator('option[value="201"]')).toBeDisabled();
    await dialog.getByLabel('Room 2 of 2').selectOption('203');
    await dialog.getByRole('button', { name: 'Complete Check-In' }).click();
    await expect(row).toContainText('Rooms 201, 203');
    await page.reload();
    await expect(row).toContainText('Rooms 201, 203');
    await row.getByRole('button', { name: 'Check-Out', exact: true }).click();
    await expect(row).toContainText('Checked-Out');
    const tasks = await request.get(`${API_ORIGIN}/api/hotels/operations/housekeeping?hotelId=${hotelId}`, { headers });
    expect(tasks.ok()).toBe(true);
    const turnovers = (await tasks.json()).filter((task: { taskType: string; notes: string }) =>
      task.taskType === 'TURNOVER' && task.notes?.includes('Two Room Party'));
    expect(turnovers.map((task: { roomNumber: string }) => task.roomNumber).sort()).toEqual(['201', '203']);
  });

  test('T2.2: completes Employee Attendance cycle (Clock In -> Take Break -> Resume Work -> Clock Out) with reload persistence', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedPortalKeySession(ctx, request, 'KC-HOSP-E2E001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    await page.goto(`${PORTAL_URL}?tab=attendance`);
    await expect(page.getByRole('heading', { name: /Employee Operations, Working Hours & Live Presence/i })).toBeVisible({ timeout: 15_000 });

    // Clock In Shift
    const clockInBtn = page.getByRole('button', { name: /Clock In Shift/i });
    await expect(clockInBtn).toBeVisible({ timeout: 10_000 });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/attendance/clock-in') && res.ok()),
      clockInBtn.click(),
    ]);

    await expect(page.getByRole('button', { name: /Take Break/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Amina Hospitality Desk/i).first()).toBeVisible();

    // Reload preserves active clocked-in session
    await page.reload();
    await expect(page.getByRole('button', { name: /Take Break/i })).toBeVisible({ timeout: 15_000 });

    // Take Break -> Resume Work
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/attendance/break') && res.ok()),
      page.getByRole('button', { name: /Take Break/i }).click(),
    ]);
    await expect(page.getByRole('button', { name: /Resume Work/i })).toBeVisible({ timeout: 10_000 });

    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/attendance/break') && res.ok()),
      page.getByRole('button', { name: /Resume Work/i }).click(),
    ]);
    await expect(page.getByRole('button', { name: /Take Break/i })).toBeVisible({ timeout: 10_000 });

    // Clock Out -> Confirm dialog
    await page.getByRole('button', { name: /Clock Out/i }).click();
    const confirmDialog = page.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/attendance/clock-out') && res.ok()),
      confirmDialog.getByRole('button', { name: /Confirm|Clock Out|End Shift/i }).last().click(),
    ]);

    await expect(page.getByRole('button', { name: /Clock In Shift/i })).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole('button', { name: /Clock In Shift/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/CLOCKED_OUT/i).first()).toBeVisible();

    errors.assertZeroErrors();
    await ctx.close();
  });

  test('T2.3: verifies Hotel Directory & Accommodations (ALL property safety, Categories, Physical Rooms, Housekeeping, Maintenance, Winter Ops) CRUD + reload persistence', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(ctx, request, 'ADMIN001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    // 1. Hotel Directory CRUD
    await page.goto(`${PORTAL_URL}?tab=hotels`);
    await expect(page.getByRole('heading', { name: /Partner Hotels & Houseboats/i })).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Add Hotel|Register.*Hotel|New Property/i }).first().click();
    const hotelDialog = page.getByRole('dialog');
    await expect(hotelDialog).toBeVisible();
    await hotelDialog.getByPlaceholder(/Pine Palace|Property Name/i).fill('Shalimar Heritage Villa');
    await hotelDialog.getByPlaceholder(/Gulmarg Alpine|Location/i).fill('Srinagar, Kashmir');
    await hotelDialog.getByPlaceholder('14500').fill('16500');

    const [createHotelRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/hotels') && res.request().method() === 'POST'),
      hotelDialog.getByRole('button', { name: /Register Property|Save/i }).click(),
    ]);
    expect(createHotelRes.status()).toBe(201);
    const createdHotel = await createHotelRes.json();

    await page.reload();
    await expect(page.getByText('Shalimar Heritage Villa').first()).toBeVisible({ timeout: 15_000 });

    const adminToken = await page.evaluate(() => localStorage.getItem('teamToken') || '');
    const patchHotelRes = await page.request.patch(`${API_ORIGIN}/api/hotels/${createdHotel.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { pricePerNight: 17500, managerName: 'Farooq Dar' },
    });
    expect(patchHotelRes.ok()).toBe(true);

    await page.reload();
    await expect(page.getByText('17,500').first()).toBeVisible({ timeout: 15_000 });

    const delHotelRes = await page.request.delete(`${API_ORIGIN}/api/hotels/${createdHotel.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delHotelRes.status()).toBe(204);
    await page.reload();
    await expect(page.getByText('Shalimar Heritage Villa')).toHaveCount(0);

    // 2. Accommodations with selectedHotelId='ALL' safety + Category/Room/Housekeeping/Maintenance/WinterOps CRUD
    await page.goto(`${PORTAL_URL}?tab=accommodations`);
    await expect(page.getByRole('heading', { name: /Accommodations & Live Inventory Matrix/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Royal Cedar Suite/i).first()).toBeVisible({ timeout: 15_000 });

    // Category Create -> Update -> Delete
    const catCreateRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/categories`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        name: 'Chinar Imperial Suite',
        basePrice: 19500,
        capacity: 2,
        maxOccupancy: 4,
        amenities: JSON.stringify(['Bukhari Wood Heating', 'Shikara Deck']),
      },
    });
    expect(catCreateRes.status()).toBe(201);
    const createdCat = await catCreateRes.json();

    await page.reload();
    await expect(page.getByText('Chinar Imperial Suite').first()).toBeVisible({ timeout: 15_000 });

    const catUpdateRes = await page.request.patch(`${API_ORIGIN}/api/hotels/operations/categories/${createdCat.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { basePrice: 21000 },
    });
    expect(catUpdateRes.ok()).toBe(true);

    // Physical Room Create -> Update (Bukhari/Status) -> Delete
    const roomCreateRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/rooms`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        categoryId: createdCat.id,
        roomNumber: '105',
        floor: 'Upper Deck',
        bukhariActive: true,
      },
    });
    expect(roomCreateRes.status()).toBe(201);
    const createdRoom = await roomCreateRes.json();

    await page.reload();
    await expect(page.getByText('105').first()).toBeVisible({ timeout: 15_000 });

    const roomPatchRes = await page.request.patch(`${API_ORIGIN}/api/hotels/operations/rooms/${createdRoom.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { bukhariActive: false, status: 'MAINTENANCE' },
    });
    expect(roomPatchRes.ok()).toBe(true);

    // Housekeeping + Maintenance + Winter Ops CRUD
    const hkRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/housekeeping`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { hotelId: 'h-houseboat-1', roomNumber: '105', taskType: 'DEEP_CLEAN', priority: 'HIGH', assignedTo: 'Bilal Ahmad' },
    });
    expect(hkRes.status()).toBe(201);
    const hkTask = await hkRes.json();
    expect((await page.request.patch(`${API_ORIGIN}/api/hotels/operations/housekeeping/${hkTask.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: 'CLEAN' },
    })).ok()).toBe(true);
    expect((await page.request.delete(`${API_ORIGIN}/api/hotels/operations/housekeeping/${hkTask.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })).status()).toBe(204);

    const maintRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/maintenance`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { hotelId: 'h-houseboat-1', roomNumber: '105', task: 'Chimney damper check', priority: 'MEDIUM', status: 'IN_PROGRESS', cost: 1200 },
    });
    expect(maintRes.status()).toBe(201);
    const maintItem = await maintRes.json();
    expect((await page.request.patch(`${API_ORIGIN}/api/hotels/operations/maintenance/${maintItem.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: 'RESOLVED' },
    })).ok()).toBe(true);

    const winterRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/winter-ops`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        bukhariStatus: 'OPERATIONAL',
        firewoodStockDays: 12,
        generatorStatus: 'STANDBY',
        generatorFuelPct: 95,
        snowRoadClearance: 'CLEAR',
      },
    });
    expect(winterRes.status()).toBe(201);

    // Clean up test room & category and verify persisted deletion on reload
    expect((await page.request.delete(`${API_ORIGIN}/api/hotels/operations/rooms/${createdRoom.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })).status()).toBe(204);
    expect((await page.request.delete(`${API_ORIGIN}/api/hotels/operations/categories/${createdCat.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })).status()).toBe(204);

    await page.reload();
    await expect(page.getByText('Chinar Imperial Suite')).toHaveCount(0);

    errors.assertZeroErrors();
    await ctx.close();
  });

  test('T2.4: executes Seasonal Tariffs & Settlements + Bank Details full CRUD (FIN001) with reload persistence', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(ctx, request, 'FIN001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    await page.goto(`${PORTAL_URL}?tab=tariffs`);
    await expect(page.getByRole('heading', { name: /Seasonal Tariffs & Contract Multipliers/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Winter Ski Peak/i).first()).toBeVisible({ timeout: 15_000 });
    const finToken = await page.evaluate(() => localStorage.getItem('teamToken') || '');

    // 1. Seasonal Tariff Create -> Update -> Delete + reload persistence
    const createTariffRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/tariffs`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: {
        categoryId: 'rc-nigeen-suite',
        name: 'Autumn Chinar Peak',
        seasonName: 'Autumn Chinar Peak',
        startDate: futureDateStr(20),
        endDate: futureDateStr(50),
        multiplier: 1.45,
        flatRate: 17400,
      },
    });
    expect(createTariffRes.status()).toBe(201);
    const createdTariff = await createTariffRes.json();

    await page.reload();
    await expect(page.getByText('Autumn Chinar Peak').first()).toBeVisible({ timeout: 15_000 });

    const patchTariffRes = await page.request.patch(`${API_ORIGIN}/api/hotels/operations/tariffs/${createdTariff.id}`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: { multiplier: 1.6, flatRate: 19200 },
    });
    expect(patchTariffRes.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText(/1\.6/).first()).toBeVisible({ timeout: 15_000 });

    const delTariffRes = await page.request.delete(`${API_ORIGIN}/api/hotels/operations/tariffs/${createdTariff.id}`, {
      headers: { Authorization: `Bearer ${finToken}` },
    });
    expect([200, 204]).toContain(delTariffRes.status());
    await page.reload();
    await expect(page.getByText('Autumn Chinar Peak')).toHaveCount(0);

    // 2. Settlement & Bank Details CRUD + reload persistence
    await page.goto(`${PORTAL_URL}?tab=settlement`);
    await expect(page.getByRole('heading', { name: /Settlement Ledger & Supplier Bank Dues/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('NEFT-E2E-774101').first()).toBeVisible({ timeout: 15_000 });
    await assertZeroMockFallbackStrings(page);

    const bankPatchRes = await page.request.patch(`${API_ORIGIN}/api/hotels/h-houseboat-1/bank-details`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: {
        bankName: 'HDFC Bank Residency Srinagar',
        bankAccountName: 'Nigeen Royal Cedar Houseboat Pvt Ltd',
        bankAccountNumber: '50200044112233',
        bankIfsc: 'HDFC0002468',
      },
    });
    expect(bankPatchRes.ok()).toBe(true);

    const createSettleRes = await page.request.post(`${API_ORIGIN}/api/hotels/operations/settlements`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        amount: 12000,
        commissionDues: 1800,
        netPaid: 10200,
        status: 'PENDING',
        transactionRef: 'NEFT-E2E-FIN901',
        bankAccountName: 'Nigeen Royal Cedar Houseboat Pvt Ltd',
        bankAccountNumber: '50200044112233',
        ifscCode: 'HDFC0002468',
      },
    });
    expect(createSettleRes.status()).toBe(201);
    const createdSettle = await createSettleRes.json();

    await page.reload();
    await expect(page.getByText('NEFT-E2E-FIN901').first()).toBeVisible({ timeout: 15_000 });

    const patchSettleRes = await page.request.patch(`${API_ORIGIN}/api/hotels/operations/settlements/${createdSettle.id}`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: { status: 'COMPLETED' },
    });
    expect(patchSettleRes.ok()).toBe(true);

    const delSettleRes = await page.request.delete(`${API_ORIGIN}/api/hotels/operations/settlements/${createdSettle.id}`, {
      headers: { Authorization: `Bearer ${finToken}` },
    });
    expect([200, 204]).toContain(delSettleRes.status());
    await page.reload();
    await expect(page.getByText('NEFT-E2E-FIN901')).toHaveCount(0);

    errors.assertZeroErrors();
    await ctx.close();
  });

  test('T2.5: enforces BVA & negative input guards (invalid/revoked/expired portal keys, bad phone/dates, empty CRS #, dirty/maintenance check-in 400, invalid tariff multiplier)', async ({
    browser,
    request,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalAssets(ctx);
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    // 1. Auth Gate BVA: empty, whitespace, unknown, revoked, expired keys
    await page.goto(PORTAL_URL);
    await expect(page.getByRole('heading', { name: /Hospitality Portal Access/i })).toBeVisible({ timeout: 15_000 });

    for (const badKey of ['   ', 'KC-HOSP-UNKNOWN', 'KC-HOSP-REVOKED', 'KC-HOSP-EXPIRED']) {
      await page.getByPlaceholder(/KC-HOSP/i).fill(badKey);
      await page.getByRole('button', { name: /Unlock Hospitality Desk/i }).click();
      await expect(page.getByRole('heading', { name: /Hospitality Portal Access/i })).toBeVisible();
    }

    expect((await request.post(`${API_ORIGIN}/api/hospitality/verify-access`, { data: { accessKey: 'KC-HOSP-REVOKED', portalType: 'HOSPITALITY' } })).status()).toBe(403);
    expect((await request.post(`${API_ORIGIN}/api/hospitality/verify-access`, { data: { accessKey: 'KC-HOSP-EXPIRED', portalType: 'HOSPITALITY' } })).status()).toBe(403);
    expect((await request.post(`${API_ORIGIN}/api/hospitality/verify-access`, { data: { accessKey: 'KC-HOSP-NOPE99', portalType: 'HOSPITALITY' } })).status()).toBe(404);
    await ctx.close();

    // 2. Dispatch invalid phone/date, Empty CRS #, Dirty/Maintenance Room Check-In 400, Invalid Tariff Multiplier
    const { token: opsToken } = await loginTeamApi(request, 'OPS001');
    const { token: finToken } = await loginTeamApi(request, 'FIN001');

    // Invalid phone & checkOut <= checkIn
    const badPhoneRes = await request.post(`${API_ORIGIN}/api/hospitality`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        guestName: 'Invalid Phone Guest',
        guestPhone: '12345',
        checkIn: futureDateStr(2),
        checkOut: futureDateStr(4),
        roomType: 'Royal Cedar Suite',
        mealPlan: 'CP',
      },
    });
    expect(badPhoneRes.status()).toBe(400);

    const badDatesRes = await request.post(`${API_ORIGIN}/api/hospitality`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        guestName: 'Invalid Dates Guest',
        guestPhone: '+919876543210',
        checkIn: futureDateStr(5),
        checkOut: futureDateStr(3),
        roomType: 'Royal Cedar Suite',
        mealPlan: 'CP',
      },
    });
    expect(badDatesRes.status()).toBe(400);

    // Empty CRS confirmation number on public confirm-booking
    const emptyCrsRes = await request.post(`${API_ORIGIN}/api/hospitality/public/e2e-hosp-token-pending/confirm-booking`, {
      data: { hotelConfirmationNumber: '' },
    });
    expect(emptyCrsRes.status()).toBe(400);

    // Dirty room (103) and Maintenance room (202) check-in guard -> 400
    const dirtyCheckInRes = await request.post(`${API_ORIGIN}/api/hospitality/res-hosp-confirmed/check-in`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: { assignedRoomNumber: '103' },
    });
    expect(dirtyCheckInRes.status()).toBe(400);

    const maintCheckInRes = await request.post(`${API_ORIGIN}/api/hospitality/res-hosp-confirmed/check-in`, {
      headers: { Authorization: `Bearer ${opsToken}` },
      data: { assignedRoomNumber: '202' },
    });
    expect(maintCheckInRes.status()).toBe(400);

    // Invalid tariff multiplier <= 0
    const badTariffRes = await request.post(`${API_ORIGIN}/api/hotels/operations/tariffs`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: {
        categoryId: 'rc-nigeen-suite',
        name: 'Zero Multiplier',
        startDate: futureDateStr(1),
        endDate: futureDateStr(5),
        multiplier: 0,
      },
    });
    expect(badTariffRes.status()).toBe(400);

    expect(errors.pageErrors, `Unexpected page errors: ${errors.pageErrors.join(' | ')}`).toEqual([]);
    const unexpectedConsoleErrors = errors.consoleErrors.filter(
      (msg) => !msg.includes('status of 403') && !msg.includes('status of 404')
    );
    expect(unexpectedConsoleErrors, `Unexpected console errors: ${unexpectedConsoleErrors.join(' | ')}`).toEqual([]);
  });

  // =========================================================================
  // TIER 3: Cross-Feature & RBAC Pairwise Matrix (UI + Backend HTTP Status)
  // =========================================================================

  test('T3.1: enforces role-segmented RBAC matrix across ADMIN001, FIN001, OPS001, KC-HOSP-E2E001, SALES001, driver, tourist, agent, and unauthenticated (API + UI)', async ({
    browser,
    request,
  }) => {
    const { token: adminToken } = await loginTeamApi(request, 'ADMIN001');
    const { token: finToken } = await loginTeamApi(request, 'FIN001');
    const { token: opsToken } = await loginTeamApi(request, 'OPS001');
    const { token: salesToken } = await loginTeamApi(request, 'SALES001');
    const { token: hospToken } = await loginPortalKeyApi(request, 'KC-HOSP-E2E001');
    const { token: drvToken } = await loginPortalKeyApi(request, 'KC-DRV-E2E001').catch(async () => {
      const res = await request.post(`${API_ORIGIN}/api/portal-keys/verify`, {
        data: { accessKey: 'KC-DRV-E2E001', portalType: 'DRIVER' },
      });
      return res.json();
    });
    const touristRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'tourist001@kashmircabs.test', password: 'TouristPass123!' },
    });
    const { token: touristToken } = await touristRes.json();
    const agentRes = await request.post(`${API_ORIGIN}/api/auth/login`, {
      data: { email: 'agent001@zahidtravels.test', password: 'AgentPass123!' },
    });
    const { token: agentToken } = await agentRes.json();

    // 1. Unauthenticated -> 401
    expect((await request.get(`${API_ORIGIN}/api/hospitality`)).status()).toBe(401);
    expect((await request.get(`${API_ORIGIN}/api/hospitality/operations/kpi-summary`)).status()).toBe(401);
    expect((await request.get(`${API_ORIGIN}/api/hotels/operations/dashboard`)).status()).toBe(401);
    expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`)).status()).toBe(401);
    expect((await request.post(`${API_ORIGIN}/api/hotels/operations/tariffs`, { data: {} })).status()).toBe(401);
    expect((await request.patch(`${API_ORIGIN}/api/hotels/h-houseboat-1/bank-details`, { data: {} })).status()).toBe(401);

    // 2. Non-hospitality roles (driver, tourist, agent) -> 403
    for (const badToken of [drvToken, touristToken, agentToken]) {
      expect((await request.get(`${API_ORIGIN}/api/hospitality`, { headers: { Authorization: `Bearer ${badToken}` } })).status()).toBe(403);
      expect((await request.get(`${API_ORIGIN}/api/hotels/operations/dashboard`, { headers: { Authorization: `Bearer ${badToken}` } })).status()).toBe(403);
      expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`, { headers: { Authorization: `Bearer ${badToken}` } })).status()).toBe(403);
    }

    // 3. OPS001 & KC-HOSP-E2E001: Ops allowed, Finance/Admin-only endpoints -> 403
    for (const [label, tok] of [['OPS001', opsToken], ['KC-HOSP-E2E001', hospToken]] as const) {
      const headers = label === 'KC-HOSP-E2E001'
        ? { Authorization: `Bearer ${tok}`, 'x-portal-key': 'KC-HOSP-E2E001' }
        : { Authorization: `Bearer ${tok}` };

      expect((await request.get(`${API_ORIGIN}/api/hospitality/operations/kpi-summary`, { headers })).status()).toBe(200);
      expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`, { headers })).status()).toBe(403);
      expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements`, { headers })).status()).toBe(403);
      expect((await request.post(`${API_ORIGIN}/api/hotels/operations/settlements`, { headers, data: { hotelId: 'h-houseboat-1', amount: 1000 } })).status()).toBe(403);
      expect((await request.patch(`${API_ORIGIN}/api/hotels/h-houseboat-1/bank-details`, { headers, data: { bankName: 'Blocked' } })).status()).toBe(403);
      expect((await request.post(`${API_ORIGIN}/api/hotels/operations/tariffs`, { headers, data: { categoryId: 'rc-nigeen-suite', name: 'Blocked', multiplier: 1.2 } })).status()).toBe(403);
      expect((await request.patch(`${API_ORIGIN}/api/hotels/operations/tariffs/sr-winter-peak`, { headers, data: { multiplier: 1.5 } })).status()).toBe(403);
      expect((await request.delete(`${API_ORIGIN}/api/hotels/operations/tariffs/sr-winter-peak`, { headers })).status()).toBe(403);
    }

    // 4. FIN001: Finance endpoints allowed (200), Ops-only mutations -> 403
    expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`, { headers: { Authorization: `Bearer ${finToken}` } })).status()).toBe(200);
    expect((await request.post(`${API_ORIGIN}/api/hospitality`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: { hotelId: 'h-houseboat-1', guestName: 'Fin Blocked', guestPhone: '+919876543210', checkIn: futureDateStr(2), checkOut: futureDateStr(4), roomType: 'Royal Cedar Suite', mealPlan: 'CP' },
    })).status()).toBe(403);
    expect((await request.post(`${API_ORIGIN}/api/hotels/operations/rooms`, {
      headers: { Authorization: `Bearer ${finToken}` },
      data: { hotelId: 'h-houseboat-1', categoryId: 'rc-nigeen-suite', roomNumber: '999' },
    })).status()).toBe(403);

    // 5. SALES001: Read-only (GET 200, ALL mutations -> 403)
    expect((await request.get(`${API_ORIGIN}/api/hospitality`, { headers: { Authorization: `Bearer ${salesToken}` } })).status()).toBe(200);
    expect((await request.post(`${API_ORIGIN}/api/hospitality`, {
      headers: { Authorization: `Bearer ${salesToken}` },
      data: { hotelId: 'h-houseboat-1', guestName: 'Sales Blocked', guestPhone: '+919876543210', checkIn: futureDateStr(2), checkOut: futureDateStr(4), roomType: 'Royal Cedar Suite', mealPlan: 'CP' },
    })).status()).toBe(403);
    expect((await request.post(`${API_ORIGIN}/api/hotels`, {
      headers: { Authorization: `Bearer ${salesToken}` },
      data: { name: 'Sales Blocked Hotel', location: 'Srinagar', starRating: 5, pricePerNight: 10000 },
    })).status()).toBe(403);
    expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`, { headers: { Authorization: `Bearer ${salesToken}` } })).status()).toBe(403);

    // 6. ADMIN001: Full access
    expect((await request.get(`${API_ORIGIN}/api/hotels/operations/settlements/ledger`, { headers: { Authorization: `Bearer ${adminToken}` } })).status()).toBe(200);
    expect((await request.get(`${API_ORIGIN}/api/hospitality/operations/kpi-summary`, { headers: { Authorization: `Bearer ${adminToken}` } })).status()).toBe(200);

    // 7. UI RBAC check: OPS001 & SALES001 hide/restrict Finance controls (Settlement / Bank Payout / Tariff mutations)
    const opsCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(opsCtx, request, 'OPS001');
    const opsPage = await opsCtx.newPage();
    await opsPage.goto(`${PORTAL_URL}?tab=tariffs`);
    await expect(opsPage.getByRole('heading', { name: /Seasonal Tariffs/i })).toBeVisible({ timeout: 15_000 });
    await expect(opsPage.getByRole('button', { name: /Save Tariff|Add.*Tariff|Delete/i })).toHaveCount(0);
    await expect(opsPage.getByRole('button', { name: /Settlement & Bank Dues/i })).toHaveCount(0);
    await opsCtx.close();

    const salesCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(salesCtx, request, 'SALES001');
    const salesPage = await salesCtx.newPage();
    await salesPage.goto(`${PORTAL_URL}?tab=hotels`);
    await expect(salesPage.getByRole('heading', { name: /Partner Hotels & Houseboats/i })).toBeVisible({ timeout: 15_000 });
    await expect(salesPage.getByRole('button', { name: /Add Hotel|Register.*Hotel|New Property/i })).toHaveCount(0);
    await salesCtx.close();
  });

  // =========================================================================
  // TIER 4: Real-World End-to-End, 2-Context Socket.IO Live Sync & Mobile
  // =========================================================================

  test('T4.1: synchronizes reservation creation, reception confirmation, attendance punch, and tariff update live across 2 BrowserContexts via Socket.IO without reload', async ({
    browser,
    request,
  }) => {
    const opsCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedTeamHospitalitySession(opsCtx, request, 'ADMIN001');
    const opsPage = await opsCtx.newPage();
    const opsErrors = attachErrorListeners(opsPage);

    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await seedPortalKeySession(deskCtx, request, 'KC-HOSP-E2E001');
    const deskPage = await deskCtx.newPage();
    const deskErrors = attachErrorListeners(deskPage);

    await opsPage.goto(`${PORTAL_URL}?tab=overview`);
    await deskPage.goto(`${PORTAL_URL}?tab=reception`);

    // Verify live WebSocket HUD connected on both contexts
    await expect(opsPage.getByText(/Live (WS|Real-Time CRS)/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(deskPage.getByText(/Live (WS|Real-Time CRS)/i).first()).toBeVisible({ timeout: 15_000 });

    // Flow 1: Context A creates a reservation -> Context B receives live push without reload
    const adminToken = await opsPage.evaluate(() => localStorage.getItem('teamToken') || '');
    const liveCreateRes = await opsPage.request.post(`${API_ORIGIN}/api/hospitality`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        hotelId: 'h-houseboat-1',
        guestName: 'Bilal LiveSync',
        guestPhone: '+919811998877',
        checkIn: futureDateStr(15),
        checkOut: futureDateStr(18),
        roomType: 'Royal Cedar Suite',
        roomsCount: 1,
        mealPlan: 'MAP',
        contractRate: 10000,
        totalAmount: 36000,
      },
    });
    expect(liveCreateRes.status()).toBe(201);
    const liveBooking = await liveCreateRes.json();

    await expect(deskPage.getByText('Bilal LiveSync').first()).toBeVisible({ timeout: 10_000 });

    // Flow 2: Context B confirms Bilal LiveSync with CRS # -> Context A updates live without reload
    const deskToken = await deskPage.evaluate(() => localStorage.getItem('hospitality_token') || '');
    const liveConfirmRes = await deskPage.request.post(`${API_ORIGIN}/api/hospitality/${liveBooking.id}/confirm`, {
      headers: { Authorization: `Bearer ${deskToken}`, 'x-portal-key': 'KC-HOSP-E2E001' },
      data: { hotelConfirmationNumber: 'CRS-LIVE-888', confirmedRoomType: 'Royal Cedar Suite' },
    });
    expect(liveConfirmRes.ok()).toBe(true);

    await expect(opsPage.getByText('CRS-LIVE-888').first()).toBeVisible({ timeout: 10_000 });

    // Flow 3: Context B clocks in on attendance -> Context A live presence radar updates without reload
    await opsPage.goto(`${PORTAL_URL}?tab=attendance`);
    await deskPage.goto(`${PORTAL_URL}?tab=attendance`);
    await expect(opsPage.getByRole('heading', { name: /Employee Operations/i })).toBeVisible({ timeout: 15_000 });
    await expect(opsPage.getByText(/Live (WS|Real-Time CRS)/i).first()).toBeVisible({ timeout: 15_000 });
    await deskPage.getByRole('button', { name: /Clock In Shift/i }).click();

    await expect(opsPage.getByText(/Amina Hospitality Desk/i).first()).toBeVisible({ timeout: 10_000 });

    // Flow 4: Context A creates a seasonal tariff -> Context B sees live tariff update without reload
    await deskPage.goto(`${PORTAL_URL}?tab=tariffs`);
    await expect(deskPage.getByRole('heading', { name: /Seasonal Tariffs/i })).toBeVisible({ timeout: 15_000 });
    await expect(deskPage.getByText(/Live (WS|Real-Time CRS)/i).first()).toBeVisible({ timeout: 15_000 });

    const liveTariffRes = await opsPage.request.post(`${API_ORIGIN}/api/hotels/operations/tariffs`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        categoryId: 'rc-nigeen-suite',
        name: 'Saffron Harvest Live Peak',
        seasonName: 'Saffron Harvest Live Peak',
        startDate: futureDateStr(30),
        endDate: futureDateStr(45),
        multiplier: 1.3,
        flatRate: 15600,
      },
    });
    expect(liveTariffRes.status()).toBe(201);
    await expect(deskPage.getByText('Saffron Harvest Live Peak').first()).toBeVisible({ timeout: 10_000 });

    opsErrors.assertZeroErrors();
    deskErrors.assertZeroErrors();
    await opsCtx.close();
    await deskCtx.close();
  });

  test('T4.2: renders responsive 375x812 mobile viewport with bottom quick-nav, More drawer navigation, and zero horizontal overflow', async ({
    browser,
    request,
  }) => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    await seedTeamHospitalitySession(mobileCtx, request, 'ADMIN001');
    const page = await mobileCtx.newPage();
    const errors = attachErrorListeners(page);

    await page.goto(`${PORTAL_URL}?tab=overview`);
    await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });

    // Verify bottom mobile quick-nav buttons exist and layout has zero horizontal overflow
    for (const label of ['Overview', 'Reception', 'Dispatch', 'Presence', 'More']) {
      await expect(page.getByRole('button', { name: new RegExp(label, 'i') }).last()).toBeVisible();
    }

    const checkNoHorizontalOverflow = async () => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    };

    await checkNoHorizontalOverflow();

    // Open More drawer and navigate to Hotels & Houseboats + Accommodations
    await page.getByRole('button', { name: /More/i }).last().click();
    await page.getByRole('button', { name: /Hotels & Houseboats/i }).last().click();
    await expect(page).toHaveURL(/tab=hotels/);
    await expect(page.getByRole('heading', { name: /Partner Hotels & Houseboats/i })).toBeVisible({ timeout: 15_000 });
    await checkNoHorizontalOverflow();

    await page.getByRole('button', { name: /More/i }).last().click();
    await page.getByRole('button', { name: /Accommodations & Rooms/i }).last().click();
    await expect(page).toHaveURL(/tab=accommodations/);
    await expect(page.getByRole('heading', { name: /Accommodations & Live Inventory Matrix/i })).toBeVisible({ timeout: 15_000 });
    await checkNoHorizontalOverflow();

    errors.assertZeroErrors();
    await mobileCtx.close();
  });

  test('T4.3: renders all grouped hospitality workspaces across 375px, 390px, 768px, 1366px, 1440px, and 1920px without horizontal overflow', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const viewports = [
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ];
    const newTabs = ['reservations', 'housekeeping', 'maintenance', 'winter-ops', 'revenue'];

    const ctx = await browser.newContext({ viewport: viewports[4] });
    await seedTeamHospitalitySession(ctx, request, 'ADMIN001');
    const page = await ctx.newPage();
    const errors = attachErrorListeners(page);

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      const tabsToCheck = vp.width === 1440 ? ['overview', ...newTabs, 'inventory', 'settlement'] : ['overview', 'reservations'];
      for (const tab of tabsToCheck) {
        await page.goto(`${PORTAL_URL}?tab=${tab}`);
        await expect(page.getByRole('heading', { name: /Unified Hotel Operations/i })).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(120);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(overflow.scrollWidth, `Horizontal overflow on ${tab} @ ${vp.width}px`).toBeLessThanOrEqual(overflow.clientWidth);
      }
    }

    errors.assertZeroErrors();
    await ctx.close();
  });
});
