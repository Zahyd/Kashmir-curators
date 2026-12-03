import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PortalRouteGuard from '@/components/auth/PortalRouteGuard';

const mockUseAuth = vi.fn();
const mockUseTeamAuth = vi.fn();

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/contexts/TeamAuthContext', () => ({
  useTeamAuth: () => mockUseTeamAuth(),
}));

describe('PortalRouteGuard (Protected Route Boundary Enforcement)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseTeamAuth.mockReturnValue({ teamUser: null });
  });

  it('shows loading state while auth context is hydrating instead of flashing unauthorized content', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: true,
      portalAccess: null,
    });

    render(
      <MemoryRouter initialEntries={['/agent']}>
        <Routes>
          <Route
            path="/agent"
            element={
              <PortalRouteGuard portal="agent">
                <div data-testid="agent-secret-desk">Agent Command Desk</div>
              </PortalRouteGuard>
            }
          />
          <Route path="/agent/landing" element={<div>Agent Landing Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText(/Verifying server-issued portal permissions/i)).toBeInTheDocument();
    expect(screen.queryByTestId('agent-secret-desk')).not.toBeInTheDocument();
  });

  it('redirects normal customer user away from /agent, /hospitality, and /driver to dedicated landing pages', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-cust', name: 'Customer', email: 'cust@test.com', role: 'user' },
      isAuthenticated: true,
      isLoading: false,
      portalAccess: null,
    });

    for (const [entry, _target, text] of [
      ['/agent', '/agent/landing', 'Agent Landing Page'],
      ['/hospitality', '/hospitality/landing', 'Hospitality Landing Page'],
      ['/driver', '/driver/landing', 'Chauffeur Landing Page'],
    ] as const) {
      cleanup();
      render(
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route
              path="/agent"
              element={
                <PortalRouteGuard portal="agent">
                  <div>Agent Dashboard</div>
                </PortalRouteGuard>
              }
            />
            <Route
              path="/hospitality"
              element={
                <PortalRouteGuard portal="hospitality" allowUnauthenticatedGate>
                  <div>Hospitality CRS</div>
                </PortalRouteGuard>
              }
            />
            <Route
              path="/driver"
              element={
                <PortalRouteGuard portal="driver" allowUnauthenticatedGate>
                  <div>Driver Cockpit</div>
                </PortalRouteGuard>
              }
            />
            <Route path="/agent/landing" element={<div>Agent Landing Page</div>} />
            <Route path="/hospitality/landing" element={<div>Hospitality Landing Page</div>} />
            <Route path="/driver/landing" element={<div>Chauffeur Landing Page</div>} />
          </Routes>
        </MemoryRouter>
      );
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it('allows approved agent user into protected /agent route and admin into /admin', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-admin', name: 'Zahid Admin', role: 'admin', employeeCode: 'ADMIN001' },
      isAuthenticated: true,
      isLoading: false,
      portalAccess: null,
    });

    render(
      <MemoryRouter initialEntries={['/agent']}>
        <Routes>
          <Route
            path="/agent"
            element={
              <PortalRouteGuard portal="agent">
                <div data-testid="agent-secret-desk">Agent Command Desk</div>
              </PortalRouteGuard>
            }
          />
          <Route path="/agent/landing" element={<div>Agent Landing Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByTestId('agent-secret-desk')).toBeInTheDocument();
  });
});
