import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import appPrisma from '../../src/lib/prisma';
import { cronService } from '../../src/services/cronService';
import { findPortalAccessKeyByRawKey, hashPortalAccessKey } from '../../src/lib/portalKeyUtils';
import { backfillTenantSpine, syncUserOrganizationMembership } from '../../src/lib/tenantBackfill';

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
  const prisma = new PrismaClient();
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

  before(async () => {
    assert.ok(dbUrl, 'DATABASE_URL or DATABASE_URL_UNPOOLED must be configured for test:pg');
    await prisma.$queryRaw`SELECT 1 AS ok`;
    await lockHolder.$queryRaw`SELECT 1 AS ok`;
  });

  after(async () => {
    await prisma.notification
      .deleteMany({ where: { id: { in: createdNotificationIds } } })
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
});
