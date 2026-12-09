import prisma from './prisma';
import { realtimeBus } from './realtimeBus';
import {
  ADMIN_DASHBOARD_ROLES,
  SALES_PORTAL_ROLES,
  isStaffRole,
  normalizeRole,
} from './roleUtils';

export type PortalKey = 'agent' | 'hospitality' | 'driver' | 'vendor' | 'sales' | 'admin';

export interface PortalResolution {
  portal: PortalKey;
  allowed: boolean;
  destination: string;
  landingRoute: string;
  dashboardRoute: string;
  status: string;
  reason: string;
  ctaLabel: string;
  badgeText?: string;
}

export interface PortalAccessContext {
  userId: string;
  role: string;
  employeeCode?: string | null;
  accountType:
    | 'ADMIN'
    | 'STAFF'
    | 'PARTNER_AGENT'
    | 'PARTNER_HOSPITALITY'
    | 'PARTNER_CHAUFFEUR'
    | 'PARTNER_VENDOR'
    | 'CUSTOMER';
  badgeLabel: string;
  isMultiRoleAdmin: boolean;
  permissions: string[];
  organization: {
    id: string;
    name: string;
    slug?: string;
    type: string;
    tier: string;
    status: string;
  } | null;
  partnerProfiles: {
    agent: {
      profileId: string | null;
      applicationId: string | null;
      applicationRef: string | null;
      companyName: string | null;
      agentCode: string | null;
      plan: string | null;
      status: string;
      organizationId: string | null;
      adminRemarks: string | null;
    } | null;
    driver: {
      profileId: string;
      licenseNumber: string;
      vehicleRegNo: string;
      approvalStatus: string;
      dutyStatus: string;
      rejectionReason: string | null;
    } | null;
    supplier: {
      supplierId: string | null;
      companyName: string | null;
      type: string | null;
      status: string;
      location?: string | null;
      remarks?: string | null;
      verifiedListings: number;
      pendingListings: number;
    } | null;
  };
  activePortalKeys: Array<{
    portalType: string;
    propertyScope: string;
    status: string;
    accessKeyPrefix: string;
  }>;
  portals: Record<PortalKey, PortalResolution>;
  resolvedAt: string;
}

const HOSPITALITY_ALLOWED_ROLES = new Set([
  'admin',
  'director',
  'operations',
  'hospitality',
  'hotel',
  'reception',
  'finance',
  'sales',
  'sales_manager',
  'sales_executive',
]);

function normalizePartnerStatus(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  return s || 'NONE';
}

