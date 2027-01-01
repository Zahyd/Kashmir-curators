import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  Building,
  Building2,
  Car,
  TrendingUp,
  Settings,
  Search,
  ExternalLink,
  RefreshCw,
  LogOut,
  ChevronDown,
  LayoutGrid,
  UserCheck
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTeamAuth, ROLE_LABELS, type TeamRole } from '@/contexts/TeamAuthContext';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessAdminDashboard, canAccessSalesPortal, getPortalDestinationForRole, isB2BAgentRole } from '@/lib/rbac';
import { API_BASE_URL } from '@/lib/api';
import NotificationBell from '@/components/admin/NotificationBell';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import AdminSidebar from '@/components/admin/AdminSidebar';
import MobilePortalNav from '@/components/layout/MobilePortalNav';
import MobilePortalBottomBar from '@/components/layout/MobilePortalBottomBar';
import AdminErrorBoundary from '@/components/admin/AdminErrorBoundary';
import { PageLoading, DashboardSkeleton } from '@/components/layout/PageLoading';
import { AdminCommandPalette } from '@/components/admin/AdminCommandPalette';
import { DirectorAiCopilot } from '@/components/admin/DirectorAiCopilot';

// Code-split lazy imports for all Admin Overview & 28 CMS/Ops modules (keeps initial bundle lean & fast)
const AdminOverviewDeck = lazy(() => import('@/components/admin/AdminOverviewDeck'));
import type { AdminDynamicStats } from '@/components/admin/AdminOverviewDeck';
const CMSInquiries = lazy(() => import('@/components/admin/CMSInquiries'));
const CMSPackages = lazy(() => import('@/components/admin/CMSPackages'));
const CMSHotels = lazy(() => import('@/components/admin/CMSHotels'));
const CMSCabs = lazy(() => import('@/components/admin/CMSCabs'));
const CMSReviewModeration = lazy(() => import('@/components/admin/CMSReviewModeration'));
const CMSSupportDisputes = lazy(() => import('@/components/admin/CMSSupportDisputes'));
const CMSFaqs = lazy(() => import('@/components/admin/CMSFaqs'));
const MediaLibrary = lazy(() => import('@/components/admin/MediaLibrary'));
const CMSSiteContent = lazy(() => import('@/components/admin/CMSSiteContent'));
const CMSBookings = lazy(() => import('@/components/admin/CMSBookings'));
const CMSRevenue = lazy(() => import('@/components/admin/CMSRevenue'));
const CMSUsers = lazy(() => import('@/components/admin/CMSUsers'));
const CMSPayments = lazy(() => import('@/components/admin/CMSPayments'));
const CMSJourney = lazy(() => import('@/components/admin/CMSJourney'));
const CMSProfile = lazy(() => import('@/components/admin/CMSProfile'));
const CMSReservations = lazy(() => import('@/components/admin/CMSReservations'));
const CMSDisruptions = lazy(() => import('@/components/admin/CMSDisruptions'));
const CMSInventory = lazy(() => import('@/components/admin/CMSInventory'));
const TripContinuityCenter = lazy(() =>
  import('@/modules/continuity/TripContinuityCenter').then((m) => ({ default: m.TripContinuityCenter }))
);
const CMSPageBuilder = lazy(() => import('@/components/admin/CMSPageBuilder'));
const CMSMarketplaceCollections = lazy(() => import('@/components/admin/CMSMarketplaceCollections'));
const CMSDestinations = lazy(() => import('@/components/admin/CMSDestinations'));
const CMSItineraryBuilder = lazy(() => import('@/components/admin/CMSItineraryBuilder'));
const CMSActivities = lazy(() => import('@/components/admin/CMSActivities'));
const CMSCoupons = lazy(() => import('@/components/admin/CMSCoupons'));
const CMSInvoices = lazy(() => import('@/components/admin/CMSInvoices'));
const CMSSecurityMfa = lazy(() => import('@/components/admin/CMSSecurityMfa'));
const CMSSeo = lazy(() => import('@/components/admin/CMSSeo'));
const CMSReports = lazy(() => import('@/components/admin/CMSReports'));
const CMSAuditLogs = lazy(() => import('@/components/admin/CMSAuditLogs'));
const CMSSettings = lazy(() => import('@/components/admin/CMSSettings'));
const CMSPortalKeys = lazy(() => import('@/components/admin/CMSPortalKeys'));
const CMSAttendance = lazy(() => import('@/components/admin/CMSAttendance'));
const CMSSupplierModeration = lazy(() => import('@/components/admin/CMSSupplierModeration'));
const CMSOrganizations = lazy(() => import('@/components/admin/CMSOrganizations'));

