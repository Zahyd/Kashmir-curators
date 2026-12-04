import { useState, useEffect, lazy, Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { 
  Menu, X, User, LogOut, ChevronDown, Sparkles, LayoutDashboard, 
  Building2, Car, Compass, Headphones, Sun, Moon,
  Package, ArrowRight, Globe, BedDouble, Briefcase, Loader2, ShieldCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ui/Logo';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useCurrency, SUPPORTED_CURRENCIES, CurrencyCode } from '@/contexts/CurrencyContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { resolvePortalRouting, type PortalKey } from '@/lib/portalRoutingEngine';
import { getHospitalitySession } from '@/modules/hospitality/utils/hospitalityAuth';

const AiTripCuratorModal = lazy(() => import('@/components/planner/AiTripCuratorModal'));

const navLinks = [
  { href: '/packages', label: 'Itineraries' },
  { href: '/hotels', label: 'Stays & Houseboats' },
  { href: '/cabs', label: '4x4 Fleet' },
  { href: '/travel-status', label: 'Road Radar', isLive: true },
];

const PORTAL_META: Record<PortalKey, { navTitle: string; dropdownTitle: string; icon: typeof Briefcase; accent: string }> = {
  agent: {
    navTitle: 'Travel Agency OS',
    dropdownTitle: 'B2B Agent Portal',
    icon: Briefcase,
    accent: 'text-amber-500',
  },
  hospitality: {
    navTitle: 'Hoteliers & CRS Desk',
    dropdownTitle: 'Hospitality CRS Desk',
    icon: BedDouble,
    accent: 'text-emerald-500',
  },
  driver: {
    navTitle: 'Cab Fleet & Chauffeurs',
    dropdownTitle: 'Chauffeur Cockpit',
    icon: Car,
    accent: 'text-sky-500',
  },
  vendor: {
    navTitle: 'Partner Onboarding',
    dropdownTitle: 'Partner Onboarding',
    icon: Building2,
    accent: 'text-purple-500',
  },
  sales: {
    navTitle: 'SalesPro Concierge',
    dropdownTitle: 'SalesPro Concierge',
    icon: Sparkles,
    accent: 'text-amber-500',
  },
  admin: {
    navTitle: 'Director Command Deck',
    dropdownTitle: 'Director Command Deck',
    icon: ShieldCheck,
    accent: 'text-rose-500',
  },
};

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const location = useLocation();
  const { user, isAuthenticated, isLoading: isAuthLoading, portalAccess, logout } = useAuth();
  const { teamUser, teamLogout } = useTeamAuth();
  const { openLeadModal, openCallbackModal } = useLeadCapture();
  const { isDark, toggleTheme } = useTheme();
  const { currency, config, setCurrency } = useCurrency();
  const [aiCuratorOpen, setAiCuratorOpen] = useState(false);

  const hospSession = getHospitalitySession();
  const hasDriverPortalSession = (() => {
    try {
      return Boolean(localStorage.getItem('driver_portal_token'));
    } catch {
      return false;
    }
  })();

  const portalRouting = resolvePortalRouting({
    authUser: user,
    teamUser,
    portalAccess,
    hasHospitalitySession: Boolean(hospSession?.accessKey),
    hospitalitySessionRole: hospSession?.role,
    hasDriverPortalSession,
    driverApprovalStatus: portalAccess?.partnerProfiles?.driver?.approvalStatus,
  });

  const handleSignOut = () => {
    logout();
    if (teamUser) {
      teamLogout();
    }
  };

  useEffect(() => {
    let lastY = 0;
    const rafId = window.requestAnimationFrame(() => {
      const initialY = window.scrollY;
      lastY = initialY;
      setScrolled(initialY > 30);
    });

    const handleScroll = () => {
      const currentY = window.scrollY;
      setScrolled(currentY > 30);

      if (isOpen) {
        setIsVisible(true);
        lastY = currentY;
        return;
      }

      if (currentY <= 50) {
        setIsVisible(true);
      } else if (currentY > lastY + 10) {
        setIsVisible(false);
      } else if (currentY < lastY - 8) {
        setIsVisible(true);
      }

      lastY = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [isOpen]);

  useEffect(() => {
    setIsVisible(true);
  }, [location.pathname]);

  const isActive = (path: string) => location.pathname === path;
  const isB2BRoute = ['/agent', '/hospitality', '/driver', '/vendor'].some((p) =>
    location.pathname.startsWith(p)
  );

  return (
    <nav
      className={cn(
        'fixed top-0 left-0 right-0 z-50 transition-all duration-500 ease-out px-2.5 sm:px-4 xl:px-6 pointer-events-none',
        scrolled ? 'py-2 sm:py-3' : 'py-3 sm:py-4',
        isVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
      )}
    >
      <div
        className={cn(
          'max-w-[1440px] w-full mx-auto px-3 sm:px-4 xl:px-5 transition-all duration-500 pointer-events-auto border overflow-hidden',
          isOpen ? 'rounded-3xl shadow-2xl' : 'rounded-full shadow-lg',
          scrolled
            ? 'bg-white/95 dark:bg-[#07090E]/92 backdrop-blur-2xl border-slate-200/80 dark:border-white/10 shadow-slate-900/10 dark:shadow-black/50 py-2'
            : 'bg-white/90 dark:bg-[#07090E]/85 backdrop-blur-xl border-slate-200/70 dark:border-white/10 shadow-slate-900/5 dark:shadow-black/40 py-2.5'
        )}
      >
        <div className="flex items-center justify-between gap-2 xl:gap-3 min-w-0">
          {/* 1. Left: Brand Logo */}
          <Link to="/" className="flex items-center group shrink-0">
            <Logo
              isDarkBg={isDark}
              className="h-8 xl:h-9 w-auto transition-transform duration-300 group-hover:scale-105"
            />
            <span className="sr-only">Kashmir Curators Travel Agency Home</span>
          </Link>

          {/* 2. Center: Navigation Links & B2B Travel OS Dropdown */}
          <div className="hidden lg:flex items-center gap-3 xl:gap-4 2xl:gap-5 min-w-0">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                className={cn(
                  'text-[10.5px] xl:text-[11px] font-bold uppercase tracking-[0.08em] xl:tracking-[0.11em] transition-all duration-300 relative py-1.5 flex items-center gap-1.5 group/link whitespace-nowrap shrink-0',
                  isActive(link.href)
                    ? 'text-amber-600 dark:text-amber-400 font-extrabold'
                    : 'text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-white'
                )}
              >
                <span>
                  {link.href === '/hotels' ? (
                    <>
                      <span className="xl:hidden">Stays</span>
                      <span className="hidden xl:inline">{link.label}</span>
                    </>
                  ) : (
                    link.label
                  )}
                </span>
                {link.isLive && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[8px] font-mono font-bold border border-emerald-500/25">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    LIVE
                  </span>
                )}
                <span
                  className={cn(
                    'absolute bottom-0 left-0 h-[2px] bg-amber-500 dark:bg-amber-400 transition-all duration-300 rounded-full',
                    isActive(link.href) ? 'w-full' : 'w-0 group-hover/link:w-full'
                  )}
                />
              </Link>
            ))}

            {/* B2B Partner OS Dropdown */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap shrink-0',
                    isB2BRoute
                      ? 'bg-amber-500 text-black border-amber-500 font-extrabold shadow-sm'
                      : 'border-slate-200 dark:border-white/15 bg-slate-50/80 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:border-amber-400/50 hover:bg-amber-500/10'
                  )}
                >
                  <Building2 className={cn('w-3 h-3 shrink-0', isB2BRoute ? 'text-black' : 'text-amber-500')} />
                  <span>Partner OS</span>
                  <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="center"
                className="w-72 bg-white/95 dark:bg-[#0F141C]/95 backdrop-blur-2xl border-slate-200 dark:border-white/10 text-slate-800 dark:text-white rounded-2xl p-2 mt-3 shadow-2xl"
              >
                <div className="px-3 py-2 border-b border-slate-200/70 dark:border-white/10 mb-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-600 dark:text-amber-400">
                    B2B Operating Portals
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Built for agencies, hoteliers & cab fleets
                  </p>
                </div>
                {portalRouting.navbarEcosystemLinks.map((portal) => {
                  const meta = PORTAL_META[portal.portal];
                  const Icon = meta.icon;
                  return (
                    <DropdownMenuItem
                      key={portal.portal}
                      asChild
                      className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <Link
                        to={portal.destination}
                        data-testid={`navbar-partner-${portal.portal}`}
                        className="flex items-start gap-3"
                      >
                        <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className={cn('w-4 h-4', meta.accent)} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                              {meta.navTitle}
                            </p>
                            {isAuthenticated && (
                              <span
                                className={cn(
                                  'text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-full border shrink-0',
                                  portal.allowed
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : portal.badgeTone === 'amber'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                      : 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-400/20'
                                )}
                              >
                                {portal.allowed ? 'Active' : 'Overview'}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                            {portal.subtitle}
                          </p>
                        </div>
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* 3. Right Action Hub */}
          <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
            {/* Live Currency Selector (Desktop) */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="hidden md:inline-flex items-center gap-1 h-8 xl:h-9 px-2 xl:px-2.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 text-slate-800 dark:text-white hover:border-amber-400/50 transition-all text-[10px] font-mono font-bold whitespace-nowrap"
                  title="Switch live pricing currency"
                >
                  <Globe className="w-3 h-3 text-amber-500 shrink-0" />
                  <span>{config.code}</span>
                  <span className="text-slate-400 dark:text-white/40">{config.symbol.trim()}</span>
                  <span className="sr-only">Switch display currency</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-48 bg-white/95 dark:bg-[#0F141C]/95 backdrop-blur-2xl border-slate-200 dark:border-white/10 text-slate-800 dark:text-white rounded-2xl p-1.5 mt-3 shadow-2xl"
              >
                <p className="px-2.5 py-1.5 text-[9px] font-black uppercase tracking-widest text-slate-400">
                  Live Tariff Currency
                </p>
                {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => {
                  const item = SUPPORTED_CURRENCIES[code];
                  const selected = currency === code;
                  return (
                    <DropdownMenuItem
                      key={code}
                      onClick={() => setCurrency(code)}
                      className={cn(
                        'rounded-xl px-2.5 py-2 cursor-pointer flex items-center justify-between text-xs',
                        selected
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold'
                          : 'hover:bg-slate-100 dark:hover:bg-white/5'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <span>{item.flag}</span>
                        <span>{item.code}</span>
                      </span>
                      <span className="font-mono text-[11px] opacity-70">{item.symbol.trim()}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* AI Trip Curator Pill */}
            <button
              onClick={() => setAiCuratorOpen(true)}
              className="hidden xl:flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-all shadow-sm whitespace-nowrap"
              title="Launch AI Trip Curator"
            >
              <Sparkles className="w-3 h-3 text-amber-500 animate-pulse shrink-0" />
              <span>AI Curator</span>
            </button>

            {/* Concierge Callback */}
            <button
              onClick={() => openCallbackModal({ sourceCta: 'NAVBAR_EXPERT' })}
              className="hidden 2xl:flex items-center gap-1 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors whitespace-nowrap"
              title="Request Concierge Callback"
            >
              <Headphones className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Concierge</span>
            </button>

            <div className="hidden sm:block h-4 w-[1px] bg-slate-200 dark:bg-white/10 mx-0.5" />

            {/* Daylight / Night Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'Switch to Daylight Mode' : 'Switch to Night Mode'}
              aria-label="Toggle theme"
              className="w-8 h-8 xl:w-9 xl:h-9 rounded-full flex items-center justify-center border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-amber-400 hover:bg-slate-200 dark:hover:bg-white/10 transition-all hover:scale-105 active:scale-95 shadow-sm shrink-0"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-700" />
              )}
            </button>

            {/* Authenticated User Menu or Sign In */}
            {isAuthenticated || teamUser ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    data-testid="navbar-profile-trigger"
                    className="h-8 sm:h-9 px-2 sm:px-3 rounded-full bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-white hover:bg-slate-200 dark:hover:bg-white/10 gap-1.5 sm:gap-2 group shrink-0 focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <div className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center border border-amber-500/30 shrink-0">
                      {isAuthLoading ? (
                        <Loader2 className="h-3 w-3 text-amber-600 dark:text-amber-400 animate-spin" />
                      ) : (
                        <User className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      )}
                    </div>
                    <span className="hidden min-[420px]:inline-block text-[10px] font-bold uppercase tracking-wider max-w-[70px] sm:max-w-[95px] truncate">
                      {(user?.name || teamUser?.name || 'Account').split(' ')[0]}
                    </span>
                    <span className="sr-only">Account and portal menu</span>
                    <ChevronDown className="h-3 w-3 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-white transition-colors shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  data-testid="profile-dropdown-menu"
                  className="w-72 bg-white/95 dark:bg-[#0F141C]/95 backdrop-blur-2xl border-slate-200 dark:border-white/10 text-slate-800 dark:text-white rounded-2xl p-2 mt-3 shadow-2xl"
                >
                  <div className="px-3 py-2.5 mb-1 border-b border-slate-200/80 dark:border-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                        {user?.name || teamUser?.name || 'Traveler'}
                      </p>
                      <span
                        data-testid="dropdown-role-badge"
                        className={cn(
                          'text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border shrink-0',
                          portalRouting.badgeTone === 'admin'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                            : portalRouting.badgeTone === 'staff'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                              : portalRouting.badgeTone === 'partner'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-300/60 dark:border-white/15'
                        )}
                      >
                        {isAuthLoading ? 'Syncing…' : portalRouting.badgeLabel}
                      </span>
                    </div>
                    {(user?.email || teamUser?.code) && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5 font-mono">
                        {user?.email || `ID: ${teamUser?.code}`}
                      </p>
                    )}
                    {portalRouting.organizationName && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400 truncate mt-0.5">
                        {portalRouting.organizationName}
                      </p>
                    )}
                  </div>

                  {isAuthenticated && (
                    <div className="space-y-0.5">
                      <DropdownMenuItem asChild className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer">
                        <Link to="/profile" className="flex items-center gap-2.5">
                          <Sparkles className="w-4 h-4 text-amber-500" />
                          <span className="text-xs font-medium">My Travel Hub</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer">
                        <Link to="/profile?tab=trips" className="flex items-center gap-2.5">
                          <Package className="w-4 h-4 text-amber-500" />
                          <span className="text-xs font-medium">My Bookings & Vouchers</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer">
                        <Link to="/profile?tab=proposals" className="flex items-center gap-2.5">
                          <Compass className="w-4 h-4 text-sky-500" />
                          <span className="text-xs font-medium">Custom Proposals</span>
                        </Link>
                      </DropdownMenuItem>
                    </div>
                  )}

                  <DropdownMenuSeparator className="bg-slate-200 dark:bg-white/10 mx-2 my-1.5" />
                  <p
                    data-testid="dropdown-operational-portals-heading"
                    className="px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-400"
                  >
                    Operational Portals
                  </p>

                  {portalRouting.dropdownOperationalPortals.map((portal) => {
                    const meta = PORTAL_META[portal.portal];
                    const Icon = meta.icon;
                    return (
                      <DropdownMenuItem
                        key={portal.portal}
                        asChild
                        className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <Link
                          to={portal.destination}
                          data-testid={`dropdown-portal-${portal.portal}`}
                          className="flex items-center justify-between gap-2 w-full"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className={cn('w-4 h-4 shrink-0', meta.accent)} />
                            <div className="min-w-0">
                              <span className="text-xs font-medium block truncate">{meta.dropdownTitle}</span>
                              {!portal.allowed && (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                                  {portal.ctaLabel}
                                </span>
                              )}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-full border shrink-0',
                              portal.allowed
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : portal.badgeTone === 'rose'
                                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
                                  : portal.badgeTone === 'amber'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    : 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-400/20'
                            )}
                          >
                            {portal.allowed ? 'Desk' : portal.badgeTone === 'rose' ? 'Revoked' : portal.badgeTone === 'amber' ? 'Pending' : 'Landing'}
                          </span>
                        </Link>
                      </DropdownMenuItem>
                    );
                  })}

                  {portalRouting.canSeeSalesLink && (
                    <DropdownMenuItem asChild className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer">
                      <Link
                        to={portalRouting.portals.sales.destination}
                        data-testid="dropdown-portal-sales"
                        className="flex items-center gap-2.5"
                      >
                        <Sparkles className="w-4 h-4 text-amber-500" />
                        <span className="text-xs font-medium">SalesPro Concierge</span>
                      </Link>
                    </DropdownMenuItem>
                  )}

                  {portalRouting.canSeeAdminLink && (
                    <DropdownMenuItem asChild className="rounded-xl py-2 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer">
                      <Link
                        to={portalRouting.portals.admin.destination}
                        data-testid="dropdown-portal-admin"
                        className="flex items-center gap-2.5"
                      >
                        <LayoutDashboard className="w-4 h-4 text-purple-500" />
                        <span className="text-xs font-medium">Director Command Deck</span>
                      </Link>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator className="bg-slate-200 dark:bg-white/10 mx-2 my-1.5" />
                  <DropdownMenuItem
                    onClick={handleSignOut}
                    data-testid="dropdown-signout"
                    className="rounded-xl py-2 hover:bg-rose-50 dark:hover:bg-rose-950/20 text-rose-500 cursor-pointer flex items-center gap-2.5"
                  >
                    <LogOut className="h-4 w-4" />
                    <span className="text-xs font-bold">Sign Out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link to="/auth" className="hidden sm:inline-block">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 hover:text-amber-500 dark:hover:text-amber-400 transition-colors px-2">
                  Sign In
                </span>
              </Link>
            )}

            {/* Primary CTA */}
            <Button
              onClick={() => openLeadModal({ sourceCta: 'PLAN_MY_TRIP_NAVBAR' })}
              className="hidden sm:inline-flex h-8 xl:h-9 px-3.5 xl:px-4 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-[10.5px] xl:text-[11px] uppercase tracking-wider shadow-md shadow-amber-500/20 hover:shadow-amber-500/35 transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 fill-black shrink-0" />
              <span>Curate Trip</span>
            </Button>

            {/* Mobile Menu Toggle */}
            <button
              className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-full bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition-colors shrink-0"
              onClick={() => setIsOpen(!isOpen)}
              aria-label="Toggle menu"
            >
              {isOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {isOpen && (
          <div className="lg:hidden mt-3 pb-3 border-t border-slate-200 dark:border-white/10 pt-3 max-h-[78vh] overflow-y-auto space-y-3 animate-in fade-in duration-200">
            <Button
              onClick={() => {
                setIsOpen(false);
                openLeadModal({ sourceCta: 'PLAN_MY_TRIP_NAVBAR_MOBILE' });
              }}
              className="w-full h-11 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-black font-extrabold text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4 fill-black" />
              <span>Curate My Kashmir Trip</span>
            </Button>

            <div className="space-y-1">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={() => setIsOpen(false)}
                  className={cn(
                    'px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center justify-between',
                    isActive(link.href)
                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  )}
                >
                  <span>{link.label}</span>
                  {link.isLive && (
                    <span className="flex items-center gap-1.5 text-[9px] font-mono font-bold text-emerald-500">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      LIVE RADAR
                    </span>
                  )}
                </Link>
              ))}
            </div>

            {/* Mobile Currency Selector */}
            <div className="pt-2 border-t border-slate-200 dark:border-white/10">
              <p className="px-1 text-[9px] font-black uppercase tracking-widest text-slate-400 mb-2">
                Display Currency
              </p>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => {
                  const item = SUPPORTED_CURRENCIES[code];
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={cn(
                        'px-3 py-1.5 rounded-xl text-[10px] font-mono font-bold border transition-all whitespace-nowrap',
                        currency === code
                          ? 'bg-amber-500 text-black border-amber-500'
                          : 'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10'
                      )}
                    >
                      {item.flag} {item.code}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mobile Utility Grid */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={toggleTheme}
                className="h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-white font-bold text-xs flex items-center justify-center gap-2"
              >
                {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
                <span>{isDark ? 'Daylight' : 'Night'}</span>
              </button>

              <button
                onClick={() => {
                  setIsOpen(false);
                  openCallbackModal({ sourceCta: 'MOBILE_CONCIERGE' });
                }}
                className="h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-white font-bold text-xs flex items-center justify-center gap-2"
              >
                <Headphones className="w-3.5 h-3.5 text-amber-500" />
                <span>Concierge</span>
              </button>
            </div>

            {/* B2B Stakeholder Portals */}
            <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
              <p className="px-1 text-[9px] font-black uppercase tracking-widest text-slate-400">
                B2B Travel Operating System
              </p>
              <div className="grid grid-cols-2 gap-2">
                {portalRouting.navbarEcosystemLinks.map((portal) => {
                  const meta = PORTAL_META[portal.portal];
                  const Icon = meta.icon;
                  return (
                    <Link
                      key={portal.portal}
                      to={portal.destination}
                      data-testid={`mobile-portal-${portal.portal}`}
                      onClick={() => setIsOpen(false)}
                      className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className={cn('w-3.5 h-3.5 shrink-0', meta.accent)} />
                        <span className="text-[11px] font-bold truncate">{meta.navTitle}</span>
                      </div>
                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                    </Link>
                  );
                })}
              </div>
            </div>

            {!isAuthenticated && !teamUser && (
              <div className="pt-1">
                <Link to="/auth" onClick={() => setIsOpen(false)}>
                  <Button
                    variant="outline"
                    className="w-full rounded-xl h-10 border-slate-200 dark:border-white/15 text-xs font-bold uppercase tracking-wider"
                  >
                    Sign In
                  </Button>
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      {aiCuratorOpen && (
        <Suspense fallback={null}>
          <AiTripCuratorModal isOpen={aiCuratorOpen} onClose={() => setAiCuratorOpen(false)} />
        </Suspense>
      )}
    </nav>
  );
}
