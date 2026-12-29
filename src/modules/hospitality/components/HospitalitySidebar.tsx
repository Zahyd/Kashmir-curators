import React, { useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  Send,
  Users,
  Building2,
  BedDouble,
  CalendarRange,
  TrendingUp,
  Wallet,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Shield,
  Menu,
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
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  shortcut: string;
  financeOnly?: boolean;
}

interface HospitalitySidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isCollapsed: boolean;
  setIsCollapsed: (val: boolean) => void;
  session?: HospitalitySession | null;
  activeRole?: string | null;
  onLogout: () => void;
  pendingResponsesCount?: number;
  hotelsCount?: number;
  presenceCount?: number;
}

export const HospitalitySidebar: React.FC<HospitalitySidebarProps> = ({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
  session,
  activeRole,
  onLogout,
  pendingResponsesCount = 0,
  hotelsCount = 0,
  presenceCount = 0,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const normalizedRole = normalizeHospitalityRole(activeRole || session?.role);
  const canSeeFinance = canViewHospitalityFinance(normalizedRole);

  const allNavItems: HospitalityNavItem[] = [
    {
      id: 'overview',
      label: 'Operations Dashboard',
      shortLabel: 'Overview',
      icon: LayoutDashboard,
      shortcut: '1',
    },
    {
      id: 'reception',
      label: 'Hotel Reception Portal',
      shortLabel: 'Reception',
      icon: Inbox,
      badge: pendingResponsesCount > 0 ? pendingResponsesCount : undefined,
      shortcut: '2',
    },
    {
      id: 'dispatch',
      label: 'Send Booking & Vouchers',
      shortLabel: 'Dispatch',
      icon: Send,
      shortcut: '3',
    },
    {
      id: 'attendance',
      label: 'Employee Attendance',
      shortLabel: 'Presence',
      icon: Users,
      badge: presenceCount > 0 ? presenceCount : undefined,
      shortcut: '4',
    },
    {
      id: 'hotels',
      label: 'Hotels & Houseboats',
      shortLabel: 'Properties',
      icon: Building2,
      badge: hotelsCount > 0 ? hotelsCount : undefined,
      shortcut: '5',
    },
    {
      id: 'accommodations',
      label: 'Accommodations & Rooms',
      shortLabel: 'Rooms',
      icon: BedDouble,
      shortcut: '6',
    },
    {
      id: 'inventory',
      label: 'Inventory & Calendar',
      shortLabel: 'Inventory',
      icon: CalendarRange,
      shortcut: '7',
    },
    {
      id: 'tariffs',
      label: 'Seasonal Tariffs & Rates',
      shortLabel: 'Tariffs',
      icon: TrendingUp,
      shortcut: '8',
    },
    {
      id: 'settlement',
      label: 'Settlement & Bank Dues',
      shortLabel: 'Settlement',
      icon: Wallet,
      shortcut: '9',
      financeOnly: true,
    },
  ];

  const navItems = allNavItems.filter((item) => !item.financeOnly || canSeeFinance);

  const handleSelectTab = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 border-r border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] text-[var(--dds-text-primary)] transition-[width] duration-200 h-[100dvh] sticky top-0',
          isCollapsed ? 'w-20' : 'w-[272px]'
        )}
      >
        <div className="p-4 border-b border-[var(--dds-border-subtle)] flex items-center justify-between gap-2">
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-[#163D32] text-[#FAF9F6] flex items-center justify-center font-semibold text-xs shrink-0 border border-[#C68B3C]/40">
                  KC
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">Hospitality CRS</p>
                  <p className="text-[11px] text-[var(--dds-text-muted)] truncate">
                    {session?.accessKey || normalizedRole.toUpperCase()}
                  </p>
                </div>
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
            className="h-8 w-8 shrink-0"
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>

        <nav aria-label="Hospitality Sidebar Navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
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
                    'w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors text-left',
                    isActive
                      ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                      : 'text-[var(--ws-ink-muted)] hover:bg-[var(--ws-surface-soft)] hover:text-[var(--ws-ink)]',
                    isCollapsed && 'justify-center px-2'
                  )}
                >
                <Icon className="h-4 w-4 shrink-0" />
                {!isCollapsed && (
                  <>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge !== undefined && (
                      <Badge
                        variant={isActive ? 'secondary' : 'outline'}
                        className={cn(
                          'text-[10px] px-1.5 py-0 h-5',
                          isActive && 'bg-white/20 text-white border-transparent'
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
        </nav>

        <div className="p-3 border-t border-border space-y-2 shrink-0 min-h-[112px]">
          {!isCollapsed && (
            <div className="rounded-xl p-3 text-xs space-y-0.5 min-h-[56px]" style={{ backgroundColor: 'var(--ws-surface-soft)' }}>
              <p className="font-semibold truncate" style={{ color: 'var(--ws-ink)' }}>
                {session?.assignedName || 'Operations Officer'}
              </p>
              <p className="text-[11px] truncate" style={{ color: 'var(--ws-ink-muted)' }}>
                {session?.designation || session?.accessKey || normalizedRole.toUpperCase()}
              </p>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            onClick={onLogout}
            className={cn(
              'w-full text-destructive hover:text-destructive hover:bg-destructive/10 gap-2',
              isCollapsed ? 'justify-center px-2' : 'justify-start'
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span>Sign Out Portal</span>}
          </Button>
        </div>
      </aside>

      {/* Mobile Bottom Quick-Nav & Slide-Over Drawer */}
      <nav
        aria-label="Mobile Hospitality Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur-md px-2 py-1.5 flex items-center justify-around"
      >
        {navItems.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 min-h-[44px] rounded-lg text-[11px] font-medium min-w-[56px]',
                isActive ? 'text-[#163D32] dark:text-[#E4B169] font-semibold' : 'text-[var(--dds-text-muted)]'
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 min-h-[44px] rounded-lg text-[11px] font-medium text-[var(--dds-text-muted)] min-w-[56px]"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hospitality navigation menu"
          className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
        >
          <div className="w-72 max-w-[85vw] h-full bg-card border-l border-border p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <p className="font-bold text-sm">Hospitality Navigation</p>
                <p className="text-[11px] text-muted-foreground uppercase">{normalizedRole}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={cn(
                      'w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left',
                      isActive ? 'bg-[#163D32] text-[#FAF9F6]' : 'text-[var(--dds-text-muted)] hover:bg-[var(--dds-bg-elevated)] hover:text-[var(--dds-text-primary)]'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge !== undefined && (
                      <Badge variant="secondary" className="text-[10px]">
                        {item.badge}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
            <Button variant="outline" onClick={onLogout} className="w-full gap-2 text-destructive border-destructive/30">
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>
      )}
    </>
  );
};

export default HospitalitySidebar;
