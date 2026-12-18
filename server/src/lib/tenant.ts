import { Request } from 'express';
import prisma from './prisma';
import { isPlatformCanonicalHost, normalizeHostname } from './storefrontUrl';

export type TenantType = 'AGENCY' | 'HOTEL_OPERATOR' | 'FLEET_PROVIDER' | 'DMC_PLATFORM';

const storefrontHostCache = new Map<string, { orgId: string | null; slug: string | null; expiresAt: number }>();

export function invalidateStorefrontHostCache(hostOrDomain?: string | null) {
  if (!hostOrDomain) {
    storefrontHostCache.clear();
    return;
  }
  storefrontHostCache.delete(normalizeHostname(hostOrDomain));
}

export async function resolveVerifiedStorefrontHost(
  rawHost?: string | null
): Promise<{ orgId: string; slug: string | null } | null> {
  const host = normalizeHostname(rawHost);
  if (!host || isPlatformCanonicalHost(host)) {
    return null;
  }

  const cached = storefrontHostCache.get(host);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.orgId ? { orgId: cached.orgId, slug: cached.slug } : null;
  }

  try {
    const org = await prisma.organization.findFirst({
      where: {
        domain: { equals: host, mode: 'insensitive' },
        domainVerifiedAt: { not: null },
        status: 'ACTIVE',
      },
      select: { id: true, slug: true },
    });

    const entry = {
      orgId: org?.id || null,
      slug: org?.slug || null,
      expiresAt: Date.now() + 60_000,
    };
    storefrontHostCache.set(host, entry);
    return org?.id ? { orgId: org.id, slug: org.slug || null } : null;
  } catch {
    return null;
  }
}

export interface TenantContext {
  id: string;
  name: string;
  slug: string;
  type: TenantType;
  status: string;
  tier: string;
}

export const DEFAULT_TENANT_ID = 'kc-primary-dmc';
export const DEFAULT_TENANT_SLUG = 'kashmir-curators';
export const DEFAULT_TENANT_NAME = 'Kashmir Curators Core Operating System';

export const DEFAULT_TENANT: TenantContext = {
  id: DEFAULT_TENANT_ID,
  name: DEFAULT_TENANT_NAME,
  slug: DEFAULT_TENANT_SLUG,
  type: 'DMC_PLATFORM',
  status: 'ACTIVE',
  tier: 'ENTERPRISE'
};

/**
 * Ensures the primary default organization exists in the database.
 * Non-blocking, completely safe fallback for existing systems.
 */
export async function ensureDefaultOrganization(): Promise<TenantContext> {
  try {
    const existing = await prisma.organization.findUnique({
      where: { slug: DEFAULT_TENANT_SLUG }
    });

    if (existing) {
      return {
        id: existing.id,
        name: existing.name,
        slug: existing.slug,
        type: existing.type as TenantType,
        status: existing.status,
        tier: existing.tier
      };
    }

    const created = await prisma.organization.upsert({
      where: { slug: DEFAULT_TENANT_SLUG },
      update: {},
      create: {
        id: DEFAULT_TENANT_ID,
        name: DEFAULT_TENANT_NAME,
        slug: DEFAULT_TENANT_SLUG,
        type: 'DMC_PLATFORM',
        status: 'ACTIVE',
        tier: 'ENTERPRISE',
        email: 'operations@kashmircurators.com',
        phone: '+91 99066 88123',
        city: 'Srinagar',
        state: 'Jammu & Kashmir',
        settings: JSON.stringify({
          features: {
            b2bNetwork: true,
            hotelCrs: true,
            fleetDispatch: true,
            instantSettlement: true
          }
        })
      }
    });

    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      type: created.type as TenantType,
      status: created.status,
      tier: created.tier
    };
  } catch (err: any) {
    // If table doesn't have migration yet or offline, gracefully return in-memory default
    console.warn('[TenantLayer] Using in-memory default organization fallback:', err.message);
    return DEFAULT_TENANT;
  }
}

