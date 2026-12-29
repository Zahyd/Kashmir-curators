import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type LoadingSkeletonVariant = 'calendar' | 'table' | 'kpi-row' | 'cards' | 'mobile-quick' | 'detail';

export interface LoadingSkeletonProps {
  variant?: LoadingSkeletonVariant;
  rows?: number;
  columns?: number;
  label?: string;
  className?: string;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  variant = 'table',
  rows = 5,
  columns = 7,
  label = 'Loading content…',
  className,
}) => {
  if (variant === 'calendar') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className={cn('rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden', className)}
      >
        <div className="p-4 border-b dds-hairline flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-8 w-44 rounded-lg bg-[var(--dds-bg-subtle)]" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-24 rounded-lg bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-8 w-28 rounded-lg bg-[var(--dds-bg-subtle)]" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            <div className="grid border-b dds-hairline bg-[var(--dds-bg-subtle)] p-3 gap-2" style={{ gridTemplateColumns: `200px repeat(${columns}, minmax(82px, 1fr))` }}>
              <Skeleton className="h-4 w-28 bg-[var(--dds-bg-canvas)]" />
              {Array.from({ length: columns }).map((_, c) => (
                <Skeleton key={c} className="h-7 w-full rounded bg-[var(--dds-bg-canvas)]" />
              ))}
            </div>
            {Array.from({ length: rows }).map((_, r) => (
              <div
                key={r}
                className="grid border-b dds-hairline last:border-b-0 p-3 gap-2 items-center"
                style={{ gridTemplateColumns: `200px repeat(${columns}, minmax(82px, 1fr))` }}
              >
                <div className="space-y-1.5 pr-2">
                  <Skeleton className="h-4 w-36 bg-[var(--dds-bg-subtle)]" />
                  <Skeleton className="h-3 w-20 bg-[var(--dds-bg-subtle)]" />
                </div>
                {Array.from({ length: columns }).map((_, c) => (
                  <Skeleton key={c} className="h-14 w-full rounded-lg bg-[var(--dds-bg-subtle)]" />
                ))}
              </div>
            ))}
          </div>
        </div>
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  if (variant === 'mobile-quick') {
    return (
      <div role="status" aria-busy="true" aria-label={label} className={cn('space-y-3', className)}>
        {Array.from({ length: Math.min(rows, 4) }).map((_, i) => (
          <div key={i} className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-4 w-44 bg-[var(--dds-bg-subtle)]" />
                <Skeleton className="h-3 w-28 bg-[var(--dds-bg-subtle)]" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full bg-[var(--dds-bg-subtle)]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-16 rounded-xl bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-16 rounded-xl bg-[var(--dds-bg-subtle)]" />
            </div>
          </div>
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  if (variant === 'kpi-row') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className={cn('grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4', className)}
      >
        {Array.from({ length: columns > 4 ? 4 : columns }).map((_, i) => (
          <div key={i} className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-2.5">
            <Skeleton className="h-3.5 w-24 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-7 w-28 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-3 w-32 bg-[var(--dds-bg-subtle)]" />
          </div>
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className={cn('grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4', className)}
      >
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 space-y-3">
            <div className="flex justify-between gap-2">
              <Skeleton className="h-5 w-20 rounded-full bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-5 w-24 rounded-full bg-[var(--dds-bg-subtle)]" />
            </div>
            <Skeleton className="h-5 w-3/4 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-3.5 w-1/2 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-14 w-full rounded-xl bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-10 w-full rounded-xl bg-[var(--dds-bg-subtle)]" />
          </div>
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div role="status" aria-busy="true" aria-label={label} className={cn('space-y-4', className)}>
        <Skeleton className="h-8 w-2/3 bg-[var(--dds-bg-subtle)]" />
        <Skeleton className="h-4 w-full bg-[var(--dds-bg-subtle)]" />
        <Skeleton className="h-4 w-5/6 bg-[var(--dds-bg-subtle)]" />
        <Skeleton className="h-40 w-full rounded-2xl bg-[var(--dds-bg-subtle)]" />
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn('rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] divide-y divide-[var(--dds-border-subtle)]', className)}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="p-4 flex items-center justify-between gap-4">
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-48 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-3 w-32 bg-[var(--dds-bg-subtle)]" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full bg-[var(--dds-bg-subtle)]" />
          <Skeleton className="h-4 w-20 bg-[var(--dds-bg-subtle)]" />
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
};
