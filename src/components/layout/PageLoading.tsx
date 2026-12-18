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
        {/* Bespoke Zabarwan Ridge & Shikara Horizon Crest */}
        <div className="relative flex flex-col items-center mb-6">
          <div className="w-16 h-16 rounded-2xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] shadow-[0_12px_32px_-12px_rgba(16,23,20,0.18)] flex items-center justify-center mb-5">
            <Compass
              className="w-7 h-7 text-[#C68B3C] motion-safe:animate-[spin_14s_linear_infinite]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </div>

          <svg
            width="180"
            height="42"
            viewBox="0 0 180 42"
            fill="none"
            aria-hidden="true"
            className="text-[#163D32] dark:text-[#FAF9F6]"
          >
            <path
              d="M6 34 L38 14 L56 26 L78 7 L102 25 L122 13 L148 31 L174 34"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.85"
            />
            <path
              d="M28 38 C64 34, 114 41, 152 36"
              stroke="#C68B3C"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx="136" cy="9" r="3" fill="#C68B3C" />
          </svg>
        </div>

        <p className="dds-editorial-title text-2xl sm:text-[28px] text-[var(--dds-ink-primary)] tracking-tight leading-none">
          {BRAND_CONFIG.name}
        </p>

        <p className="mt-2.5 text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold">
          34.0837° N · 74.7973° E · Valley of Kashmir
        </p>

        {/* Quiet progress track */}
        <div
          aria-hidden="true"
          className="mt-5 w-44 h-[2px] rounded-full bg-[var(--dds-border-subtle)] overflow-hidden relative"
        >
          <div className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-[#163D32] via-[#C68B3C] to-[#163D32] motion-safe:animate-pulse" />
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