export default function Admin() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { teamUser, isTeamAuthenticated, isTeamLoading, canAccessAdmin, systemEvents, teamLogout } = useTeamAuth();
  const { user: authUser, isAuthenticated: isAuthAuthenticated, isLoading: isAuthLoading, logout: authLogout } = useAuth();
  const hasValidAuthAdmin = Boolean(isAuthAuthenticated && authUser && canAccessAdminDashboard(authUser.role));
  const effectiveAdminAuthenticated = isTeamAuthenticated || hasValidAuthAdmin;
  const effectiveCanAccessAdmin = canAccessAdmin || hasValidAuthAdmin;
  const effectiveLoading = isTeamLoading || (!isTeamAuthenticated && isAuthLoading);
  const activeOperator = teamUser || (hasValidAuthAdmin && authUser ? {
    id: authUser.id,
    code: authUser.employeeCode || 'ADMIN',
    name: authUser.name || 'Director',
    role: String(authUser.role || 'admin').toLowerCase() as TeamRole,
  } : null);
  const activeRoleRaw = activeOperator?.role || authUser?.role;
  const [activeSection, setActiveSectionState] = useState(() => searchParams.get('section') || searchParams.get('tab') || 'dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [aiCopilotOpen, setAiCopilotOpen] = useState(false);

  const [dynamicStats, setDynamicStats] = useState<AdminDynamicStats | null>(null);
  const [isSyncingStats, setIsSyncingStats] = useState(false);
  const [apiLatencyMs, setApiLatencyMs] = useState<number | null>(null);
  const [gatewayOnline, setGatewayOnline] = useState<boolean>(true);
  const [selectedChartPeriod, setSelectedChartPeriod] = useState<'Daily' | 'Weekly' | 'Monthly'>('Monthly');

  const setActiveSection = useCallback((section: string) => {
    setActiveSectionState(section);
    if (section === 'dashboard') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ section }, { replace: true });
    }
  }, [setSearchParams]);

  useEffect(() => {
    const sec = searchParams.get('section') || searchParams.get('tab');
    if (sec && sec !== activeSection) {
      setActiveSectionState(sec);
    }
  }, [searchParams]);

  const fetchStats = useCallback(async () => {
    setIsSyncingStats(true);
    const startMs = performance.now();
    try {
      const token = localStorage.getItem('teamToken') || localStorage.getItem('auth_token');
      const response = await fetch(`${API_BASE_URL}/dashboard/admin`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      setApiLatencyMs(elapsed);

      if (response.status === 401 || response.status === 403) {
        teamLogout();
        if (!isTeamAuthenticated && isAuthAuthenticated) {
          authLogout();
        }
        navigate('/sales/auth');
        return;
      }

      if (!response.ok) throw new Error('Failed to fetch stats');

      const data = await response.json();
      if (data && !data.error) {
        setDynamicStats(data);
        setGatewayOnline(true);
      }
    } catch (error) {
      console.error('Failed to fetch stats:', error);
      setGatewayOnline(false);
    } finally {
      setIsSyncingStats(false);
    }
  }, [navigate, teamLogout, authLogout, isTeamAuthenticated, isAuthAuthenticated]);

  useEffect(() => {
    if (!effectiveLoading) {
      if (!effectiveAdminAuthenticated) {
        navigate('/sales/auth');
      } else if (!effectiveCanAccessAdmin) {
        if (canAccessSalesPortal(activeRoleRaw)) {
          navigate(getPortalDestinationForRole(activeRoleRaw), { replace: true });
        } else if (isB2BAgentRole(activeRoleRaw)) {
          teamLogout();
          navigate('/agent', { replace: true });
        } else {
          teamLogout();
          navigate('/sales/auth', { replace: true });
        }
      } else {
        fetchStats();
      }
    }
  }, [effectiveAdminAuthenticated, effectiveCanAccessAdmin, effectiveLoading, activeRoleRaw, navigate, fetchStats, teamLogout]);

  useEffect(() => {
    if (effectiveAdminAuthenticated && effectiveCanAccessAdmin && systemEvents.length > 0) {
      fetchStats();
    }
  }, [systemEvents.length, effectiveAdminAuthenticated, effectiveCanAccessAdmin, fetchStats]);

  if (effectiveLoading) {
    return <PageLoading fullScreen message="Authenticating Command HQ..." className="bg-[#101714] text-[#FAF9F6]" />;
  }

  if (!effectiveAdminAuthenticated || !effectiveCanAccessAdmin) {
    return null;
  }

  const teamRole = (activeOperator?.role || 'admin') as TeamRole;

  const renderContent = () => {
    switch (activeSection) {
      case 'dashboard':
        return (
          <AdminOverviewDeck
            dynamicStats={dynamicStats}
            teamRole={teamRole}
            operatorName={activeOperator?.name}
            systemEvents={systemEvents}
            selectedChartPeriod={selectedChartPeriod}
            onChangeChartPeriod={setSelectedChartPeriod}
            onSelectSection={setActiveSection}
            onOpenAiCopilot={() => setAiCopilotOpen(true)}
          />
        );

      case 'inventory': return <div className="animate-in fade-in duration-300"><CMSInventory /></div>;
      case 'continuity': return <div className="animate-in fade-in duration-300"><TripContinuityCenter mode="admin" /></div>;
      case 'disruptions': return <div className="animate-in fade-in duration-300"><CMSDisruptions /></div>;
      case 'attendance': return <div className="animate-in fade-in duration-300"><CMSAttendance /></div>;
      case 'inquiries': return <div className="animate-in fade-in duration-300"><CMSInquiries /></div>;
      case 'reservations': return <div className="animate-in fade-in duration-300"><CMSReservations /></div>;
      case 'bookings': return <div className="animate-in fade-in duration-300"><CMSBookings /></div>;
      case 'revenue': return <div className="animate-in fade-in duration-300"><CMSRevenue /></div>;
      case 'users': return <div className="animate-in fade-in duration-300"><CMSUsers /></div>;
      case 'payments': return <div className="animate-in fade-in duration-300"><CMSPayments /></div>;
      case 'packages': return <div className="animate-in fade-in duration-300"><CMSPackages /></div>;
      case 'hotels': return <div className="animate-in fade-in duration-300"><CMSHotels /></div>;
      case 'cabs': return <div className="animate-in fade-in duration-300"><CMSCabs /></div>;
      case 'reviews': return <div className="animate-in fade-in duration-300"><CMSReviewModeration /></div>;
      case 'faqs': return <div className="animate-in fade-in duration-300"><CMSFaqs /></div>;
      case 'media': return <div className="animate-in fade-in duration-300"><MediaLibrary /></div>;
      case 'planner': return <div className="animate-in fade-in duration-300"><CMSJourney /></div>;
      case 'profile': return <div className="animate-in fade-in duration-300"><CMSProfile /></div>;
      case 'content': return <div className="animate-in fade-in duration-300"><CMSSiteContent /></div>;
      case 'page_builder': return <div className="animate-in fade-in duration-300"><CMSPageBuilder /></div>;
      case 'marketplace_collections': return <div className="animate-in fade-in duration-300"><CMSMarketplaceCollections /></div>;
      case 'destinations': return <div className="animate-in fade-in duration-300"><CMSDestinations /></div>;
      case 'itinerary_builder': return <div className="animate-in fade-in duration-300"><CMSItineraryBuilder /></div>;
      case 'activities': return <div className="animate-in fade-in duration-300"><CMSActivities /></div>;
      case 'coupons': return <div className="animate-in fade-in duration-300"><CMSCoupons /></div>;
      case 'invoices': return <div className="animate-in fade-in duration-300"><CMSInvoices /></div>;
      case 'security_mfa': return <div className="animate-in fade-in duration-300"><CMSSecurityMfa /></div>;
      case 'seo': return <div className="animate-in fade-in duration-300"><CMSSeo /></div>;
      case 'reports': return <div className="animate-in fade-in duration-300"><CMSReports /></div>;
      case 'portal_keys': return <div className="animate-in fade-in duration-300"><CMSPortalKeys /></div>;
      case 'vendor_moderation': return <div className="animate-in fade-in duration-300"><CMSSupplierModeration /></div>;
      case 'support_disputes': return <div className="animate-in fade-in duration-300"><CMSSupportDisputes /></div>;
      case 'organizations': return <div className="animate-in fade-in duration-300"><CMSOrganizations /></div>;
      case 'audit_logs': return <div className="animate-in fade-in duration-300"><CMSAuditLogs /></div>;
      case 'settings': return <div className="animate-in fade-in duration-300"><CMSSettings /></div>;
      default: return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#101714] text-[#FAF9F6] flex flex-col lg:flex-row font-sans relative overflow-x-hidden selection:bg-[#C68B3C]/30 selection:text-[#F3D29D]">
      {/* Upgraded Command HQ Sidebar */}
      <AdminSidebar
        activeSection={activeSection}
        onSectionChange={(section) => {
          setActiveSection(section);
          setIsSidebarOpen(false);
        }}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />

      <div className="flex-1 lg:ml-72 flex flex-col min-w-0">
        {/* Mobile Navigation Header */}
        <MobilePortalNav
          title="Curators HQ"
          roleLabel={ROLE_LABELS[teamRole]}
          isOpen={isSidebarOpen}
          onMenuToggle={() => setIsSidebarOpen(!isSidebarOpen)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        />

        {/* Desktop Top Control Header Bar */}
        <header className="hidden lg:flex items-center justify-between px-6 lg:px-8 h-16 shrink-0 border-b border-white/10 bg-[#101714]/95 backdrop-blur-xl sticky top-0 z-40">
          {/* Breadcrumb / Section Indicator */}
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-white/50 text-xs font-medium">Command</span>
            <span className="text-white/25 text-xs">/</span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#C68B3C] shrink-0" />
              <h2 className="text-xs font-semibold text-[#FAF9F6] uppercase tracking-wider truncate">
                {activeSection.replace(/_/g, ' ')}
              </h2>
            </div>

            <button
              type="button"
              onClick={fetchStats}
              disabled={isSyncingStats}
              title="Sync live Neon stats"
              className="ml-2 p-1.5 rounded-lg bg-white/[0.04] border border-white/10 hover:border-[#C68B3C]/45 text-white/60 hover:text-[#E4B169] transition-colors"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', isSyncingStats && 'animate-spin text-[#E4B169]')} />
            </button>
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Command Palette Button */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 hover:border-[#C68B3C]/45 text-white/70 hover:text-white transition-colors text-xs"
            >
              <Search className="w-3.5 h-3.5 text-[#E4B169]" />
              <span className="hidden xl:inline font-medium">Command</span>
              <kbd className="font-mono text-[9px] bg-white/10 px-1.5 py-0.5 rounded text-white/60">⌘K</kbd>
            </button>

            {/* Real Measured Gateway Latency Pill */}
            <div
              className={cn(
                'hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-mono uppercase tracking-wider',
                gatewayOnline
                  ? 'bg-[#163D32]/35 border-[#163D32] text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              )}
            >
              <span className={cn('w-1.5 h-1.5 rounded-full', gatewayOnline ? 'bg-emerald-400' : 'bg-rose-400')} />
              <span>{gatewayOnline ? `Live • ${apiLatencyMs ? `${apiLatencyMs}ms` : 'Syncing'}` : 'Offline'}</span>
            </div>

            {/* Multi-OS Portal Switcher */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 hover:border-[#C68B3C]/45 hover:bg-white/[0.08] text-white/85 hover:text-white transition-colors text-xs font-semibold"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#E4B169]" />
                  <span>OS Portals</span>
                  <ChevronDown className="w-3 h-3 text-white/50" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 bg-[#16201C] border-white/15 text-[#FAF9F6] p-1.5 rounded-xl shadow-2xl z-[80]">
                <DropdownMenuLabel className="px-3 py-2 text-[9px] font-bold uppercase tracking-[0.2em] text-[#E4B169]">
                  Switch Live OS Portal
                </DropdownMenuLabel>
                <DropdownMenuItem asChild className="cursor-pointer hover:bg-white/10 p-2.5 rounded-xl gap-2.5 text-xs">
                  <Link to="/hospitality" className="flex items-center gap-2.5">
                    <Building className="w-4 h-4 text-[#E4B169]" />
                    <span>Hospitality OS</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer hover:bg-white/10 p-2.5 rounded-xl gap-2.5 text-xs">
                  <Link to="/sales/portal" className="flex items-center gap-2.5">
                    <TrendingUp className="w-4 h-4 text-purple-400" />
                    <span>Sales CRM Desk</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer hover:bg-white/10 p-2.5 rounded-xl gap-2.5 text-xs">
                  <Link to="/agent" className="flex items-center gap-2.5">
                    <Building2 className="w-4 h-4 text-emerald-400" />
                    <span>B2B Agent Hub</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer hover:bg-white/10 p-2.5 rounded-xl gap-2.5 text-xs">
                  <Link to="/driver" className="flex items-center gap-2.5">
                    <Car className="w-4 h-4 text-sky-400" />
                    <span>Driver Cockpit</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-white/10 mx-1" />
                <DropdownMenuItem asChild className="cursor-pointer hover:bg-white/10 p-2.5 rounded-xl gap-2.5 text-xs">
                  <Link to="/" className="flex items-center gap-2.5">
                    <ExternalLink className="w-4 h-4 text-white/60" />
                    <span>Live Public Website</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="w-px h-5 bg-white/10" />

            <NotificationBell />

            <div className="w-px h-5 bg-white/10" />

            {/* Director Profile Dropdown (modal={false} fixes Radix aria-hidden focus warnings) */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2.5 py-1 pl-1 pr-2 rounded-lg hover:bg-white/[0.06] transition-colors text-left">
                  <div className="w-8 h-8 rounded-lg bg-[#C68B3C]/15 border border-[#C68B3C]/35 flex items-center justify-center text-[#E4B169] font-bold text-xs shrink-0">
                    {activeOperator?.name ? activeOperator.name.charAt(0) : 'Z'}
                  </div>
                  <div className="hidden sm:block leading-tight">
                    <p className="text-xs font-semibold text-[#FAF9F6] leading-none">{activeOperator?.name || 'Zahid Riyaz'}</p>
                    <p className="text-[9px] text-[#E4B169] uppercase tracking-wider font-semibold mt-0.5 leading-none">
                      {ROLE_LABELS[teamRole]}
                    </p>
                  </div>
                  <ChevronDown className="w-3 h-3 text-white/65" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 bg-[#16201C] border-white/15 text-[#FAF9F6] p-1.5 rounded-xl shadow-2xl z-[80]">
                <DropdownMenuLabel className="px-3 py-2 text-[9px] font-bold uppercase tracking-[0.2em] text-[#E4B169]">
                  Personnel Account
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setActiveSection('profile')} className="cursor-pointer hover:bg-white/10 p-2.5 rounded-lg gap-2.5 text-xs">
                  <UserCheck className="w-4 h-4 text-[#E4B169]" />
                  <span>Executive Profile</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSection('settings')} className="cursor-pointer hover:bg-white/10 p-2.5 rounded-lg gap-2.5 text-xs">
                  <Settings className="w-4 h-4 text-white/70" />
                  <span>Platform Settings</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-white/10 mx-1" />
                <DropdownMenuItem
                  onClick={() => {
                    teamLogout();
                    if (isAuthAuthenticated) authLogout();
                  }}
                  className="cursor-pointer hover:bg-red-500/20 text-red-400 p-2.5 rounded-lg gap-2.5 text-xs"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Content Container with Suspense Code-Splitting */}
        <main className="p-3 sm:p-6 lg:p-8 pt-20 lg:pt-8 pb-28 lg:pb-8 max-w-7xl mx-auto w-full min-w-0">
          <AdminErrorBoundary>
            <Suspense fallback={<DashboardSkeleton message="Loading Live OS Module..." className="bg-[#16201C] border-white/10" />}>
              {renderContent()}
            </Suspense>
          </AdminErrorBoundary>
        </main>

        {/* Unified Mobile Bottom Navigation Dock */}
        <MobilePortalBottomBar
          activeSection={activeSection}
          onSectionChange={(section) => {
            setActiveSection(section);
            setIsSidebarOpen(false);
          }}
          isSidebarOpen={isSidebarOpen}
          onMenuToggle={() => setIsSidebarOpen(!isSidebarOpen)}
          unassignedCount={dynamicStats?.unassignedLeads ?? dynamicStats?.activeInquiries ?? 0}
        />
      </div>

      {/* Global Executive Command Palette (Ctrl+K / Cmd+K) */}
      <AdminCommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        onSelectSection={(sec) => setActiveSection(sec)}
        onNavigateRoute={(path) => navigate(path)}
        onRefreshStats={fetchStats}
        onOpenAiCopilot={() => setAiCopilotOpen(true)}
      />

      {/* Compact Floating Real-Time Director AI Ops Copilot */}
      <DirectorAiCopilot
        open={aiCopilotOpen}
        onOpenChange={setAiCopilotOpen}
        dynamicStats={dynamicStats}
        directorName={activeOperator?.name || 'Director'}
      />
    </div>
  );
}
