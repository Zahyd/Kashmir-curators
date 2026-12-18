import { useState, useEffect, lazy, Suspense } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  X,
  User,
  LogOut,
  ChevronDown,
  Sparkles,
  LayoutDashboard,
  Building2,
  Car,
  Compass,
  Headphones,
  Sun,
  Moon,
  Package,
  ArrowRight,
  BedDouble,
  Briefcase,
  Loader2,
  ShieldCheck,
  Heart,
  Search,
  MapPin,
  Navigation,
  Radio,
  Layers,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ui/Logo';
import { BRAND_CONFIG } from '@/config/brand';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useCurrency, SUPPORTED_CURRENCIES, CurrencyCode } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import srinagarThumb from '@/assets/kashmir-hero-new.webp';
import gulmargThumb from '@/assets/gulmarg.webp';
import pahalgamThumb from '@/assets/pahalgam.webp';
import { cn } from '@/lib/utils';
import { resolvePortalRouting, type PortalKey } from '@/lib/portalRoutingEngine';
import { getHospitalitySession } from '@/modules/hospitality/utils/hospitalityAuth';
import { getDriverPortalToken } from '@/lib/authSession';

const AiTripCuratorModal = lazy(() => import('@/components/planner/AiTripCuratorModal'));

const OS_RAIL_LINKS = [
  { href: '/explore', label: 'Discover' },
  { href: '/travel-status', label: 'Radar' },
  { href: '/planner', label: 'Trips' },
];

const MARKETPLACE_LINKS = [
  { href: '/explore', label: 'Explore' },
  { href: '/packages', label: 'Packages' },
  { href: '/hotels', label: 'Stays' },
  { href: '/experiences', label: 'Experiences' },
  { href: '/cabs', label: 'Transport' },
];

const DESTINATION_CORRIDORS = [
  { name: 'Srinagar', region: 'Dal & Nigeen Houseboats', altitude: '1,585m', thumb: srinagarThumb, href: '/explore?destination=Srinagar' },
  { name: 'Gulmarg', region: 'Apharwat Ski & Gondola', altitude: '2,650m', thumb: gulmargThumb, href: '/explore?destination=Gulmarg' },
  { name: 'Pahalgam', region: 'Lidder, Betaab & Aru Valley', altitude: '2,130m', thumb: pahalgamThumb, href: '/explore?destination=Pahalgam' },
  { name: 'Sonamarg', region: 'Thajiwas Glacier Meadow', altitude: '2,730m', thumb: pahalgamThumb, href: '/explore?destination=Sonamarg' },
  { name: 'Yusmarg', region: 'Cedar Pastures & Trails', altitude: '2,396m', thumb: srinagarThumb, href: '/explore?destination=Yusmarg' },
  { name: 'Doodhpathri', region: 'Alpine Meadow Streams', altitude: '2,730m', thumb: gulmargThumb, href: '/explore?destination=Doodhpathri' },
];

const PORTAL_META: Record<
  PortalKey,
  { navTitle: string; dropdownTitle: string; icon: typeof Briefcase; accent: string }
