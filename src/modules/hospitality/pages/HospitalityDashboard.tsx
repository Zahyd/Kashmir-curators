import React, { useState, useEffect, useCallback, useLayoutEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  RefreshCw,
  Wifi,
  WifiOff,
  Search,
  ShieldAlert,
  ShieldCheck,
  Clock,
  Command as CommandIcon,
  ArrowLeft,
  Lock,
  ChevronDown,
  Moon,
  Sun,
} from 'lucide-react';
import '@/styles/workspace-os.css';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';

import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import {
  canAccessHospitalityPortal,
  canViewHospitalityFinance,
  isHospitalityReadOnly,
  resolveHospitalityActiveRole,
} from '@/lib/rbac';
import { hospitalityApi } from '@/lib/hospitalityApi';

import {
  clearHospitalitySession,
  getHospitalitySession,
  setHospitalityStaffFallbackToken,
} from '../utils/hospitalityAuth';
import { useHospitalityRealtime, type HospitalityRealtimeEventName } from '../hooks/useHospitalityRealtime';
import type { HotelRecord, HospitalitySession } from '../types/hospitality';

import { HospitalityAuthGate } from '../components/HospitalityAuthGate';
import { HospitalitySidebar } from '../components/HospitalitySidebar';
import { UnifiedOperationsWorkspace } from '../components/UnifiedOperationsWorkspace';
import { HotelReceptionPortal } from '../components/HotelReceptionPortal';
import { BookingDispatchDesk } from '../components/BookingDispatchDesk';
import { EmployeeAttendanceDesk } from '../components/EmployeeAttendanceDesk';
import { HotelDirectoryManager } from '../components/HotelDirectoryManager';
import { AccommodationManager } from '../components/AccommodationManager';
import { SeasonalTariffManager } from '../components/SeasonalTariffManager';
import { SettlementLedgerView } from '../components/SettlementLedgerView';
import { InventoryExchangeDesk } from '../components/InventoryExchangeDesk';
import { useSelectiveInventoryRefresh } from '@/modules/inventory';

const normalizeHospitalityTab = (rawTab?: string | null): string => {
  const t = (rawTab || '').trim().toLowerCase();
  if (!t || t === 'dashboard') return 'overview';
  if (t === 'bookings') return 'dispatch';
  return t;
};

