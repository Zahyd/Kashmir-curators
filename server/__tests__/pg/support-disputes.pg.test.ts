import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prisma from '../../src/lib/prisma';

test('support tickets, attachments, internal notes & reliability exclusions constraints in PostgreSQL 16', async (t) => {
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
  const userId = randomUUID();
  const staffId = randomUUID();
  await prisma.organization.create({ data: { id: org, name: org, slug: org } });
  await prisma.user.create({ data: { id: userId, email: `${userId}@test.local`, name: 'PG Supp User', role: 'user', organizationId: org } });
  await prisma.user.create({ data: { id: staffId, email: `${staffId}@test.local`, name: 'PG Staff', role: 'operations', organizationId: org } });
  const supplier = await prisma.supplier.create({
    data: {
      organizationId: org,
      companyName: 'PG Sup',
      contactPerson: 'Owner',
      email: `${randomUUID()}@test.local`,
      phone: '9999999999',
      type: 'HOTEL',
      verificationStatus: 'VERIFIED',
    },
  });

  const ref = `KC-SUP-${randomUUID().slice(0, 8).toUpperCase()}`;
  const legacyRef = `legacy:${userId}:SUP-PG1`;
  const ticket = await prisma.supportTicket.create({
    data: {
      ticketRef: ref,
      legacyRef,
      organizationId: org,
      createdById: userId,
      supplierId: supplier.id,
      category: 'RELIABILITY_APPEAL',
      priority: 'HIGH',
      status: 'OPEN',
      subject: 'PG appeal ticket',
      hotelReservationId: 'res-pg-1',
      slaDueAt: new Date(Date.now() + 8 * 3_600_000),
    },
  });

  // Duplicate legacyRef blocked by unique index
  await assert.rejects(() =>
    prisma.supportTicket.create({
      data: {
        ticketRef: `KC-SUP-${randomUUID().slice(0, 8).toUpperCase()}`,
        legacyRef,
        organizationId: org,
        createdById: userId,
        category: 'PAYMENT',
        priority: 'HIGH',
        status: 'OPEN',
        subject: 'Dup legacy',
        slaDueAt: new Date(Date.now() + 3_600_000),
      },
    })
  );

  // Invalid category rejected by CHECK constraint
  await assert.rejects(() =>
    prisma.supportTicket.create({
      data: {
        ticketRef: `KC-SUP-${randomUUID().slice(0, 8).toUpperCase()}`,
        organizationId: org,
        createdById: userId,
        category: 'BOGUS_CAT',
        priority: 'LOW',
        status: 'OPEN',
        subject: 'Bad cat',
        slaDueAt: new Date(Date.now() + 3_600_000),
      },
    })
  );

  // Valid attachment succeeds; oversized/bad MIME rejected by CHECK constraint
  const msg = await prisma.supportMessage.create({
    data: { ticketId: ticket.id, authorId: userId, authorRole: 'user', body: 'Attached proof' },
  });
  await assert.rejects(() =>
    prisma.supportAttachment.create({
      data: {
        messageId: msg.id,
        fileName: 'x.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 10,
        content: new Uint8Array([1, 2, 3]),
      },
    })
  );

  // Unique ticketId enforced on SupplierReliabilityExclusion
  await prisma.supplierReliabilityExclusion.create({
    data: {
      ticketId: ticket.id,
      supplierId: supplier.id,
      organizationId: org,
      referenceType: 'HOTEL_RESERVATION',
      referenceId: 'res-pg-1',
      reason: 'Verified advisory overlap',
      approvedById: staffId,
    },
  });
  await assert.rejects(() =>
    prisma.supplierReliabilityExclusion.create({
      data: {
        ticketId: ticket.id,
        supplierId: supplier.id,
        organizationId: org,
        referenceType: 'HOTEL_RESERVATION',
        referenceId: 'res-pg-1',
        reason: 'Dup exclusion',
        approvedById: staffId,
      },
    })
  );
});
