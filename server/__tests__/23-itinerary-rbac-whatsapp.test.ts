import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import {
  buildCustomerWhatsAppSummary,
  mergePreservingInternalCosts,
  parseQuoteDataEnvelope,
  sanitizeQuoteDataForPublic,
} from '../src/lib/itinerarySchema';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const inquiryRoutes = require('../src/routes/inquiryRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@kc.test`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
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
    // Plain text
  }
  return { status: res.status, body: parsed };
}

describe('Itinerary Builder v2: RBAC, Public Cost Stripping & WhatsApp Share Logging', () => {
  describe('Pure schema & sanitizers', () => {
    it('strips ALL internal net rates, margins, vendor refs, and internal notes from public output (v2 & legacy array)', () => {
      const v2 = {
        version: 2,
        title: 'Winter Gulmarg Retreat',
        summary: 'Private heated stays with 4x4 transfers.',
        markupPct: 22,
        taxPct: 5,
        internalSummaryNote: 'CONFIDENTIAL: hotel gave cash discount',
        inclusions: ['Breakfast & Dinner', 'Airport Pickup'],
        exclusions: ['Airfare'],
        days: [
          {
            day: 1,
            date: '2027-01-12',
            title: 'Arrive Srinagar',
            location: 'Srinagar',
            activities: 'Check in to Dal Lake houseboat and evening Shikara.',
            hotelName: 'Nigeen Cedar Palace',
            hotelImage: 'https://cdn.example.com/hb.jpg',
            roomType: 'Royal Suite',
            mealPlan: 'MAP',
            transport: 'Innova Crysta 4x4',
            hotelPrice: 12000,
            transportPrice: 4500,
            hotelNetCost: 8200,
            transportNetCost: 3100,
            extraNetCost: 900,
            vendorStatus: 'confirmed',
            vendorReference: 'SECRET-CRS-9988',
            internalNotes: 'Manager owes ₹500 commission',
          },
        ],
      };

      const pub = sanitizeQuoteDataForPublic(v2);
      const serialized = JSON.stringify(pub);
      for (const secret of [
        'hotelNetCost',
        'transportNetCost',
        'extraNetCost',
        'hotelPrice',
        'transportPrice',
        'vendorStatus',
        'vendorReference',
        'SECRET-CRS-9988',
        'internalNotes',
        'internalSummaryNote',
        'CONFIDENTIAL',
        'markupPct',
        '8200',
        '3100',
      ]) {
        assert.equal(serialized.includes(secret), false, `Public output leaked forbidden field/value: ${secret}`);
      }
      assert.equal(pub.days[0].hotelName, 'Nigeen Cedar Palace');
      assert.equal(pub.days[0].title, 'Arrive Srinagar');

      // Legacy array format is also stripped safely
      const legacyPub = sanitizeQuoteDataForPublic(JSON.stringify(v2.days));
      assert.equal(legacyPub.days.length, 1);
      assert.equal(JSON.stringify(legacyPub).includes('hotelNetCost'), false);

      // Unsafe image URL stripped
      const unsafe = sanitizeQuoteDataForPublic([{ day: 1, title: 'Bad img', hotelImage: 'javascript:alert(1)' }]);
      assert.equal(unsafe.days[0].hotelImage, undefined);
    });

    it('preserves internal cost fields when marketing edits copy', () => {
      const existing = {
        version: 2,
        markupPct: 18,
        days: [{ day: 1, title: 'Old', hotelNetCost: 6000, vendorStatus: 'confirmed', internalNotes: 'VIP' }],
      };
      const incoming = parseQuoteDataEnvelope({
        version: 2,
        markupPct: 0,
        days: [{ day: 1, title: 'Polished Marketing Copy', hotelNetCost: 0, internalNotes: 'WIPED' }],
      })!;
      const merged = mergePreservingInternalCosts(existing, incoming);
      assert.equal(merged.days[0].title, 'Polished Marketing Copy');
      assert.equal(merged.days[0].hotelNetCost, 6000);
      assert.equal(merged.days[0].vendorStatus, 'confirmed');
      assert.equal(merged.days[0].internalNotes, 'VIP');
      assert.equal(merged.markupPct, 18);
    });

    it('builds customer-safe WhatsApp text with zero internal rates', () => {
      const pub = sanitizeQuoteDataForPublic({
        version: 2,
        title: 'Gulmarg Escape',
        inclusions: ['MAP Meals'],
        days: [{ day: 1, title: 'Arrival', hotelName: 'Cedar', hotelNetCost: 7777, internalNotes: 'SECRET_NOTE' }],
      });
      const text = buildCustomerWhatsAppSummary({
        customerName: 'Aarav',
        destination: 'Gulmarg',
        duration: '3 Days',
        travelers: '2 Adults',
        sellingPriceInr: 45000,
        publicItinerary: pub,
        shareUrl: 'https://kashmir-curators.vercel.app/itinerary/inq-1',
        agencyName: 'Kashmir Curators',
        mode: 'FULL_SUMMARY',
      });
      assert.ok(text.includes('45,000'));
      const shareUrlLine = text.split('\n').find((line) => line.startsWith('https://'));
      assert.equal(shareUrlLine, 'https://kashmir-curators.vercel.app/itinerary/inq-1');
      assert.equal(text.includes('7777'), false);
      assert.equal(text.includes('SECRET_NOTE'), false);
    });
  });

  describe('HTTP endpoints & RBAC', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json());
      app.use(tenantMiddleware);
      app.use('/api/inquiries', inquiryRoutes);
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
      await inMemoryPrisma.inquiry.create({
        data: {
          id: 'inq-itin-1',
          customerName: 'Zara Mir',
          email: 'zara@example.com',
          phone: '+919876543210',
          destination: 'Gulmarg & Srinagar',
          duration: '4 Days',
          travelers: '2 Adults',
          budget: '₹55,000',
          accommodation: 'Boutique Houseboat',
          netPrice: 55000,
          quoteData: JSON.stringify({
            version: 2,
            title: 'Zara Winter Escape',
            markupPct: 20,
            days: [
              {
                day: 1,
                title: 'Dal Lake Arrival',
                activities: 'Shikara sunset cruise',
                hotelName: 'Nigeen Cedar',
                hotelNetCost: 8500,
                transportNetCost: 2900,
                vendorReference: 'CRS-PRIVATE-42',
                internalNotes: 'Do not reveal discount',
              },
            ],
          }),
        },
      });
    });

    it('enforces RBAC on /itinerary, strips secrets on /public/:id, blocks malformed quoteData, and logs WhatsApp share', async () => {
      const directorToken = makeToken('director', 'dir-1');
      const salesToken = makeToken('sales', 'sales-1');
      const marketingToken = makeToken('marketing', 'mkt-1');
      const unrelatedAgentToken = makeToken('agent', 'agent-other');

      // 1. Public endpoint strips all internal fields
      const pubRes = await reqJson(baseUrl, 'GET', '/api/inquiries/public/inq-itin-1');
      assert.equal(pubRes.status, 200);
      assert.equal(JSON.stringify(pubRes.body).includes('hotelNetCost'), false);
      assert.equal(JSON.stringify(pubRes.body).includes('CRS-PRIVATE-42'), false);
      assert.equal(JSON.stringify(pubRes.body).includes('Do not reveal'), false);
      assert.equal(pubRes.body.publicItinerary.days[0].hotelName, 'Nigeen Cedar');

      // 2. Authenticated /itinerary: director & sales allowed with internal costs; unrelated agent 403; marketing read-only
      const dirRes = await reqJson(baseUrl, 'GET', '/api/inquiries/inq-itin-1/itinerary', undefined, directorToken);
      assert.equal(dirRes.status, 200);
      assert.equal(dirRes.body.capabilities.canEditInternalCosts, true);
      assert.equal(dirRes.body.itinerary.days[0].hotelNetCost, 8500);

      const mktRes = await reqJson(baseUrl, 'GET', '/api/inquiries/inq-itin-1/itinerary', undefined, marketingToken);
      assert.equal(mktRes.status, 200);
      assert.equal(mktRes.body.capabilities.canEditInternalCosts, false);
      assert.equal(mktRes.body.capabilities.canShareWhatsApp, false);
      assert.equal(JSON.stringify(mktRes.body.itinerary).includes('hotelNetCost'), false);

      const forbiddenAgent = await reqJson(baseUrl, 'GET', '/api/inquiries/inq-itin-1/itinerary', undefined, unrelatedAgentToken);
      assert.equal(forbiddenAgent.status, 403);

      // 3. Malformed quoteData rejected with 400
      const badJson = await reqJson(baseUrl, 'PATCH', '/api/inquiries/inq-itin-1', { quoteData: '{bad-json' }, salesToken);
      assert.equal(badJson.status, 400);

      // 4. Marketing cannot share WhatsApp (403)
      const mktShare = await reqJson(baseUrl, 'POST', '/api/inquiries/inq-itin-1/share-whatsapp', { mode: 'QUICK_LINK' }, marketingToken);
      assert.equal(mktShare.status, 403);

      // 5. Sales shares via WhatsApp -> logs WhatsAppMessage + LeadActivity with ZERO internal cost leak
      const shareRes = await reqJson(
        baseUrl,
        'POST',
        '/api/inquiries/inq-itin-1/share-whatsapp',
        { mode: 'FULL_SUMMARY', customNote: 'Warm greetings from Srinagar!' },
        salesToken
      );
      assert.equal(shareRes.status, 200);
      assert.equal(shareRes.body.success, true);
      assert.ok(shareRes.body.messageText.includes('Warm greetings from Srinagar!'));
      assert.ok(shareRes.body.manualFallbackUrl.startsWith('https://wa.me/919876543210?text='));
      assert.equal(shareRes.body.messageText.includes('8500'), false);
      assert.equal(shareRes.body.messageText.includes('CRS-PRIVATE-42'), false);
      assert.equal(shareRes.body.whatsappMessage.direction, 'OUTBOUND');
    });
  });
});
