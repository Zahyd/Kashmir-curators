import { randomBytes } from 'crypto';
import prisma from './prisma';
import { hashPortalAccessKey } from './portalKeyUtils';
import { DEFAULT_TENANT_ID, ensureDefaultOrganization } from './tenant';

export interface TenantBackfillSummary {
  defaultOrganizationId: string;
  membershipsCreated: number;
  portalKeysHashed: number;
  portalKeysScoped: number;
  updatedCounts: Record<string, number>;
}

/**
 * Ensures an active OrganizationMembership row mirrors the user's primary organization assignment.
 */
export async function syncUserOrganizationMembership(
  userId: string,
  organizationId: string | null | undefined,
  role = 'member',
  db: any = prisma
): Promise<boolean> {
  if (!userId || !organizationId || !db?.organizationMembership) {
    return false;
  }
  const normalizedRole = String(role || 'member').trim().toLowerCase() || 'member';
  const existing = await db.organizationMembership
    .findUnique({
      where: { userId_organizationId: { userId, organizationId } },
    })
    .catch(() => null);

  if (existing) {
    if (existing.role !== normalizedRole || existing.status !== 'ACTIVE' || !existing.isDefault) {
      await db.organizationMembership.update({
        where: { id: existing.id },
        data: { role: normalizedRole, status: 'ACTIVE', isDefault: true },
      });
    }
    return false;
  }

  await db.organizationMembership.create({
    data: {
      userId,
      organizationId,
      role: normalizedRole,
      status: 'ACTIVE',
      isDefault: true,
    },
  });
  return true;
}

/**
 * Idempotently backfills OrganizationMembership rows, PortalAccessKey SHA-256 digests,
 * blank domain cleanups, and legacy NULL organizationId foreign keys across operational tables.
 */
