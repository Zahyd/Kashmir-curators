import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prisma from '../../src/lib/prisma';

test('Phase 5 booking loop constraints in PostgreSQL 16 (supplier confirm tokens, quote telemetry, price freeze)', async (t) => {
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
  t.after(async () => {
    await prisma.$disconnect();
  });

  const org = randomUUID();
  await prisma.organization.create({ data: { id: org, name: org, slug: org } });

  // 1. Negative quoteViewCount rejected by kc_inq_quote_views_nonneg
  await assert.rejects(
    prisma.inquiry.create({
      data: {
        organizationId: org,
        customerName: 'Neg Test',
        email: `${randomUUID()}@test.local`,
        phone: '9999999999',
        destination: 'Srinagar',
        duration: '3D',
        travelers: '2',
        budget: 'Standard',
        accommodation: '3-Star',
        quoteViewCount: -1,
      },
    })
  );

  // 2. Invalid SupplierConfirmationToken status rejected by CHECK
  const tokenHash = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  await assert.rejects(
    prisma.supplierConfirmationToken.create({
      data: {
        tokenHash,
        entityType: 'BOOKING',
        entityId: randomUUID(),
        organizationId: org,
        supplierName: 'Host',
        itemTitle: 'Stay',
        status: 'BOGUS_STATE',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    })
  );

  // 3. Valid token inserts cleanly and duplicate tokenHash rejected
  await prisma.supplierConfirmationToken.create({
    data: {
      tokenHash,
      entityType: 'BOOKING',
      entityId: randomUUID(),
      organizationId: org,
      supplierName: 'Host',
      itemTitle: 'Stay',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  await assert.rejects(
    prisma.supplierConfirmationToken.create({
      data: {
        tokenHash,
        entityType: 'BOOKING',
        entityId: randomUUID(),
        organizationId: org,
        supplierName: 'Host 2',
        itemTitle: 'Stay 2',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    })
  );

  // 4. Invalid RateHold.holdKind rejected by kc_hold_kind_chk
  await assert.rejects(
    prisma.rateHold.create({
      data: {
        holdCode: `HOLD-CHK-${randomUUID().slice(0, 8)}`,
        entityType: 'PACKAGE',
        itemId: randomUUID(),
        title: 'Bad Hold',
        netRate: 1000,
        startDate: new Date('2027-06-01T00:00:00.000Z'),
        endDate: new Date('2027-06-02T00:00:00.000Z'),
        holdKind: 'FOREVER',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    })
  );
});
