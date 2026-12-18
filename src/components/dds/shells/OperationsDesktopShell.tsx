import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
  Wifi,
  WifiOff,
  Home,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { Logo } from '@/components/ui/Logo';
import { useTheme } from '@/contexts/ThemeContext';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';

export interface OpsNavItem {
  id: string;
  label: string;
  group?: string;
  icon: React.ReactNode;
  badge?: string | number;
}

interface OperationsDesktopShellProps {
  portalName: string;
  portalBadge?: string;
  userDisplayName?: string;
  userSubtitle?: string;
  navItems: OpsNavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onSignOut?: () => void;
  headerSwitcherSlot?: React.ReactNode;
  headerActionsSlot?: React.ReactNode;
  isRealtimeConnected?: boolean;
  children: React.ReactNode;
}

export const OperationsDesktopShell: React.FC<OperationsDesktopShellProps> = ({
  portalName,
  portalBadge = 'Operations OS',
  userDisplayName,
  userSubtitle,
  navItems,
  activeTab,
  onTabChange,
  onSignOut,
  headerSwitcherSlot,
  headerActionsSlot,
  isRealtimeConnected,
  children,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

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

  const activeNav = navItems.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen flex bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] text-sm">
      {/* Desktop Collapsible Rail */}
      <aside
        aria-label={`${portalName} sidebar`}
        className={cn(
          'hidden lg:flex flex-col border-r dds-hairline bg-[var(--dds-bg-surface)] sticky top-0 h-screen shrink-0 dds-transition',
          collapsed ? 'w-[72px]' : 'w-[252px]'
        )}
      >
        <div className="h-16 px-3.5 border-b dds-hairline flex items-center justify-between gap-2">
          <Link to="/" className="min-w-0 flex items-center gap-2 dds-focus-ring rounded">
            <Logo compact={collapsed} className={collapsed ? 'h-9 w-9' : 'h-9 w-auto'} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 rounded-lg border dds-hairline flex items-center justify-center text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {!collapsed && (
          <div className="px-4 py-3 border-b dds-hairline bg-[var(--dds-bg-subtle)]/45">
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              {portalBadge}
            </p>
            <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate mt-0.5">
              {portalName}
            </p>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-1 custom-scrollbar">
          {navItems.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'w-full h-10 px-3 rounded-lg text-xs font-medium flex items-center justify-between gap-2 dds-transition dds-focus-ring',
                  active
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] font-semibold'
                    : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)] hover:text-[var(--dds-ink-primary)]'
                )}
              >
                <span className={cn('flex items-center gap-2.5 min-w-0', collapsed && 'mx-auto')}>
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && item.badge !== undefined && (
                  <span
                    className={cn(
                      'font-mono text-[10px] px-1.5 py-0.5 rounded',
                      active ? 'bg-white/20 text-white' : 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-muted)]'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t dds-hairline space-y-2">
          {!collapsed && userDisplayName && (
            <div className="px-2 py-1">
              <p className="text-xs font-semibold truncate">{userDisplayName}</p>
              {userSubtitle && (
                <p className="text-[11px] text-[var(--dds-ink-muted)] truncate">{userSubtitle}</p>
              )}
            </div>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className={cn(
                'w-full h-9 px-3 rounded-lg border dds-hairline text-xs font-medium text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)] flex items-center gap-2 dds-transition',
                collapsed && 'justify-center px-0'
              )}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Sign out</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-20 h-16 border-b dds-hairline bg-[var(--dds-bg-surface)]/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open workspace navigation"
              className="lg:hidden w-10 h-10 rounded-lg border dds-hairline flex items-center justify-center shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--dds-ink-muted)]">
                <span>{BRAND_CONFIG.name}</span>
                <span>/</span>
                <span className="truncate">{portalName}</span>
              </div>
              <h1 className="text-sm sm:text-base font-semibold text-[var(--dds-ink-primary)] truncate">
                {activeNav?.label || portalName}
              </h1>
            </div>

            {headerSwitcherSlot}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {typeof isRealtimeConnected === 'boolean' && (
              <span
                className={cn(
                  'hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono border dds-hairline',
                  isRealtimeConnected
                    ? 'text-[var(--dds-status-success)] bg-[var(--dds-status-success-bg)]'
                    : 'text-[var(--dds-ink-muted)] bg-[var(--dds-bg-subtle)]'
                )}
              >
                {isRealtimeConnected ? (
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3 h-3" aria-hidden="true" />
                )}
                <span>{isRealtimeConnected ? 'Live sync' : 'Polling'}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden md:inline-flex h-9 px-3 rounded-lg border dds-hairline bg-[var(--dds-bg-subtle)]/65 hover:bg-[var(--dds-bg-subtle)] text-xs text-[var(--dds-ink-muted)] items-center gap-2 dds-transition"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Jump to view</span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--dds-bg-surface)] border dds-hairline">
                ⌘K
              </kbd>
            </button>

            {headerActionsSlot}

            <Link
              to="/"
              title="Public marketplace"
              className="w-9 h-9 rounded-lg border dds-hairline flex items-center justify-center text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]"
            >
              <Home className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-lg border dds-hairline flex items-center justify-center text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex">
          <div className="w-72 bg-[var(--dds-bg-surface)] h-full flex flex-col border-r dds-hairline p-4">
            <div className="flex items-center justify-between pb-4 border-b dds-hairline">
              <span className="text-sm font-semibold">{portalName}</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="w-9 h-9 rounded-lg border dds-hairline flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-1">
              {navItems.map((item) => {
                const active = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTabChange(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'w-full h-11 px-3.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2',
                      active
                        ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] font-semibold'
                        : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)]'
                    )}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && <span className="font-mono text-[11px]">{item.badge}</span>}
                  </button>
                );
              })}
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="h-11 px-3.5 rounded-xl border dds-hairline text-xs font-semibold text-[var(--dds-status-danger)] flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            )}
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Command Palette */}
      <CommandDialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <CommandInput placeholder={`Jump within ${portalName}…`} />
        <CommandList>
          <CommandEmpty>No matching section found.</CommandEmpty>
          <CommandGroup heading="Workspace Views">
            {navItems.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => {
                  onTabChange(item.id);
                  setCmdOpen(false);
                }}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="font-mono text-xs text-muted-foreground">{item.badge}</span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
};