export const HospitalityDashboard: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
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

  const [selectedHotelId, setSelectedHotelId] = useState<string>('ALL');
  const [hotels, setHotels] = useState<HotelRecord[]>([]);
  const [hotelsLoaded, setHotelsLoaded] = useState(false);
  const [headerError, setHeaderError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [pendingResponsesCount, setPendingResponsesCount] = useState(0);
  const [presenceCount, setPresenceCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      setRefreshTick((t) => t + 1);
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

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

  // Build synthetic display session when logged in as Team/Admin user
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

  const loadHeaderMetadata = useCallback(async () => {
    if (!isAuthorized) return;
    setIsSyncing(true);
    setHeaderError(null);
    try {
      const [hotelResult, kpiResult, presenceResult] = await Promise.allSettled([
        hospitalityApi.getHotels(true),
        hospitalityApi.getKpiSummary(selectedHotelId),
        hospitalityApi.getLivePresence(),
      ]);

      if (hotelResult.status === 'fulfilled' && Array.isArray(hotelResult.value)) {
        setHotels(hotelResult.value);
        setHotelsLoaded(true);
        setLastSyncedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      } else if (hotelResult.status === 'rejected') {
        const msg = hotelResult.reason instanceof Error ? hotelResult.reason.message : 'Unable to load properties.';
        setHeaderError(msg);
      }
      if (kpiResult.status === 'fulfilled' && kpiResult.value && typeof kpiResult.value.pendingHotelResponses === 'number') {
        setPendingResponsesCount(kpiResult.value.pendingHotelResponses);
      }
      if (presenceResult.status === 'fulfilled' && presenceResult.value && typeof presenceResult.value.totalActive === 'number') {
        setPresenceCount(presenceResult.value.totalActive);
      }
    } finally {
      setIsSyncing(false);
    }
  }, [isAuthorized, selectedHotelId]);

  useEffect(() => {
    loadHeaderMetadata();
  }, [loadHeaderMetadata, refreshTick]);

  const scheduleInventoryRefresh = useSelectiveInventoryRefresh();

  const handleRealtimeEvent = useCallback(
    (eventName: HospitalityRealtimeEventName, payload: Record<string, unknown>) => {
      // Handle real-time portal key revocation immediately
      if (eventName === 'portal-key-status-updated' && session?.accessKey) {
        const eventKey = String(payload?.accessKey || '').toUpperCase();
        const eventStatus = String(payload?.status || '').toUpperCase();
        if (eventKey && eventKey === session.accessKey.toUpperCase() && eventStatus && eventStatus !== 'ACTIVE') {
          toast.error('Your Hospitality access key was revoked or expired.');
          clearHospitalitySession();
          setSession(null);
          return;
        }
      }
      // Avoid cascading full reloads on high-frequency presence heartbeats
      if (eventName === 'employee-pulse' || eventName === 'notification:acked') return;
      if (eventName === 'EMPLOYEE_STATUS_CHANGED') {
        hospitalityApi
          .getLivePresence()
          .then((res) => {
            if (res && typeof res.totalActive === 'number') setPresenceCount(res.totalActive);
          })
          .catch(() => {});
        return;
      }
      // Selectively refresh affected TanStack Query inventory caches (coalesced, no full page reload)
      scheduleInventoryRefresh(eventName);
      setRefreshTick((t) => t + 1);
      if (eventName === 'hotel-reply-processed' || eventName === 'hotel-crs-inquiry') {
        if (typeof payload?.message === 'string' && payload.message) {
          toast.info(payload.message);
        }
      }
    },
    [session?.accessKey, scheduleInventoryRefresh]
  );

  const { connectionStatus, latencyMs, lastEventAt } = useHospitalityRealtime({
    enabled: isAuthorized,
    hotelId: selectedHotelId,
    onEvent: handleRealtimeEvent,
  });

  // Keyboard shortcuts: Cmd/Ctrl+K Palette & Alt+1..8 tab switching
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
      <div className="min-h-screen bg-background text-foreground p-4 sm:p-6">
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
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-lg w-full rounded-2xl border border-destructive/30 bg-card p-6 sm:p-8 space-y-5 shadow-lg">
          <div className="flex items-center gap-3 text-destructive">
            <ShieldAlert className="h-8 w-8 shrink-0" />
            <div>
              <h1 className="text-xl font-bold text-foreground">Restricted Access</h1>
              <p className="text-xs text-muted-foreground">Hospitality RBAC Enforcement</p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your active account role (<span className="font-semibold text-foreground uppercase">{user?.role || teamUser?.role || 'unauthorized'}</span>) is not authorized for the Hospitality Operations Dashboard. Only authorized hospitality, operations, finance, sales, and admin staff may enter.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate('/hospitality/landing')} className="gap-2">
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
    { id: 'overview', label: 'Operations Dashboard', keywords: 'kpi overview revenue metrics' },
    { id: 'reception', label: 'Hotel Reception Portal', keywords: 'crs availability alternative clarify' },
    { id: 'dispatch', label: 'Send Booking & Vouchers', keywords: 'dispatch voucher email guest' },
    { id: 'attendance', label: 'Employee Attendance', keywords: 'clock in break shift radar presence' },
    { id: 'hotels', label: 'Hotels & Houseboats Directory', keywords: 'property partners contact' },
    { id: 'accommodations', label: 'Accommodations & Rooms', keywords: 'categories rooms housekeeping maintenance winter' },
    { id: 'inventory', label: 'Inventory & Availability Calendar', keywords: 'allotment calendar bulk edit quick update holds blockout' },
    { id: 'tariffs', label: 'Seasonal Tariffs & Rates', keywords: 'pricing multiplier peak season' },
    ...(canSeeFinance
      ? [{ id: 'settlement', label: 'Settlement & Bank Dues', keywords: 'payout bank ifsc neft finance' }]
      : []),
  ].filter(
    (item) =>
      !commandSearch.trim() ||
      item.label.toLowerCase().includes(commandSearch.toLowerCase()) ||
      item.keywords.includes(commandSearch.toLowerCase())
  );

  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) || null;

  return (
    <div className="ws-shell min-h-screen flex pb-16 lg:pb-0">
      <HospitalitySidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
        session={effectiveSession}
        activeRole={activeRole}
        onLogout={handleLogout}
        pendingResponsesCount={pendingResponsesCount}
        hotelsCount={hotels.length}
        presenceCount={presenceCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Real-Time Command Header */}
        <header className="sticky top-0 z-30 border-b border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] px-4 sm:px-6 py-3 min-h-[82px]">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-nowrap overflow-hidden">
                <h1 className="ws-display text-lg sm:text-xl font-semibold tracking-tight truncate">
                  Unified Hotel Operations &amp; Reservation Dashboard
                </h1>
                <Badge
                  variant="outline"
                  className={
                    connectionStatus === 'connected'
                      ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-transparent text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full ws-num min-w-[116px] justify-center'
                      : connectionStatus === 'reconnecting'
                        ? 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] border-transparent text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full min-w-[116px] justify-center'
                        : 'bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)] border-[var(--ws-border)] text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full min-w-[116px] justify-center'
                  }
                  title={latencyMs ? `Connection latency: ${latencyMs}ms` : undefined}
                >
                  {connectionStatus === 'connected' ? (
                    <>
                      <Wifi className="h-3 w-3" aria-hidden="true" />
                      <span>Live WS{latencyMs ? ` · ${latencyMs}ms` : ''}</span>
                    </>
                  ) : connectionStatus === 'reconnecting' ? (
                    <>
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      <span>Reconnecting</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3 w-3" aria-hidden="true" />
                      <span>Offline</span>
                    </>
                  )}
                </Badge>
                {readOnlyMode && (
                  <Badge variant="secondary" className="text-[11px] shrink-0 whitespace-nowrap">
                    Read-Only View
                  </Badge>
                )}
              </div>
              <p className="text-xs mt-0.5 truncate ws-num min-h-[16px]" style={{ color: 'var(--ws-ink-muted)' }}>
                {selectedHotel
                  ? `${selectedHotel.name} (${selectedHotel.location})`
                  : hotelsLoaded
                    ? `Portfolio · ${hotels.length} ${hotels.length === 1 ? 'property' : 'properties'}`
                    : 'Syncing properties…'}
                {lastSyncedAt ? ` · Updated ${lastSyncedAt}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap xl:flex-nowrap shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-xl px-2.5 text-xs sm:text-sm font-medium gap-1.5 max-w-[220px]"
                  >
                    <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">
                      {selectedHotelId === 'ALL'
                        ? 'All Properties'
                        : hotels.find((h) => h.id === selectedHotelId)?.name || 'All Properties'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onClick={() => setSelectedHotelId('ALL')}>
                    All Hotels &amp; Houseboats
                  </DropdownMenuItem>
                  {hotels.map((h) => (
                    <DropdownMenuItem key={h.id} onClick={() => setSelectedHotelId(h.id)}>
                      {h.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                className="hidden sm:inline-flex gap-1.5 h-9 text-xs"
              >
                <CommandIcon className="h-3.5 w-3.5" /> Quick Jump
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="h-9 w-9"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setRefreshTick((t) => t + 1)}
                aria-label="Refresh Hospitality Data"
                className="h-9 w-9"
              >
                <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              </Button>

              <Badge className="hidden md:inline-flex bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)] border border-transparent uppercase text-[11px] gap-1 rounded-full">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" /> {activeRole}
              </Badge>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleLogout}
                aria-label="Lock"
                title="Sign out and lock Hospitality Desk"
                className="h-9 px-2.5 text-xs gap-1.5"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lock</span>
              </Button>
            </div>
          </div>
        </header>

        {/* Main Active Section */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-4">
          {isOffline && (
            <div role="status" className="rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3" style={{ backgroundColor: 'var(--ws-warn-bg)', color: 'var(--ws-warn-ink)' }}>
              <span>You appear to be offline. Showing cached data until your connection returns.</span>
            </div>
          )}
          {headerError && (
            <div role="alert" className="rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3" style={{ backgroundColor: 'var(--ws-err-bg)', color: 'var(--ws-err-ink)' }}>
              <span>{headerError}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setRefreshTick((t) => t + 1)} className="h-7 text-xs">
                Retry
              </Button>
            </div>
          )}
          {(activeTab === 'overview' || activeTab === 'dashboard') && (
            <UnifiedOperationsWorkspace
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={refreshTick}
              onRefreshParent={() => setRefreshTick((t) => t + 1)}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'reception' && (
            <HotelReceptionPortal
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={refreshTick}
              onRefreshParent={() => setRefreshTick((t) => t + 1)}
              publicToken={publicReceptionToken || undefined}
            />
          )}

          {(activeTab === 'dispatch' || activeTab === 'bookings') && (
            <BookingDispatchDesk
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={refreshTick}
              onRefreshParent={() => setRefreshTick((t) => t + 1)}
            />
          )}

          {activeTab === 'attendance' && (
            <EmployeeAttendanceDesk
              activeRole={activeRole}
              session={effectiveSession}
              refreshSignal={refreshTick}
            />
          )}

          {activeTab === 'hotels' && (
            <HotelDirectoryManager
              selectedHotelId={selectedHotelId}
              onSelectHotel={setSelectedHotelId}
              activeRole={activeRole}
              refreshSignal={refreshTick}
              onHotelsUpdated={loadHeaderMetadata}
            />
          )}

          {activeTab === 'accommodations' && (
            <AccommodationManager
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              onSelectHotel={setSelectedHotelId}
              activeRole={activeRole}
              refreshSignal={refreshTick}
              onSendBooking={(hotelId) => {
                setSelectedHotelId(hotelId);
                setActiveTab('dispatch');
              }}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryExchangeDesk
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              connectionStatus={connectionStatus}
              lastEventAt={lastEventAt}
            />
          )}

          {activeTab === 'tariffs' && (
            <SeasonalTariffManager
              selectedHotelId={selectedHotelId}
              hotels={hotels}
              activeRole={activeRole}
              refreshSignal={refreshTick}
            />
          )}

          {activeTab === 'settlement' &&
            (canSeeFinance ? (
              <SettlementLedgerView
                selectedHotelId={selectedHotelId}
                hotels={hotels}
                onSelectHotel={setSelectedHotelId}
                activeRole={activeRole}
                refreshSignal={refreshTick}
              />
            ) : (
              <div className="rounded-2xl border border-[#C68B3C]/30 bg-card p-8 text-center max-w-lg mx-auto my-8 space-y-4">
                <ShieldAlert className="h-10 w-10 text-[var(--dds-accent-saffron-ink)] mx-auto" />
                <h2 className="text-lg font-bold">Access Restricted — Finance &amp; Admin Only</h2>
                <p className="text-sm text-muted-foreground">
                  Settlement ledgers, vendor payouts, and hotel bank coordinates require Finance or SuperAdmin authorization.
                </p>
                <Button onClick={() => setActiveTab('overview')}>
                  Return to Operations Dashboard
                </Button>
              </div>
            ))}
        </main>
      </div>

      {/* Quick Command Palette */}
      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hospitality Quick Jump</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={commandSearch}
                onChange={(e) => setCommandSearch(e.target.value)}
                placeholder="Jump to workspace tab..."
                className="pl-9"
                autoFocus
              />
            </div>
            <div className="space-y-1 max-h-72 overflow-y-auto">
              {commandItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setCommandOpen(false);
                    setCommandSearch('');
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm hover:bg-muted text-left"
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
