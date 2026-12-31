import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import {
  computeGstBreakdown,
  formatInvoiceNumber,
  getIndianFinancialYear,
  isValidGstin,
  renderInvoiceHtml,
  resolveSacCode,
} from '../src/services/commerce/gstInvoiceService';
import { computeCancellationQuote } from '../src/services/commerce/cancellationPolicyService';
import { evaluateCouponOffer } from '../src/services/commerce/couponService';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const commerceRoutes = require('../src/routes/commerceRoutes').default;

function makeToken(role: string, id: string, email = `${id}@kc.test`) {
  return jwt.sign({ id, email, role, name: id }, process.env.JWT_SECRET!, { algorithm: 'HS256' });
}

async function reqJson(baseUrl: string, method: string, urlPath: string, body?: any, token?: string) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain text / HTML
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

describe('Phase 2 eCommerce Core: Cart, Coupons, GST Invoices & Cancellation Slabs', () => {
  describe('Pure GST, Cancellation & Coupon engines', () => {
    it('computes CGST/SGST intra-state (J&K), IGST inter-state (Delhi), FY rollover, SAC codes & GSTIN validation', () => {
      const intra = computeGstBreakdown({
        subtotalInr: 20000,
        discountInr: 2000,
        taxRatePct: 5,
        customerState: 'Jammu & Kashmir',
        supplierState: 'Jammu and Kashmir',
      });
      assert.equal(intra.isIntraState, true);
      assert.equal(intra.taxableInr, 18000);
      assert.equal(intra.cgstInr, 450);
      assert.equal(intra.sgstInr, 450);
      assert.equal(intra.igstInr, 0);
      assert.equal(intra.grandTotalInr, 18900);

      const inter = computeGstBreakdown({
        subtotalInr: 10000,
        taxRatePct: 12,
        customerState: 'Delhi',
        supplierState: 'Jammu and Kashmir',
      });
      assert.equal(inter.isIntraState, false);
      assert.equal(inter.cgstInr, 0);
      assert.equal(inter.sgstInr, 0);
      assert.equal(inter.igstInr, 1200);
      assert.equal(inter.grandTotalInr, 11200);

      assert.equal(getIndianFinancialYear(new Date('2026-12-31T10:00:00Z')), '26-27');
      assert.equal(getIndianFinancialYear(new Date('2027-02-15T10:00:00Z')), '26-27');
      assert.equal(getIndianFinancialYear(new Date('2027-04-01T10:00:00Z')), '27-28');
      assert.equal(formatInvoiceNumber('TAX_INVOICE', '26-27', 7), 'KC/26-27/0007');
      assert.equal(formatInvoiceNumber('CREDIT_NOTE', '26-27', 12), 'KCCN/26-27/0012');
      assert.equal(resolveSacCode('HOTEL'), '996311');
      assert.equal(resolveSacCode('CAB'), '996412');
      assert.equal(resolveSacCode('PACKAGE'), '998551');
      assert.equal(isValidGstin('01ABCDE1234F1Z5'), true);
      assert.equal(isValidGstin('BADGST'), false);
    });

    it('escapes HTML cleanly in printable GST invoices', () => {
      const html = renderInvoiceHtml({
        invoiceNumber: 'KC/26-27/0001',
        kind: 'TAX_INVOICE',
        status: 'ISSUED',
        issuedAt: new Date('2026-12-31T08:00:00Z'),
        supplierName: 'Kashmir Curators',
        supplierState: 'Jammu and Kashmir',
        customerName: '<script>alert(1)</script>',
        sacCode: '998551',
        taxableInr: 10000,
        discountInr: 0,
        cgstInr: 250,
        sgstInr: 250,
        igstInr: 0,
        totalGstInr: 500,
        grandTotalInr: 10500,
        taxRatePct: 5,
        lineItemsJson: [{ description: '<b>Tour</b>', sacCode: '998551', quantity: 1, unitPriceInr: 10000, amountInr: 10000 }],
      });
      assert.equal(html.includes('<script>'), false);
      assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
      assert.ok(html.includes('&lt;b&gt;Tour&lt;/b&gt;'));
    });

    it('computes accurate tiered cancellation slabs', () => {
      const now = new Date('2026-12-01T00:00:00Z');
      const d20 = computeCancellationQuote({ totalAmountInr: 20000, serviceStartDate: '2026-12-21T00:00:00Z', now });
      assert.equal(d20.refundPct, 100);
      assert.equal(d20.refundAmountInr, 20000);

      const d10 = computeCancellationQuote({ totalAmountInr: 20000, serviceStartDate: '2026-12-11T00:00:00Z', now });
      assert.equal(d10.refundPct, 75);
      assert.equal(d10.refundAmountInr, 15000);
      assert.equal(d10.cancellationFeeInr, 5000);

      const d4 = computeCancellationQuote({ totalAmountInr: 20000, serviceStartDate: '2026-12-05T00:00:00Z', now });
      assert.equal(d4.refundPct, 50);
      assert.equal(d4.refundAmountInr, 10000);

      const h12 = computeCancellationQuote({ totalAmountInr: 20000, serviceStartDate: '2026-12-01T12:00:00Z', now });
      assert.equal(h12.refundPct, 0);
      assert.equal(h12.cancellationFeeInr, 20000);
    });

    it('enforces coupon caps, minimums, categories, firstBookingOnly, and limits', () => {
      const coupon = {
        id: 'c1',
        code: 'WINTER10',
        title: 'Winter 10%',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        maxDiscountInr: 2000,
        minOrderInr: 10000,
        applicableCategoriesJson: ['HOTEL', 'PACKAGE'],
        firstBookingOnly: true,
        usageLimit: 5,
        perUserLimit: 1,
        usedCount: 0,
        isActive: true,
      };
      assert.equal(evaluateCouponOffer({ coupon, orderAmountInr: 5000 }).valid, false);
      assert.equal(evaluateCouponOffer({ coupon, orderAmountInr: 15000, categories: ['CAB'] }).valid, false);
      assert.equal(evaluateCouponOffer({ coupon, orderAmountInr: 15000, userConfirmedBookings: 1 }).valid, false);
      const ok = evaluateCouponOffer({ coupon, orderAmountInr: 30000, categories: ['HOTEL'] });
      assert.equal(ok.valid, true);
      assert.equal(ok.discountInr, 2000); // capped at maxDiscountInr
      assert.equal(ok.finalSubtotalInr, 28000);
    });
  });

  describe('HTTP Cart, Coupon Atomic Redemption, GST Invoice & Cancellation Preview', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json());
      app.use(tenantMiddleware);
      app.use('/api/commerce', commerceRoutes);
      server = http.createServer(app);
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address() as any;
          baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      (server as any)?.closeAllConnections?.();
    });

    beforeEach(async () => {
      resetTestState();
      await inMemoryPrisma.user.create({
        data: { id: 'usr-c1', name: 'Riya Sharma', email: 'riya@kc.test', role: 'user' },
      });
      await inMemoryPrisma.user.create({
        data: { id: 'usr-c2', name: 'Kabir Mir', email: 'kabir@kc.test', role: 'user' },
      });
      await inMemoryPrisma.hotel.create({
        data: {
          id: 'h-ecom-1',
          name: 'Nigeen Cedar Palace',
          location: 'Nigeen Lake',
          starRating: 5,
          pricePerNight: 10000,
          taxRatePct: 12,
          image: '/hb.jpg',
          description: 'Heritage',
          amenities: '[]',
          roomTypes: '[]',
        },
      });
      await inMemoryPrisma.cab.create({
        data: {
          id: 'c-ecom-1',
          type: 'SUV',
          name: 'Innova Crysta',
          capacity: 6,
          pricePerKm: 20,
          basePrice: 5000,
          image: '/cab.jpg',
          features: '[]',
        },
      });
    });

    it('runs full cart -> coupon limit -> checkout -> idempotent GST invoice -> credit note -> cancellation preview', async () => {
      const adminTok = makeToken('admin', 'adm-1');
      const u1Tok = makeToken('user', 'usr-c1', 'riya@kc.test');
      const u2Tok = makeToken('user', 'usr-c2', 'kabir@kc.test');

      // 1. Admin creates single-use coupon (usageLimit: 1)
      const cRes = await reqJson(
        baseUrl,
        'POST',
        '/api/commerce/coupons',
        {
          code: 'LAUNCH2000',
          title: 'Launch Flat Off',
          discountType: 'FLAT',
          discountValue: 2000,
          minOrderInr: 10000,
          usageLimit: 1,
          perUserLimit: 1,
        },
        adminTok
      );
      assert.equal(cRes.status, 201);

      // 2. Traveler adds hotel (2 nights = 20000) + cab (1 day = 5000) -> server subtotal 25000
      const addHotel = await reqJson(
        baseUrl,
        'POST',
        '/api/commerce/cart/items',
        { itemType: 'HOTEL', itemId: 'h-ecom-1', quantity: 1, checkIn: '2027-02-01', checkOut: '2027-02-03', guests: 2 },
        u1Tok
      );
      assert.equal(addHotel.status, 201);
      assert.equal(addHotel.body.subtotalInr, 20000);

      const addCab = await reqJson(
        baseUrl,
        'POST',
        '/api/commerce/cart/items',
        { itemType: 'CAB', itemId: 'c-ecom-1', quantity: 1, guests: 2 },
        u1Tok
      );
      assert.equal(addCab.status, 201);
      assert.equal(addCab.body.subtotalInr, 25000);

      // 3. Apply coupon LAUNCH2000
      const applied = await reqJson(baseUrl, 'POST', '/api/commerce/cart/coupon', { code: 'LAUNCH2000' }, u1Tok);
      assert.equal(applied.status, 200);
      assert.equal(applied.body.discountInr, 2000);

      // 4. Checkout creates pending_payment booking with IGST for Delhi & clears cart
      const checkout = await reqJson(
        baseUrl,
        'POST',
        '/api/commerce/cart/checkout',
        { customerState: 'Delhi', customerGstin: '07ABCDE1234F1Z5' },
        u1Tok
      );
      assert.equal(checkout.status, 201);
      assert.equal(checkout.body.booking.status, 'pending_payment');
      assert.equal(checkout.body.tax.isIntraState, false);
      assert.ok(checkout.body.tax.igstInr > 0);
      const bookingId = checkout.body.booking.id;

      // 5. Second user cannot reuse exhausted single-use coupon
      await reqJson(baseUrl, 'POST', '/api/commerce/cart/items', { itemType: 'HOTEL', itemId: 'h-ecom-1', quantity: 1 }, u2Tok);
      const blocked = await reqJson(baseUrl, 'POST', '/api/commerce/cart/coupon', { code: 'LAUNCH2000' }, u2Tok);
      assert.equal(blocked.status, 400);

      // 6. Issue GST invoice idempotently + render HTML + issue Credit Note
      const inv1 = await reqJson(baseUrl, 'POST', `/api/commerce/invoices/booking/${bookingId}`, {}, u1Tok);
      assert.equal(inv1.status, 201);
      assert.match(inv1.body.invoiceNumber, /^KC\/\d{2}-\d{2}\/0001$/);

      const inv2 = await reqJson(baseUrl, 'POST', `/api/commerce/invoices/booking/${bookingId}`, {}, u1Tok);
      assert.equal(inv2.status, 200);
      assert.equal(inv2.body.id, inv1.body.id);

      const htmlRes = await reqJson(baseUrl, 'GET', `/api/commerce/invoices/${inv1.body.id}/html`, undefined, u1Tok);
      assert.equal(htmlRes.status, 200);
      assert.ok(String(htmlRes.body).includes(inv1.body.invoiceNumber));

      // Non-owner cannot view someone else's invoice
      const forbiddenHtml = await reqJson(baseUrl, 'GET', `/api/commerce/invoices/${inv1.body.id}/html`, undefined, u2Tok);
      assert.equal(forbiddenHtml.status, 403);

      const cn = await reqJson(
        baseUrl,
        'POST',
        `/api/commerce/invoices/${inv1.body.id}/credit-note`,
        { refundAmountInr: 5000, reason: 'Partial refund' },
        adminTok
      );
      assert.equal(cn.status, 201);
      assert.match(cn.body.invoiceNumber, /^KCCN\/\d{2}-\d{2}\/0001$/);

      // 7. Cancellation preview returns exact tiered refund calculation
      const cancelPrev = await reqJson(
        baseUrl,
        'GET',
        `/api/commerce/bookings/${bookingId}/cancellation-preview`,
        undefined,
        u1Tok
      );
      assert.equal(cancelPrev.status, 200);
      assert.ok(typeof cancelPrev.body.refundAmountInr === 'number');
      assert.ok(Array.isArray(cancelPrev.body.slabs));
    });
  });
});