export async function computePortalAccessForIdentity(
  identity: {
    id?: string | null;
    email?: string | null;
    role?: string | null;
    employeeCode?: string | null;
    code?: string | null;
    organizationId?: string | null;
    portalType?: string | null;
    accessKey?: string | null;
  },
  db: any = prisma
): Promise<PortalAccessContext> {
  const userId = String(identity?.id || '').trim();
  const dbUser = userId
    ? await db.user
        .findUnique({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            employeeCode: true,
            organizationId: true,
          },
        })
        .catch(() => null)
    : null;

  const effectiveRole = normalizeRole(dbUser?.role || identity?.role || 'user') || 'user';
  const effectiveEmail = String(dbUser?.email || identity?.email || '')
    .trim()
    .toLowerCase();
  const effectiveEmployeeCode = dbUser?.employeeCode || identity?.employeeCode || identity?.code || null;
  const effectiveOrgId = dbUser?.organizationId || identity?.organizationId || null;

  const [
    agentProfile,
    latestAgencyApp,
    driverProfile,
    supplierRec,
    vendorListings,
    activePortalKeys,
    organization,
  ] = await Promise.all([
    userId ? db.agentProfile.findUnique({ where: { userId } }).catch(() => null) : Promise.resolve(null),
    userId || effectiveEmail
      ? db.agencyApplication
          .findFirst({
            where: {
              OR: [
                ...(userId ? [{ userId }] : []),
                ...(effectiveEmail ? [{ email: effectiveEmail }] : []),
              ],
            },
            orderBy: { createdAt: 'desc' },
          })
          .catch(() => null)
      : Promise.resolve(null),
    userId ? db.driverProfile.findUnique({ where: { userId } }).catch(() => null) : Promise.resolve(null),
    userId || effectiveEmail
      ? db.supplier
          .findFirst({
            where: {
              OR: [
                ...(userId ? [{ userId }] : []),
                ...(effectiveEmail ? [{ email: effectiveEmail }] : []),
              ],
            },
          })
          .catch(() => null)
      : Promise.resolve(null),
    userId ? db.vendorListing.findMany({ where: { vendorId: userId } }).catch(() => []) : Promise.resolve([]),
    userId && db.portalAccessKey
      ? db.portalAccessKey
          .findMany({
            where: { userId, status: 'ACTIVE' },
          })
          .catch(() => [])
      : Promise.resolve([]),
    effectiveOrgId
      ? db.organization
          .findUnique({
            where: { id: effectiveOrgId },
            select: { id: true, name: true, slug: true, type: true, tier: true, status: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const now = new Date();
  const validPortalKeys = (Array.isArray(activePortalKeys) ? activePortalKeys : []).filter(
    (k: any) => k.status === 'ACTIVE' && (!k.expiresAt || new Date(k.expiresAt) > now)
  );
  const portalKeyTypes = new Set(validPortalKeys.map((k: any) => String(k.portalType || '').toUpperCase()));
  if (identity?.portalType) {
    portalKeyTypes.add(String(identity.portalType).toUpperCase());
  }

  // 1. Agent capability & lifecycle resolution
  const rawAgentProfileStatus = normalizePartnerStatus(agentProfile?.status);
  const rawAgencyAppStatus = normalizePartnerStatus(latestAgencyApp?.status);
  const resolvedAgentStatus =
    rawAgentProfileStatus !== 'NONE'
      ? rawAgentProfileStatus
      : rawAgencyAppStatus !== 'NONE'
        ? rawAgencyAppStatus
        : 'NONE';

  const isAdminOrOps = effectiveRole === 'admin' || effectiveRole === 'director' || effectiveRole === 'operations';
  const hasExplicitNonApprovedApp =
    rawAgencyAppStatus !== 'NONE' &&
    rawAgencyAppStatus !== 'APPROVED' &&
    rawAgentProfileStatus !== 'APPROVED';
  const hasApprovedAgentProfile =
    rawAgentProfileStatus === 'APPROVED' ||
    (effectiveRole === 'agent' && rawAgentProfileStatus === 'NONE' && !hasExplicitNonApprovedApp);

  const agentAllowed =
    isAdminOrOps || (effectiveRole === 'agent' && hasApprovedAgentProfile);

  // 2. Hospitality capability resolution
  const hospitalityAllowed =
    HOSPITALITY_ALLOWED_ROLES.has(effectiveRole) || portalKeyTypes.has('HOSPITALITY');

  // 3. Driver / Chauffeur capability resolution
  const rawDriverApproval = normalizePartnerStatus(driverProfile?.approvalStatus);
  const driverAllowed =
    isAdminOrOps ||
    portalKeyTypes.has('DRIVER') && rawDriverApproval !== 'REJECTED' && rawDriverApproval !== 'SUSPENDED' ||
    (effectiveRole === 'driver' && rawDriverApproval === 'APPROVED');

  // 4. Vendor / Supplier capability resolution
  const verifiedListings = (Array.isArray(vendorListings) ? vendorListings : []).filter(
    (l: any) => String(l.verificationStatus || '').toUpperCase() === 'VERIFIED'
  ).length;
  const pendingListings = (Array.isArray(vendorListings) ? vendorListings : []).filter(
    (l: any) => String(l.verificationStatus || '').toUpperCase() === 'PENDING'
  ).length;
  const rejectedListings = (Array.isArray(vendorListings) ? vendorListings : []).filter(
    (l: any) => String(l.verificationStatus || '').toUpperCase() === 'REJECTED'
  ).length;
  const isSupplierRole = effectiveRole === 'supplier' || effectiveRole === 'vendor';
  const explicitSupplierStatus = normalizePartnerStatus((supplierRec as any)?.verificationStatus);
  const supplierStatus = supplierRec
    ? explicitSupplierStatus !== 'NONE'
      ? explicitSupplierStatus
      : verifiedListings > 0 || isSupplierRole
        ? rejectedListings > 0 && verifiedListings === 0 && pendingListings === 0
          ? 'REJECTED'
          : pendingListings > 0 && verifiedListings === 0 && !isSupplierRole
            ? 'PENDING'
            : isSupplierRole || verifiedListings > 0
              ? 'VERIFIED'
              : 'PENDING'
        : 'PENDING'
    : pendingListings > 0
      ? 'PENDING'
      : 'NONE';

  const vendorAllowed =
    isAdminOrOps ||
    (isSupplierRole && !['PENDING', 'UNDER_REVIEW', 'REJECTED', 'SUSPENDED', 'REVOKED'].includes(supplierStatus)) ||
    (portalKeyTypes.has('VENDOR') && !['REJECTED', 'SUSPENDED', 'REVOKED'].includes(supplierStatus));

  // 5. Internal Sales & Admin capabilities
  const salesAllowed = (SALES_PORTAL_ROLES as readonly string[]).includes(effectiveRole);
  const adminAllowed = (ADMIN_DASHBOARD_ROLES as readonly string[]).includes(effectiveRole);

  // 6. Account type, badge & fine-grained permissions
  let accountType: PortalAccessContext['accountType'] = 'CUSTOMER';
  let badgeLabel = 'Explorer';
  if (effectiveRole === 'admin' || effectiveRole === 'director') {
    accountType = 'ADMIN';
    badgeLabel = effectiveEmployeeCode ? `ADMIN • ${effectiveEmployeeCode}` : 'ADMIN';
  } else if (isStaffRole(effectiveRole)) {
    accountType = 'STAFF';
    badgeLabel = effectiveEmployeeCode
      ? `${effectiveRole.toUpperCase()} • ${effectiveEmployeeCode}`
      : effectiveRole.toUpperCase();
  } else if (effectiveRole === 'agent' && agentAllowed) {
    accountType = 'PARTNER_AGENT';
    badgeLabel = 'B2B Agent';
  } else if (effectiveRole === 'driver' && driverAllowed) {
    accountType = 'PARTNER_CHAUFFEUR';
    badgeLabel = 'Chauffeur';
  } else if ((effectiveRole === 'hotel' || effectiveRole === 'hospitality') && hospitalityAllowed) {
    accountType = 'PARTNER_HOSPITALITY';
    badgeLabel = 'Hotel Partner';
  } else if (effectiveRole === 'supplier' && vendorAllowed) {
    accountType = 'PARTNER_VENDOR';
    badgeLabel = 'Vendor Partner';
  } else if (resolvedAgentStatus !== 'NONE' && resolvedAgentStatus !== 'APPROVED') {
    badgeLabel = `Explorer • Agent ${resolvedAgentStatus.replace(/_/g, ' ')}`;
  } else if (rawDriverApproval !== 'NONE' && rawDriverApproval !== 'APPROVED') {
    badgeLabel = `Explorer • Driver ${rawDriverApproval.replace(/_/g, ' ')}`;
  }

  const permissions: string[] = ['customer:profile', 'customer:bookings', 'customer:proposals'];
  if (agentAllowed) permissions.push('portal:agent:dashboard', 'portal:agent:leads', 'portal:agent:branding');
  if (hospitalityAllowed) permissions.push('portal:hospitality:dashboard');
  if (driverAllowed) permissions.push('portal:driver:dashboard');
  if (vendorAllowed) permissions.push('portal:vendor:dashboard');
  if (salesAllowed) permissions.push('portal:sales:dashboard');
  if (adminAllowed) permissions.push('portal:admin:dashboard', 'onboarding:review', 'organization:manage');

  const isMultiRoleAdmin =
    (effectiveRole === 'admin' || effectiveRole === 'director') &&
    Boolean(agentProfile || driverProfile || supplierRec);

  const agentReason = agentAllowed
    ? 'Verified B2B partner workspace active'
    : resolvedAgentStatus === 'REJECTED' || resolvedAgentStatus === 'REVOKED' || resolvedAgentStatus === 'SUSPENDED'
      ? `Agency access ${resolvedAgentStatus.toLowerCase()} — redirect to partner landing`
      : resolvedAgentStatus !== 'NONE'
        ? `Agency application status: ${resolvedAgentStatus}`
        : 'Customer account — route to public B2B Agent landing page';

  const driverReason = driverAllowed
    ? 'Verified chauffeur cockpit active'
    : rawDriverApproval === 'REJECTED' || rawDriverApproval === 'SUSPENDED'
      ? `Driver KYC ${rawDriverApproval.toLowerCase()} — redirect to chauffeur landing`
      : rawDriverApproval !== 'NONE'
        ? `Driver KYC status: ${rawDriverApproval}`
        : 'Customer or unauthorized account — route to Chauffeur landing page';

  const hospitalityReason = hospitalityAllowed
    ? 'Authorized hospitality CRS operator'
    : 'Customer or unauthorized account — route to Hospitality CRS landing page';

  const portals: Record<PortalKey, PortalResolution> = {
    agent: {
      portal: 'agent',
      allowed: agentAllowed,
      destination: agentAllowed ? '/agent' : '/agent/landing',
      landingRoute: '/agent/landing',
      dashboardRoute: '/agent',
      status: agentAllowed ? (isAdminOrOps ? 'STAFF_OVERRIDE' : 'APPROVED') : resolvedAgentStatus,
      reason: agentReason,
      ctaLabel: agentAllowed
        ? 'Open Agent Desk'
        : resolvedAgentStatus === 'SUBMITTED' ||
            resolvedAgentStatus === 'PENDING' ||
            resolvedAgentStatus === 'UNDER_REVIEW' ||
            resolvedAgentStatus === 'DOCUMENTS_VERIFIED'
          ? 'Application Under Review'
          : resolvedAgentStatus === 'REJECTED' || resolvedAgentStatus === 'REVOKED'
            ? 'Re-apply Partner Access'
            : 'Explore B2B Agency OS',
      badgeText: agentAllowed ? 'Authorized' : resolvedAgentStatus !== 'NONE' ? resolvedAgentStatus : 'Partner Info',
    },
    hospitality: {
      portal: 'hospitality',
      allowed: hospitalityAllowed,
      destination: hospitalityAllowed ? '/hospitality' : '/hospitality/landing',
      landingRoute: '/hospitality/landing',
      dashboardRoute: '/hospitality',
      status: hospitalityAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
      reason: hospitalityReason,
      ctaLabel: hospitalityAllowed ? 'Open CRS Desk' : 'Explore Hotelier CRS',
      badgeText: hospitalityAllowed ? 'Authorized' : 'Partner Info',
    },
    driver: {
      portal: 'driver',
      allowed: driverAllowed,
      destination: driverAllowed ? '/driver' : '/driver/landing',
      landingRoute: '/driver/landing',
      dashboardRoute: '/driver',
      status: driverAllowed ? (isAdminOrOps ? 'STAFF_OVERRIDE' : 'APPROVED') : rawDriverApproval,
      reason: driverReason,
      ctaLabel: driverAllowed
        ? 'Open Chauffeur Cockpit'
        : rawDriverApproval === 'PENDING_APPROVAL'
          ? 'KYC Pending Review'
          : rawDriverApproval === 'REJECTED' || rawDriverApproval === 'SUSPENDED'
            ? 'KYC Resubmission Required'
            : 'Join Chauffeur Fleet',
      badgeText: driverAllowed ? 'Authorized' : rawDriverApproval !== 'NONE' ? rawDriverApproval : 'Fleet Info',
    },
    vendor: {
      portal: 'vendor',
      allowed: vendorAllowed,
      destination: vendorAllowed ? '/vendor/portal' : '/vendor',
      landingRoute: '/vendor',
      dashboardRoute: '/vendor/portal',
      status: vendorAllowed ? 'AUTHORIZED' : supplierStatus,
      reason: vendorAllowed
        ? 'Authorized partner console access'
        : supplierStatus === 'PENDING' || supplierStatus === 'UNDER_REVIEW'
          ? 'Partner application is pending verification by Kashmir Curators.'
          : ['REJECTED', 'SUSPENDED', 'REVOKED'].includes(supplierStatus)
            ? `Partner application status: ${supplierStatus.toLowerCase()}`
            : 'Route to Partner Hub onboarding page',
      ctaLabel: vendorAllowed
        ? 'Open Partner Console'
        : supplierStatus === 'PENDING' || supplierStatus === 'UNDER_REVIEW'
          ? 'Application Under Review'
          : ['REJECTED', 'SUSPENDED', 'REVOKED'].includes(supplierStatus)
            ? 'Update Application'
            : 'Become a Partner',
      badgeText: vendorAllowed ? 'Authorized' : supplierStatus !== 'NONE' ? supplierStatus : 'Onboarding',
    },
    sales: {
      portal: 'sales',
      allowed: salesAllowed,
      destination: salesAllowed ? '/sales/portal' : '/sales/auth',
      landingRoute: '/sales/auth',
      dashboardRoute: '/sales/portal',
      status: salesAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
      reason: salesAllowed ? 'Authorized internal sales team member' : 'Staff authentication required',
      ctaLabel: salesAllowed ? 'Open SalesPro Concierge' : 'Staff Login Required',
    },
    admin: {
      portal: 'admin',
      allowed: adminAllowed,
      destination: adminAllowed ? '/admin' : '/sales/auth',
      landingRoute: '/sales/auth',
      dashboardRoute: '/admin',
      status: adminAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
      reason: adminAllowed ? 'Authorized platform administration role' : 'Administrator authentication required',
      ctaLabel: adminAllowed ? 'Director Command Deck' : 'Staff Login Required',
    },
  };

  return {
    userId: dbUser?.id || userId,
    role: effectiveRole,
    employeeCode: effectiveEmployeeCode,
    accountType,
    badgeLabel,
    isMultiRoleAdmin,
    permissions,
    organization: organization
      ? {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          type: organization.type,
          tier: organization.tier,
          status: organization.status,
        }
      : null,
    partnerProfiles: {
      agent:
        agentProfile || latestAgencyApp
          ? {
              profileId: agentProfile?.id || null,
              applicationId: latestAgencyApp?.id || null,
              applicationRef: agentProfile?.applicationRef || latestAgencyApp?.applicationRef || null,
              companyName: agentProfile?.companyName || latestAgencyApp?.agencyName || null,
              agentCode: agentProfile?.agentCode || null,
              plan: agentProfile?.plan || latestAgencyApp?.selectedPlan || null,
              status: resolvedAgentStatus,
              organizationId: agentProfile?.organizationId || effectiveOrgId || null,
              adminRemarks: latestAgencyApp?.adminRemarks || null,
            }
          : null,
      driver: driverProfile
        ? {
            profileId: driverProfile.id,
            licenseNumber: driverProfile.licenseNumber,
            vehicleRegNo: driverProfile.vehicleRegNo,
            approvalStatus: rawDriverApproval,
            dutyStatus: driverProfile.status,
            rejectionReason: driverProfile.rejectionReason || null,
          }
        : null,
      supplier: supplierRec
        ? {
            supplierId: supplierRec.id,
            companyName: supplierRec.companyName,
            type: supplierRec.type,
            status: supplierStatus,
            location: (supplierRec as any).location || null,
            remarks: (supplierRec as any).remarks || null,
            verifiedListings,
            pendingListings,
          }
        : null,
    },
    activePortalKeys: validPortalKeys.map((k: any) => ({
      portalType: k.portalType,
      propertyScope: k.propertyScope || 'ALL',
      status: k.status,
      accessKeyPrefix: String(k.accessKey || '').slice(0, 8),
    })),
    portals,
    resolvedAt: new Date().toISOString(),
  };
}

export async function emitPermissionSync(
  io: any,
  userId: string | null | undefined,
  reason: string,
  extra: Record<string, any> = {},
  db: any = prisma
): Promise<PortalAccessContext | null> {
  if (!userId) return null;
  try {
    const context = await computePortalAccessForIdentity({ id: userId }, db);
    const ioRef = realtimeBus.getIo(io);
    const payload = {
      userId,
      reason,
      role: context.role,
      accountType: context.accountType,
      portalAccess: context,
      ...extra,
      timestamp: new Date().toISOString(),
    };
    realtimeBus.publish('permissions-updated', payload, {
      io: ioRef,
      userIds: [String(userId)],
      tenantId: context.organization?.id || null,
    });
    realtimeBus.publish('partner-status-updated', payload, {
      io: ioRef,
      userIds: [String(userId)],
      tenantId: context.organization?.id || null,
    });
    return context;
  } catch (err) {
    console.warn('[PortalAccess] Permission sync broadcast notice:', err);
    return null;
  }
}
