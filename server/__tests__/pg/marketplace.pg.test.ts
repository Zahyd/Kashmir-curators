import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import nodemailer from 'nodemailer';
import prisma from '../../src/lib/prisma';
import { cancelMarketplaceBooking, linkedBooking } from '../../src/services/marketplace/checkout';
import { InventoryConflictError, physicalAvailability, upsertSupplyAllotment } from '../../src/lib/inventoryExchange';

// Run with test:pg against a migrated, disposable database. Separate connections
// are important here: the in-memory test server cannot exercise row locks.
test('concurrent captures for the last room preserve both credits and accept exactly one hotel response', async t => {
  const organizationId = randomUUID();
  const userId = randomUUID();
  const hotelId = randomUUID();
  const secret = randomUUID();
  const config = {
    RAZORPAY_WEBHOOK_SECRET: secret, GMAIL_USER: 'test@example.test',
    GMAIL_APP_PASSWORD: 'isolated-test', RESEND_API_KEY: '', FRONTEND_URL: 'https://storefront.test',
  };
  const previous = Object.keys(config).map(key => [key, process.env[key]] as const);
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  let attempts = 0;
  let finishDelivery!: () => void;
  const ready = new Promise<void>(resolve => { finishDelivery = resolve; });
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail() {
      attempts++;
      if (attempts === 1) throw Object.assign(new Error('Simulated refusal'), { responseCode: 550 });
      if (attempts === 4) throw Object.assign(new Error('No receipt after DATA'), { code: 'ETIMEDOUT', command: 'DATA' });
      await ready;
      return { messageId: 'test-message-id', accepted: ['desk@example.test'], rejected: [] };
    },
  }));
  // The notification service creates the transport on import.
  const { notificationService } = await import('../../src/services/notificationService');
  const { handleRazorpayWebhook } = await import('../../src/controllers/paymentController');
  const { receptionConfirmBooking, assignRoom, checkInGuest, checkOutGuest } =
    await import('../../src/controllers/hotelReservationController');
  const { createHotelRoom } = await import('../../src/controllers/hotelController');
  const app = express();
  app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.post('/capture', handleRazorpayWebhook);
  app.post('/confirm/:tokenOrId', receptionConfirmBooking);
  app.use('/desk', (req: any, _res, next) => {
    req.tenantId = organizationId;
    req.user = { role: 'hospitality', propertyScope: hotelId, organizationId };
    next();
  });
  app.post('/desk/:id/assign', assignRoom);
  app.post('/desk/:id/in', checkInGuest);
  app.post('/desk/:id/out', checkOutGuest);
  app.post('/desk/rooms', createHotelRoom);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    try {
      await prisma.$transaction([
        prisma.notification.deleteMany({ where: { userId: `tenant:${organizationId}` } }),
        prisma.auditLog.deleteMany({ where: { userId: organizationId, action: 'STAGE_TRANSITION' } }),
        prisma.transactionLedger.deleteMany({ where: { organizationId } }),
        prisma.booking.deleteMany({ where: { organizationId } }),
        prisma.hotelReservation.deleteMany({ where: { organizationId } }),
        prisma.inquiry.deleteMany({ where: { organizationId } }),
        prisma.hotel.deleteMany({ where: { id: hotelId } }),
        prisma.user.deleteMany({ where: { id: userId } }),
        prisma.organization.deleteMany({ where: { id: organizationId } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const checkIn = new Date('2099-06-01');
  const checkOut = new Date('2099-06-03');
  const email = `${userId}@example.test`;
  await prisma.organization.create({ data: { id: organizationId, name: 'Test lodge', slug: organizationId } });
  await prisma.user.create({ data: { id: userId, email, name: 'Traveller', role: 'user' } });
  await prisma.hotel.create({ data: {
    id: hotelId, organizationId, name: 'Test lodge', location: 'Gulmarg', starRating: 4,
    description: 'Last room', image: '', amenities: '[]', roomTypes: '["Deluxe"]', pricePerNight: 4000,
    moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED', isActive: true,
  } });
  const category = await prisma.roomCategory.create({
    data: { hotelId, name: 'Deluxe', basePrice: 4000, amenities: '[]' },
  });
  // Both desks see the room as missing. Only the transaction that obtains
  // the property lock first may create it and increase physical capacity.
  const createRooms = await Promise.all(['1', ' 1 '].map(roomNumber => fetch(`${base}/desk/rooms`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hotelId, categoryId: category.id, roomNumber }),
  })));
  assert.deepEqual(createRooms.map(response => response.status).sort(), [201, 409]);
  assert.equal(await prisma.hotelRoom.count({ where: { hotelId } }), 1);
  const createCapture = async (guest: string, start: Date, end: Date) => {
    const inquiry = await prisma.inquiry.create({ data: {
      organizationId, userId, customerName: guest, email, phone: '+919900112233', destination: 'Gulmarg',
      duration: '2 nights', travelers: '2 Adults', budget: '8000', accommodation: 'Deluxe',
      sourceCta: 'TRIP_REQUEST_WIZARD', leadStage: 'PAYMENT_PENDING', assignedTo: organizationId,
      netPrice: 8000, travelStartDate: start, travelEndDate: end,
      intentQuery: JSON.stringify({ type: 'HOTEL', id: hotelId, quantity: 1, roomCategory: 'Deluxe' }),
    } });
    const quote = await prisma.inquiryQuote.create({ data: {
      inquiryId: inquiry.id, organizationId, title: guest, status: 'ACCEPTED', priceInr: 8000,
    } });
    return JSON.stringify({ event: 'payment_link.paid', payload: {
      payment: { entity: { id: randomUUID(), order_id: randomUUID(), amount: 500000, currency: 'INR', status: 'captured' } },
      payment_link: { entity: { notes: { inquiryId: inquiry.id, quoteId: quote.id } } },
    } });
  };
  const captures = await Promise.all(['Guest A', 'Guest B'].map(guest => createCapture(guest, checkIn, checkOut)));
  const capture = (body: string) => fetch(`${base}/capture`, {
    method: 'POST', body, headers: {
      'Content-Type': 'application/json', 'x-razorpay-signature': createHmac('sha256', secret).update(body).digest('hex'),
    },
  });
  const results = await Promise.all([...captures, ...captures].map(capture));
  assert.deepEqual(results.map(r => r.status), [200, 200, 200, 200]);
  const bookings = await prisma.booking.findMany({ where: { organizationId } });
  assert.equal(bookings.length, 2);
  assert.equal(bookings.filter(b => JSON.parse(b.details).needsReview).length, 1);
  const credits = { organizationId, type: 'CREDIT', amount: 5000 };
  assert.equal(await prisma.transactionLedger.count({ where: credits }), 2);
  const stays = await prisma.hotelReservation.findMany({ where: { hotelId }, include: { inquiry: true } });
  assert.equal(stays.length, 1);
  const [stay] = stays;
  assert.ok(stay.inquiry);
  const booking = await linkedBooking(prisma, stay.inquiry);
  assert.ok(booking?.paymentVerified);
  assert.equal(booking.details.reservationId, stay.id);
  await t.test('protects the physical reservation when a supplier starts publishing nightly allotments', async () => {
    await assert.rejects(upsertSupplyAllotment({
      entityType: 'HOTEL', itemId: hotelId, roomCategory: 'Deluxe', organizationId,
      startDate: checkIn, endDate: checkOut, totalUnits: 1, db: prisma,
    }), InventoryConflictError);
    assert.equal(await prisma.inventoryAllotment.count({ where: { hotelId } }), 0);
  });
  await t.test('claims a failed delivery once across competing workers and reuses its receipt', async () => {
    const where = { idempotencyKey: `marketplace-confirmation:${stay.id}:${stay.tokenExpiresAt!.getTime()}` };
    const send = () => notificationService.sendHotelReservationRequest(
      { ...stay, receptionEmail: 'desk@example.test' }, 'https://storefront.test/hospitality?tab=reception&token=test',
    );
    assert.equal((await send()).success, false);
    assert.equal((await prisma.emailDispatchRecord.findUniqueOrThrow({ where })).status, 'FAILED');
    const competing = [send(), send(), send()];
    try {
      assert.ok((await Promise.race(competing)).inProgress);
    } finally {
      finishDelivery();
    }
    const deliveries = await Promise.all(competing);
    assert.equal(deliveries.filter(d => d.success && !d.alreadySent).length, 1);
    assert.equal((await send()).messageId, 'test-message-id');
    assert.equal(attempts, 2);
    const dispatch = await prisma.emailDispatchRecord.findUniqueOrThrow({ where });
    assert.equal(dispatch.status, 'SENT');
    assert.equal(dispatch.attempts, 2);
    assert.equal(dispatch.organizationId, organizationId);
    const manual = { ...stay, status: 'Sent', receptionEmail: 'desk@example.test' };
    const resend = () => notificationService.sendHotelReservationRequest(manual, 'https://storefront.test/hospitality');
    const results = await Promise.all([resend(), resend(), resend()]);
    assert.equal(results.filter(r => r.success && !r.alreadySent).length, 1);
    assert.equal((await resend()).alreadySent, true);
    assert.equal(attempts, 3);
    const reminder = () => notificationService.sendHotelResponseReminder(manual, 'https://storefront.test/hospitality');
    assert.equal((await reminder()).inProgress, true);
    assert.equal((await reminder()).success, false);
    assert.equal(attempts, 4);
    const uncertain = await prisma.emailDispatchRecord.findFirstOrThrow({
      where: { reservationId: stay.id, emailType: 'REMINDER' },
    });
    assert.equal(uncertain.status, 'DELIVERY_UNKNOWN');
    assert.equal(uncertain.provider, 'GMAIL_SMTP');
    assert.equal(await prisma.leadActivity.count({ where: { id: `delivery:${uncertain.id}:1` } }), 1);
  });
  const confirm = (token = stay.secureToken) => fetch(`${base}/confirm/${token}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hotelConfirmationNumber: 'PG-42', confirmedRoomsCount: 1 }),
  });
  await prisma.transactionLedger.updateMany({ where: { bookingId: booking.id }, data: { amount: 1 } });
  assert.equal((await confirm()).status, 409);
  assert.equal((await prisma.hotelReservation.findUniqueOrThrow({ where: { id: stay.id } })).status, 'Pending');
  await prisma.transactionLedger.updateMany({ where: { bookingId: booking.id }, data: { amount: 5000 } });
  const replies = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  const confirmed = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(confirmed.status, 'confirmed');
  assert.equal((await physicalAvailability(prisma, [hotelId], [checkIn])).get(hotelId), 0);
  await t.test('serializes overlapping refunds and cancellation without exceeding the captured advance', async () => {
    const refund = (id: string, amount: number) => capture(JSON.stringify({
      event: 'refund.processed', payload: { refund: { entity: {
        id, amount, payment_id: booking.paymentId, currency: 'INR', status: 'processed',
      } } },
    }));
    const first = randomUUID();
    const partials = await Promise.all([refund(first, 300000), refund(first, 300000)]);
    assert.deepEqual(partials.map(r => r.status), [200, 200]);
    const [a, b] = await Promise.all([
      refund(randomUUID(), 200000), refund(randomUUID(), 200000),
      cancelMarketplaceBooking(confirmed, stay.inquiry!.id, 'Traveller'),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 202]);
    const final = await linkedBooking(prisma, stay.inquiry!);
    assert.equal(final?.refundedPaise, 500000);
    assert.equal(final?.status, 'refunded');
    assert.equal(await prisma.transactionLedger.count({ where: { bookingId: booking.id, type: 'DEBIT' } }), 2);
  });
  assert.equal((await physicalAvailability(prisma, [hotelId], [checkIn])).get(hotelId), 1);
  assert.equal(await prisma.transactionLedger.count({ where: credits }), 2);

  const desk = (id: string, action: 'assign' | 'in' | 'out') => fetch(`${base}/desk/${id}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action === 'assign' ? { roomNumber: '1' } : {}),
  });
  const confirmedStay = async (guest: string, from: string, until: string) => {
    const body = await createCapture(guest, new Date(from), new Date(until));
    assert.equal((await capture(body)).status, 200);
    const inquiryId = JSON.parse(body).payload.payment_link.entity.notes.inquiryId;
    const reservation = await prisma.hotelReservation.findFirstOrThrow({ where: { hotelId, inquiryId } });
    assert.equal((await confirm(reservation.secureToken)).status, 200);
    return reservation;
  };
  const room = () => prisma.hotelRoom.findFirstOrThrow({ where: { hotelId, roomNumber: '1' } });
  const turnovers = () => prisma.housekeepingTask.count({ where: { hotelId, taskType: 'TURNOVER' } });
  await t.test('allows only one current room assignment and creates one turnover across simultaneous checkouts', async () => {
    const first = await confirmedStay('First', '2099-06-04', '2099-06-06');
    const next = await confirmedStay('Next', '2099-06-06', '2099-06-08');
    const assignments = await Promise.all([desk(first.id, 'assign'), desk(next.id, 'assign')]);
    assert.deepEqual(assignments.map(r => r.status).sort(), [200, 409]);
    const winner = assignments[0].ok ? first : next;
    assert.equal((await room()).currentReservationId, winner.id);
    const arrivals = await Promise.all([desk(winner.id, 'in'), desk(winner.id, 'in')]);
    assert.deepEqual(arrivals.map(r => r.status).sort(), [200, 409]);
    assert.equal((await room()).status, 'OCCUPIED');
    const departures = await Promise.all([desk(winner.id, 'out'), desk(winner.id, 'out')]);
    assert.deepEqual(departures.map(r => r.status).sort(), [200, 409]);
    assert.equal((await room()).currentReservationId, null);
    assert.equal((await room()).housekeeping, 'DIRTY');
    assert.equal(await turnovers(), 1);
  });
  await t.test('serializes cancellation against check-in without releasing an occupied room', async () => {
    await prisma.hotelRoom.updateMany({ where: { hotelId }, data: { housekeeping: 'CLEAN', operationalStatus: 'AVAILABLE_CLEAN' } });
    const arrival = await confirmedStay('Arrival', '2099-06-09', '2099-06-11');
    const inquiry = await prisma.inquiry.findUniqueOrThrow({ where: { id: arrival.inquiryId! } });
    const paid = await linkedBooking(prisma, inquiry);
    const order = await prisma.booking.findUniqueOrThrow({ where: { id: paid!.id } });
    assert.equal((await desk(arrival.id, 'assign')).status, 200);
    const [checkin, cancellation] = await Promise.allSettled([
      desk(arrival.id, 'in'), cancelMarketplaceBooking(order, inquiry.id, 'Traveller'),
    ]);
    assert.equal(checkin.status, 'fulfilled');
    const actual = await prisma.hotelReservation.findUniqueOrThrow({ where: { id: arrival.id } });
    const current = await room();
    const refreshed = await linkedBooking(prisma, inquiry);
    if (cancellation.status === 'fulfilled') {
      assert.equal(checkin.value.status, 409);
      assert.equal(actual.status, 'Cancelled');
      assert.equal(refreshed?.status, 'cancelled');
      assert.equal(current.currentReservationId, null);
      assert.equal(current.operationalStatus, 'AVAILABLE_CLEAN');
    } else {
      assert.match(cancellation.reason.message, /review this stay/);
      assert.equal(checkin.value.status, 200);
      assert.equal(actual.status, 'Checked-In');
      assert.equal(refreshed?.status, 'confirmed');
      assert.equal(current.currentReservationId, arrival.id);
      assert.equal(current.status, 'OCCUPIED');
    }
    assert.equal(await turnovers(), 1);
  });
});
