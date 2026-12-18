import React from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Home } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { cn } from '@/lib/utils';

export interface CockpitTabItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

interface MobileCockpitShellProps {
  driverName: string;
  vehicleLabel?: string;
  statusSlot?: React.ReactNode;
  tabs: CockpitTabItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onSignOut?: () => void;
  children: React.ReactNode;
}

export const MobileCockpitShell: React.FC<MobileCockpitShellProps> = ({
  driverName,
  vehicleLabel,
  statusSlot,
  tabs,
  activeTab,
  onTabChange,
  onSignOut,
  children,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] pb-24">
      <header className="sticky top-0 z-30 border-b dds-hairline bg-[#101714] text-[#FAF9F6] px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169]">
              {BRAND_CONFIG.name} · Chauffeur Cockpit
            </p>
            <h1 className="text-base font-semibold truncate">{driverName}</h1>
            {vehicleLabel && <p className="text-xs text-white/70 truncate">{vehicleLabel}</p>}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {statusSlot}
            <Link
              to="/"
              aria-label="Back to marketplace"
              className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
            >
              <Home className="w-4 h-4" />
            </Link>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                className="w-10 h-10 rounded-xl bg-white/10 hover:bg-rose-500/30 flex items-center justify-center"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5">{children}</main>

      {/* High-Contrast Touch Bottom Bar (>= 48px targets) */}
      <nav
        aria-label="Chauffeur navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t dds-hairline bg-[var(--dds-bg-surface)]/95 backdrop-blur-lg safe-bottom"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-4 gap-1 px-2 py-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold relative dds-transition',
                  active
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                    : 'text-[var(--dds-ink-muted)] hover:bg-[var(--dds-bg-subtle)]'
                )}
              >
                {tab.icon}
                <span className="truncate max-w-full px-1">{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#C68B3C] text-[#101714] font-mono text-[10px] font-bold flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