export function isPlatformPrivilegedUser(user?: { role?: string | null; organizationId?: string | null } | null): boolean {
  const userRole = String(user?.role || '').toLowerCase();
  const userOrgId = user?.organizationId ? String(user.organizationId) : null;
  return (userRole === 'admin' || userRole === 'operations') && (!userOrgId || userOrgId === DEFAULT_TENANT_ID);
}

/**
 * Extracts and normalizes tenant context from incoming requests.
 * SECURITY:
 * - Only platform-level privileged roles (admin/operations not bound to an external org) may switch tenant via headers.
 * - Authenticated users bound to an organizationId (including org-scoped admins) are strictly locked to their own organizationId.
 * - Public / unbound requests ALWAYS resolve to DEFAULT_TENANT_ID and never accept arbitrary x-tenant-id headers.
 */
export function extractTenantId(req: Request & { user?: any }): string | null {
  const rawHeader = (
    (req.headers['x-tenant-id'] as string) ||
    (req.headers['x-organization-id'] as string) ||
    ''
  ).trim();

  const headerTenant = rawHeader && rawHeader !== 'null' && rawHeader !== 'undefined' ? rawHeader : null;
  const userOrgId = req.user?.organizationId ? String(req.user.organizationId) : null;
  const memberOrgIds: string[] = Array.isArray(req.user?.memberOrganizationIds)
    ? req.user.memberOrganizationIds.map((id: any) => String(id))
    : [];

  if (isPlatformPrivilegedUser(req.user)) {
    if (headerTenant) return headerTenant;
    return userOrgId === DEFAULT_TENANT_ID ? DEFAULT_TENANT_ID : null;
  }

  // Multi-organization verified members may switch explicitly between their authorized organizations
  if (headerTenant && memberOrgIds.includes(headerTenant)) {
    return headerTenant;
  }

  // Tenant-bound non-platform users CANNOT spoof cross-tenant headers
  if (userOrgId) {
    return userOrgId;
  }

  return DEFAULT_TENANT_ID;
}

/**
 * Helper to compose a tenant condition onto an existing Prisma `where` object via `AND`
 * so existing `where.OR` search/role filters are NEVER overwritten.
 */
function appendAndFilter<T extends Record<string, any>>(where: T, condition: Record<string, any>): T {
  const existingAnd = Array.isArray(where.AND)
    ? where.AND
    : where.AND
      ? [where.AND]
      : [];

  return {
    ...where,
    AND: [...existingAnd, condition]
  };
}

/**
 * Builds a safe Prisma WHERE clause modifier for shared catalog tables (e.g. hotels, cabs)
 * preserving visibility of core legacy catalog items (organizationId: null).
 * If tenantId is null (platform admin/operations), no tenant filter is imposed.
 */
export function withTenantScope<T extends Record<string, any>>(where: T, tenantId: string | null | undefined): T {
  if (!tenantId) {
    return where;
  }

  return appendAndFilter(where, {
    OR: [
      { organizationId: tenantId },
      { organizationId: null }
    ]
  });
}

/**
 * Strict tenant scoping for private operational & PII tables (bookings, inquiries, reservations, CRM).
 * Non-default tenants ONLY see rows explicitly owned by their organizationId (zero legacy null leak).
 * Primary platform tenant (DEFAULT_TENANT_ID) sees its own rows plus unmigrated legacy null rows.
 */
export function withStrictTenantScope<T extends Record<string, any>>(where: T, tenantId: string | null | undefined): T {
  if (!tenantId) {
    return where;
  }

  if (tenantId !== DEFAULT_TENANT_ID) {
    return appendAndFilter(where, { organizationId: tenantId });
  }

  return appendAndFilter(where, {
    OR: [
      { organizationId: DEFAULT_TENANT_ID },
      { organizationId: null }
    ]
  });
}

