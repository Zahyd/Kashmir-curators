import React from 'react';
import {
  LayoutDashboard,
  Inbox,
  Send,
  Users,
  Building2,
  BedDouble,
  CalendarRange,
  CalendarDays,
  Sparkles,
  Wrench,
  Snowflake,
  TrendingUp,
  BarChart3,
  Wallet,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { canViewHospitalityFinance, normalizeHospitalityRole } from '@/lib/rbac';
import type { HospitalitySession } from '../types/hospitality';

export interface HospitalityNavItem {
  id: string;
  label: string;
  shortLabel: string;
  group: 'Front Office' | 'Inventory & Rooms' | 'Property Operations' | 'Revenue & Team';
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  shortcut?: string;
  financeOnly?: boolean;
}

export interface HospitalitySidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isCollapsed: boolean;
  setIsCollapsed: (val: boolean) => void;
  mobileMenuOpen?: boolean;
  setMobileMenuOpen?: (val: boolean) => void;
  session?: HospitalitySession | null;
  activeRole?: string | null;
  onLogout: () => void;
  pendingResponsesCount?: number;
  hotelsCount?: number;
  presenceCount?: number;
  dirtyRoomsCount?: number;
  openMaintenanceCount?: number;
}

const NAV_GROUPS: Array<HospitalityNavItem['group']> = [
  'Front Office',
  'Inventory & Rooms',
  'Property Operations',
  'Revenue & Team',
];

