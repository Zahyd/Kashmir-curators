import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import appPrisma, { getCronLockDb } from '../../src/lib/prisma';
import { cronService } from '../../src/services/cronService';
import { findPortalAccessKeyByRawKey, hashPortalAccessKey } from '../../src/lib/portalKeyUtils';
import { backfillTenantSpine, syncUserOrganizationMembership } from '../../src/lib/tenantBackfill';
import {
  InventoryConflictError,
  acquireSupplyHold,
  expireStaleRateHolds,
  upsertSupplyAllotment,
} from '../../src/lib/inventoryExchange';

function withSingleConnection(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set('connection_limit', '1');
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '';

describe('PostgreSQL 16 Real Schema, Migration, Backfill & Advisory Lock Gate', () => {
  const prisma = new PrismaClient({
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  });
  const lockHolder = new PrismaClient({
    datasources: {
      db: {
        url: withSingleConnection(dbUrl),
      },
    },
  });

  const runSuffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdKeyIds: string[] = [];
  const createdNotificationIds: string[] = [];
  const createdHotelIds: string[] = [];

  before(async () => {
    assert.ok(dbUrl, 'DATABASE_URL or DATABASE_URL_UNPOOLED must be configured for test:pg');
    await prisma.$queryRaw`SELECT 1 AS ok`;
    await lockHolder.$queryRaw`SELECT 1 AS ok`;
  });

  after(async () => {
    await prisma.notification
      .deleteMany({ where: { id: { in: createdNotificationIds } } })
      .catch(() => null);
    await prisma.rateHold
      .deleteMany({ where: { hotelId: { in: createdHotelIds } } })
      .catch(() => null);
    await prisma.inventoryAllotment
      .deleteMany({ where: { hotelId: { in: createdHotelIds } } })
      .catch(() => null);
    await prisma.hotel
      .deleteMany({ where: { id: { in: createdHotelIds } } })
      .catch(() => null);
    await prisma.portalAccessKey
      .deleteMany({ where: { id: { in: createdKeyIds } } })
      .catch(() => null);
    await prisma.driverProfile
      .deleteMany({ where: { userId: { in: createdUserIds } } })
      .catch(() => null);
    await prisma.organizationMembership
      .deleteMany({ where: { userId: { in: createdUserIds } } })
      .catch(() => null);
    await prisma.user
      .deleteMany({ where: { id: { in: createdUserIds } } })
      .catch(() => null);
    await prisma.organization
      .deleteMany({ where: { id: { in: createdOrgIds } } })
      .catch(() => null);
    await lockHolder.$disconnect();
    await getCronLockDb().$disconnect();
    await prisma.$disconnect();
    await appPrisma.$disconnect();
  });

  it('verifies Phase 1 PostgreSQL tables and columns were deployed via prisma migrate', async () => {
    const tables = (await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `) as Array<{ table_name: string }>;

    const tableNames = new Set(tables.map((t) => t.table_name));
    for (const requiredTable of [
      'Organization',
      'OrganizationMembership',
      'PortalAccessKey',
      'DriverPayout',
      'VendorSettlement',
      'Booking',
      'Notification',
    ]) {
      assert.equal(tableNames.has(requiredTable), true, `Missing PostgreSQL table ${requiredTable}`);
    }

    const portalKeyCols = (await prisma.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'PortalAccessKey'
    `) as Array<{ column_name: string }>;
    const colSet = new Set(portalKeyCols.map((c) => c.column_name));
    assert.equal(colSet.has('accessKeyHash'), true);
    assert.equal(colSet.has('organizationId'), true);
  });

  it('enforces NULL-safe unique Organization custom domains in PostgreSQL', async () => {
    const orgNull1 = await prisma.organization.create({
      data: {
        name: `PG Null Domain Org 1 ${runSuffix}`,
        slug: `pg-null-1-${runSuffix}`,
        domain: null,
      },
    });
    const orgNull2 = await prisma.organization.create({
      data: {
        name: `PG Null Domain Org 2 ${runSuffix}`,
        slug: `pg-null-2-${runSuffix}`,
        domain: null,
      },
    });
    createdOrgIds.push(orgNull1.id, orgNull2.id);

    const domainOrg1 = await prisma.organization.create({
      data: {
        name: `PG Custom Domain Org 1 ${runSuffix}`,
        slug: `pg-dom-1-${runSuffix}`,
        domain: `stays-${runSuffix}.kashmir-curators.example`,
      },
    });
    createdOrgIds.push(domainOrg1.id);

    await assert.rejects(
      async () => {
        await prisma.organization.create({
          data: {
            name: `PG Custom Domain Org Duplicate ${runSuffix}`,
            slug: `pg-dom-2-${runSuffix}`,
            domain: `stays-${runSuffix}.kashmir-curators.example`,
          },
        });
      },
      (err: any) => err?.code === 'P2002'
    );
  });

  it('enforces OrganizationMembership compound uniqueness and PortalAccessKey SHA-256 hash lookup/backfill', async () => {
    const org = await prisma.organization.create({
      data: {
        name: `PG Tenant ${runSuffix}`,
        slug: `pg-tenant-${runSuffix}`,
      },
    });
    createdOrgIds.push(org.id);

    const user = await prisma.user.create({
      data: {
        email: `pg-operator-${runSuffix}@example.com`,
        name: 'PG Operator',
        role: 'operations',
        organizationId: org.id,
      },
    });
    createdUserIds.push(user.id);

    const firstCreated = await syncUserOrganizationMembership(user.id, org.id, 'operations', prisma);
    assert.equal(firstCreated, true);
    const secondCreated = await syncUserOrganizationMembership(user.id, org.id, 'operations', prisma);
    assert.equal(secondCreated, false);

    await assert.rejects(
      async () => {
        await prisma.organizationMembership.create({
          data: {
            userId: user.id,
            organizationId: org.id,
            role: 'admin',
            status: 'ACTIVE',
          },
        });
      },
      (err: any) => err?.code === 'P2002'
    );

    const rawLegacyKey = `KC-HOSP-${runSuffix.slice(-6).toUpperCase()}`;
    const legacyKeyRow = await prisma.portalAccessKey.create({
      data: {
        portalType: 'HOSPITALITY',
        accessKey: rawLegacyKey,
        accessKeyHash: null,
        assignedName: 'PG Legacy Key Holder',
        organizationId: org.id,
        userId: user.id,
      },
    });
    createdKeyIds.push(legacyKeyRow.id);

    const resolved = await findPortalAccessKeyByRawKey(rawLegacyKey.toLowerCase(), prisma);
    assert.ok(resolved);
    assert.equal(resolved.id, legacyKeyRow.id);
    assert.equal(resolved.accessKeyHash, hashPortalAccessKey(rawLegacyKey));

    const persisted = await prisma.portalAccessKey.findUnique({ where: { id: legacyKeyRow.id } });
    assert.equal(persisted?.accessKeyHash, hashPortalAccessKey(rawLegacyKey));
  });

  it('derives parent organizationId and converges idempotently via backfillTenantSpine', async () => {
    const org = await prisma.organization.create({
      data: {
        name: `PG Backfill Tenant ${runSuffix}`,
        slug: `pg-backfill-${runSuffix}`,
      },
    });
    createdOrgIds.push(org.id);

    const driverUser = await prisma.user.create({
      data: {
        email: `pg-driver-${runSuffix}@example.com`,
        name: 'PG Driver',
        role: 'driver',
        organizationId: org.id,
      },
    });
    createdUserIds.push(driverUser.id);

    const driverProfile = await prisma.driverProfile.create({
      data: {
        userId: driverUser.id,
        licenseNumber: `JK01-${runSuffix.slice(-6)}`,
        vehicleRegNo: `JK01AB${runSuffix.slice(-4)}`,
        organizationId: null,
      },
    });

    const notification = await prisma.notification.create({
      data: {
        userId: driverUser.id,
        organizationId: null,
        title: 'PG Backfill Test',
        message: 'Verify parent organization derivation',
        type: 'info',
      },
    });
    createdNotificationIds.push(notification.id);

    const summary1 = await backfillTenantSpine(prisma);
    assert.ok(summary1.membershipsCreated >= 1);

    const updatedDriver = await prisma.driverProfile.findUnique({ where: { id: driverProfile.id } });
    const updatedNotification = await prisma.notification.findUnique({ where: { id: notification.id } });
    assert.equal(updatedDriver?.organizationId, org.id);
    assert.equal(updatedNotification?.organizationId, org.id);

    const summary2 = await backfillTenantSpine(prisma);
    assert.equal(summary2.membershipsCreated, 0);
    assert.equal(summary2.portalKeysHashed, 0);
    assert.equal(summary2.portalKeysScoped, 0);
    assert.deepEqual(summary2.updatedCounts, {});
  });

  it('skips contended cron work cleanly while PostgreSQL advisory lock is held by another session', async () => {
    const jobName = `pg-lock-${runSuffix}`;
    const lockKey = `kc-cron:${jobName}`;

    const acquireRows = (await lockHolder.$queryRaw`
      SELECT pg_try_advisory_lock(hashtext(${lockKey})) AS locked
    `) as Array<{ locked: boolean }>;
    assert.equal(acquireRows[0]?.locked, true);

    try {
      let ranWhileContended = false;
      const executed = await cronService.runWithAdvisoryLock(jobName, async () => {
        ranWhileContended = true;
      });
      assert.equal(executed, false);
      assert.equal(ranWhileContended, false);
    } finally {
      await lockHolder.$queryRaw`SELECT pg_advisory_unlock(hashtext(${lockKey}))`;
    }

    let ranAfterRelease = false;
    const executedAfterRelease = await cronService.runWithAdvisoryLock(jobName, async () => {
      ranAfterRelease = true;
    });
    assert.equal(executedAfterRelease, true);
    assert.equal(ranAfterRelease, true);
  });

  it('keeps a job exclusive across pooled calls and releases the lock on failure and success', async () => {
    const job = `pg-failure-${runSuffix}`;
    const probe = async () => {
      const [row] = await prisma.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(hashtext(${`kc-cron:${job}`})) AS locked
      `;
      return row.locked;
    };
    await assert.rejects(cronService.runWithAdvisoryLock(job, async () => {
      assert.equal(await probe(), false);
      assert.equal(await cronService.runWithAdvisoryLock(job, async () => assert.fail('duplicate job')), false);
      throw new Error('job interrupted');
    }), /job interrupted/);
    assert.equal(await probe(), true);
    assert.equal(await cronService.runWithAdvisoryLock(job, async () => {
      assert.equal(await probe(), false);
    }), true);
    assert.equal(await probe(), true);
  });

  it('verifies Phase 2 PostgreSQL tables/columns and serializes concurrent InventoryAllotment holds via FOR UPDATE', async () => {
    const tables = (await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `) as Array<{ table_name: string }>;
    const tableNames = new Set(tables.map((t) => t.table_name));
    assert.equal(tableNames.has('InventoryAllotment'), true, 'Missing InventoryAllotment table');
    assert.equal(tableNames.has('RateHold'), true, 'Missing RateHold table');

    const vlCols = (await prisma.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'VendorListing'
    `) as Array<{ column_name: string }>;
    const vlColSet = new Set(vlCols.map((c) => c.column_name));
    assert.equal(vlColSet.has('hotelId'), true);
    assert.equal(vlColSet.has('visibilityScope'), true);
    assert.equal(vlColSet.has('moderatedBy'), true);

    const buyerOrg = await prisma.organization.create({
      data: {
        name: `PG Buyer ${runSuffix}`,
        slug: `pg-buyer-${runSuffix}`,
      },
    });
    createdOrgIds.push(buyerOrg.id);

    const hotel = await prisma.hotel.create({
      data: {
        organizationId: buyerOrg.id,
        name: `PG Concurrent Hotel ${runSuffix}`,
        location: 'Gulmarg',
        starRating: 5,
        image: 'https://images.unsplash.com/photo-1566073771259-6a8506099945',
        description: 'Concurrency test property',
        pricePerNight: 16000,
        amenities: '[]',
        roomTypes: '["SUITE"]',
      },
    });
    createdHotelIds.push(hotel.id);

    const startDate = '2027-06-01';
    const endDate = '2027-06-03';
    await upsertSupplyAllotment({
      entityType: 'HOTEL',
      itemId: hotel.id,
      roomCategory: 'SUITE',
      organizationId: buyerOrg.id,
      startDate,
      endDate,
      totalUnits: 2,
      db: prisma,
    });

    // Race 5 concurrent rate holds for 2 available rooms across real Neon PostgreSQL connections
    const settled = await Promise.allSettled(
      Array.from({ length: 5 }, (_, idx) =>
        acquireSupplyHold({
          buyerOrgId: buyerOrg.id,
          entityType: 'HOTEL',
          itemId: hotel.id,
          roomCategory: 'SUITE',
          title: `PG Concurrent Hold #${idx}`,
          netRate: 14000,
          quantityHeld: 1,
          startDate,
          endDate,
          db: prisma,
        })
      )
    );

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    assert.equal(fulfilled.length, 2, `Expected exactly 2 concurrent holds to succeed, got ${fulfilled.length}`);
    assert.equal(rejected.length, 3, `Expected exactly 3 concurrent holds to be rejected, got ${rejected.length}`);
    for (const rej of rejected) {
      assert.equal(
        rej.reason instanceof InventoryConflictError || rej.reason?.code === 'INVENTORY_CONFLICT',
        true,
        `Expected InventoryConflictError, got ${rej.reason}`
      );
    }

    const allotmentsAfterRace = await prisma.inventoryAllotment.findMany({
      where: { hotelId: hotel.id },
    });
    assert.equal(allotmentsAfterRace.length, 2);
    for (const slot of allotmentsAfterRace) {
      assert.equal(slot.heldUnits, 2);
      assert.equal(slot.bookedUnits, 0);
    }
    await assert.rejects(upsertSupplyAllotment({
      entityType: 'HOTEL', itemId: hotel.id, roomCategory: 'SUITE', organizationId: buyerOrg.id,
      startDate, endDate, totalUnits: 1, db: prisma,
    }), InventoryConflictError);

    // Expire active holds and confirm heldUnits returns cleanly to 0
    await prisma.rateHold.updateMany({
      where: { hotelId: hotel.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const released = await expireStaleRateHolds(prisma, new Date(), hotel.id);
    assert.equal(released, 2);

    const allotmentsAfterExpiry = await prisma.inventoryAllotment.findMany({
      where: { hotelId: hotel.id },
    });
    for (const slot of allotmentsAfterExpiry) {
      assert.equal(slot.heldUnits, 0);
    }
  });

  it('verifies Phase 3 PostgreSQL tables and enforces tenant SiteContent, MetaPageBinding & WebhookEventLog constraints', async () => {
    const tables = (await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `) as Array<{ table_name: string }>;
    const tableNames = new Set(tables.map((t) => t.table_name));
    assert.equal(tableNames.has('MetaPageBinding'), true, 'Missing MetaPageBinding table');
    assert.equal(tableNames.has('WebhookEventLog'), true, 'Missing WebhookEventLog table');

    const orgA = await prisma.organization.create({
      data: { name: `PG Storefront A ${runSuffix}`, slug: `pg-sf-a-${runSuffix}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: `PG Storefront B ${runSuffix}`, slug: `pg-sf-b-${runSuffix}` },
    });
    createdOrgIds.push(orgA.id, orgB.id);

    // SiteContent allows identical sectionKey ('hero') across two organizations cleanly
    await prisma.siteContent.create({
      data: { organizationId: orgA.id, sectionKey: 'hero', title: 'Hero A', content: {} },
    });
    await prisma.siteContent.create({
      data: { organizationId: orgB.id, sectionKey: 'hero', title: 'Hero B', content: {} },
    });
    await assert.rejects(
      async () => {
        await prisma.siteContent.create({
          data: { organizationId: orgA.id, sectionKey: 'hero', title: 'Dup A', content: {} },
        });
      },
      (err: any) => err?.code === 'P2002'
    );

    // WebhookEventLog (provider, externalEventId) rejects duplicate event replays at DB level
    const extId = `leadgen_pg_${runSuffix}`;
    await prisma.webhookEventLog.create({
      data: {
        provider: 'META_LEADGEN',
        externalEventId: extId,
        organizationId: orgA.id,
        payloadHash: 'abc123',
        status: 'PROCESSED',
      },
    });
    await assert.rejects(
      async () => {
        await prisma.webhookEventLog.create({
          data: {
            provider: 'META_LEADGEN',
            externalEventId: extId,
            organizationId: orgA.id,
            payloadHash: 'abc123',
            status: 'RECEIVED',
          },
        });
      },
      (err: any) => err?.code === 'P2002'
    );

    // Cleanup Phase 3 fixtures cleanly
    await prisma.webhookEventLog.deleteMany({ where: { externalEventId: extId } }).catch(() => null);
    await prisma.siteContent.deleteMany({ where: { organizationId: { in: [orgA.id, orgB.id] } } }).catch(() => null);
  });

  it('verifies Phase 4 PostgreSQL tables and enforces WishlistItem, HomepageCollection & InquiryQuote constraints', async () => {
    const tables = (await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `) as Array<{ table_name: string }>;
    const tableNames = new Set(tables.map((t) => t.table_name));
    assert.equal(tableNames.has('HomepageCollection'), true, 'Missing HomepageCollection table');
    assert.equal(tableNames.has('WishlistItem'), true, 'Missing WishlistItem table');
    assert.equal(tableNames.has('InquiryQuote'), true, 'Missing InquiryQuote table');
    assert.equal(tableNames.has('MarketplaceEvent'), true, 'Missing MarketplaceEvent table');

    const p = prisma as any;
    const org = await prisma.organization.create({
      data: { name: `PG Marketplace Org ${runSuffix}`, slug: `pg-mp-org-${runSuffix}` },
    });
    createdOrgIds.push(org.id);

    const user = await prisma.user.create({
      data: { email: `pg-mp-user-${runSuffix}@example.com`, name: 'PG Tourist', role: 'user' },
    });
    createdUserIds.push(user.id);

    const col = await p.homepageCollection.create({
      data: {
        slug: `pg-collection-${runSuffix}`,
        title: 'Winter Highlights',
        sectionType: 'SEASONAL_BANNER',
        organizationId: org.id,
        configJson: { season: 'Winter' },
      },
    });
    assert.ok(col.id);

    await p.wishlistItem.create({
      data: { userId: user.id, itemType: 'PACKAGE', itemId: `pkg-pg-${runSuffix}` },
    });
    await assert.rejects(
      async () => {
        await p.wishlistItem.create({
          data: { userId: user.id, itemType: 'PACKAGE', itemId: `pkg-pg-${runSuffix}` },
        });
      },
      (err: any) => err?.code === 'P2002'
    );

    const inq = await prisma.inquiry.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        customerName: 'PG Tourist',
        email: `pg-mp-user-${runSuffix}@example.com`,
        phone: '+919900112233',
        destination: 'Gulmarg',
        duration: '4N',
        travelers: '2 Adults',
        budget: '40000',
        accommodation: 'Luxury',
      },
    });
    const quote = await p.inquiryQuote.create({
      data: {
        inquiryId: inq.id,
        organizationId: org.id,
        title: 'Verified Winter Quote',
        priceInr: '42500.50',
      },
    });
    assert.equal(Number(quote.priceInr), 42500.5);

    await p.marketplaceEvent.create({
      data: {
        eventType: 'SEARCH',
        sessionHash: `hash-${runSuffix}`,
        userId: user.id,
        organizationId: org.id,
        consentGranted: true,
        metadataJson: { destination: 'Gulmarg' },
      },
    });

    await p.inquiryQuote.deleteMany({ where: { id: quote.id } }).catch(() => null);
    await prisma.inquiry.deleteMany({ where: { id: inq.id } }).catch(() => null);
    await p.wishlistItem.deleteMany({ where: { userId: user.id } }).catch(() => null);
    await p.homepageCollection.deleteMany({ where: { id: col.id } }).catch(() => null);
  });
});
