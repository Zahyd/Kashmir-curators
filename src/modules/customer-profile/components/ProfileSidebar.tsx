import React from 'react';
import { Link } from 'react-router-dom';
import {
  Home,
  Briefcase,
  FileSpreadsheet,
  Compass,
  Heart,
  ShoppingBag,
  CloudSun,
  CreditCard,
  FolderLock,
  Gift,
  LifeBuoy,
  UserCircle2,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  MoreHorizontal,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { ProfileTabId } from '../types';

export interface NavEntry {
  id: ProfileTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'plan' | 'manage' | 'account';
  badge?: number;
}

interface ProfileSidebarProps {
  activeTab: ProfileTabId;
  onTabChange: (tab: ProfileTabId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  tripsCount: number;
  quotesCount: number;
  savedCount: number;
  cartCount?: number;
  documentsCount: number;
  unreadNotifications: number;
  onLogout: () => void;
  onOpenCommandPalette: () => void;
  moreSheetOpen: boolean;
  onMoreSheetOpenChange: (open: boolean) => void;
}

export const ProfileSidebar: React.FC<ProfileSidebarProps> = ({
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapse,
  tripsCount,
  quotesCount,
  savedCount,
  cartCount = 0,
  documentsCount,
  onLogout,
  onOpenCommandPalette,
  moreSheetOpen,
  onMoreSheetOpenChange,
}) => {
  const navEntries: NavEntry[] = [
    { id: 'home', label: 'Home', icon: Home, group: 'plan' },
    { id: 'trips', label: 'My Trips', icon: Briefcase, group: 'plan', badge: tripsCount },
    { id: 'quotes', label: 'Quotes', icon: FileSpreadsheet, group: 'plan', badge: quotesCount },
    { id: 'explore', label: 'Explore', icon: Compass, group: 'plan' },
    { id: 'saved', label: 'Saved', icon: Heart, group: 'plan', badge: savedCount },
    { id: 'updates', label: 'Travel Updates', icon: CloudSun, group: 'manage' },
    { id: 'payments', label: 'Payments', icon: CreditCard, group: 'manage' },
    { id: 'documents', label: 'Documents', icon: FolderLock, group: 'manage', badge: documentsCount },
    { id: 'rewards', label: 'Rewards', icon: Gift, group: 'manage' },
    { id: 'support', label: 'Support', icon: LifeBuoy, group: 'account' },
    { id: 'account', label: 'Account', icon: UserCircle2, group: 'account' },
  ];

  const mobilePrimary: Array<{ id: ProfileTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'trips', label: 'Trips', icon: Briefcase },
    { id: 'saved', label: 'Saved', icon: Heart },
    { id: 'account', label: 'Account', icon: UserCircle2 },
  ];

  const secondaryItems = navEntries.filter(
    (entry) => !mobilePrimary.some((item) => item.id === entry.id)
  );

  const groupLabels: Record<NavEntry['group'], string> = {
    plan: 'Journey',
    manage: 'Essentials',
    account: 'Care',
  };

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Traveler workspace navigation"
        className="hidden lg:flex flex-col shrink-0 sticky top-20 self-start transition-[width] duration-200 ease-out"
        style={{ width: collapsed ? 76 : 252 }}
      >
        <div className="tos-card p-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-1">
            {!collapsed && (
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.14em]"
                style={{ color: 'var(--tos-ink-muted)' }}
              >
                Workspace
              </span>
            )}
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar navigation' : 'Collapse sidebar navigation'}
              className="w-9 h-9 rounded-xl inline-flex items-center justify-center transition-colors hover:bg-[var(--tos-surface-soft)] ml-auto"
              style={{ color: 'var(--tos-ink-soft)' }}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between gap-2 text-xs font-medium transition-colors"
            style={{
              background: 'var(--tos-surface-soft)',
              color: 'var(--tos-ink-muted)',
              border: '1px solid var(--tos-border)',
            }}
            aria-label="Quick search commands"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="truncate">Quick search</span>}
            </span>
            {!collapsed && (
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--tos-surface)] border border-[var(--tos-border)]">
                ⌘K
              </kbd>
            )}
          </button>

          <nav className="space-y-4">
            {(['plan', 'manage', 'account'] as const).map((group) => (
              <div key={group} className="space-y-1">
                {!collapsed && (
                  <p
                    className="px-3 text-[11px] font-semibold uppercase tracking-[0.12em] mb-1"
                    style={{ color: 'var(--tos-ink-muted)' }}
                  >
                    {groupLabels[group]}
                  </p>
                )}
                {navEntries
                  .filter((e) => e.group === group)
                  .map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onTabChange(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className="w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors"
                        style={
                          isActive
                            ? {
                                background: 'var(--tos-pine)',
                                color: 'var(--tos-on-pine)',
                              }
                            : {
                                color: 'var(--tos-ink-soft)',
                              }
                        }
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!collapsed && item.badge !== undefined && item.badge > 0 && (
                          <span
                            className="tos-num text-[11px] font-semibold px-2 py-0.5 rounded-full"
                            style={
                              isActive
                                ? { background: 'rgba(255,255,255,0.2)', color: '#FFFFFF' }
                                : { background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)' }
                            }
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                {group === 'plan' && (
                  <Link
                    to="/cart"
                    data-testid="profile-sidebar-cart-link"
                    title={collapsed ? 'Trip Cart' : undefined}
                    className="w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors hover:bg-[var(--tos-surface-soft)]"
                    style={{ color: 'var(--tos-ink-soft)' }}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="truncate">Trip Cart</span>}
                    </span>
                    {!collapsed && cartCount > 0 && (
                      <span
                        className="tos-num text-[11px] font-semibold px-2 py-0.5 rounded-full"
                        style={{ background: 'var(--tos-pine)', color: 'var(--tos-on-pine)' }}
                      >
                        {cartCount}
                      </span>
                    )}
                  </Link>
                )}
              </div>
            ))}
          </nav>

          <div className="pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
            <button
              type="button"
              onClick={onLogout}
              title={collapsed ? 'Sign out' : undefined}
              className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors hover:bg-[var(--tos-err-bg)]"
              style={{ color: 'var(--tos-err-ink)' }}
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Sign out</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Secondary Features Sheet */}
      <Sheet open={moreSheetOpen} onOpenChange={onMoreSheetOpenChange}>
        <SheetContent side="bottom" className="tos-dialog rounded-t-3xl p-5 pb-8 max-h-[80vh] overflow-y-auto">
          <SheetHeader className="text-left mb-4">
            <SheetTitle className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
              More workspace tools
            </SheetTitle>
          </SheetHeader>
          <div className="grid grid-cols-2 gap-2.5">
            <Link
              to="/cart"
              onClick={() => onMoreSheetOpenChange(false)}
              className="p-3.5 rounded-2xl text-left flex items-center gap-3 border transition-colors"
              style={{ background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)', borderColor: 'var(--tos-border)' }}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold truncate">Trip Cart</span>
              {cartCount > 0 && (
                <span className="ml-auto text-[10px] font-semibold tos-num">{cartCount}</span>
              )}
            </Link>
            {secondaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onTabChange(item.id);
                    onMoreSheetOpenChange(false);
                  }}
                  className="p-3.5 rounded-2xl text-left flex items-center gap-3 border transition-colors"
                  style={
                    isActive
                      ? { background: 'var(--tos-pine)', color: 'var(--tos-on-pine)', borderColor: 'var(--tos-pine)' }
                      : { background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)', borderColor: 'var(--tos-border)' }
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold truncate">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ml-auto text-[10px] font-semibold tos-num opacity-80">{item.badge}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-4 pt-4 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--tos-border)' }}>
            <button
              type="button"
              onClick={() => {
                onMoreSheetOpenChange(false);
                onOpenCommandPalette();
              }}
              className="tos-btn-secondary text-xs flex-1"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Quick search</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onMoreSheetOpenChange(false);
                onLogout();
              }}
              className="tos-btn-secondary text-xs px-4"
              style={{ color: 'var(--tos-err-ink)', borderColor: 'var(--tos-err-bg)' }}
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Dedicated 5-Item Mobile Bottom Navigation (Zero Horizontal Overflow) */}
      <nav aria-label="Mobile primary navigation" className="tos-bottom-nav lg:hidden">
        {mobilePrimary.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className="tos-bottom-nav-item"
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Exported helper trigger for mobile header */}
      <span className="sr-only" data-secondary-trigger={MoreHorizontal.displayName || 'More'} />
    </>
  );
};
