import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { canAccessAgentSupply, type ServerPortalAccessContext } from '@/lib/portalRoutingEngine';
import { shouldRetryQuery } from '@/lib/queryRetry';
import { buildCspHeader, validateCspHeader } from '../../scripts/csp-policy.mjs';
import { useAgentWorkspaceSync } from '@/modules/agents/hooks/useAgentWorkspaceSync';
import { agentApi } from '@/modules/agents/lib/agentApi';

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => ({
    connected: false,
    on: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn() },
  })),
}));

vi.mock('@/modules/agents/lib/agentApi', async () => {
  const actual = await vi.importActual<typeof import('@/modules/agents/lib/agentApi')>(
    '@/modules/agents/lib/agentApi'
  );
  return {
    ...actual,
    agentApi: {
      ...actual.agentApi,
      getCRMLeads: vi.fn(),
      getStats: vi.fn(),
      getCreditLedger: vi.fn(),
      getSupplyHolds: vi.fn(),
      getStreamUrl: vi.fn(async () => null),
    },
  };
});

function makePortalAccess(overrides: Partial<ServerPortalAccessContext> = {}): ServerPortalAccessContext {
  return {
    userId: 'u-1',
    role: 'agent',
    accountType: 'PARTNER_AGENT',
    badgeLabel: 'B2B Agent',
    isMultiRoleAdmin: false,
    permissions: [],
    organization: {
      id: 'org-agency-1',
      name: 'Snowline Travels',
      slug: 'snowline-travels',
      type: 'AGENCY',
      tier: 'STARTER',
      status: 'ACTIVE',
    },
    partnerProfiles: {
      agent: {
        profileId: 'ap-1',
        applicationId: null,
        applicationRef: null,
        companyName: 'Snowline Travels',
        agentCode: 'AGT-100',
        plan: 'STARTER',
        status: 'APPROVED',
        organizationId: 'org-agency-1',
        adminRemarks: null,
      },
      driver: null,
      supplier: null,
    },
    activePortalKeys: [],
    portals: {
      agent: {
        portal: 'agent',
        allowed: true,
        destination: '/agent',
        landingRoute: '/agent/landing',
        dashboardRoute: '/agent',
        status: 'APPROVED',
        reason: 'ok',
        ctaLabel: 'Open',
      },
      hospitality: { portal: 'hospitality', allowed: false, destination: '/hospitality/landing', landingRoute: '/hospitality/landing', dashboardRoute: '/hospitality', status: 'NONE', reason: '', ctaLabel: '' },
      driver: { portal: 'driver', allowed: false, destination: '/driver/landing', landingRoute: '/driver/landing', dashboardRoute: '/driver', status: 'NONE', reason: '', ctaLabel: '' },
      vendor: { portal: 'vendor', allowed: false, destination: '/vendor', landingRoute: '/vendor', dashboardRoute: '/vendor/portal', status: 'NONE', reason: '', ctaLabel: '' },
      sales: { portal: 'sales', allowed: false, destination: '/sales/auth', landingRoute: '/sales/auth', dashboardRoute: '/sales/portal', status: 'NONE', reason: '', ctaLabel: '' },
      admin: { portal: 'admin', allowed: false, destination: '/sales/auth', landingRoute: '/sales/auth', dashboardRoute: '/admin', status: 'NONE', reason: '', ctaLabel: '' },
    },
    resolvedAt: '2026-12-31T00:00:00.000Z',
    ...overrides,
  };
}