> = {
  agent: {
    navTitle: 'Travel Agency OS',
    dropdownTitle: 'B2B Agent Portal',
    icon: Briefcase,
    accent: 'text-[#8F5D1B] dark:text-[#E4B169]',
  },
  hospitality: {
    navTitle: 'Hoteliers & CRS Desk',
    dropdownTitle: 'Hospitality CRS Desk',
    icon: BedDouble,
    accent: 'text-[#163D32] dark:text-[#6EE7B7]',
  },
  driver: {
    navTitle: 'Cab Fleet & Chauffeurs',
    dropdownTitle: 'Chauffeur Cockpit',
    icon: Car,
    accent: 'text-[#163D32] dark:text-[#93C5FD]',
  },
  vendor: {
    navTitle: 'Partner Onboarding',
    dropdownTitle: 'Partner Onboarding',
    icon: Building2,
    accent: 'text-[#8F5D1B] dark:text-[#E4B169]',
  },
  sales: {
    navTitle: 'SalesPro Concierge',
    dropdownTitle: 'SalesPro Concierge',
    icon: Sparkles,
    accent: 'text-[#8F5D1B] dark:text-[#E4B169]',
  },
  admin: {
    navTitle: 'Director Command Deck',
    dropdownTitle: 'Director Command Deck',
    icon: ShieldCheck,
    accent: 'text-[var(--dds-status-danger)]',
  },
};

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, isLoading: isAuthLoading, portalAccess, logout } = useAuth();
  const { teamUser, teamLogout } = useTeamAuth();
  const { openLeadModal, openCallbackModal } = useLeadCapture();
  const { isDark, toggleTheme } = useTheme();
  const { currency, config, setCurrency } = useCurrency();
  const { wishlist } = useMarketplace();
  const [aiCuratorOpen, setAiCuratorOpen] = useState(false);

  const hospSession = getHospitalitySession();
  const hasDriverPortalSession = Boolean(getDriverPortalToken());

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

  const [scrollProgress, setScrollProgress] = useState(0);
  const isHomeHero = location.pathname === '/' && !scrolled;

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 36);
      const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(1, Math.max(0, y / docHeight)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname, location.search]);

  const isActive = (path: string) => location.pathname === path;

  return (
    <header
      className={cn(
        'fixed top-0 inset-x-0 z-50 border-b transition-[background-color,border-color,box-shadow] duration-150',
        isHomeHero
          ? 'dds-glass-hero-nav border-white/10 text-[#FAF9F6]'
          : 'dds-glass-bar border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] shadow-[0_6px_24px_-16px_rgba(16,23,20,0.2)]'
      )}
    >
      {/* Precision scroll-progress telemetry rail */}
      <div
        aria-hidden="true"
        className={cn(
          'absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#C68B3C] transition-opacity duration-200 pointer-events-none',
          scrolled ? 'opacity-100' : 'opacity-0'
        )}
        style={{ transform: `scaleX(${scrollProgress})` }}
      />

      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 h-14 flex items-center justify-between gap-2.5 sm:gap-4">
        {/* ZONE 1: OS Identity + Workspace Mode Switcher */}
        <div className="flex items-center gap-2.5 shrink-0 min-w-0">
          <Link
            to="/"
            className="flex items-center shrink-0 dds-focus-ring rounded-md"
          >
            <span className="sr-only">{BRAND_CONFIG.name} Home</span>
            <Logo className="h-8 sm:h-9 w-auto" isDarkBg={isDark || isHomeHero} />
          </Link>

          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  'hidden xl:inline-flex h-7 px-2.5 rounded-md border text-[10.5px] font-mono uppercase tracking-[0.12em] font-semibold items-center gap-1.5 whitespace-nowrap dds-focus-ring',
                  isHomeHero
                    ? 'border-white/20 bg-white/5 hover:bg-white/10 text-[#E4B169]'
                    : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] hover:bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)]'
                )}
              >
                <Layers className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Traveler OS</span>
                <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-64 bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-xl p-1.5 shadow-[var(--dds-shadow-floating)]"
            >
              <p className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--dds-ink-muted)]">
                Switch Operating Workspace
              </p>
              <DropdownMenuItem asChild className="rounded-lg cursor-pointer py-2">
                <Link to="/" className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold">
                    <Compass className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                    <span>Traveler OS</span>
                  </span>
                  <span className="text-[10px] font-mono uppercase text-[var(--dds-status-success)]">Active</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1" />
              {portalRouting.navbarEcosystemLinks.map((portal) => {
                const meta = PORTAL_META[portal.portal];
                const Icon = meta.icon;
                return (
                  <DropdownMenuItem key={portal.portal} asChild className="rounded-lg cursor-pointer py-2">
                    <Link to={portal.destination} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <Icon className={cn('w-3.5 h-3.5', meta.accent)} aria-hidden="true" />
                        <span>{meta.navTitle}</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--dds-ink-muted)]">
                        {portal.allowed ? 'Open' : 'Learn'}
                      </span>
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* ZONE 2: Unified OS Command Omnibar + Recessed 3-Mode Rail */}
        <div className="hidden lg:flex items-center gap-2.5 flex-1 justify-center max-w-2xl min-w-0">
          <nav
            aria-label="Primary operating system navigation"
            className={cn(
              'flex items-center p-0.5 rounded-lg border shrink-0',
              isHomeHero
                ? 'border-white/15 bg-black/30'
                : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)]'
            )}
          >
            {OS_RAIL_LINKS.map((link) => {
              const active = isActive(link.href);
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  className={cn(
                    'h-7 px-3 rounded-md text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap dds-focus-ring',
                    isHomeHero
                      ? active
                        ? 'bg-[#FAF9F6] text-[#090F0D]'
                        : 'text-white/75 hover:text-[#FAF9F6]'
                      : active
                        ? 'bg-[#090F0D] text-[#FAF9F6] dark:bg-[#FAF9F6] dark:text-[#090F0D]'
                        : 'text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)]'
                  )}
                >
                  {link.href === '/travel-status' && (
                    <Radio className={cn('w-3 h-3', active ? 'text-emerald-600' : 'text-emerald-400')} aria-hidden="true" />
                  )}
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className={cn(
              'flex-1 min-w-[200px] max-w-[340px] h-8 px-3 rounded-lg border text-xs flex items-center justify-between gap-2 dds-focus-ring',
              isHomeHero
                ? 'border-white/15 bg-white/5 hover:bg-white/10 text-white/65'
                : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] hover:bg-[var(--dds-bg-surface)] text-[var(--dds-ink-muted)]'
            )}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0 text-[#E4B169]" aria-hidden="true" />
              <span className="sr-only">Search marketplace</span>
              <span className="truncate font-normal">Search valleys, stays, routes…</span>
            </span>
            <kbd
              className={cn(
                'font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0',
                isHomeHero
                  ? 'bg-white/10 text-[#FAF9F6]'
                  : 'bg-[var(--dds-bg-surface)] border border-[var(--dds-border-subtle)] text-[var(--dds-ink-primary)]'
              )}
            >
              ⌘K
            </kbd>
          </button>
        </div>

        {/* ZONE 3: Compact System Tray + Primary Identity Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Unified System Tray */}
          <div
            className={cn(
              'hidden sm:flex items-center h-8 rounded-lg border divide-x shrink-0',
              isHomeHero
                ? 'border-white/15 bg-white/5 divide-white/10'
                : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] divide-[var(--dds-border-subtle)]'
            )}
          >
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    'hidden md:inline-flex h-full px-2.5 text-[11px] font-mono font-semibold items-center gap-1 dds-focus-ring rounded-l-lg',
                    isHomeHero
                      ? 'text-white/85 hover:bg-white/10'
                      : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-surface)]'
                  )}
                >
                  <span className="sr-only">Display currency </span>
                  <span>{config.code}</span>
                  <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-xl p-1">
                {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => {
                  const item = SUPPORTED_CURRENCIES[code];
                  return (
                    <DropdownMenuItem
                      key={code}
                      onClick={() => setCurrency(code)}
                      className={cn(
                        'rounded-lg text-xs flex items-center justify-between cursor-pointer',
                        currency === code && 'bg-[var(--dds-brand-primary-soft)] font-semibold'
                      )}
                    >
                      <span>{item.flag} {item.code}</span>
                      <span className="font-mono text-[var(--dds-ink-muted)]">{item.symbol}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <Link
              to="/wishlist"
              aria-label={`Saved wishlist (${wishlist.length})`}
              className={cn(
                'h-full px-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold dds-focus-ring',
                isHomeHero
                  ? 'text-white/85 hover:bg-white/10'
                  : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-surface)]'
              )}
            >
              <Heart className="w-3.5 h-3.5 text-[#E4B169]" aria-hidden="true" />
              <span className="sr-only">Saved</span>
              {wishlist.length > 0 && (
                <span className="font-mono text-[10px] font-bold">{wishlist.length}</span>
              )}
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'Switch to Porcelain Light Mode' : 'Switch to Obsidian Dark Mode'}
              aria-label="Toggle theme"
              className={cn(
                'h-full w-8 inline-flex items-center justify-center dds-focus-ring rounded-r-lg',
                isHomeHero
                  ? 'text-[#E4B169] hover:bg-white/10'
                  : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-surface)]'
              )}
            >
              {isDark || isHomeHero ? <Sun className="w-3.5 h-3.5 text-[#E4B169]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Mobile Quick Search */}
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            aria-label="Open command search"
            className={cn(
              'lg:hidden w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors',
              isHomeHero
                ? 'border-white/20 bg-white/5 text-[#FAF9F6]'
                : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)]'
            )}
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Auth / RBAC Profile Menu (All E2E & unit test-ids preserved) */}
          {isAuthenticated || teamUser ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  data-testid="navbar-profile-trigger"
                  className={cn(
                    'h-8 px-2.5 rounded-lg border gap-2 shrink-0 transition-colors',
                    isHomeHero
                      ? 'border-white/25 bg-white/10 hover:bg-white/20 text-[#FAF9F6]'
                      : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)]'
                  )}
                >
                  <span
                    className={cn(
                      'w-5 h-5 rounded flex items-center justify-center shrink-0',
                      isHomeHero
                        ? 'bg-white/15 text-[#E4B169]'
                        : 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]'
                    )}
                  >
                    {isAuthLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <User className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="hidden min-[420px]:inline-block text-xs font-semibold max-w-[90px] truncate">
                    {(user?.name || teamUser?.name || 'Account').split(' ')[0]}
                  </span>
                  <span className="sr-only">Account and portal menu</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="end"
                data-testid="profile-dropdown-menu"
                className="w-72 bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-2xl p-2 mt-2 shadow-[var(--dds-shadow-floating)]"
              >
                <div className="px-3 py-2.5 mb-1 border-b dds-hairline">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold truncate">
                      {user?.name || teamUser?.name || 'Traveler'}
                    </p>
                    <span
                      data-testid="dropdown-role-badge"
                      className={cn(
                        'text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded-md border shrink-0',
                        portalRouting.badgeTone === 'admin'
                          ? 'bg-[#C68B3C]/15 text-[#8F5D1B] dark:text-[#E4B169] border-[#C68B3C]/30'
                          : portalRouting.badgeTone === 'staff'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                            : portalRouting.badgeTone === 'partner'
                              ? 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] border-[var(--dds-brand-primary)]'
                              : 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-muted)] dds-hairline'
                      )}
                    >
                      {isAuthLoading ? 'Syncing…' : portalRouting.badgeLabel}
                    </span>
                  </div>
                  {(user?.email || teamUser?.code) && (
                    <p className="text-[11px] text-[var(--dds-ink-muted)] truncate mt-0.5 font-mono">
                      {user?.email || `ID: ${teamUser?.code}`}
                    </p>
                  )}
                  {portalRouting.organizationName && (
                    <p className="text-[11px] text-[var(--dds-accent-saffron-ink)] truncate mt-0.5">
                      {portalRouting.organizationName}
                    </p>
                  )}
                </div>

                {isAuthenticated && (
                  <div className="space-y-0.5">
                    <DropdownMenuItem asChild className="rounded-lg py-2 cursor-pointer">
                      <Link to="/profile" className="flex items-center gap-2.5">
                        <Sparkles className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
                        <span className="text-xs font-medium">My Travel Hub</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2 cursor-pointer">
                      <Link to="/profile?tab=trips" className="flex items-center gap-2.5">
                        <Package className="w-4 h-4 text-[var(--dds-brand-primary)]" />
                        <span className="text-xs font-medium">My Bookings & Vouchers</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2 cursor-pointer">
                      <Link to="/profile?tab=proposals" className="flex items-center gap-2.5">
                        <Compass className="w-4 h-4 text-[var(--dds-brand-primary)]" />
                        <span className="text-xs font-medium">Custom Proposals</span>
                      </Link>
                    </DropdownMenuItem>
                  </div>
                )}

                <DropdownMenuSeparator className="my-1.5" />
                <p
                  data-testid="dropdown-operational-portals-heading"
                  className="px-3 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]"
                >
                  Operational Portals
                </p>

                {portalRouting.dropdownOperationalPortals.map((portal) => {
                  const meta = PORTAL_META[portal.portal];
                  const Icon = meta.icon;
                  return (
                    <DropdownMenuItem key={portal.portal} asChild className="rounded-lg py-2 cursor-pointer">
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
                              <span className="text-[10px] text-[var(--dds-ink-muted)] block truncate">
                                {portal.ctaLabel}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0',
                            portal.allowed
                              ? 'bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] border-current/25'
                              : portal.badgeTone === 'rose'
                                ? 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-current/25'
                                : portal.badgeTone === 'amber'
                                  ? 'bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)] border-current/25'
                                  : 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-muted)] dds-hairline'
                          )}
                        >
                          {portal.allowed
                            ? 'Desk'
                            : portal.badgeTone === 'rose'
                              ? 'Revoked'
                              : portal.badgeTone === 'amber'
                                ? 'Pending'
                                : 'Landing'}
                        </span>
                      </Link>
                    </DropdownMenuItem>
                  );
                })}

                {portalRouting.canSeeSalesLink && (
                  <DropdownMenuItem asChild className="rounded-lg py-2 cursor-pointer">
                    <Link
                      to={portalRouting.portals.sales.destination}
                      data-testid="dropdown-portal-sales"
                      className="flex items-center gap-2.5"
                    >
                      <Sparkles className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
                      <span className="text-xs font-medium">SalesPro Concierge</span>
                    </Link>
                  </DropdownMenuItem>
                )}

                {portalRouting.canSeeAdminLink && (
                  <DropdownMenuItem asChild className="rounded-lg py-2 cursor-pointer">
                    <Link
                      to={portalRouting.portals.admin.destination}
                      data-testid="dropdown-portal-admin"
                      className="flex items-center gap-2.5"
                    >
                      <LayoutDashboard className="w-4 h-4 text-[var(--dds-brand-primary)]" />
                      <span className="text-xs font-medium">Director Command Deck</span>
                    </Link>
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator className="my-1.5" />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  data-testid="dropdown-signout"
                  className="rounded-lg py-2 text-[var(--dds-status-danger)] cursor-pointer flex items-center gap-2.5"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="text-xs font-semibold">Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              to="/auth"
              className={cn(
                'hidden sm:inline-flex h-8 px-3 rounded-lg border text-xs font-semibold items-center dds-focus-ring',
                isHomeHero
                  ? 'border-white/25 bg-white/5 hover:bg-white/15 text-[#FAF9F6]'
                  : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)]'
              )}
            >
              Sign In
            </Link>
          )}

          {/* Single Sharp Primary Action */}
          <Button
            type="button"
            onClick={() => openLeadModal({ sourceCta: 'PLAN_MY_TRIP_NAVBAR' })}
            className={cn(
              'hidden sm:inline-flex h-8 px-3.5 rounded-lg text-xs font-bold items-center gap-1.5 shrink-0',
              isHomeHero
                ? 'bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D]'
                : 'bg-[#090F0D] hover:bg-[#163D32] text-[#FAF9F6] dark:bg-[#C68B3C] dark:text-[#090F0D]'
            )}
          >
            <span>Curate</span>
            <ArrowRight className={cn('w-3.5 h-3.5', isHomeHero ? 'text-[#090F0D]' : 'text-[#E4B169] dark:text-[#090F0D]')} aria-hidden="true" />
          </Button>

          {/* Mobile Drawer Trigger (>= 44px touch target) */}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label="Toggle menu"
            aria-expanded={isOpen}
            className={cn(
              'lg:hidden w-11 h-11 rounded-lg border flex items-center justify-center shrink-0 transition-colors',
              isHomeHero
                ? 'border-white/20 bg-white/5 text-[#FAF9F6]'
                : 'border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)]'
            )}
          >
            {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {isOpen && (
        <div className="lg:hidden border-t dds-hairline bg-[var(--dds-bg-surface)] px-4 py-4 max-h-[82dvh] overflow-y-auto space-y-4">
          <Button
            type="button"
            onClick={() => {
              setIsOpen(false);
              openLeadModal({ sourceCta: 'PLAN_MY_TRIP_NAVBAR_MOBILE' });
            }}
            className="w-full h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-sm flex items-center justify-center gap-2"
          >
            <span>Curate My Kashmir Trip</span>
            <ArrowRight className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
          </Button>

          <div className="space-y-1">
            {[...MARKETPLACE_LINKS, { href: '/planner', label: 'Curate Trip' }, { href: '/travel-status', label: 'Valley Road Radar' }].map(
              (link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={() => setIsOpen(false)}
                  className={cn(
                    'min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center justify-between dds-transition',
                    isActive(link.href)
                      ? 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] font-semibold'
                      : 'text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)]'
                  )}
                >
                  <span>{link.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
                </Link>
              )
            )}
          </div>

          <div className="pt-3 border-t dds-hairline space-y-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
              Display Currency
            </p>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => {
                const item = SUPPORTED_CURRENCIES[code];
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setCurrency(code)}
                    className={cn(
                      'min-h-[40px] px-3 rounded-lg text-xs font-mono font-semibold border whitespace-nowrap',
                      currency === code
                        ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                        : 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)] dds-hairline'
                    )}
                  >
                    {item.flag} {item.code}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t dds-hairline">
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[44px] rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] text-xs font-semibold flex items-center justify-center gap-2"
            >
              {isDark ? <Sun className="w-4 h-4 text-[#E4B169]" /> : <Moon className="w-4 h-4" />}
              <span>{isDark ? 'Porcelain Light' : 'Obsidian Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openCallbackModal({ sourceCta: 'MOBILE_CONCIERGE' });
              }}
              className="min-h-[44px] rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Headphones className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
              <span>Desk Callback</span>
            </button>
          </div>

          {/* Partner Ecosystem */}
          <div className="pt-2 border-t dds-hairline space-y-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
              Partner Operating System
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
                    className="min-h-[44px] px-3 py-2 rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] flex items-center justify-between gap-2 text-xs font-medium"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Icon className={cn('w-3.5 h-3.5 shrink-0', meta.accent)} />
                      <span className="truncate">{meta.navTitle}</span>
                    </span>
                    <ArrowRight className="w-3 h-3 opacity-50 shrink-0" />
                  </Link>
                );
              })}
            </div>
          </div>

          {!isAuthenticated && !teamUser && (
            <Link to="/auth" onClick={() => setIsOpen(false)} className="block pt-1">
              <Button variant="outline" className="w-full h-11 rounded-xl dds-hairline font-semibold">
                Sign In / Create Account
              </Button>
            </Link>
          )}
        </div>
      )}

      {/* Global Command Search (Cmd/Ctrl + K) */}
      <CommandDialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <CommandInput placeholder={`Search ${BRAND_CONFIG.name} destinations, packages, stays…`} />
        <CommandList>
          <CommandEmpty>No matching corridor or workspace found.</CommandEmpty>
          <CommandGroup heading="Valleys & Corridors">
            {DESTINATION_CORRIDORS.map((corridor) => (
              <CommandItem
                key={corridor.name}
                onSelect={() => {
                  setCmdOpen(false);
                  navigate(corridor.href);
                }}
              >
                <MapPin className="w-4 h-4 mr-2 text-[var(--dds-accent-saffron-ink)]" />
                <span>{corridor.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{corridor.region}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Marketplace Sections">
            {MARKETPLACE_LINKS.map((item) => (
              <CommandItem
                key={item.href}
                onSelect={() => {
                  setCmdOpen(false);
                  navigate(item.href);
                }}
              >
                <Compass className="w-4 h-4 mr-2 text-[var(--dds-brand-primary)]" />
                <span>{item.label}</span>
              </CommandItem>
            ))}
            <CommandItem
              onSelect={() => {
                setCmdOpen(false);
                navigate('/travel-status');
              }}
            >
              <Navigation className="w-4 h-4 mr-2 text-[var(--dds-status-success)]" />
              <span>Kashmir Road Radar & Advisories</span>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setCmdOpen(false);
                navigate('/vendor');
              }}
            >
              <Building2 className="w-4 h-4 mr-2 text-[var(--dds-accent-saffron-ink)]" />
              <span>Become a Partner / Vendor Hub</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>

      {aiCuratorOpen && (
        <Suspense fallback={null}>
          <AiTripCuratorModal isOpen={aiCuratorOpen} onClose={() => setAiCuratorOpen(false)} />
        </Suspense>
      )}
    </header>
  );
}
