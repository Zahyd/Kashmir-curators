import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';
import { computeAgentFinancialSummary, parseFirstImageUrl } from '../src/lib/agentFinancials';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const agentRoutes = require('../src/routes/agentRoutes').default;
const crmRoutes = require('../src/routes/crmRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@agency.test`, role, name: id, ...extra },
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

describe('Agent Financials, Supply Imagery/Pricing & CRM Schedule Fields', () => {
  describe('Pure helpers', () => {
    it('deduplicates linked inquiry+booking revenue and reconciles refunds, pending credits, commissions & recognized revenue', () => {
      const summary = computeAgentFinancialSummary({
        inquiries: [
          { id: 'inq-linked', leadStage: 'CONFIRMED', netPrice: 80000 },
          { id: 'inq-completed', leadStage: 'COMPLETED', netPrice: 100000 },
          { id: 'inq-open', leadStage: 'FOLLOW_UP', netPrice: 50000 },
          { id: 'inq-cancelled', leadStage: 'CANCELLED', netPrice: 30000 },
        ],
        bookings: [
          {
            id: 'bk-1',
            status: 'confirmed',
            stage: 'CONFIRMED',
            totalAmount: 80000,
            details: JSON.stringify({ inquiryId: 'inq-linked' }),
          },
          {
            id: 'bk-2',
            status: 'cancelled',
            stage: 'CANCELLED',
            totalAmount: 99000,
            details: JSON.stringify({ inquiryId: 'inq-cancelled' }),
          },
        ],
        ledgerRows: [
          { id: 'tx-1', paymentId: 'pay_1', bookingId: 'bk-1', amount: 40000, type: 'CREDIT', description: 'Razorpay advance' },
          // Duplicate paymentId must not double-count
          { id: 'tx-1-dup', paymentId: 'pay_1', bookingId: 'bk-1', amount: 40000, type: 'CREDIT', description: 'Razorpay advance' },
          { id: 'tx-2', paymentId: 'pay_pending', bookingId: 'inq-open', amount: 15000, type: 'CREDIT', description: 'Pending payment link' },
          { id: 'tx-3', paymentId: 'pay_2', bookingId: 'inq-completed', amount: 100000, type: 'CREDIT', description: 'Full settlement' },
          { id: 'tx-4', paymentId: 'rfnd_1', bookingId: 'inq-completed', amount: 20000, type: 'DEBIT', description: 'Razorpay refund of pay_2' },
          // Non-refund DEBIT (e.g. failed attempt) must not reduce collections
          { id: 'tx-5', paymentId: 'fail_1', bookingId: 'bk-1', amount: 5000, type: 'DEBIT', description: 'Failed attempt' },
        ],
        hotelReservations: [
          { id: 'hr-1', status: 'Confirmed', hotelDues: 32000, contractRate: 30000 },
          { id: 'hr-2', status: 'Cancelled', hotelDues: 18000, contractRate: 18000 },
        ],
        commissionPct: 10,
      });

      assert.equal(summary.bookingRevenueInr, 80000);
      assert.equal(summary.unlinkedConfirmedInquiryRevenueInr, 100000);
      assert.equal(summary.deduplicatedInquiryCount, 1);
      assert.equal(summary.linkedBookingCount, 1);
      assert.equal(summary.confirmedRevenue, 180000);
      assert.equal(summary.totalRevenue, 180000);
      assert.equal(summary.pipelineValueInr, 50000);
      assert.equal(summary.fulfilledRevenueInr, 100000);
      assert.equal(summary.collectedPaymentsInr, 120000); // 40k + 100k - 20k refund
      assert.equal(summary.settledAmount, 120000);
      assert.equal(summary.refundedAmountInr, 20000);
      assert.equal(summary.pendingSettlementsInr, 15000);
      assert.equal(summary.supplierLiabilitiesInr, 32000);
      assert.equal(summary.estimatedCommissionInr, 18000); // 10% of 180k confirmed
      assert.equal(summary.commissionEarned, 8000); // 10% of (100k - 20k refunded)
      assert.equal(summary.recognizedRevenueInr, 80000); // fulfilled AND net collected
      assert.equal(summary.revenueRecognitionBasis, 'FULFILLED_AND_COLLECTED');
    });

    it('validates safe URLs in parseFirstImageUrl and rejects unsafe protocols or invalid JSON', () => {
      assert.equal(parseFirstImageUrl('https://res.cloudinary.com/demo/image/upload/v1/hotel.jpg'), 'https://res.cloudinary.com/demo/image/upload/v1/hotel.jpg');
      assert.equal(parseFirstImageUrl('/images/stay.webp'), '/images/stay.webp');
      assert.equal(parseFirstImageUrl(JSON.stringify(['javascript:alert(1)', 'https://cdn.example.com/room.jpg'])), 'https://cdn.example.com/room.jpg');
      assert.equal(parseFirstImageUrl('javascript:alert(1)'), null);
      assert.equal(parseFirstImageUrl('//evil.example.com/x.png'), null);
      assert.equal(parseFirstImageUrl('not-json['), null);
      assert.equal(parseFirstImageUrl(''), null);
      assert.equal(parseFirstImageUrl(undefined), null);
    });
  });

  describe('HTTP endpoints', () => {
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
      const app = express();
      app.use(express.json());
      app.use(tenantMiddleware);
      app.use('/api/agents', agentRoutes);
      app.use('/api/crm', crmRoutes);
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
        data: { id: 'agent-fin', name: 'Fin Partner', email: 'agent-fin@agency.test', role: 'agent' },
      });
      await inMemoryPrisma.hotel.create({
        data: {
          id: 'htl-img-1',
          name: 'Nigeen Cedar Palace',
          location: 'Srinagar',
          starRating: 5,
          pricePerNight: 15000,
          image: 'https://cdn.example.com/nigeen.jpg',
          amenities: JSON.stringify(['Bukhari']),
          isActive: true,
        },
      });
      await inMemoryPrisma.vendorListing.create({
        data: {
          id: 'vl-img-1',
          vendorId: 'sup-1',
          title: 'Shikara Dawn Tour',
          category: 'ACTIVITY',
          location: 'Dal Lake',
          description: 'Morning wooden boat ride',
          basePrice: 2500,
          images: JSON.stringify(['https://cdn.example.com/shikara.jpg']),
          amenitiesOrFeatures: JSON.stringify(['Local Guide']),
          verificationStatus: 'VERIFIED',
          visibilityScope: 'MARKETPLACE_SHARED',
          isActive: true,
        },
      });
    });

    it('returns matching deduplicated stats/credit, supply images & pricingSource, and CRM schedule metadata', async () => {
      const token = makeToken('agent', 'agent-fin');
      const lic = await reqJson(
        baseUrl,
        'POST',
        '/api/agents/verify-license',
        { companyName: 'Fin Partner', licenseNumber: 'JK-FIN-01', association: 'TAAK' },
        token
      );
      assert.equal(lic.status, 200);
      await inMemoryPrisma.agentProfile.update({
        where: { userId: 'agent-fin' },
        data: { status: 'APPROVED', commissionPct: 12 },
      });
      const profile = await inMemoryPrisma.agentProfile.findUnique({ where: { userId: 'agent-fin' } });

      // Create confirmed inquiry + linked confirmed booking + payment ledger credit
      const inq = await inMemoryPrisma.inquiry.create({
        data: {
          id: 'inq-dup-1',
          leadId: 'KC-DUP-1',
          agentId: 'agent-fin',
          organizationId: profile.organizationId,
          customerName: 'Mehak Khan',
          email: 'mehak@example.com',
          phone: '+919900112200',
          destination: 'Gulmarg',
          duration: '4 Days',
          travelers: '2 Adults',
          budget: '₹60,000',
          netPrice: 60000,
          leadStage: 'CONFIRMED',
          assignedTo: 'agent-fin@agency.test',
          travelStartDate: new Date(Date.now() + 2 * 86400_000),
          travelEndDate: new Date(Date.now() + 6 * 86400_000),
        },
      });
      const bk = await inMemoryPrisma.booking.create({
        data: {
          id: 'bk-dup-1',
          userId: 'agent-fin',
          organizationId: profile.organizationId,
          type: 'package',
          itemName: 'Gulmarg Escape',
          bookingDate: new Date(),
          status: 'confirmed',
          stage: 'CONFIRMED',
          totalAmount: 60000,
          details: JSON.stringify({ inquiryId: inq.id }),
        },
      });
      await inMemoryPrisma.transactionLedger.create({
        data: {
          bookingId: bk.id,
          organizationId: profile.organizationId,
          amount: 25000,
          type: 'CREDIT',
          paymentId: 'pay_dup_1',
          orderId: 'ord_dup_1',
          description: 'Razorpay advance captured',
        },
      });
      await inMemoryPrisma.followUpReminder.create({
        data: {
          inquiryId: inq.id,
          organizationId: profile.organizationId,
          title: 'Confirm gondola tickets',
          dueDate: new Date(Date.now() - 3600_000),
          status: 'PENDING',
        },
      });

      const stats = await reqJson(baseUrl, 'GET', '/api/agents/stats', undefined, token);
      const credit = await reqJson(baseUrl, 'GET', '/api/agents/credit', undefined, token);
      assert.equal(stats.status, 200);
      assert.equal(credit.status, 200);
      assert.equal(stats.body.confirmedRevenue, 60000);
      assert.equal(stats.body.deduplicatedInquiryCount, 1);
      assert.equal(stats.body.collectedPaymentsInr, 25000);
      assert.equal(stats.body.estimatedCommissionInr, 7200);
      assert.equal(stats.body.commissionEarned, 0);
      assert.equal(stats.body.recognizedRevenueInr, 0);
      assert.equal(credit.body.confirmedRevenue, stats.body.confirmedRevenue);
      assert.equal(credit.body.collectedPaymentsInr, stats.body.collectedPaymentsInr);
      assert.equal(credit.body.estimatedCommissionInr, stats.body.estimatedCommissionInr);

      const supply = await reqJson(baseUrl, 'GET', '/api/agents/supply', undefined, token);
      assert.equal(supply.status, 200);
      const htl = supply.body.items.find((i: any) => i.id === 'htl-img-1');
      const vl = supply.body.items.find((i: any) => i.id === 'vl-img-1');
      assert.equal(htl.image, 'https://cdn.example.com/nigeen.jpg');
      assert.equal(htl.pricingSource, 'BASE_RATE');
      assert.equal(htl.hasNegotiatedRate, false);
      assert.equal(vl.image, 'https://cdn.example.com/shikara.jpg');

      const leads = await reqJson(baseUrl, 'GET', '/api/crm/leads', undefined, token);
      assert.equal(leads.status, 200);
      const row = leads.body.find((l: any) => l.id === inq.id);
      assert.ok(row.nextReminderDueAt);
      assert.equal(row.nextFollowUpDueAt, row.nextReminderDueAt);
      assert.equal(row.overdueRemindersCount, 1);
      assert.equal(row.isFollowUpOverdue, false); // CONFIRMED stage is closed
      assert.equal(row.hasStructuredTravelDates, true);

      const paged = await reqJson(baseUrl, 'GET', '/api/crm/leads?paginated=true&page=1&limit=10', undefined, token);
      assert.equal(paged.status, 200);
      assert.equal(paged.body.items[0].overdueRemindersCount, 1);
    });
  });
});