export async function backfillTenantSpine(db: any = prisma): Promise<TenantBackfillSummary> {
  await ensureDefaultOrganization();

  const updatedCounts: Record<string, number> = {};
  let membershipsCreated = 0;
  let portalKeysHashed = 0;
  let portalKeysScoped = 0;

  // 1. Clean blank organization domains so unique constraint handles NULLs safely
  const blankDomains = await db.organization.findMany({ where: { domain: '' }, select: { id: true } }).catch(() => []);
  for (const org of blankDomains) {
    await db.organization.update({ where: { id: org.id }, data: { domain: null } });
  }

  // 2. Backfill OrganizationMembership from Users with an organizationId
  const orgUsers = await db.user
    .findMany({
      where: { organizationId: { not: null } },
      select: { id: true, organizationId: true, role: true },
    })
    .catch(() => []);

  for (const u of orgUsers) {
    if (u.organizationId) {
      const created = await syncUserOrganizationMembership(u.id, u.organizationId, u.role || 'member', db);
      if (created) membershipsCreated += 1;
    }
  }

  // 3. Backfill PortalAccessKey.accessKeyHash and PortalAccessKey.organizationId
  const allPortalKeys = await db.portalAccessKey.findMany().catch(() => []);
  for (const keyRow of allPortalKeys) {
    const patch: Record<string, any> = {};
    if (keyRow.accessKey && !keyRow.accessKeyHash) {
      patch.accessKeyHash = hashPortalAccessKey(keyRow.accessKey);
      portalKeysHashed += 1;
    }
    if (!keyRow.organizationId) {
      if (keyRow.userId) {
        const linkedUser = await db.user
          .findUnique({ where: { id: keyRow.userId }, select: { organizationId: true } })
          .catch(() => null);
        patch.organizationId = linkedUser?.organizationId || DEFAULT_TENANT_ID;
      } else {
        patch.organizationId = DEFAULT_TENANT_ID;
      }
      portalKeysScoped += 1;
    }
    if (Object.keys(patch).length > 0) {
      await db.portalAccessKey.update({ where: { id: keyRow.id }, data: patch });
    }
  }

  // 4. Derive parent organizationId before defaulting to DEFAULT_TENANT_ID
  const backfillFromParent = async (
    modelName: string,
    resolver: (row: any) => Promise<string | null>
  ) => {
    const delegate = db[modelName];
    if (!delegate) return;
    const rows = await delegate.findMany({ where: { organizationId: null } }).catch(() => []);
    let count = 0;
    for (const row of rows) {
      const derivedOrg = (await resolver(row).catch(() => null)) || DEFAULT_TENANT_ID;
      await delegate.update({ where: { id: row.id }, data: { organizationId: derivedOrg } }).catch(() => null);
      count += 1;
    }
    if (count > 0) {
      updatedCounts[modelName] = (updatedCounts[modelName] || 0) + count;
    }
  };

  const getUserOrg = async (userId?: string | null): Promise<string | null> => {
    if (!userId) return null;
    const u = await db.user.findUnique({ where: { id: userId }, select: { organizationId: true } }).catch(() => null);
    return u?.organizationId || null;
  };
  const getInquiryOrg = async (inquiryId?: string | null): Promise<string | null> => {
    if (!inquiryId) return null;
    const inq = await db.inquiry.findUnique({ where: { id: inquiryId }, select: { organizationId: true } }).catch(() => null);
    return inq?.organizationId || null;
  };
  const getHotelOrg = async (hotelId?: string | null): Promise<string | null> => {
    if (!hotelId) return null;
    const h = await db.hotel.findUnique({ where: { id: hotelId }, select: { organizationId: true } }).catch(() => null);
    return h?.organizationId || null;
  };
  const getHotelResOrg = async (resId?: string | null): Promise<string | null> => {
    if (!resId) return null;
    const hr = await db.hotelReservation.findUnique({ where: { id: resId }, select: { organizationId: true, hotelId: true } }).catch(() => null);
    return hr?.organizationId || (await getHotelOrg(hr?.hotelId));
  };
  const getDriverProfileOrg = async (dpId?: string | null): Promise<string | null> => {
    if (!dpId) return null;
    const dp = await db.driverProfile.findUnique({ where: { id: dpId }, select: { organizationId: true, userId: true } }).catch(() => null);
    return dp?.organizationId || (await getUserOrg(dp?.userId));
  };

  await backfillFromParent('agentProfile', (r) => getUserOrg(r.userId));
  await backfillFromParent('driverProfile', (r) => getUserOrg(r.userId));
  await backfillFromParent('supplier', (r) => getUserOrg(r.userId));
  await backfillFromParent('vendorListing', (r) => getUserOrg(r.vendorId));
  await backfillFromParent('vendorSettlement', (r) => getHotelOrg(r.hotelId));
  await backfillFromParent('driverPayout', (r) => getDriverProfileOrg(r.driverProfileId));
  await backfillFromParent('driverSosAlert', (r) => getDriverProfileOrg(r.driverProfileId));
  await backfillFromParent('cabDispatchOffer', async (r) => {
    if (r.reservationId) {
      const cr = await db.cabReservation.findUnique({ where: { id: r.reservationId }, select: { organizationId: true } }).catch(() => null);
      if (cr?.organizationId) return cr.organizationId;
    }
    return getDriverProfileOrg(r.driverProfileId);
  });
  await backfillFromParent('leadActivity', (r) => getInquiryOrg(r.inquiryId));
  await backfillFromParent('leadNote', (r) => getInquiryOrg(r.inquiryId));
  await backfillFromParent('followUpReminder', (r) => getInquiryOrg(r.inquiryId));
  await backfillFromParent('whatsAppMessage', (r) => getInquiryOrg(r.inquiryId));
  await backfillFromParent('inquiryDocument', (r) => getInquiryOrg(r.inquiryId));
  await backfillFromParent('emailDispatchRecord', (r) => getHotelResOrg(r.reservationId));
  await backfillFromParent('inboundEmailLog', (r) => getHotelResOrg(r.reservationId));
  await backfillFromParent('aiAgentActionLog', (r) => getHotelResOrg(r.reservationId));
  await backfillFromParent('customerSearchIntent', async (r) => (await getInquiryOrg(r.inquiryId)) || getUserOrg(r.userId));
  await backfillFromParent('auditLog', (r) => getUserOrg(r.userId));
  await backfillFromParent('notification', (r) => getUserOrg(r.userId));
  await backfillFromParent('transactionLedger', async (r) => {
    const b = await db.booking.findUnique({ where: { id: r.bookingId }, select: { organizationId: true } }).catch(() => null);
    return b?.organizationId || getInquiryOrg(r.bookingId);
  });
  await backfillFromParent('disruptionImpact', async (r) => {
    if (r.bookingId) {
      const b = await db.booking.findUnique({ where: { id: r.bookingId }, select: { organizationId: true } }).catch(() => null);
      if (b?.organizationId) return b.organizationId;
    }
    return getInquiryOrg(r.inquiryId);
  });
  await backfillFromParent('employeeAttendance', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('employeeSession', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('package', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('siteContent', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('blogPost', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('curator', async () => DEFAULT_TENANT_ID);
  await backfillFromParent('seasonalCampaign', async () => DEFAULT_TENANT_ID);

  // 5. Phase 2: Backfill missing secureToken on legacy HotelReservation rows
  if (db.hotelReservation?.findMany) {
    const legacyRes = await db.hotelReservation.findMany({ where: { secureToken: null } }).catch(() => []);
    for (const row of legacyRes) {
      await db.hotelReservation
        .update({ where: { id: row.id }, data: { secureToken: randomBytes(16).toString('hex') } })
        .catch(() => null);
      updatedCounts.hotelReservationSecureToken = (updatedCounts.hotelReservationSecureToken || 0) + 1;
    }
  }

  return {
    defaultOrganizationId: DEFAULT_TENANT_ID,
    membershipsCreated,
    portalKeysHashed,
    portalKeysScoped,
    updatedCounts,
  };
}
