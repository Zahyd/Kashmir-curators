import { describe, it, expect } from 'vitest';
import { resolvePortalRouting, type ServerPortalAccessContext } from '@/lib/portalRoutingEngine';

function makeServerContext(overrides: Partial<ServerPortalAccessContext> = {}): ServerPortalAccessContext {
  const role = overrides.role || 'user';
  return {
    userId: 'u-1',
    role,
    employeeCode: overrides.employeeCode ?? null,
    accountType: overrides.accountType || 'CUSTOMER',
    badgeLabel: overrides.badgeLabel || 'Explorer',
    isMultiRoleAdmin: overrides.isMultiRoleAdmin || false,
    permissions: overrides.permissions || ['customer:profile'],
    organization: overrides.organization ?? null,
    partnerProfiles: overrides.partnerProfiles || {
      agent: null,
      driver: null,
      supplier: null,
    },
    activePortalKeys: overrides.activePortalKeys || [],
    portals: overrides.portals || {
      agent: {
        portal: 'agent',
        allowed: false,
        destination: '/agent/landing',
        landingRoute: '/agent/landing',
        dashboardRoute: '/agent',
        status: 'NONE',
        reason: 'Customer account',
        ctaLabel: 'Explore B2B Agency OS',
        badgeText: 'Partner Info',
      },
      hospitality: {
        portal: 'hospitality',
        allowed: false,
        destination: '/hospitality/landing',
        landingRoute: '/hospitality/landing',
        dashboardRoute: '/hospitality',
        status: 'UNAUTHORIZED',
        reason: 'Customer account',
        ctaLabel: 'Explore Hotelier CRS',
        badgeText: 'Partner Info',
      },
      driver: {
        portal: 'driver',
        allowed: false,
        destination: '/driver/landing',
        landingRoute: '/driver/landing',
        dashboardRoute: '/driver',
        status: 'NONE',
        reason: 'Customer account',
        ctaLabel: 'Explore Chauffeur Fleet',
        badgeText: 'Fleet Info',
      },
      vendor: {
        portal: 'vendor',
        allowed: false,
        destination: '/vendor',
        landingRoute: '/vendor',
        dashboardRoute: '/vendor/portal',
        status: 'NONE',
        reason: 'Customer account',
        ctaLabel: 'Become a Partner',
        badgeText: 'Onboarding',
      },
      sales: {
        portal: 'sales',
        allowed: false,
        destination: '/sales/auth',
        landingRoute: '/sales/auth',
        dashboardRoute: '/sales/portal',
        status: 'UNAUTHORIZED',
        reason: 'Staff only',
        ctaLabel: 'Staff Login Required',
      },
      admin: {
        portal: 'admin',
        allowed: false,
        destination: '/sales/auth',
        landingRoute: '/sales/auth',
        dashboardRoute: '/admin',
        status: 'UNAUTHORIZED',
        reason: 'Admin only',
        ctaLabel: 'Staff Login Required',
      },
    },
    resolvedAt: new Date().toISOString(),
  };
}

