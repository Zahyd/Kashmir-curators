import React from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Sun, Moon, ArrowUpRight } from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import { useTheme } from '@/contexts/ThemeContext';
import { cn } from '@/lib/utils';

export interface WorkspaceNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
}

interface AccountWorkspaceShellProps {
  userDisplayName: string;
  userEmail?: string | null;
  roleLabel?: string;
  navItems: WorkspaceNavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onSignOut?: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export const AccountWorkspaceShell: React.FC<AccountWorkspaceShellProps> = ({
  userDisplayName,
  userEmail,
  roleLabel = 'Traveler Workspace',
  navItems,
  activeTab,
  onTabChange,
  onSignOut,
  headerActions,
  children,
}) => {
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)]">
      <Navbar />

      <div className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-16">
        {/* Top Workspace Identity Strip */}
        <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)]">
              {roleLabel}
            </p>
            <h1 className="dds-editorial-title text-2xl sm:text-3xl text-[var(--dds-ink-primary)] truncate">
              Welcome back, {userDisplayName}
            </h1>
            {userEmail && <p className="text-xs text-[var(--dds-ink-muted)] truncate">{userEmail}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
            <Link
              to="/explore"
              className="h-10 px-3.5 rounded-lg border dds-hairline bg-[var(--dds-bg-subtle)] hover:bg-[var(--dds-bg-surface)] text-xs font-semibold inline-flex items-center gap-1.5 dds-transition"
            >
              <span>Browse Kashmir</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="w-10 h-10 rounded-lg border dds-hairline flex items-center justify-center hover:bg-[var(--dds-bg-subtle)] dds-transition"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Vertical Rail + Mobile Horizontal Scroller */}
          <nav
            aria-label="Workspace navigation"
            className="lg:col-span-3 flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-2 lg:pb-0 lg:sticky lg:top-24"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={cn(
                    'h-11 px-3.5 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center justify-between gap-3 shrink-0 lg:w-full dds-transition dds-focus-ring border',
                    active
                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)] font-semibold'
                      : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                  )}
                >
                  <span className="inline-flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={cn(
                        'font-mono text-[11px] px-2 py-0.5 rounded-md',
                        active ? 'bg-white/20 text-white' : 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-muted)]'
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="hidden lg:inline-flex h-11 px-3.5 mt-3 rounded-xl text-sm font-medium items-center gap-2.5 border dds-hairline text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)] dds-transition"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            )}
          </nav>

          {/* Active Section Content */}
          <div className="lg:col-span-9 min-w-0">{children}</div>
        </div>
      </div>
    </div>
  );
};