export const HospitalitySidebar: React.FC<HospitalitySidebarProps> = ({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
  mobileMenuOpen: controlledMobileOpen,
  setMobileMenuOpen: setControlledMobileOpen,
  session,
  activeRole,
  onLogout,
  pendingResponsesCount = 0,
  hotelsCount = 0,
  presenceCount = 0,
  dirtyRoomsCount = 0,
  openMaintenanceCount = 0,
}) => {
  const [internalMobileOpen, setInternalMobileOpen] = React.useState(false);
  const mobileMenuOpen = controlledMobileOpen ?? internalMobileOpen;
  const setMobileMenuOpen = setControlledMobileOpen ?? setInternalMobileOpen;

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen, setMobileMenuOpen]);

  const normalizedRole = normalizeHospitalityRole(activeRole || session?.role);
  const canSeeFinance = canViewHospitalityFinance(normalizedRole);

  const allNavItems: HospitalityNavItem[] = [
    // Front Office
    {
      id: 'overview',
      label: 'Operations Dashboard',
      shortLabel: 'Overview',
      group: 'Front Office',
      icon: LayoutDashboard,
      shortcut: '1',
    },
    {
      id: 'reception',
      label: 'Front Desk / Reception',
      shortLabel: 'Reception',
      group: 'Front Office',
      icon: Inbox,
      badge: pendingResponsesCount > 0 ? pendingResponsesCount : undefined,
      shortcut: '2',
    },
    {
      id: 'reservations',
      label: 'Reservations Calendar',
      shortLabel: 'Calendar',
      group: 'Front Office',
      icon: CalendarDays,
    },
    {
      id: 'dispatch',
      label: 'Booking Dispatch',
      shortLabel: 'Dispatch',
      group: 'Front Office',
      icon: Send,
      shortcut: '3',
    },

    // Inventory & Rooms
    {
      id: 'accommodations',
      label: 'Accommodations & Rooms',
      shortLabel: 'Rooms',
      group: 'Inventory & Rooms',
      icon: BedDouble,
      shortcut: '6',
    },
    {
      id: 'inventory',
      label: 'Inventory Calendar',
      shortLabel: 'Inventory',
      group: 'Inventory & Rooms',
      icon: CalendarRange,
      shortcut: '7',
    },

    // Property Operations
    {
      id: 'housekeeping',
      label: 'Housekeeping',
      shortLabel: 'Cleaning',
      group: 'Property Operations',
      icon: Sparkles,
      badge: dirtyRoomsCount > 0 ? dirtyRoomsCount : undefined,
    },
    {
      id: 'maintenance',
      label: 'Maintenance',
      shortLabel: 'Maint.',
      group: 'Property Operations',
      icon: Wrench,
      badge: openMaintenanceCount > 0 ? openMaintenanceCount : undefined,
    },
    {
      id: 'winter-ops',
      label: 'Winter Operations',
      shortLabel: 'Winter',
      group: 'Property Operations',
      icon: Snowflake,
    },
    {
      id: 'hotels',
      label: 'Hotels & Houseboats',
      shortLabel: 'Properties',
      group: 'Property Operations',
      icon: Building2,
      badge: hotelsCount > 0 ? hotelsCount : undefined,
      shortcut: '5',
    },

    // Revenue & Team
    {
      id: 'tariffs',
      label: 'Seasonal Tariffs',
      shortLabel: 'Tariffs',
      group: 'Revenue & Team',
      icon: TrendingUp,
      shortcut: '8',
    },
    {
      id: 'attendance',
      label: 'Employee Attendance',
      shortLabel: 'Presence',
      group: 'Revenue & Team',
      icon: Users,
      badge: presenceCount > 0 ? presenceCount : undefined,
      shortcut: '4',
    },
    {
      id: 'revenue',
      label: 'Revenue & Analytics',
      shortLabel: 'Revenue',
      group: 'Revenue & Team',
      icon: BarChart3,
    },
    {
      id: 'settlement',
      label: 'Settlement & Bank Dues',
      shortLabel: 'Settlement',
      group: 'Revenue & Team',
      icon: Wallet,
      shortcut: '9',
      financeOnly: true,
    },
  ];

  const navItems = allNavItems.filter((item) => !item.financeOnly || canSeeFinance);

  // Preserve exact 4 primary mobile bottom quick-nav tabs for touch familiarity & E2E parity
  const mobileQuickTabs = ['overview', 'reception', 'dispatch', 'attendance']
    .map((id) => navItems.find((item) => item.id === id))
    .filter((item): item is HospitalityNavItem => Boolean(item));

  const handleSelectTab = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* Desktop Deep-Forest Editorial Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 ws-sidebar-dark border-r border-[var(--ws-sidebar-border)] transition-[width] duration-200 h-[100dvh] sticky top-0 select-none',
          isCollapsed ? 'w-[76px]' : 'w-[264px]'
        )}
      >
        <div className="p-3.5 border-b border-[var(--ws-sidebar-border)] flex items-center justify-between gap-2 min-h-[64px]">
          {!isCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#D4A052]/20 border border-[#D4A052]/45 text-[#F0CF8F] flex items-center justify-center font-bold text-xs shrink-0 tracking-wider">
                KC
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F8F9F6] truncate tracking-tight">
                  Hospitality CRS
                </p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#F8F9F6]/65 truncate">
                  {session?.accessKey || normalizedRole}
                </p>
              </div>
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setIsCollapsed(!isCollapsed)}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isCollapsed ? 'Expand' : 'Collapse'}
            className={cn(
              'h-8 w-8 shrink-0 rounded-lg text-[#F8F9F6]/80 hover:text-[#F8F9F6] hover:bg-white/10',
              isCollapsed && 'mx-auto'
            )}
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>

        <nav
          aria-label="Hospitality Sidebar Navigation"
          className="flex-1 p-2.5 space-y-4 overflow-y-auto hosp-scroll-thin"
        >
          {NAV_GROUPS.map((group) => {
            const items = navItems.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="space-y-0.5">
                {!isCollapsed && (
                  <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#F8F9F6]/45">
                    {group}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelectTab(item.id)}
                      title={isCollapsed ? item.label : undefined}
                      className={cn(
                        'w-full min-h-[38px] flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 text-left relative',
                        isActive
                          ? 'bg-[#D4A052]/20 text-[#F8F9F6] shadow-[inset_0_0_0_1px_rgba(212,160,82,0.35)]'
                          : 'text-[#F8F9F6]/75 hover:bg-white/[0.07] hover:text-[#F8F9F6]',
                        isCollapsed && 'justify-center px-2'
                      )}
                    >
                      {isActive && !isCollapsed && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#D4A052]"
                        />
                      )}
                      <Icon
                        className={cn('h-4 w-4 shrink-0', isActive ? 'text-[#F0CF8F]' : 'text-[#F8F9F6]/65')}
                        aria-hidden="true"
                      />
                      {!isCollapsed && (
                        <>
                          <span className="flex-1 truncate">{item.label}</span>
                          {item.badge !== undefined && (
                            <Badge
                              className={cn(
                                'text-[10px] px-1.5 py-0 h-[18px] min-w-[20px] justify-center rounded-full border-0 ws-num',
                                isActive
                                  ? 'bg-[#D4A052] text-[#0B4137] font-bold'
                                  : 'bg-white/15 text-[#F8F9F6]'
                              )}
                            >
                              {item.badge}
                            </Badge>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-[var(--ws-sidebar-border)] space-y-2 shrink-0">
          {!isCollapsed && (
            <div className="rounded-xl p-2.5 text-xs space-y-0.5 bg-white/[0.06] border border-white/[0.08]">
              <p className="font-semibold truncate text-[#F8F9F6]">
                {session?.assignedName || 'Operations Officer'}
              </p>
              <p className="text-[11px] truncate text-[#F8F9F6]/60">
                {session?.designation || session?.accessKey || normalizedRole.toUpperCase()}
              </p>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            onClick={onLogout}
            className={cn(
              'w-full text-[#FCA5A5] hover:text-[#FEE2E2] hover:bg-red-500/15 gap-2 rounded-xl h-9 text-xs',
              isCollapsed ? 'justify-center px-2' : 'justify-start'
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isCollapsed && <span>Sign Out Portal</span>}
          </Button>
        </div>
      </aside>

      {/* Mobile Bottom Quick-Nav */}
      <nav
        aria-label="Mobile Hospitality Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--ws-border-strong)] bg-[var(--ws-surface)]/95 backdrop-blur-md px-1.5 py-1 flex items-center justify-around shadow-[0_-4px_20px_rgba(11,65,55,0.08)]"
      >
        {mobileQuickTabs.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleSelectTab(item.id)}
              className={cn(
                'relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 min-h-[48px] rounded-xl text-[10px] font-medium min-w-[58px] transition-colors',
                isActive ? 'text-[var(--ws-accent-ink)] font-semibold bg-[var(--ws-pine-soft)]' : 'text-[var(--ws-ink-muted)]'
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.shortLabel}</span>
              {item.badge !== undefined && (
                <span className="absolute top-1 right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#D4A052] text-[#0B4137] text-[9px] font-bold flex items-center justify-center ws-num">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 min-h-[48px] rounded-xl text-[10px] font-medium text-[var(--ws-ink-muted)] min-w-[58px]"
        >
          <span className="grid grid-cols-2 gap-0.5 w-3.5 h-3.5 items-center justify-items-center" aria-hidden="true">
            <span className="w-1.5 h-1.5 rounded-[2px] bg-current" />
            <span className="w-1.5 h-1.5 rounded-[2px] bg-current" />
            <span className="w-1.5 h-1.5 rounded-[2px] bg-current" />
            <span className="w-1.5 h-1.5 rounded-[2px] bg-current" />
          </span>
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Slide-Over Grouped Drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hospitality navigation menu"
          className="lg:hidden fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-80 max-w-[88vw] h-full ws-sidebar-dark border-l border-[var(--ws-sidebar-border)] p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--ws-sidebar-border)]">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#D4A052]/20 border border-[#D4A052]/40 text-[#F0CF8F] flex items-center justify-center font-bold text-xs">
                  KC
                </div>
                <div>
                  <p className="font-semibold text-sm text-[#F8F9F6]">Hospitality CRS</p>
                  <p className="text-[10px] font-mono text-[#F8F9F6]/60 uppercase">{normalizedRole}</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="text-[#F8F9F6]/80 hover:text-[#F8F9F6] hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto hosp-scroll-thin py-3 space-y-4">
              {NAV_GROUPS.map((group) => {
                const items = navItems.filter((item) => item.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} className="space-y-1">
                    <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#F8F9F6]/45">
                      {group}
                    </p>
                    {items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={cn(
                            'w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-left transition-colors',
                            isActive
                              ? 'bg-[#D4A052]/20 text-[#F8F9F6] shadow-[inset_0_0_0_1px_rgba(212,160,82,0.35)]'
                              : 'text-[#F8F9F6]/75 hover:bg-white/10 hover:text-[#F8F9F6]'
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="flex-1 truncate">{item.label}</span>
                          {item.badge !== undefined && (
                            <Badge className="bg-[#D4A052] text-[#0B4137] border-0 text-[10px] ws-num">
                              {item.badge}
                            </Badge>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            <Button
              variant="outline"
              onClick={onLogout}
              className="w-full gap-2 text-[#FCA5A5] border-red-400/30 bg-transparent hover:bg-red-500/15 hover:text-[#FEE2E2]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign Out
            </Button>
          </div>
        </div>
      )}
    </>
  );
};

export default HospitalitySidebar;
