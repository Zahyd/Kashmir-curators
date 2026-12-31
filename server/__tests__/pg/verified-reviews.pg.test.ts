import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../../src/lib/prisma';
import reviewRoutes from '../../src/routes/reviewRoutes';

test('verified reviews, moderation, partial unique indexes & concurrent duplicate race in PostgreSQL 16', async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.NODE_ENV, 'test');
  const isDisposableLocal =
    /^kc_test_[a-f0-9]{32}$/.test(url.username) &&
    url.hostname === '127.0.0.1' &&
    url.username === process.env.PGDATABASE;
  const isCiEphemeral =
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.CI === 'true' &&
    url.hostname === '127.0.0.1' &&
    url.username === 'kc_ci' &&
    url.pathname === '/kashmir_ci';
  assert.ok(isDisposableLocal || isCiEphemeral, 'Must run only against disposable local or ephemeral CI PostgreSQL.');

  const server = express().use(express.json()).use('/api/reviews', reviewRoutes).listen(0, '127.0.0.1');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
  });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;

  const org = randomUUID();
  const traveler = randomUUID();
  const ops = randomUUID();
  const driverUser = randomUUID();
  await prisma.organization.create({ data: { id: org, name: org, slug: org, isMarketplaceVerified: true } });
  await prisma.user.create({ data: { id: traveler, email: `${traveler}@test.local`, name: 'PG Guest', role: 'user', organizationId: org } });
  await prisma.user.create({ data: { id: ops, email: `${ops}@test.local`, name: 'PG Ops', role: 'operations', organizationId: org } });
  await prisma.user.create({ data: { id: driverUser, email: `${driverUser}@test.local`, name: 'PG Driver', role: 'driver', organizationId: org } });

  const pkg = await prisma.package.create({
    data: {
      organizationId: org,
      name: 'PG Verified Package',
      destination: 'Gulmarg',
      duration: '3N/4D',
      price: 20000,
      originalPrice: 22000,
      image: '',
      highlights: '[]',
      inclusions: '[]',
      exclusions: '[]',
      itinerary: '[]',
      bestSeason: 'Winter',
      difficulty: 'Easy',
      rating: 0,
      reviewCount: 0,
    },
  });
  const driver = await prisma.driverProfile.create({
    data: {
      userId: driverUser,
      organizationId: org,
      licenseNumber: `JK-${randomUUID().slice(0, 6)}`,
      vehicleRegNo: `JK01${randomUUID().slice(0, 4).toUpperCase()}`,
    },
  });
  assert.equal(driver.rating, 0);
  assert.equal(driver.reviewCount, 0);

  const past = new Date(Date.now() - 3 * 86_400_000);
  const booking = await prisma.booking.create({
    data: {
      userId: traveler,
      organizationId: org,
      type: 'package',
      itemName: 'PG Verified Package',
      bookingDate: past,
      details: JSON.stringify({ packageId: pkg.id }),
      totalAmount: 20000,
      status: 'completed',
      stage: 'COMPLETED',
    },
  });

  const tTok = jwt.sign({ id: traveler, role: 'user', organizationId: org, sessionVersion: 0 }, process.env.JWT_SECRET!);
  const opsTok = jwt.sign({ id: ops, role: 'operations', organizationId: org, sessionVersion: 0 }, process.env.JWT_SECRET!);

  const post = (path: string, token: string, body: object) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  // Concurrent duplicate submission race -> PG partial unique index ensures exactly 1 wins (201) and 1 fails (409)
  const race = await Promise.all([
    post('/api/reviews', tTok, { entityType: 'PACKAGE', itemId: pkg.id, bookingId: booking.id, rating: 5, comment: 'Race 1' }),
    post('/api/reviews', tTok, { entityType: 'PACKAGE', itemId: pkg.id, bookingId: booking.id, rating: 5, comment: 'Race 2' }),
  ]);
  const statuses = race.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409], JSON.stringify(race));
  const winner = race.find((r) => r.status === 201)!;

  // PG CHECK constraint rejects invalid rating / moderationStatus directly
  await assert.rejects(() =>
    prisma.driverReview.create({
      data: {
        driverProfileId: driver.id,
        organizationId: org,
        userId: traveler,
        userName: 'Bad',
        rating: 6,
        comment: 'Out of bounds',
      },
    })
  );

  // Moderate PENDING -> PUBLISHED and verify DB aggregate updates
  const pub = await post(`/api/reviews/admin/PACKAGE/${winner.body.review.id}/moderate`, opsTok, {
    decision: 'PUBLISHED',
  });
  assert.equal(pub.status, 200);
  const refreshedPkg = await prisma.package.findUniqueOrThrow({ where: { id: pkg.id } });
  assert.equal(refreshedPkg.rating, 5);
  assert.equal(refreshedPkg.reviewCount, 1);

  // Verify ReviewInvitation unique dedupeKey enforced in PG16
  const dedupeKey = `review-invite:PACKAGE:${booking.id}:${traveler}`;
  await prisma.reviewInvitation.create({
    data: { organizationId: org, userId: traveler, entityType: 'PACKAGE', itemId: pkg.id, sourceType: 'BOOKING', sourceId: booking.id, dedupeKey },
  });
  await assert.rejects(() =>
    prisma.reviewInvitation.create({
      data: { organizationId: org, userId: traveler, entityType: 'PACKAGE', itemId: pkg.id, sourceType: 'BOOKING', sourceId: booking.id, dedupeKey },
    })
  );
});