describe('portalRoutingEngine (Centralized RBAC & Portal Destination Resolver)', () => {
  it('routes unauthenticated guests to public landing pages and hides staff links', () => {
    const routing = resolvePortalRouting({ authUser: null, teamUser: null });
    expect(routing.isAuthenticated).toBe(false);
    expect(routing.portals.agent.destination).toBe('/agent/landing');
    expect(routing.portals.hospitality.destination).toBe('/hospitality/landing');
    expect(routing.portals.driver.destination).toBe('/driver/landing');
    expect(routing.portals.vendor.destination).toBe('/vendor');
    expect(routing.canSeeAdminLink).toBe(false);
    expect(routing.canSeeSalesLink).toBe(false);
  });

  it('routes authenticated normal customers strictly to dedicated landing pages with Explorer badge', () => {
    const customer = {
      id: 'u-cust-1',
      name: 'Zahid Customer',
      email: 'zahid@gmail.com',
      role: 'user',
      portalAccess: makeServerContext({ role: 'user' }),
    };
    const routing = resolvePortalRouting({ authUser: customer, portalAccess: customer.portalAccess });

    expect(routing.accountType).toBe('CUSTOMER');
    expect(routing.badgeLabel).toBe('Explorer');
    expect(routing.badgeTone).toBe('customer');
    expect(routing.portals.agent.destination).toBe('/agent/landing');
    expect(routing.portals.agent.allowed).toBe(false);
    expect(routing.portals.hospitality.destination).toBe('/hospitality/landing');
    expect(routing.portals.hospitality.allowed).toBe(false);
    expect(routing.portals.driver.destination).toBe('/driver/landing');
    expect(routing.portals.driver.allowed).toBe(false);
    expect(routing.canSeeAdminLink).toBe(false);
    expect(routing.canSeeSalesLink).toBe(false);
  });

  it('keeps pending, rejected, and revoked partner applicants off operational dashboards', () => {
    const pendingAccess = makeServerContext({
      role: 'user',
      badgeLabel: 'Explorer • Agent SUBMITTED',
      partnerProfiles: {
        agent: {
          profileId: null,
          applicationId: 'app-1',
          applicationRef: 'KCB2B-2026-1001',
          companyName: 'Valley Horizon',
          agentCode: null,
          plan: 'STARTER',
          status: 'SUBMITTED',
          organizationId: null,
          adminRemarks: null,
        },
        driver: {
          profileId: 'dp-1',
          licenseNumber: 'JK01-999',
          vehicleRegNo: 'JK01A-9999',
          approvalStatus: 'REJECTED',
          dutyStatus: 'OFFLINE',
          rejectionReason: 'Expired commercial permit',
        },
        supplier: null,
      },
    });
    pendingAccess.portals.agent.status = 'SUBMITTED';
    pendingAccess.portals.agent.ctaLabel = 'Application Under Review';
    pendingAccess.portals.driver.status = 'REJECTED';

    const routing = resolvePortalRouting({
      authUser: { id: 'u-2', name: 'Applicant', email: 'app@example.com', role: 'user' },
      portalAccess: pendingAccess,
    });

    expect(routing.portals.agent.allowed).toBe(false);
    expect(routing.portals.agent.destination).toBe('/agent/landing');
    expect(routing.portals.agent.badgeTone).toBe('amber');
    expect(routing.portals.driver.allowed).toBe(false);
    expect(routing.portals.driver.destination).toBe('/driver/landing');
    expect(routing.portals.driver.badgeTone).toBe('rose');
  });

  it('grants approved B2B agents direct /agent dashboard access while locking hospitality & driver', () => {
    const approvedAccess = makeServerContext({
      role: 'agent',
      accountType: 'PARTNER_AGENT',
      badgeLabel: 'B2B Agent',
      organization: {
        id: 'org-1',
        name: 'Zahid Travels',
        type: 'AGENCY',
        tier: 'PRO_DMC',
        status: 'ACTIVE',
      },
    });
    approvedAccess.portals.agent = {
      portal: 'agent',
      allowed: true,
      destination: '/agent',
      landingRoute: '/agent/landing',
      dashboardRoute: '/agent',
      status: 'APPROVED',
      reason: 'Verified B2B partner',
      ctaLabel: 'Open Agent Desk',
      badgeText: 'Authorized',
    };

    const routing = resolvePortalRouting({
      authUser: { id: 'u-agent-1', name: 'Zahid Partner', email: 'partner@agency.in', role: 'agent' },
      portalAccess: approvedAccess,
    });

    expect(routing.badgeLabel).toBe('B2B Agent');
    expect(routing.badgeTone).toBe('partner');
    expect(routing.organizationName).toBe('Zahid Travels');
    expect(routing.portals.agent.allowed).toBe(true);
    expect(routing.portals.agent.destination).toBe('/agent');
    expect(routing.portals.hospitality.allowed).toBe(false);
    expect(routing.portals.hospitality.destination).toBe('/hospitality/landing');
    expect(routing.portals.driver.allowed).toBe(false);
    expect(routing.portals.driver.destination).toBe('/driver/landing');
  });

  it('grants approved chauffeurs /driver cockpit access cleanly and blocks pending KYC chauffeurs from dropdown shortcut', () => {
    const approvedDriverAccess = makeServerContext({
      role: 'driver',
      accountType: 'PARTNER_CHAUFFEUR',
      badgeLabel: 'Chauffeur',
      partnerProfiles: {
        agent: null,
        driver: {
          profileId: 'dp-ok',
          licenseNumber: 'JK01-OK',
          vehicleRegNo: 'JK01C-4099',
          approvalStatus: 'APPROVED',
          dutyStatus: 'AVAILABLE',
          rejectionReason: null,
        },
        supplier: null,
      },
    });
    approvedDriverAccess.portals.driver.allowed = true;
    approvedDriverAccess.portals.driver.destination = '/driver';
    approvedDriverAccess.portals.driver.status = 'APPROVED';

    const okRouting = resolvePortalRouting({
      authUser: { id: 'u-drv', name: 'Imran Mir', role: 'driver' },
      portalAccess: approvedDriverAccess,
    });
    expect(okRouting.portals.driver.allowed).toBe(true);
    expect(okRouting.portals.driver.destination).toBe('/driver');
    expect(okRouting.portals.agent.destination).toBe('/agent/landing');

    const pendingRouting = resolvePortalRouting({
      authUser: { id: 'u-drv-pend', name: 'Tariq Shah', role: 'driver' },
      driverApprovalStatus: 'PENDING_APPROVAL',
    });
    expect(pendingRouting.portals.driver.allowed).toBe(false);
    expect(pendingRouting.portals.driver.destination).toBe('/driver/landing');
  });

  it('unlocks Hospitality CRS for KC-HOSP Portal Access Key sessions', () => {
    const routing = resolvePortalRouting({
      authUser: null,
      hasHospitalitySession: true,
      hospitalitySessionRole: 'hospitality',
    });
    expect(routing.isAuthenticated).toBe(true);
    expect(routing.portals.hospitality.allowed).toBe(true);
    expect(routing.portals.hospitality.destination).toBe('/hospitality');
    expect(routing.portals.agent.destination).toBe('/agent/landing');
    expect(routing.portals.driver.destination).toBe('/driver/landing');
  });

  it('preserves full multi-role admin governance access without revoking operational privileges', () => {
    const adminRouting = resolvePortalRouting({
      authUser: {
        id: 'bf12c36e-d38b-49ed-8b22-46fffe440d77',
        name: 'Zahid',
        email: 'zahidreyaz44123@gmail.com',
        role: 'admin',
        employeeCode: 'ADMIN001',
      },
    });

    expect(adminRouting.accountType).toBe('ADMIN');
    expect(adminRouting.badgeLabel).toBe('ADMIN • ADMIN001');
    expect(adminRouting.badgeTone).toBe('admin');
    expect(adminRouting.canSeeAdminLink).toBe(true);
    expect(adminRouting.canSeeSalesLink).toBe(true);
    expect(adminRouting.portals.agent.destination).toBe('/agent');
    expect(adminRouting.portals.hospitality.destination).toBe('/hospitality');
    expect(adminRouting.portals.driver.destination).toBe('/driver');
    expect(adminRouting.portals.sales.destination).toBe('/sales/portal');
    expect(adminRouting.portals.admin.destination).toBe('/admin');
  });
});
