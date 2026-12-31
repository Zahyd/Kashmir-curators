import React, { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Search,
  ShieldAlert,
  ArrowLeft,
} from 'lucide-react';
import '@/styles/workspace-os.css';
import '@/styles/hospitality-os.css';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import {
  canAccessHospitalityPortal,
  canManageHospitalityOperations,
  canViewHospitalityFinance,
  isHospitalityReadOnly,
  resolveHospitalityActiveRole,
} from '@/lib/rbac';
import { hospitalityApi } from '@/lib/hospitalityApi';
import type { NotificationEntry } from '@/components/dds/NotificationCenter';

import {
  clearHospitalitySession,
  getHospitalitySession,
  setHospitalityStaffFallbackToken,
} from '../utils/hospitalityAuth';
import { useHospitalityRealtime, type HospitalityRealtimeEventName } from '../hooks/useHospitalityRealtime';
import { clearHospitalityQueryCache, useSectionRefreshBus } from '../hooks/useHospitalityQueryInvalidation';
import { getIstTodayIso } from '../utils/istDate';
import { buildPriorityQueue } from '../utils/hospitalityFormatters';
import type {
  HotelRecord,
  HotelRoomRecord,
  HospitalitySession,
  ReservationRecord,
} from '../types/hospitality';

import { HospitalityAuthGate } from '../components/HospitalityAuthGate';
import { HospitalitySidebar } from '../components/HospitalitySidebar';
import { HospitalityTopNav } from '../components/shared/HospitalityTopNav';
import { UnifiedOperationsWorkspace } from '../components/UnifiedOperationsWorkspace';
import { ReservationsWorkspace } from '../components/ReservationsWorkspace';
import { HotelReceptionPortal } from '../components/HotelReceptionPortal';
import { BookingDispatchDesk } from '../components/BookingDispatchDesk';
import { EmployeeAttendanceDesk } from '../components/EmployeeAttendanceDesk';
import { HotelDirectoryManager } from '../components/HotelDirectoryManager';
import { AccommodationManager } from '../components/AccommodationManager';
import { HousekeepingBoard } from '../components/HousekeepingBoard';
import { MaintenanceDesk } from '../components/MaintenanceDesk';
import { WinterOpsCockpit } from '../components/WinterOpsCockpit';
import { SeasonalTariffManager } from '../components/SeasonalTariffManager';
import { SettlementLedgerView } from '../components/SettlementLedgerView';
import { RevenueAnalyticsView } from '../components/RevenueAnalyticsView';
import { InventoryExchangeDesk } from '../components/InventoryExchangeDesk';
import { TripContinuityCenter } from '@/modules/continuity/TripContinuityCenter';
import { useSelectiveInventoryRefresh } from '@/modules/inventory';

const normalizeHospitalityTab = (rawTab?: string | null): string => {
  const t = (rawTab || '').trim().toLowerCase();
  if (!t || t === 'dashboard') return 'overview';
  if (t === 'bookings') return 'dispatch';
  if (t === 'rooms') return 'accommodations';
  if (t === 'front-desk' || t === 'frontdesk') return 'reception';
  if (t === 'winter' || t === 'winterops') return 'winter-ops';
  if (t === 'settlements') return 'settlement';
  return t;
};

