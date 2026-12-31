import {
  canAccessAdminDashboard,
  canAccessHospitalityPortal,
  canAccessSalesPortal,
  isB2BAgentRole,
  normalizeHospitalityRole,
  normalizeSalesRole,
} from './rbac';

export type PortalKey = 'agent' | 'hospitality' | 'driver' | 'vendor' | 'sales' | 'admin';

export interface ServerPortalResolution {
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

export interface ServerPortalAccessContext {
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
  portals: Record<PortalKey, ServerPortalResolution>;
  resolvedAt: string;
}

export interface PortalUserLike {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  employeeCode?: string;
  organizationId?: string | null;
  portalAccess?: ServerPortalAccessContext | null;
}

export interface TeamUserLike {
  id?: string;
  code?: string;
  name?: string;
  role?: string;
  organizationId?: string | null;
}

export interface ResolvedPortalItem extends ServerPortalResolution {
  label: string;
  subtitle: string;
  badgeTone: 'emerald' | 'amber' | 'rose' | 'slate';
}

export interface PortalRoutingSnapshot {
  isAuthenticated: boolean;
  hasStaffSession: boolean;
  role: string;
  accountType: ServerPortalAccessContext['accountType'];
  badgeLabel: string;
  badgeTone: 'admin' | 'staff' | 'partner' | 'customer';
  permissions: string[];
  organizationName: string | null;
  canSeeAdminLink: boolean;
  canSeeSalesLink: boolean;
  portals: Record<PortalKey, ResolvedPortalItem>;
  dropdownOperationalPortals: ResolvedPortalItem[];
  navbarEcosystemLinks: ResolvedPortalItem[];
  resolvePortal: (portal: PortalKey) => ResolvedPortalItem;
}

export const PORTAL_DEFINITIONS: Record<
  PortalKey,
  { label: string; landingRoute: string; dashboardRoute: string; defaultDesc: string }
> = {
  agent: {
    label: 'B2B Agent Portal',
    landingRoute: '/agent/landing',
    dashboardRoute: '/agent',
    defaultDesc: 'Wholesale net rates, CRM & 90s white-label quotes',
  },
  hospitality: {
    label: 'Hospitality CRS Desk',
    landingRoute: '/hospitality/landing',
    dashboardRoute: '/hospitality',
    defaultDesc: 'Live inventory, seasonal tariffs & front desk operations',
  },
  driver: {
    label: 'Chauffeur Cockpit',
    landingRoute: '/driver/landing',
    dashboardRoute: '/driver',
    defaultDesc: 'Winter-ready 4x4 dispatch cockpit & union compliance',
  },
  vendor: {
    label: 'Partner Onboarding',
    landingRoute: '/vendor',
    dashboardRoute: '/vendor/portal',
    defaultDesc: 'Register your agency, hotel property, or cab fleet',
  },
  sales: {
    label: 'SalesPro Concierge',
    landingRoute: '/sales/auth',
    dashboardRoute: '/sales/portal',
    defaultDesc: 'Internal sales CRM pipeline & VIP concierge desk',
  },
  admin: {
    label: 'Director Command Deck',
    landingRoute: '/sales/auth',
    dashboardRoute: '/admin',
    defaultDesc: 'SuperAdmin governance, approvals & tenant controls',
  },
};

const BLOCKED_STATUSES = new Set(['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_VERIFIED', 'NEEDS_INFO', 'PENDING_APPROVAL', 'REJECTED', 'SUSPENDED', 'REVOKED', 'EXPIRED']);

function resolveToneFromStatus(allowed: boolean, status: string): ResolvedPortalItem['badgeTone'] {
  if (allowed) return 'emerald';
  const upper = status.toUpperCase();
  if (['REJECTED', 'SUSPENDED', 'REVOKED', 'EXPIRED'].includes(upper)) return 'rose';
  if (['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_VERIFIED', 'NEEDS_INFO', 'PENDING_APPROVAL'].includes(upper)) {
    return 'amber';
  }
  return 'slate';
}

function buildPortalItem(
  portal: PortalKey,
  allowed: boolean,
  status: string,
  reason: string,
  ctaLabel: string,
  badgeText?: string
): ResolvedPortalItem {
  const def = PORTAL_DEFINITIONS[portal];
  const destination = allowed ? def.dashboardRoute : def.landingRoute;
  return {
    portal,
    label: def.label,
    subtitle: allowed ? def.defaultDesc : reason,
    allowed,
    destination,
    landingRoute: def.landingRoute,
    dashboardRoute: def.dashboardRoute,
    status,
    reason,
    ctaLabel,
    badgeText: badgeText || (allowed ? 'Authorized' : 'Overview'),
    badgeTone: resolveToneFromStatus(allowed, status),
  };
}

export function isB2BAgencyOrganization(
  portalAccess?: ServerPortalAccessContext | null,
  fallbackOrgId?: string | null
): boolean {
  const org = portalAccess?.organization;
  if (org) {
    return (
      String(org.type || '').toUpperCase() === 'AGENCY' &&
      String(org.status || '').toUpperCase() === 'ACTIVE' &&
      Boolean(org.id && org.id !== 'kc-primary-dmc')
    );
  }
  return Boolean(fallbackOrgId && fallbackOrgId !== 'kc-primary-dmc');
}

/**
 * Mirrors backend `supplyScope()` contract in server/src/controllers/agentController.ts:
 * Only an approved B2B agency account (`role === 'agent'`) belonging to an ACTIVE AGENCY org
 * may call `/api/agents/supply`, `/api/agents/supply/hold`, or `/api/agents/supply/holds`.
 * Internal staff (admin/director/operations) may inspect `/agent` overview & CRM leads,
 * but MUST NOT fire agency-scoped supply/hold requests that always return 403.
 */
export function canAccessAgentSupply(
  user?: PortalUserLike | null,
  portalAccess?: ServerPortalAccessContext | null
): boolean {
  if (!user) return false;
  const serverAccess = portalAccess || user.portalAccess || null;
  const effectiveRole = String(serverAccess?.role || user.role || '').trim().toLowerCase();
  if (effectiveRole !== 'agent') return false;

  const agentProfileStatus = String(serverAccess?.partnerProfiles?.agent?.status || '').toUpperCase();
  if (agentProfileStatus && BLOCKED_STATUSES.has(agentProfileStatus)) return false;

  const serverAgentPortal = serverAccess?.portals?.agent;
  if (serverAgentPortal && !serverAgentPortal.allowed) return false;

  return isB2BAgencyOrganization(
    serverAccess,
    serverAccess?.partnerProfiles?.agent?.organizationId || user.organizationId
  );
}

export const canAccessAgentSupplyHolds = canAccessAgentSupply;

/**
 * Centralized, permission-aware Portal Routing Engine.
 * Consumes server-verified PortalAccessContext when available and applies
 * identical deny-by-default rules across customer, partner, and staff sessions.
 */
export function resolvePortalRouting(params: {
  authUser?: PortalUserLike | null;
  teamUser?: TeamUserLike | null;
  portalAccess?: ServerPortalAccessContext | null;
  hasHospitalitySession?: boolean;
  hospitalitySessionRole?: string | null;
  hasDriverPortalSession?: boolean;
  driverApprovalStatus?: string | null;
}): PortalRoutingSnapshot {
  const {
    authUser,
    teamUser,
    portalAccess: explicitPortalAccess,
    hasHospitalitySession = false,
    hospitalitySessionRole,
    hasDriverPortalSession = false,
    driverApprovalStatus,
  } = params;

  const serverAccess = explicitPortalAccess || authUser?.portalAccess || null;
  const authRole = String(serverAccess?.role || authUser?.role || '').trim().toLowerCase();
  const teamRole = String(teamUser?.role || '').trim().toLowerCase();

  const isAuthenticated = Boolean(authUser || teamUser || hasHospitalitySession || hasDriverPortalSession);
  const hasStaffSession = Boolean(teamUser && (canAccessAdminDashboard(teamRole) || canAccessSalesPortal(teamRole) || canAccessHospitalityPortal(teamRole)));

  const effectiveAdminOps =
    ['admin', 'director', 'operations'].includes(authRole) ||
    ['admin', 'director', 'operations'].includes(teamRole);

  // Merge server-verified resolution with active specialized portal-key sessions (e.g. KC-HOSP / KC-DRV) and TeamAuth
  const makeMergedItem = (portal: PortalKey): ResolvedPortalItem => {
    const serverPortal = serverAccess?.portals?.[portal];

    if (portal === 'agent') {
      if (effectiveAdminOps) {
        return buildPortalItem('agent', true, 'STAFF_OVERRIDE', 'Authorized staff access to B2B Agent Desk', 'Open Agent Desk', 'Authorized');
      }
      if (serverPortal) {
        return {
          ...buildPortalItem(
            'agent',
            serverPortal.allowed,
            serverPortal.status,
            serverPortal.allowed ? PORTAL_DEFINITIONS.agent.defaultDesc : serverPortal.ctaLabel,
            serverPortal.ctaLabel,
            serverPortal.badgeText
          ),
          destination: serverPortal.allowed ? '/agent' : '/agent/landing',
        };
      }
      const isApprovedLegacyAgent = isB2BAgentRole(authRole) && !BLOCKED_STATUSES.has(String(serverAccess?.partnerProfiles?.agent?.status || '').toUpperCase());
      return buildPortalItem(
        'agent',
        isApprovedLegacyAgent,
        isApprovedLegacyAgent ? 'APPROVED' : 'NONE',
        isApprovedLegacyAgent ? PORTAL_DEFINITIONS.agent.defaultDesc : 'Partner overview, tariffs & verification application',
        isApprovedLegacyAgent ? 'Open Agent Desk' : 'Explore B2B Agency OS',
        isApprovedLegacyAgent ? 'Authorized' : 'Partner Info'
      );
    }

    if (portal === 'hospitality') {
      const hospAllowed =
        effectiveAdminOps ||
        Boolean(serverPortal?.allowed) ||
        Boolean(hasHospitalitySession && normalizeHospitalityRole(hospitalitySessionRole || 'hospitality') !== 'unauthorized') ||
        Boolean(teamUser && canAccessHospitalityPortal(teamRole)) ||
        canAccessHospitalityPortal(authRole);

      return buildPortalItem(
        'hospitality',
        hospAllowed,
        hospAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
        hospAllowed ? PORTAL_DEFINITIONS.hospitality.defaultDesc : 'Hotelier CRS overview, room inventory & portal guide',
        hospAllowed ? 'Open CRS Desk' : 'Explore Hotelier CRS',
        hospAllowed ? 'Authorized' : 'Partner Info'
      );
    }

    if (portal === 'driver') {
      const resolvedApproval = String(
        driverApprovalStatus ||
          serverAccess?.partnerProfiles?.driver?.approvalStatus ||
          serverPortal?.status ||
          (authRole === 'driver' ? 'PENDING_APPROVAL' : 'NONE')
      ).toUpperCase();

      const drvAllowed =
        effectiveAdminOps ||
        Boolean(serverPortal?.allowed) ||
        (hasDriverPortalSession && !['REJECTED', 'SUSPENDED', 'REVOKED'].includes(resolvedApproval)) ||
        (authRole === 'driver' && resolvedApproval === 'APPROVED');

      const pendingOrRejected = ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED'].includes(resolvedApproval);
      return buildPortalItem(
        'driver',
        drvAllowed,
        drvAllowed ? (effectiveAdminOps ? 'STAFF_OVERRIDE' : 'APPROVED') : resolvedApproval,
        drvAllowed
          ? PORTAL_DEFINITIONS.driver.defaultDesc
          : pendingOrRejected
            ? `Driver KYC status: ${resolvedApproval.replace(/_/g, ' ')}`
            : 'Chauffeur onboarding, winter fleet & dispatch overview',
        drvAllowed
          ? 'Open Chauffeur Cockpit'
          : resolvedApproval === 'PENDING_APPROVAL'
            ? 'KYC Pending Review'
            : resolvedApproval === 'REJECTED' || resolvedApproval === 'SUSPENDED'
              ? 'Resubmit KYC Dossier'
              : 'Explore Chauffeur Fleet',
        drvAllowed ? 'Authorized' : pendingOrRejected ? resolvedApproval : 'Fleet Info'
      );
    }

    if (portal === 'vendor') {
      const serverSupplierStatus = String(
        serverAccess?.partnerProfiles?.supplier?.status || serverPortal?.status || 'NONE'
      ).toUpperCase();
      const vendorAllowed =
        effectiveAdminOps ||
        (serverPortal
          ? Boolean(serverPortal.allowed)
          : (authRole === 'supplier' || authRole === 'vendor') &&
            !BLOCKED_STATUSES.has(serverSupplierStatus));
      const resolvedStatus = vendorAllowed ? 'AUTHORIZED' : serverPortal?.status || serverSupplierStatus || 'NONE';
      return buildPortalItem(
        'vendor',
        vendorAllowed,
        resolvedStatus,
        vendorAllowed
          ? PORTAL_DEFINITIONS.vendor.defaultDesc
          : serverPortal?.reason || 'Partner registration for hotels, houseboats, chauffeurs, guides, and dining',
        vendorAllowed
          ? serverPortal?.ctaLabel || 'Open Partner Console'
          : serverPortal?.ctaLabel || 'Become a Partner',
        vendorAllowed ? 'Authorized' : serverPortal?.badgeText || 'Onboarding'
      );
    }

    if (portal === 'sales') {
      const salesAllowed =
        effectiveAdminOps ||
        Boolean(serverPortal?.allowed) ||
        (Boolean(teamUser) && canAccessSalesPortal(teamRole)) ||
        canAccessSalesPortal(authRole);
      return buildPortalItem(
        'sales',
        salesAllowed,
        salesAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
        salesAllowed ? PORTAL_DEFINITIONS.sales.defaultDesc : 'Internal Sales Team Portal',
        salesAllowed ? 'Open SalesPro Concierge' : 'Staff Login Required',
        salesAllowed ? 'Authorized' : 'Staff Only'
      );
    }

    // admin
    const adminAllowed =
      Boolean(serverPortal?.allowed) ||
      (Boolean(teamUser) && canAccessAdminDashboard(teamRole)) ||
      canAccessAdminDashboard(authRole);
    return buildPortalItem(
      'admin',
      adminAllowed,
      adminAllowed ? 'AUTHORIZED' : 'UNAUTHORIZED',
      adminAllowed ? PORTAL_DEFINITIONS.admin.defaultDesc : 'SuperAdmin Command Center',
      adminAllowed ? 'Director Command Deck' : 'Admin Only',
      adminAllowed ? 'Authorized' : 'Admin Only'
    );
  };

  const portals: Record<PortalKey, ResolvedPortalItem> = {
    agent: makeMergedItem('agent'),
    hospitality: makeMergedItem('hospitality'),
    driver: makeMergedItem('driver'),
    vendor: makeMergedItem('vendor'),
    sales: makeMergedItem('sales'),
    admin: makeMergedItem('admin'),
  };

  let accountType: ServerPortalAccessContext['accountType'] = serverAccess?.accountType || 'CUSTOMER';
  let badgeLabel = serverAccess?.badgeLabel || 'Explorer';
  let badgeTone: PortalRoutingSnapshot['badgeTone'] = 'customer';

  if (teamUser) {
    badgeLabel = teamUser.code ? `${teamRole.toUpperCase()} • ${teamUser.code}` : teamRole.toUpperCase();
    accountType = canAccessAdminDashboard(teamRole) && normalizeSalesRole(teamRole) === 'DIRECTOR' ? 'ADMIN' : 'STAFF';
    badgeTone = accountType === 'ADMIN' ? 'admin' : 'staff';
  } else if (authRole === 'admin' || authRole === 'director') {
    accountType = 'ADMIN';
    badgeLabel = authUser?.employeeCode ? `ADMIN • ${authUser.employeeCode}` : serverAccess?.badgeLabel || 'ADMIN';
    badgeTone = 'admin';
  } else if (['operations', 'sales', 'finance', 'marketing'].includes(authRole)) {
    accountType = 'STAFF';
    badgeLabel = authUser?.employeeCode ? `${authRole.toUpperCase()} • ${authUser.employeeCode}` : authRole.toUpperCase();
    badgeTone = 'staff';
  } else if (portals.agent.allowed) {
    accountType = 'PARTNER_AGENT';
    badgeLabel = 'B2B Agent';
    badgeTone = 'partner';
  } else if (portals.driver.allowed) {
    accountType = 'PARTNER_CHAUFFEUR';
    badgeLabel = 'Chauffeur';
    badgeTone = 'partner';
  } else if (portals.hospitality.allowed && !['user', ''].includes(authRole)) {
    accountType = 'PARTNER_HOSPITALITY';
    badgeLabel = 'Hotel Partner';
    badgeTone = 'partner';
  } else if (portals.vendor.allowed && ['supplier', 'vendor'].includes(authRole)) {
    accountType = 'PARTNER_VENDOR';
    badgeLabel = 'Vendor Partner';
    badgeTone = 'partner';
  } else {
    accountType = 'CUSTOMER';
    badgeLabel = serverAccess?.badgeLabel || 'Explorer';
    badgeTone = 'customer';
  }

  return {
    isAuthenticated,
    hasStaffSession,
    role: teamRole || authRole || 'guest',
    accountType,
    badgeLabel,
    badgeTone,
    permissions: serverAccess?.permissions || ['customer:profile'],
    organizationName: serverAccess?.organization?.name || null,
    canSeeAdminLink: portals.admin.allowed,
    canSeeSalesLink: portals.sales.allowed,
    portals,
    dropdownOperationalPortals: [portals.agent, portals.hospitality, portals.driver],
    navbarEcosystemLinks: [portals.agent, portals.hospitality, portals.driver, portals.vendor],
    resolvePortal: (portal: PortalKey) => portals[portal],
  };
}
