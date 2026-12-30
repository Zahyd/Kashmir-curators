import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import {
  attachWinterVerificationMeta,
  canTransitionEmailStatus,
  computeHospitalityAnalytics,
  normalizeEmailStatusWebhook,
} from '../src/lib/hospitalityAnalytics';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const hotelRoutes = require('../src/routes/hotelRoutes').default;
const hotelReservationRoutes = require('../src/routes/hotelReservationRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@kc.test`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  token?: string,
  extraHeaders: Record<string, string> = {}
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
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

describe('Hospitality CRS Backend: Analytics, Atomic Reassignment, Email Status Webhooks & Winter TTL', () => {
  describe('Pure helpers', () => {
    it('computes IST period-aligned occupancy, ADR, and RevPAR without fabricating missing denominators', () => {
      const result = computeHospitalityAnalytics({
        sellableRooms: 4,
        days: 7,
        endDate: '2027-01-10',
        includeFinancials: true,
        reservations: [
          {
            id: 'r1',
            checkIn: '2027-01-08T14:00:00+05:30',
            checkOut: '2027-01-10T11:00:00+05:30', // 2 nights: 08, 09
            status: 'Confirmed',
            roomsCount: 2,
            confirmedTariff: 10000,
            totalAmount: 44800,
            confirmedTaxes: 4800,
          },
        ],
      });

      assert.equal(result.period.startDate, '2027-01-04');
      assert.equal(result.period.endDate, '2027-01-10');
      assert.equal(result.totalAvailableRoomNights, 28);
      assert.equal(result.totalSoldRoomNights, 4);
      assert.equal(result.occupancyRatePct, 14.3);
      assert.equal(result.authoritativeRoomRevenueInr, 40000);
      assert.equal(result.adrInr, 10000);
      assert.equal(result.revParInr, 1428.57);
      assert.equal(result.adrBasis, 'EXPLICIT_ROOM_TARIFF');
      assert.equal(result.hasCompleteRoomRevenue, true);

      // Zero sellable rooms returns honest nulls
      const empty = computeHospitalityAnalytics({ sellableRooms: 0, days: 7, endDate: '2027-01-10', reservations: [] });
      assert.equal(empty.occupancyRatePct, null);
      assert.equal(empty.revParInr, null);
      assert.equal(empty.adrInr, null);

      // Masked financials omit monetary fields
      const masked = computeHospitalityAnalytics({
        sellableRooms: 4,
        days: 7,
        endDate: '2027-01-10',
        includeFinancials: false,
        reservations: [
          { id: 'r1', checkIn: '2027-01-08', checkOut: '2027-01-10', status: 'Confirmed', roomsCount: 1, confirmedTariff: 10000 },
        ],
      });
      assert.equal(masked.adrInr, null);
      assert.equal(masked.revParInr, null);
      assert.equal(masked.authoritativeRoomRevenueInr, null);
      assert.equal(masked.occupancyRatePct, 7.1);
    });

    it('attaches winter verification TTL expiry accurately', () => {
      const now = new Date('2027-01-10T12:00:00.000Z');
      const fresh = attachWinterVerificationMeta({ id: 'w1', createdAt: new Date('2027-01-10T06:00:00.000Z') }, 12, now);
      const stale = attachWinterVerificationMeta({ id: 'w2', createdAt: new Date('2027-01-09T20:00:00.000Z') }, 12, now);
      assert.equal(fresh.isStale, false);
      assert.equal(fresh.verificationTtlHours, 12);
      assert.equal(stale.isStale, true);
    });

    it('normalizes email delivery webhooks and prevents out-of-order downgrades', () => {
      const delivered = normalizeEmailStatusWebhook({
        type: 'email.delivered',
        created_at: '2027-01-10T10:00:00.000Z',
        data: { email_id: 'msg_123' },
      });
      assert.equal(delivered?.status, 'DELIVERED');
      assert.equal(delivered?.messageId, 'msg_123');

      const bounced = normalizeEmailStatusWebhook({
        type: 'email.bounced',
        data: { email_id: 'msg_456', bounce: { message: 'Mailbox full' } },
      });
      assert.equal(bounced?.status, 'BOUNCED');
      assert.equal(bounced?.reason, 'Mailbox full');

      assert.equal(canTransitionEmailStatus('SENT', 'DELIVERED'), true);
      assert.equal(canTransitionEmailStatus('DELIVERED', 'SENT'), false);
      assert.equal(canTransitionEmailStatus('DELIVERED', 'QUEUED'), false);
      assert.equal(canTransitionEmailStatus('BOUNCED', 'SENT'), false);
    });
  });

  describe('HTTP integration', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json());
      app.use(tenantMiddleware);
      app.use('/api/hotels', hotelRoutes);
      app.use('/api/hospitality', hotelReservationRoutes);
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
      await inMemoryPrisma.hotel.create({
        data: { id: 'htl-1', name: 'Dal Heritage', location: 'Srinagar', starRating: 5, pricePerNight: 12000, isActive: true },
      });
      const cat = await inMemoryPrisma.roomCategory.create({
        data: { id: 'cat-1', hotelId: 'htl-1', name: 'Deluxe Suite', basePrice: 12000, capacity: 2, maxOccupancy: 3 },
      });
      await inMemoryPrisma.hotelRoom.create({
        data: { id: 'rm-1', hotelId: 'htl-1', categoryId: cat.id, roomNumber: '101', status: 'AVAILABLE', housekeeping: 'INSPECTED', operationalStatus: 'AVAILABLE_CLEAN' },
      });
      await inMemoryPrisma.hotelRoom.create({
        data: { id: 'rm-2', hotelId: 'htl-1', categoryId: cat.id, roomNumber: '102', status: 'AVAILABLE', housekeeping: 'CLEAN', operationalStatus: 'AVAILABLE_CLEAN' },
      });
      await inMemoryPrisma.hotelRoom.create({
        data: { id: 'rm-3', hotelId: 'htl-1', categoryId: cat.id, roomNumber: '103', status: 'AVAILABLE', housekeeping: 'CLEAN', operationalStatus: 'AVAILABLE_CLEAN' },
      });
      await inMemoryPrisma.hotelReservation.create({
        data: {
          id: 'stay-a',
          hotelId: 'htl-1',
          guestName: 'Aarav Stay',
          checkIn: new Date('2027-01-10T14:00:00+05:30'),
          checkOut: new Date('2027-01-12T11:00:00+05:30'),
          roomType: 'Deluxe Suite',
          roomsCount: 2,
          mealPlan: 'CP',
          status: 'Confirmed',
          confirmedTariff: 11000,
          totalAmount: 44000,
        },
      });
      await inMemoryPrisma.hotelReservation.create({
        data: {
          id: 'stay-b',
          hotelId: 'htl-1',
          guestName: 'Overlapping Guest',
          checkIn: new Date('2027-01-11T14:00:00+05:30'),
          checkOut: new Date('2027-01-13T11:00:00+05:30'),
          roomType: 'Deluxe Suite',
          roomsCount: 1,
          mealPlan: 'CP',
          status: 'Confirmed',
          assignedRoomId: 'rm-3',
          assignedRoomNumber: '103',
          confirmedTariff: 12000,
          totalAmount: 24000,
        },
      });
      await inMemoryPrisma.emailDispatchRecord.create({
        data: {
          id: 'edr-1',
          reservationId: 'stay-a',
          emailType: 'CONFIRMATION_REQUEST',
          recipientEmail: 'desk@dal.test',
          subject: 'Confirm booking',
          status: 'SENT',
          provider: 'RESEND',
          messageId: 'resend_msg_001',
        },
      });
      await inMemoryPrisma.winterOpsLog.create({
        data: {
          id: 'wlog-1',
          hotelId: 'htl-1',
          bukhariStatus: 'OPERATIONAL',
          firewoodStockDays: 5,
          generatorStatus: 'STANDBY',
          generatorFuelPct: 80,
          gridPowerStatus: 'LIVE',
          boilerHotWater: 'ACTIVE',
          snowRoadClearance: 'CLEAR',
        },
      });
    });

    it('serves /operations/analytics, atomic /reassign-rooms with conflict checks, monotonic email status webhook, and winter TTL metadata', async () => {
      const adminToken = makeToken('admin', 'admin-1');
      const opsToken = makeToken('operations', 'ops-1');
      const salesToken = makeToken('sales', 'sales-1');

      // 1. Analytics: admin gets ADR/RevPAR, sales gets occupancy only
      const analyticsAdmin = await reqJson(baseUrl, 'GET', '/api/hotels/operations/analytics?hotelId=htl-1&days=7&endDate=2027-01-12', undefined, adminToken);
      assert.equal(analyticsAdmin.status, 200);
      assert.equal(analyticsAdmin.body.sellableRooms, 3);
      assert.equal(analyticsAdmin.body.totalSoldRoomNights, 6); // stay-a (2rm*2n=4) + stay-b (1rm*2n=2)
      assert.ok(analyticsAdmin.body.adrInr > 0);
      assert.ok(analyticsAdmin.body.revParInr > 0);

      const analyticsSales = await reqJson(baseUrl, 'GET', '/api/hotels/operations/analytics?hotelId=htl-1&days=7&endDate=2027-01-12', undefined, salesToken);
      assert.equal(analyticsSales.status, 200);
      assert.equal(analyticsSales.body.adrInr, null);
      assert.equal(analyticsSales.body.revParInr, null);
      assert.equal(analyticsSales.body.totalSoldRoomNights, 6);

      // 2. Atomic multi-room reassignment: overlapping room 103 rejected with 409 ROOM_CONFLICT
      const conflict = await reqJson(
        baseUrl,
        'POST',
        '/api/hospitality/stay-a/reassign-rooms',
        { roomNumbers: ['101', '103'] },
        opsToken
      );
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.code, 'ROOM_CONFLICT');

      // Stale optimistic lock rejected with 409 RESERVATION_CONFLICT
      const stale = await reqJson(
        baseUrl,
        'POST',
        '/api/hospitality/stay-a/reassign-rooms',
        { roomNumbers: ['101', '102'], expectedUpdatedAt: '2020-01-01T00:00:00.000Z' },
        opsToken
      );
      assert.equal(stale.status, 409);
      assert.equal(stale.body.code, 'RESERVATION_CONFLICT');

      // Valid atomic swap to 101 + 102 succeeds
      const reassigned = await reqJson(
        baseUrl,
        'POST',
        '/api/hospitality/stay-a/reassign-rooms',
        { roomNumbers: ['101', '102'] },
        opsToken
      );
      assert.equal(reassigned.status, 200);
      assert.equal(reassigned.body.reservation.assignedRoomNumber, '101, 102');

      // 3. Email status webhook: SENT -> DELIVERED, refuses downgrade back to QUEUED
      const whDeliver = await reqJson(baseUrl, 'POST', '/api/hospitality/webhooks/email-status', {
        type: 'email.delivered',
        data: { email_id: 'resend_msg_001' },
      });
      assert.equal(whDeliver.status, 200);
      assert.equal(whDeliver.body.status, 'DELIVERED');
      assert.equal(whDeliver.body.updated, true);

      const whDowngrade = await reqJson(baseUrl, 'POST', '/api/hospitality/webhooks/email-status', {
        type: 'email.delivery_delayed',
        data: { email_id: 'resend_msg_001' },
      });
      assert.equal(whDowngrade.status, 200);
      assert.equal(whDowngrade.body.updated, false);
      assert.equal(whDowngrade.body.status, 'DELIVERED');

      // 4. Winter ops status & logs expose verification TTL fields
      const winterLatest = await reqJson(baseUrl, 'GET', '/api/hotels/operations/winter-ops?hotelId=htl-1', undefined, opsToken);
      assert.equal(winterLatest.status, 200);
      assert.equal(winterLatest.body.isStale, false);
      assert.equal(winterLatest.body.verificationTtlHours, 12);
      assert.ok(winterLatest.body.verifiedAt);
      assert.ok(winterLatest.body.expiresAt);

      const winterLogs = await reqJson(baseUrl, 'GET', '/api/hotels/operations/winter-ops/logs?hotelId=htl-1', undefined, opsToken);
      assert.equal(winterLogs.status, 200);
      assert.equal(winterLogs.body[0].isStale, false);
    });
  });
});
