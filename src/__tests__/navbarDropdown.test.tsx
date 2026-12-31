import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';

const mockUseAuth = vi.fn();
const mockUseTeamAuth = vi.fn();

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/contexts/TeamAuthContext', () => ({
  useTeamAuth: () => mockUseTeamAuth(),
}));

vi.mock('@/contexts/LeadCaptureContext', () => ({
  useLeadCapture: () => ({ openLeadModal: vi.fn(), openCallbackModal: vi.fn() }),
}));

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));

vi.mock('@/contexts/CurrencyContext', () => ({
  SUPPORTED_CURRENCIES: {
    INR: { code: 'INR', symbol: '₹', flag: '🇮🇳' },
  },
  useCurrency: () => ({
    currency: 'INR',
    config: { code: 'INR', symbol: '₹', flag: '🇮🇳' },
    setCurrency: vi.fn(),
  }),
}));

vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({
    cart: null,
    guestItems: [],
    itemCount: 0,
    isLoading: false,
    isSyncing: false,
    addItem: vi.fn().mockResolvedValue(true),
    removeGuestItem: vi.fn(),
    updateGuestQty: vi.fn(),
    setCartSummary: vi.fn(),
    refreshCart: vi.fn(),
  }),
}));

vi.mock('@/components/planner/AiTripCuratorModal', () => ({
  default: () => null,
}));

function renderNavbar() {
  return render(
    <MemoryRouter>
      <Navbar />
    </MemoryRouter>
  );
}

describe('Navbar Profile Dropdown RBAC & Portal Link Resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamAuth.mockReturnValue({
      teamUser: null,
      teamLogout: vi.fn(),
    });
  });

  it('shows Explorer badge for normal customers and points operational portals to public landing pages', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u-cust-1',
        name: 'Zahid Customer',
        email: 'zahid@gmail.com',
        role: 'user',
      },
      isAuthenticated: true,
      isLoading: false,
      portalAccess: null,
      logout: vi.fn(),
    });

    renderNavbar();

    const trigger = screen.getByTestId('navbar-profile-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    expect(screen.getByTestId('dropdown-role-badge')).toHaveTextContent('Explorer');
    expect(screen.getByTestId('dropdown-portal-agent')).toHaveAttribute('href', '/agent/landing');
    expect(screen.getByTestId('dropdown-portal-hospitality')).toHaveAttribute('href', '/hospitality/landing');
    expect(screen.getByTestId('dropdown-portal-driver')).toHaveAttribute('href', '/driver/landing');

    expect(screen.queryByTestId('dropdown-portal-admin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dropdown-portal-sales')).not.toBeInTheDocument();
  });

  it('preserves ADMIN badge and full operational portal links for multi-role platform admin', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'bf12c36e-d38b-49ed-8b22-46fffe440d77',
        name: 'Zahid',
        email: 'zahidreyaz44123@gmail.com',
        role: 'admin',
        employeeCode: 'ADMIN001',
      },
      isAuthenticated: true,
      isLoading: false,
      portalAccess: null,
      logout: vi.fn(),
    });

    renderNavbar();

    const trigger = screen.getByTestId('navbar-profile-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    expect(screen.getByTestId('dropdown-role-badge')).toHaveTextContent('ADMIN • ADMIN001');
    expect(screen.getByTestId('dropdown-portal-agent')).toHaveAttribute('href', '/agent');
    expect(screen.getByTestId('dropdown-portal-hospitality')).toHaveAttribute('href', '/hospitality');
    expect(screen.getByTestId('dropdown-portal-driver')).toHaveAttribute('href', '/driver');
    expect(screen.getByTestId('dropdown-portal-sales')).toHaveAttribute('href', '/sales/portal');
    expect(screen.getByTestId('dropdown-portal-admin')).toHaveAttribute('href', '/admin');
  });

  it('routes approved B2B agents directly to /agent while keeping hospitality and driver on landing pages', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u-agent-1',
        name: 'Alpine Agency',
        email: 'desk@alpine.in',
        role: 'agent',
      },
      isAuthenticated: true,
      isLoading: false,
      portalAccess: {
        userId: 'u-agent-1',
        role: 'agent',
        accountType: 'PARTNER_AGENT',
        badgeLabel: 'B2B Agent',
        isMultiRoleAdmin: false,
        permissions: ['customer:profile', 'portal:agent:dashboard'],
        organization: { id: 'org-1', name: 'Alpine Travels', type: 'AGENCY', tier: 'PRO_DMC', status: 'ACTIVE' },
        partnerProfiles: { agent: null, driver: null, supplier: null },
        activePortalKeys: [],
        resolvedAt: new Date().toISOString(),
        portals: {
          agent: { portal: 'agent', allowed: true, destination: '/agent', landingRoute: '/agent/landing', dashboardRoute: '/agent', status: 'APPROVED', reason: '', ctaLabel: 'Open Agent Desk', badgeText: 'Authorized' },
          hospitality: { portal: 'hospitality', allowed: false, destination: '/hospitality/landing', landingRoute: '/hospitality/landing', dashboardRoute: '/hospitality', status: 'UNAUTHORIZED', reason: '', ctaLabel: 'Explore Hotelier CRS', badgeText: 'Partner Info' },
          driver: { portal: 'driver', allowed: false, destination: '/driver/landing', landingRoute: '/driver/landing', dashboardRoute: '/driver', status: 'NONE', reason: '', ctaLabel: 'Explore Chauffeur Fleet', badgeText: 'Fleet Info' },
          vendor: { portal: 'vendor', allowed: false, destination: '/vendor', landingRoute: '/vendor', dashboardRoute: '/vendor/portal', status: 'NONE', reason: '', ctaLabel: 'Become a Partner' },
          sales: { portal: 'sales', allowed: false, destination: '/sales/auth', landingRoute: '/sales/auth', dashboardRoute: '/sales/portal', status: 'UNAUTHORIZED', reason: '', ctaLabel: 'Staff Login Required' },
          admin: { portal: 'admin', allowed: false, destination: '/sales/auth', landingRoute: '/sales/auth', dashboardRoute: '/admin', status: 'UNAUTHORIZED', reason: '', ctaLabel: 'Admin Only' },
        },
      },
      logout: vi.fn(),
    });

    renderNavbar();

    const trigger = screen.getByTestId('navbar-profile-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    expect(screen.getByTestId('dropdown-role-badge')).toHaveTextContent('B2B Agent');
    expect(screen.getByTestId('dropdown-portal-agent')).toHaveAttribute('href', '/agent');
    expect(screen.getByTestId('dropdown-portal-hospitality')).toHaveAttribute('href', '/hospitality/landing');
    expect(screen.getByTestId('dropdown-portal-driver')).toHaveAttribute('href', '/driver/landing');
  });

  it('displays syncing state badge while profile permissions are loading', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u-loading',
        name: 'Loading User',
        email: 'load@example.com',
        role: 'user',
      },
      isAuthenticated: true,
      isLoading: true,
      portalAccess: null,
      logout: vi.fn(),
    });

    renderNavbar();

    const trigger = screen.getByTestId('navbar-profile-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    expect(screen.getByTestId('dropdown-role-badge')).toHaveTextContent('Syncing…');
  });
});
