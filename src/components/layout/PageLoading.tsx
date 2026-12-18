import React, { useEffect, useState } from 'react';
import { Compass } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { BRAND_CONFIG } from '@/config/brand';

interface PageLoadingProps {
  message?: string;
  fullScreen?: boolean;
  className?: string;
}

const TRAVEL_CUES = [
  'Charting Dal Lake & Zabarwan routes',
  'Preparing Srinagar heritage stays & houseboats',
  'Checking Gulmarg pass & Gondola corridors',
  'Curating verified local Kashmir journeys',
];

export const PageLoading: React.FC<PageLoadingProps> = ({
  message,
  fullScreen = false,
  className,
}) => {
  const [cueIndex, setCueIndex] = useState(0);

  useEffect(() => {
    if (message) return;
    const timer = window.setInterval(() => {
      setCueIndex((prev) => (prev + 1) % TRAVEL_CUES.length);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [message]);

  const activeText = message || TRAVEL_CUES[cueIndex];

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'w-full flex flex-col items-center justify-center px-6 py-10 bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] relative overflow-hidden',
        fullScreen ? 'min-h-[100dvh]' : 'min-h-[60dvh]',
        className,
      )}
    >
      {/* Subtle valley horizon glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#163D32]/[0.06] via-transparent to-transparent dark:from-[#C68B3C]/[0.08]"
      />

      <div className="relative z-10 flex flex-col items-center max-w-sm text-center">
        {/* Precision Topographic Elevation Crest */}
        <div className="relative flex flex-col items-center mb-6">
          <div className="w-14 h-14 rounded-lg border border-[var(--dds-border-strong)] bg-[#0E1613] text-[#FAF9F6] flex items-center justify-center mb-5 shadow-[0_12px_28px_-10px_rgba(16,23,20,0.3)]">
            <Compass
              className="w-6 h-6 text-[#E4B169] motion-safe:animate-[spin_10s_linear_infinite]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>

          <svg
            width="200"
            height="48"
            viewBox="0 0 200 48"
            fill="none"
            aria-hidden="true"
            className="text-[#163D32] dark:text-[#FAF9F6]"
          >
            <path d="M4 38 C46 34, 72 8, 108 14 C144 20, 160 36, 196 34" stroke="currentColor" strokeWidth="1.25" opacity="0.35" />
            <path d="M12 42 C52 38, 76 16, 110 21 C142 26, 158 40, 188 38" stroke="currentColor" strokeWidth="1.25" opacity="0.65" />
            <path d="M22 44 L54 22 L76 32 L106 8 L134 30 L156 18 L178 44" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
            <line x1="20" y1="44" x2="180" y2="44" stroke="#C68B3C" strokeWidth="2" />
            <rect x="103" y="5" width="6" height="6" rx="1" fill="#C68B3C" />
          </svg>
        </div>

        <p className="dds-os-display text-2xl sm:text-3xl text-[var(--dds-ink-primary)] uppercase leading-none">
          {BRAND_CONFIG.name}
        </p>

        <p className="mt-2.5 text-[10px] font-mono uppercase tracking-[0.22em] text-[var(--dds-accent-saffron-ink)] font-semibold">
          SYS · ELEV 1,585M · 34.08°N 74.79°E
        </p>

        {/* Precision Telemetry Track */}
        <div
          aria-hidden="true"
          className="mt-5 w-48 h-[2px] bg-[var(--dds-border-strong)] overflow-hidden relative"
        >
          <div className="absolute inset-y-0 left-0 w-1/2 bg-[#C68B3C] motion-safe:animate-pulse" />
        </div>

        <p className="mt-3.5 text-xs sm:text-[13px] font-medium text-[var(--dds-ink-muted)] min-h-[20px]">
          {activeText}
        </p>
      </div>
    </div>
  );
};

/**
 * Shared responsive skeleton layout for lazy-loaded portal & catalog panels.
 */
export const DashboardSkeleton: React.FC<{ message?: string; className?: string }> = ({
  message = 'Preparing your travel itinerary desk...',
  className,
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'min-h-[380px] rounded-2xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-subtle)] p-5 sm:p-6 space-y-5',
        className,
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-32 rounded-md" />
          <Skeleton className="h-6 w-56 sm:w-72 rounded-md" />
        </div>
        <div className="flex items-center gap-2 text-[#8F5D1B] dark:text-[#E4B169]">
          <Compass className="w-4 h-4 motion-safe:animate-[spin_10s_linear_infinite]" strokeWidth={1.75} />
          <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--dds-ink-muted)]">
            {message}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-24 sm:h-28 rounded-xl" />
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Skeleton className="lg:col-span-2 h-52 rounded-xl" />
        <Skeleton className="h-52 rounded-xl" />
      </div>
    </div>
  );
};

export default PageLoading;
