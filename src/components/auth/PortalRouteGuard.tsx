import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import PageLoading from '@/components/layout/PageLoading';
import { getHospitalitySession } from '@/modules/hospitality/utils/hospitalityAuth';
import { getDriverPortalToken } from '@/lib/authSession';
import {
  resolvePortalRouting,
  type PortalKey,
} from '@/lib/portalRoutingEngine';

interface PortalRouteGuardProps {
  portal: PortalKey;
  children: React.ReactNode;
  /**
   * When true (default for operational partner portals like Hospitality & Driver),
   * completely unauthenticated requests still reach the dedicated Portal Auth Gate
   * (so KC-HOSP-* / KC-DRV-* Portal Key and Pilot credentials remain directly usable),
   * while any logged-in customer or unauthorized role is cleanly routed to the
   * public-facing Landing Page instead of entering or auto-upgrading in a dashboard.
   */
  allowUnauthenticatedGate?: boolean;
  fallbackPath?: string;
}

export const PortalRouteGuard: React.FC<PortalRouteGuardProps> = ({
  portal,
  children,
  allowUnauthenticatedGate = false,
  fallbackPath,
}) => {
  const location = useLocation();
  const { user, isAuthenticated, isLoading, portalAccess } = useAuth();
  const { teamUser } = useTeamAuth();

  if (isLoading) {
    return (
      <PageLoading
        fullScreen
        message="Verifying server-issued portal permissions..."
      />
    );
  }

  let hospitalitySession: ReturnType<typeof getHospitalitySession> = null;
  let driverPortalToken: string | null = null;
  try {
    hospitalitySession = getHospitalitySession();
    driverPortalToken = getDriverPortalToken();
  } catch {
    hospitalitySession = null;
    driverPortalToken = null;
  }

  const hasDriverSession = Boolean(driverPortalToken);
  const routing = resolvePortalRouting({
    authUser: user,
    teamUser,
    portalAccess,
    hasHospitalitySession: Boolean(hospitalitySession?.accessKey),
    hospitalitySessionRole: hospitalitySession?.role,
    hasDriverPortalSession: hasDriverSession,
    driverApprovalStatus: portalAccess?.partnerProfiles?.driver?.approvalStatus,
  });

  const resolution = routing.resolvePortal(portal);
  const queryParams = new URLSearchParams(location.search);

  // Public hotel confirmation links (?token=...) are handled cleanly inside HospitalityDashboard
  if (portal === 'hospitality' && queryParams.get('token')) {
    return <>{children}</>;
  }

  if (resolution.allowed) {
    return <>{children}</>;
  }

  // Driver special lifecycle: pending/rejected drivers with role='driver' see the built-in KYC status gate on /driver
  // without exposing cockpit controls, while normal customers / wrong roles redirect to /driver/landing.
  if (
    portal === 'driver' &&
    String(user?.role || '').toLowerCase() === 'driver' &&
    ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED'].includes(resolution.status.toUpperCase())
  ) {
    return <>{children}</>;
  }

  // Unauthenticated access to Hospitality/Driver gate preserves direct Portal Key / Pilot Sign In screen
  const hasNoAuthenticatedSession = !isAuthenticated && !teamUser && !hospitalitySession?.accessKey && !driverPortalToken;
  if (allowUnauthenticatedGate && hasNoAuthenticatedSession) {
    return <>{children}</>;
  }

  const targetDestination = fallbackPath || resolution.landingRoute;
  return (
    <Navigate
      to={targetDestination}
      replace
      state={{
        from: location.pathname + location.search,
        portalBlocked: portal,
        status: resolution.status,
        reason: resolution.reason,
      }}
    />
  );
};

export default PortalRouteGuard;