describe('production reliability guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('restricts agency supply/holds access strictly to approved agents in active AGENCY orgs', () => {
    const approvedAgentAccess = makePortalAccess();
    expect(
      canAccessAgentSupply({ id: 'u-1', role: 'agent', organizationId: 'org-agency-1' }, approvedAgentAccess)
    ).toBe(true);

    for (const role of ['admin', 'director', 'operations', 'sales', 'user', 'supplier', 'driver']) {
      expect(
        canAccessAgentSupply(
          { id: 'u-staff', role, organizationId: 'kc-primary-dmc' },
          makePortalAccess({ role, organization: { id: 'kc-primary-dmc', name: 'KC', type: 'DMC_PLATFORM', tier: 'ENTERPRISE', status: 'ACTIVE' } })
        )
      ).toBe(false);
    }

    expect(
      canAccessAgentSupply(
        { id: 'u-pending', role: 'agent', organizationId: 'org-agency-1' },
        makePortalAccess({
          partnerProfiles: {
            ...approvedAgentAccess.partnerProfiles,
            agent: { ...approvedAgentAccess.partnerProfiles.agent!, status: 'PENDING' },
          },
        })
      )
    ).toBe(false);

    expect(
      canAccessAgentSupply(
        { id: 'u-dmc', role: 'agent', organizationId: 'kc-primary-dmc' },
        makePortalAccess({
          organization: { id: 'kc-primary-dmc', name: 'KC', type: 'DMC_PLATFORM', tier: 'ENTERPRISE', status: 'ACTIVE' },
        })
      )
    ).toBe(false);
  });

  it('disables TanStack Query retries for permanent 4xx errors and permits bounded transient retries', () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      const err = Object.assign(new Error(`HTTP ${status}`), { status });
      expect(shouldRetryQuery(0, err, 2)).toBe(false);
    }
    const err503 = Object.assign(new Error('Service Unavailable'), { status: 503 });
    expect(shouldRetryQuery(0, err503, 1)).toBe(true);
    expect(shouldRetryQuery(1, err503, 1)).toBe(false);
    expect(shouldRetryQuery(0, new TypeError('Failed to fetch'), 1)).toBe(true);
  });

  it('builds a strict wildcard-free CSP covering audited media and /cabs map origins', () => {
    const csp = buildCspHeader();
    expect(validateCspHeader(csp)).toEqual([]);
    expect(validateCspHeader("default-src 'self'; img-src 'self' https:;")).not.toEqual([]);
    expect(validateCspHeader("default-src 'self'; img-src 'self' *;")).not.toEqual([]);
    expect(csp).toContain('https://res.cloudinary.com');
    expect(csp).toContain('https://*.basemaps.cartocdn.com');
    expect(csp).toContain('https://unpkg.com');
    expect(csp).toContain('https://nominatim.openstreetmap.org');
  });

  it('never calls /agents/supply/holds when canFetchSupplyHolds is false and trips 403 circuit breaker', async () => {
    vi.mocked(agentApi.getCRMLeads).mockResolvedValue([]);
    vi.mocked(agentApi.getStats).mockResolvedValue({
      inquiriesCount: 0,
      monthlyLeadsUsed: 0,
      leadsLimit: 15,
      bookingsCount: 0,
      confirmedCount: 0,
      totalRevenue: 0,
      confirmedRevenue: 0,
      commissionPct: 10,
      commissionEarned: 0,
      profile: null,
      organization: null,
    });
    vi.mocked(agentApi.getCreditLedger).mockResolvedValue({
      plan: 'STARTER',
      creditLimit: 0,
      utilizedCredit: 0,
      availableCredit: 0,
      settledAmount: 0,
      confirmedRevenue: 0,
      commissionPct: 10,
      commissionEarned: 0,
      entries: [],
    });
    const refreshUserProfile = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { rerender } = renderHook(
      ({ canHold }) =>
        useAgentWorkspaceSync({
          enabled: true,
          canFetchSupplyHolds: canHold,
          token: 'staff-jwt',
          userId: 'admin-1',
          organizationId: 'kc-primary-dmc',
          refreshUserProfile,
        }),
      { initialProps: { canHold: false }, wrapper }
    );

    await waitFor(() => {
      expect(agentApi.getCRMLeads).toHaveBeenCalledTimes(1);
    });
    expect(agentApi.getSupplyHolds).not.toHaveBeenCalled();
    expect(refreshUserProfile).not.toHaveBeenCalled();

    // Now test 403 circuit breaker for an agency user whose hold endpoint denies access
    const err403 = Object.assign(new Error('Approved agency workspace required.'), { status: 403 });
    vi.mocked(agentApi.getSupplyHolds).mockRejectedValue(err403);

    const { result } = renderHook(
      () =>
        useAgentWorkspaceSync({
          enabled: true,
          canFetchSupplyHolds: true,
          token: 'agent-jwt',
          userId: 'agent-1',
          organizationId: 'org-agency-1',
          refreshUserProfile,
        }),
      { wrapper }
    );

    await waitFor(() => {
      expect(agentApi.getSupplyHolds).toHaveBeenCalledTimes(1);
    });
    // 403 without AGENT_ACCESS_REVOKED must NEVER call refreshUserProfile() in a loop
    expect(refreshUserProfile).not.toHaveBeenCalled();

    // Subsequent non-forced sync skips the denied holds source
    await act(async () => {
      await result.current.syncSources(['holds']);
    });
    expect(agentApi.getSupplyHolds).toHaveBeenCalledTimes(1);

    // Unused rerender guard check
    rerender({ canHold: false });
  });
});