/**
 * Verifies whether the current request is permitted to access/mutate a record belonging to `recordOrgId`.
 */
export function canAccessTenantRecord(
  req: Request & { user?: any; tenantId?: string | null },
  recordOrgId: string | null | undefined
): boolean {
  const effectiveTenantId = req.tenantId !== undefined ? req.tenantId : extractTenantId(req);

  // Platform admin/ops with no tenant header override has cross-tenant access
  if (isPlatformPrivilegedUser(req.user) && !effectiveTenantId) {
    return true;
  }

  if (
    recordOrgId &&
    Array.isArray(req.user?.memberOrganizationIds) &&
    req.user.memberOrganizationIds.map(String).includes(String(recordOrgId))
  ) {
    return !effectiveTenantId || effectiveTenantId === recordOrgId;
  }

  if (!recordOrgId) {
    // Legacy null-org record: accessible only to platform admin/ops or primary DEFAULT_TENANT_ID
    return !effectiveTenantId || effectiveTenantId === DEFAULT_TENANT_ID;
  }

  return recordOrgId === effectiveTenantId;
}

/**
 * Resolves organizationId to stamp on newly created records.
 */
export function resolveWriteTenantId(
  req: Request & { user?: any; tenantId?: string | null; body?: any }
): string | null {
  const isPlatformPrivileged = isPlatformPrivilegedUser(req.user);

  if (isPlatformPrivileged && req.body?.organizationId) {
    return String(req.body.organizationId);
  }
  if (req.user?.organizationId) {
    return String(req.user.organizationId);
  }
  if (req.tenantId) {
    return String(req.tenantId);
  }
  return isPlatformPrivileged ? null : DEFAULT_TENANT_ID;
}

/**
 * Encodes tenant scoping onto Notification.userId without altering schema.
 * Non-default tenants tag notifications with `tenant:<orgId>`.
 */
export function buildTenantNotificationUserId(tenantId?: string | null): string | null {
  if (tenantId && tenantId !== DEFAULT_TENANT_ID) {
    return `tenant:${tenantId}`;
  }
  return null;
}

export function buildNotificationTenantWhere(req: Request & { user?: any; tenantId?: string | null }): Record<string, any> {
  const userRole = String(req.user?.role || '').toLowerCase();
  const effectiveTenantId = req.tenantId !== undefined ? req.tenantId : extractTenantId(req);

  if ((userRole === 'admin' || userRole === 'operations') && !effectiveTenantId) {
    return {};
  }

  const orClauses: any[] = [];
  if (req.user?.id) {
    orClauses.push({ userId: String(req.user.id) });
  }

  if (!effectiveTenantId || effectiveTenantId === DEFAULT_TENANT_ID) {
    orClauses.push({ userId: null }, { userId: `tenant:${DEFAULT_TENANT_ID}` });
  } else {
    orClauses.push({ userId: `tenant:${effectiveTenantId}` });
  }

  return { OR: orClauses };
}

export function canAccessNotificationRecord(
  req: Request & { user?: any; tenantId?: string | null },
  notifUserId: string | null | undefined
): boolean {
  const userRole = String(req.user?.role || '').toLowerCase();
  const effectiveTenantId = req.tenantId !== undefined ? req.tenantId : extractTenantId(req);

  if ((userRole === 'admin' || userRole === 'operations') && !effectiveTenantId) {
    return true;
  }

  if (notifUserId && req.user?.id && String(notifUserId) === String(req.user.id)) {
    return true;
  }

  if (!notifUserId || notifUserId === `tenant:${DEFAULT_TENANT_ID}`) {
    return !effectiveTenantId || effectiveTenantId === DEFAULT_TENANT_ID;
  }

  if (String(notifUserId).startsWith('tenant:')) {
    return String(notifUserId) === `tenant:${effectiveTenantId}`;
  }

  return false;
}