export const HospitalityDashboard: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, logout: authLogout } = useAuth();
  const { teamUser, isTeamAuthenticated, teamLogout } = useTeamAuth();
  const { theme, toggleTheme } = useTheme();

  const [session, setSession] = useState<HospitalitySession | null>(() => getHospitalitySession());
  const [activeTab, setActiveTabState] = useState<string>(() => {
    const params = new URLSearchParams(location.search);
    return normalizeHospitalityTab(params.get('tab'));
  });
  const [isCollapsed, setIsCollapsedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hospitality_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const setIsCollapsed = useCallback((val: boolean) => {
    setIsCollapsedState(val);
    try {
      localStorage.setItem('hospitality_sidebar_collapsed', String(val));
    } catch {
      // Ignore storage quota / private mode
    }
  }, []);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedHotelId, setSelectedHotelId] = useState<string>('ALL');
  const [operationalDate, setOperationalDate] = useState<string>(() => getIstTodayIso());
  const [hotels, setHotels] = useState<HotelRecord[]>([]);
  const [hotelsLoaded, setHotelsLoaded] = useState(false);
  const [headerReservations, setHeaderReservations] = useState<ReservationRecord[]>([]);
  const [headerRooms, setHeaderRooms] = useState<HotelRoomRecord[]>([]);
  const [headerError, setHeaderError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [pendingResponsesCount, setPendingResponsesCount] = useState(0);
  const [presenceCount, setPresenceCount] = useState(0);
  const [dirtyRoomsCount, setDirtyRoomsCount] = useState(0);
  const [openMaintenanceCount, setOpenMaintenanceCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState('');
  const [readAlertIds, setReadAlertIds] = useState<Set<string>>(() => new Set());
  const [createBookingTrigger, setCreateBookingTrigger] = useState(0);
  const [inspectReservationId, setInspectReservationId] = useState<string | null>(null);

  const headerSeqRef = useRef(0);
  const headerAbortRef = useRef<AbortController | null>(null);

  const { sectionTicks, triggerForEvent, triggerAll, getTick } = useSectionRefreshBus();
  const scheduleInventoryRefresh = useSelectiveInventoryRefresh();

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      triggerAll();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [triggerAll]);

  const urlParams = new URLSearchParams(location.search);
  const publicReceptionToken = urlParams.get('token') || '';

  // Sync URL ?tab=... param cleanly
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (tabParam) {
      const normalized = normalizeHospitalityTab(tabParam);
      if (normalized !== activeTab) {
        setActiveTabState(normalized);
      }
    }
  }, [location.search, activeTab]);

  const setActiveTab = useCallback(
    (nextTab: string) => {
      const normalized = normalizeHospitalityTab(nextTab);
      setActiveTabState(normalized);
      const params = new URLSearchParams(location.search);
      params.set('tab', normalized);
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
    },
    [location.pathname, location.search, navigate]
  );

  // Resolve authorization across Portal Key session, TeamAuth user, or standard staff AuthContext
  const hasPortalSession = Boolean(session?.accessKey);
  const hasTeamHospitality = Boolean(isTeamAuthenticated && teamUser && canAccessHospitalityPortal(teamUser.role));
  const hasUserHospitality = Boolean(user && canAccessHospitalityPortal(user.role));
  const isAuthorized = hasPortalSession || hasTeamHospitality || hasUserHospitality;
  const isPublicReceptionLink = Boolean(!isAuthorized && publicReceptionToken && (activeTab === 'reception' || !urlParams.get('tab')));

  const hasDisallowedSession =
    !isAuthorized &&
    ((isTeamAuthenticated && Boolean(teamUser)) || Boolean(user));

  const activeRole = resolveHospitalityActiveRole({
    sessionRole: session?.role,
    hasSession: hasPortalSession,
    teamRole: hasTeamHospitality ? teamUser?.role : null,
    userRole: hasUserHospitality ? user?.role : null,
  });
  const canSeeFinance = canViewHospitalityFinance(activeRole);
  const canMutateOps = canManageHospitalityOperations(activeRole);
  const readOnlyMode = isHospitalityReadOnly(activeRole);

  // Keep staff fallback token registered synchronously for hospitalityApi whenever team/staff auth is active
  useLayoutEffect(() => {
    if (hasTeamHospitality) {
      const teamToken = localStorage.getItem('teamToken');
      setHospitalityStaffFallbackToken(teamToken || null);
      return;
    }
    if (hasUserHospitality) {
      const authToken = localStorage.getItem('auth_token') || localStorage.getItem('token');
      setHospitalityStaffFallbackToken(authToken || null);
      return;
    }
    setHospitalityStaffFallbackToken(null);
  }, [hasTeamHospitality, hasUserHospitality, teamUser?.code, user?.id]);

  // Clear cached sensitive data whenever propertyScope or activeRole changes
  const securityFingerprint = `${session?.propertyScope || 'ALL'}|${session?.organizationId || ''}|${activeRole}`;
  const prevFingerprintRef = useRef(securityFingerprint);
  useEffect(() => {
    if (prevFingerprintRef.current !== securityFingerprint) {
      clearHospitalityQueryCache(queryClient);
      setHeaderReservations([]);
      setHeaderRooms([]);
      prevFingerprintRef.current = securityFingerprint;
    }
  }, [securityFingerprint, queryClient]);

  // Display session when logged in via Team/Staff auth
  const effectiveSession: HospitalitySession | null =
    session ||
    (hasTeamHospitality && teamUser
      ? {
          id: teamUser.id || teamUser.code,
          accessKey: teamUser.code,
          assignedName: teamUser.name,
          role: teamUser.role,
          portalType: 'TEAM_PORTAL',
          propertyScope: 'ALL',
          loginTime: teamUser.loginTime,
          designation: teamUser.role.toUpperCase(),
        }
      : hasUserHospitality && user
        ? {
            id: user.id,
            accessKey: user.employeeCode || 'STAFF',
            assignedName: user.name || user.email,
            role: user.role || 'operations',
            portalType: 'STAFF_AUTH',
            propertyScope: 'ALL',
            loginTime: new Date().toISOString(),
            designation: (user.role || 'STAFF').toUpperCase(),
          }
        : null);

  const purgeClientSensitiveState = useCallback(() => {
    clearHospitalityQueryCache(queryClient);
    setHotels([]);
    setHotelsLoaded(false);
    setHeaderReservations([]);
    setHeaderRooms([]);
    setPendingResponsesCount(0);
    setPresenceCount(0);
    setDirtyRoomsCount(0);
    setOpenMaintenanceCount(0);
    setReadAlertIds(new Set());
  }, [queryClient]);

  const loadHeaderMetadata = useCallback(async () => {
    if (!isAuthorized) return;
    headerAbortRef.current?.abort();
    const controller = new AbortController();
    headerAbortRef.current = controller;
    const seq = ++headerSeqRef.current;

    setIsSyncing(true);
    setHeaderError(null);
    try {
      const [hotelResult, kpiResult, dashResult, presenceResult, resResult, roomResult] = await Promise.allSettled([
        hospitalityApi.getHotels(true, controller.signal),
        hospitalityApi.getKpiSummary(selectedHotelId, controller.signal),
        hospitalityApi.getOperationsDashboard(selectedHotelId, controller.signal),
        hospitalityApi.getLivePresence(controller.signal),
        hospitalityApi.getReservations({ hotelId: selectedHotelId }, controller.signal),
        hospitalityApi.getRooms(selectedHotelId, controller.signal),
      ]);

      if (seq !== headerSeqRef.current || controller.signal.aborted) return;

      if (hotelResult.status === 'fulfilled' && Array.isArray(hotelResult.value)) {
        setHotels(hotelResult.value);
        setHotelsLoaded(true);
        setLastSyncedAt(new Date().toISOString());
      } else if (hotelResult.status === 'rejected') {
        const err = hotelResult.reason;
        if ((err as { name?: string })?.name !== 'AbortError') {
          setHeaderError(err instanceof Error ? err.message : 'Unable to load properties.');
        }
      }
      if (kpiResult.status === 'fulfilled' && kpiResult.value && typeof kpiResult.value.pendingHotelResponses === 'number') {
        setPendingResponsesCount(kpiResult.value.pendingHotelResponses);
      }
      if (dashResult.status === 'fulfilled' && dashResult.value) {
        setDirtyRoomsCount(Number(dashResult.value.housekeeping?.dirty ?? dashResult.value.dirtyRooms ?? 0));
        setOpenMaintenanceCount(Number(dashResult.value.maintenanceRequests ?? dashResult.value.maintenanceRooms ?? 0));
      }
      if (presenceResult.status === 'fulfilled' && presenceResult.value && typeof presenceResult.value.totalActive === 'number') {
        setPresenceCount(presenceResult.value.totalActive);
      }
      if (resResult.status === 'fulfilled' && Array.isArray(resResult.value)) {
        setHeaderReservations(resResult.value);
      }
      if (roomResult.status === 'fulfilled' && Array.isArray(roomResult.value)) {
        setHeaderRooms(roomResult.value);
      }
    } finally {
      if (seq === headerSeqRef.current) setIsSyncing(false);
    }
  }, [isAuthorized, selectedHotelId]);

  const headerTick = sectionTicks.header || 0;
  useEffect(() => {
    loadHeaderMetadata();
    return () => headerAbortRef.current?.abort();
  }, [loadHeaderMetadata, headerTick]);

  const handleRealtimeEvent = useCallback(
    (eventName: HospitalityRealtimeEventName, payload: Record<string, unknown>) => {
      // Handle real-time portal key revocation immediately
      if (eventName === 'portal-key-status-updated' && session?.accessKey) {
        const eventKey = String(payload?.accessKey || '').toUpperCase();
        const eventStatus = String(payload?.status || '').toUpperCase();
        if (eventKey && eventKey === session.accessKey.toUpperCase() && eventStatus && eventStatus !== 'ACTIVE') {
          toast.error('Your Hospitality access key was revoked or expired.');
          clearHospitalitySession();
          purgeClientSensitiveState();
          setSession(null);
          return;
        }
      }

      if (eventName === 'permissions-updated') {
        toast.info('Access permissions updated — refreshing authorized data.');
        clearHospitalityQueryCache(queryClient);
        triggerAll();
        return;
      }

      // Skip high-frequency presence pulses from triggering full refreshes
      if (eventName === 'employee-pulse' || eventName === 'notification:acked') return;

      if (eventName === 'EMPLOYEE_STATUS_CHANGED') {
        hospitalityApi
          .getLivePresence()
          .then((res) => {
            if (res && typeof res.totalActive === 'number') setPresenceCount(res.totalActive);
          })
          .catch(() => {});
        triggerForEvent(eventName);
        return;
      }

      scheduleInventoryRefresh(eventName);
      triggerForEvent(eventName);

      if (eventName === 'hotel-reply-processed' || eventName === 'hotel-crs-inquiry') {
        if (typeof payload?.message === 'string' && payload.message) {
          toast.info(payload.message);
        }
      }
    },
    [session?.accessKey, purgeClientSensitiveState, queryClient, scheduleInventoryRefresh, triggerAll, triggerForEvent]
  );

  const handleReconnect = useCallback(() => {
    triggerAll();
  }, [triggerAll]);

  const { connectionStatus, transport, latencyMs, lastEventAt } = useHospitalityRealtime({
    enabled: isAuthorized,
    hotelId: selectedHotelId,
    onEvent: handleRealtimeEvent,
    onReconnect: handleReconnect,
  });

  // Actionable Notification Center derived strictly from real loaded priority queue items
  const notifications = useMemo<NotificationEntry[]>(() => {
    const queue = buildPriorityQueue({
      reservations: headerReservations,
      rooms: headerRooms,
    });
    return queue.slice(0, 12).map((item) => ({
      id: item.id,
      title: item.title,
      message: item.subtitle,
      createdAt: item.timestamp,
      read: readAlertIds.has(item.id),
      tone: item.severity === 'critical' ? 'danger' : item.severity === 'warning' ? 'warning' : 'info',
      onSelect: () => {
        if (item.reservationId) {
          setActiveTab('overview');
          setInspectReservationId(item.reservationId);
        } else {
          setActiveTab(item.targetTab);
        }
      },
    }));
  }, [headerReservations, headerRooms, readAlertIds, setActiveTab]);

  // Keyboard shortcuts: Cmd/Ctrl+K Palette & Alt+1..9 tab switching (preserving E2E contract)
  useEffect(() => {
    if (!isAuthorized) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if (e.altKey) {
        const tabs = ['overview', 'reception', 'dispatch', 'attendance', 'hotels', 'accommodations', 'inventory', 'tariffs'];
        if (canSeeFinance) tabs.push('settlement');
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < tabs.length) {
          e.preventDefault();
          setActiveTab(tabs[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isAuthorized, canSeeFinance, setActiveTab]);

  const handleLogout = () => {
    clearHospitalitySession();
    setHospitalityStaffFallbackToken(null);
    purgeClientSensitiveState();
    setSession(null);
    if (isTeamAuthenticated) {
      teamLogout();
    } else if (user) {
      authLogout();
    }
    toast.success('Signed out from Hospitality CRS Portal.');
  };

  if (isPublicReceptionLink) {
    return (
      <div className="ws-shell hosp-os min-h-screen p-4 sm:p-6">
        <div className="max-w-5xl mx-auto">
          <HotelReceptionPortal
            selectedHotelId="ALL"
            hotels={[]}
            activeRole="hospitality"
            publicToken={publicReceptionToken}
          />
        </div>
      </div>
    );
  }

  if (hasDisallowedSession) {
    return (
      <div className="ws-shell hosp-os min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full hosp-panel p-6 sm:p-8 space-y-5 border-[var(--ws-err-ink)]/30">
          <div className="flex items-center gap-3 text-[var(--ws-err-ink)]">
            <ShieldAlert className="h-8 w-8 shrink-0" />
            <div>
              <h1 className="text-xl font-bold text-[var(--ws-ink)]">Restricted Access</h1>
              <p className="text-xs text-[var(--ws-ink-muted)]">Hospitality RBAC Enforcement</p>
            </div>
          </div>
          <p className="text-sm text-[var(--ws-ink-muted)] leading-relaxed">
            Your active account role (<span className="font-semibold text-[var(--ws-ink)] uppercase">{user?.role || teamUser?.role || 'unauthorized'}</span>) is not authorized for the Hospitality Operations Dashboard. Only authorized hospitality, operations, finance, sales, and admin staff may enter.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate('/hospitality/landing')} className="gap-2 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
              Explore Hospitality Overview
            </Button>
            <Button variant="outline" onClick={() => navigate('/')} className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Return Home
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                if (isTeamAuthenticated) teamLogout();
                else authLogout();
              }}
            >
              Switch Account / Use Portal Key
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <HospitalityAuthGate
        onAuthenticated={(newSession) => {
          setSession(newSession);
          toast.success(`Welcome to Hospitality CRS, ${newSession.assignedName}`);
        }}
      />
    );
  }

  const commandItems = [
    { id: 'overview', label: 'Operations Dashboard', keywords: 'kpi overview front office arrivals departures' },
    { id: 'reception', label: 'Hotel Reception Portal', keywords: 'front desk crs availability alternative clarify' },
    { id: 'reservations', label: 'Reservations Calendar', keywords: 'tape chart booking timeline wizard' },
    { id: 'dispatch', label: 'Send Booking & Vouchers', keywords: 'dispatch voucher email guest preview' },
    { id: 'accommodations', label: 'Accommodations & Rooms', keywords: 'categories rooms floor matrix' },
    { id: 'inventory', label: 'Inventory & Availability Calendar', keywords: 'allotment calendar bulk edit quick update holds blockout' },
    { id: 'housekeeping', label: 'Housekeeping Board', keywords: 'clean dirty inspect turnover' },
    { id: 'maintenance', label: 'Maintenance & Engineering Desk', keywords: 'repairs tickets blocks' },
    { id: 'winter-ops', label: 'Winter Operations & Arrival Readiness', keywords: 'bukhari firewood generator boiler snow ghat' },
    { id: 'hotels', label: 'Hotels & Houseboats Directory', keywords: 'property partners contact' },
    { id: 'tariffs', label: 'Seasonal Tariffs & Rates', keywords: 'pricing multiplier peak season overlap' },
    { id: 'attendance', label: 'Employee Attendance', keywords: 'clock in break shift radar presence' },
    { id: 'revenue', label: 'Revenue & Analytics', keywords: 'occupancy adr revpar chart' },
    ...(canSeeFinance
      ? [{ id: 'settlement', label: 'Settlement & Bank Dues', keywords: 'payout bank ifsc neft finance reconciliation' }]
      : []),
  ].filter(
    (item) =>
      !commandSearch.trim() ||
      item.label.toLowerCase().includes(commandSearch.toLowerCase()) ||
      item.keywords.includes(commandSearch.toLowerCase())
  );

  return (
    <div className="ws-shell hosp-os min-h-screen flex pb-16 lg:pb-0">
      <HospitalitySidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        session={effectiveSession}
        activeRole={activeRole}
        onLogout={handleLogout}
        pendingResponsesCount={pendingResponsesCount}
        hotelsCount={hotels.length}
        presenceCount={presenceCount}
        dirtyRoomsCount={dirtyRoomsCount}
        openMaintenanceCount={openMaintenanceCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <HospitalityTopNav
          hotels={hotels}
          hotelsLoaded={hotelsLoaded}
          selectedHotelId={selectedHotelId}
          onSelectHotel={setSelectedHotelId}
          operationalDate={operationalDate}
          onOperationalDateChange={setOperationalDate}
          connectionStatus={connectionStatus}
          transport={transport}
          latencyMs={latencyMs}
          lastSyncedAt={lastSyncedAt}
          isSyncing={isSyncing}
          onRefresh={triggerAll}
          onOpenCommand={() => setCommandOpen(true)}
          onOpenMobileDrawer={() => setMobileMenuOpen(true)}
          onNavigateTab={setActiveTab}
          onOpenNewBooking={() => {
            setActiveTab('overview');
            setCreateBookingTrigger((n) => n + 1);
          }}
          onInspectReservation={(resId) => {
            setActiveTab('overview');
            setInspectReservationId(resId);
          }}
          quickSearchReservations={headerReservations}
          notifications={notifications}
          onMarkNotificationRead={(id) =>
            setReadAlertIds((prev) => new Set([...prev, id]))
          }
          onMarkAllNotificationsRead={() =>
            setReadAlertIds(new Set(notifications.map((n) => n.id)))
          }
          theme={theme}
          onToggleTheme={toggleTheme}
          activeRole={activeRole}
          readOnlyMode={readOnlyMode}
          canMutate={canMutateOps}
          session={effectiveSession}
          onLogout={handleLogout}
        />

        {/* Main Active Section */}
        <main className="flex-1 p-3.5 sm:p-5 lg:p-6 max-w-[1680px] w-full mx-auto space-y-4 min-w-0">
          {isOffline && (
            <div role="status" className="rounded-xl px-4 py-2.5 text-xs font-medium bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] border border-[var(--ws-gold)]/35">
              You appear to be offline. Showing last cached records until your connection returns.
            </div>
          )}
          {headerError && (
            <div role="alert" className="rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] border border-[var(--ws-err-ink)]/20">
              <span>{headerError}</span>
              <Button type="button" size="sm" variant="outline" onClick={triggerAll} className="h-7 text-xs bg-[var(--ws-surface)]">
                Retry
              </Button>
            </div>
          )}

          {(activeTab === 'overview' || activeTab === 'dashboard') && (
            <UnifiedOperationsWorkspace
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              operationalDate={operationalDate}
              refreshSignal={getTick('overview')}
              onRefreshParent={triggerAll}
              onNavigateTab={setActiveTab}
              externalCreateTrigger={createBookingTrigger}
              externalInspectId={inspectReservationId}
              onClearExternalInspect={() => setInspectReservationId(null)}
            />
          )}

          {activeTab === 'reservations' && (
            <ReservationsWorkspace
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              operationalDate={operationalDate}
              refreshSignal={getTick('reservations')}
              onRefreshParent={triggerAll}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'reception' && (
            <HotelReceptionPortal
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('reception')}
              onRefreshParent={triggerAll}
              publicToken={publicReceptionToken || undefined}
            />
          )}

          {(activeTab === 'dispatch' || activeTab === 'bookings') && (
            <BookingDispatchDesk
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('dispatch')}
              onRefreshParent={triggerAll}
            />
          )}

          {activeTab === 'attendance' && (
            <EmployeeAttendanceDesk
              activeRole={activeRole}
              session={effectiveSession}
              refreshSignal={getTick('attendance')}
            />
          )}

          {activeTab === 'hotels' && (
            <HotelDirectoryManager
              selectedHotelId={selectedHotelId}
              onSelectHotel={setSelectedHotelId}
              activeRole={activeRole}
              refreshSignal={getTick('hotels')}
              onHotelsUpdated={loadHeaderMetadata}
            />
          )}

          {activeTab === 'accommodations' && (
            <AccommodationManager
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              onSelectHotel={setSelectedHotelId}
              activeRole={activeRole}
              refreshSignal={getTick('accommodations')}
              onSendBooking={(hotelId) => {
                setSelectedHotelId(hotelId);
                setActiveTab('dispatch');
              }}
            />
          )}

          {activeTab === 'housekeeping' && (
            <HousekeepingBoard
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('housekeeping')}
              onDataChange={triggerAll}
            />
          )}

          {activeTab === 'maintenance' && (
            <MaintenanceDesk
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('maintenance')}
              onDataChange={triggerAll}
            />
          )}

          {activeTab === 'winter-ops' && (
            <WinterOpsCockpit
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('winter-ops')}
              onDataChange={triggerAll}
            />
          )}

          {activeTab === 'inventory' && (
            <div className="space-y-6">
              <InventoryExchangeDesk
                selectedHotelId={selectedHotelId}
                hotels={hotels}
                activeRole={activeRole}
                connectionStatus={connectionStatus}
                lastEventAt={lastEventAt}
              />
              {canMutateOps && (
                <TripContinuityCenter
                  mode="supplier"
                  token={
                    localStorage.getItem('hospitality_token') ||
                    localStorage.getItem('hospitality_portal_token') ||
                    (hasTeamHospitality ? localStorage.getItem('teamToken') : null) ||
                    localStorage.getItem('auth_token') ||
                    null
                  }
                />
              )}
            </div>
          )}

          {activeTab === 'tariffs' && (
            <SeasonalTariffManager
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={getTick('tariffs')}
            />
          )}

          {activeTab === 'revenue' && (
            <RevenueAnalyticsView
              selectedHotelId={selectedHotelId}
              activeRole={activeRole}
              refreshSignal={getTick('revenue')}
              onOpenSettlements={canSeeFinance ? () => setActiveTab('settlement') : undefined}
            />
          )}

          {activeTab === 'settlement' &&
            (canSeeFinance ? (
              <SettlementLedgerView
                selectedHotelId={selectedHotelId}
                hotels={hotels}
                onSelectHotel={setSelectedHotelId}
                activeRole={activeRole}
                refreshSignal={getTick('settlement')}
              />
            ) : (
              <div className="hosp-panel border-[var(--ws-gold)]/35 p-8 text-center max-w-lg mx-auto my-8 space-y-4">
                <ShieldAlert className="h-10 w-10 text-[var(--ws-gold-ink)] mx-auto" />
                <h2 className="text-lg font-bold">Access Restricted — Finance &amp; Admin Only</h2>
                <p className="text-sm text-[var(--ws-ink-muted)]">
                  Settlement ledgers, vendor payouts, and hotel bank coordinates require Finance or SuperAdmin authorization.
                </p>
                <Button onClick={() => setActiveTab('overview')} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                  Return to Operations Dashboard
                </Button>
              </div>
            ))}
        </main>
      </div>

      {/* Quick Command Palette */}
      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Hospitality Quick Jump</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={commandSearch}
                onChange={(e) => setCommandSearch(e.target.value)}
                placeholder="Jump to workspace tab…"
                className="pl-9 rounded-xl"
                autoFocus
              />
            </div>
            <div className="space-y-1 max-h-80 overflow-y-auto hosp-scroll-thin">
              {commandItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setCommandOpen(false);
                    setCommandSearch('');
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm hover:bg-[var(--ws-surface-soft)] text-left transition-colors"
                >
                  <span>{item.label}</span>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {item.id}
                  </Badge>
                </button>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default HospitalityDashboard;
