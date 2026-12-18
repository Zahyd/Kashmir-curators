import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type SkeletonPresetVariant = 'card' | 'row' | 'table' | 'timeline' | 'stat-grid' | 'pdp';

interface SkeletonPresetProps {
  variant?: SkeletonPresetVariant;
  count?: number;
  className?: string;
}

export const SkeletonPreset: React.FC<SkeletonPresetProps> = ({
  variant = 'card',
  count = 3,
  className,
}) => {
  if (variant === 'card') {
    return (
      <div className={cn('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6', className)}>
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden p-0"
          >
            <Skeleton className="w-full aspect-[16/10] rounded-none bg-[var(--dds-bg-subtle)]" />
            <div className="p-5 space-y-3">
              <Skeleton className="h-3 w-24 bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-5 w-4/5 bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-4 w-2/3 bg-[var(--dds-bg-subtle)]" />
              <div className="pt-3 border-t dds-hairline flex justify-between items-center">
                <Skeleton className="h-4 w-28 bg-[var(--dds-bg-subtle)]" />
                <Skeleton className="h-6 w-20 bg-[var(--dds-bg-subtle)]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'stat-grid') {
    return (
      <div className={cn('grid grid-cols-2 lg:grid-cols-4 gap-4', className)}>
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 space-y-3">
            <Skeleton className="h-3 w-24 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-7 w-32 bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="h-3 w-20 bg-[var(--dds-bg-subtle)]" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className={cn('rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden', className)}>
        <div className="p-4 border-b dds-hairline flex justify-between gap-4">
          <Skeleton className="h-9 w-64 bg-[var(--dds-bg-subtle)]" />
          <Skeleton className="h-9 w-32 bg-[var(--dds-bg-subtle)]" />
        </div>
        <div className="divide-y divide-[var(--dds-border-subtle)]">
          {Array.from({ length: count }).map((_, idx) => (
            <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-4 w-48 bg-[var(--dds-bg-subtle)]" />
                <Skeleton className="h-3 w-32 bg-[var(--dds-bg-subtle)]" />
              </div>
              <Skeleton className="h-6 w-20 rounded-md bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-4 w-24 bg-[var(--dds-bg-subtle)]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'timeline') {
    return (
      <div className={cn('space-y-4', className)}>
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="flex gap-4">
            <Skeleton className="w-8 h-8 rounded-full shrink-0 bg-[var(--dds-bg-subtle)]" />
            <div className="flex-1 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 space-y-2">
              <Skeleton className="h-4 w-40 bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-3.5 w-full bg-[var(--dds-bg-subtle)]" />
              <Skeleton className="h-3.5 w-3/4 bg-[var(--dds-bg-subtle)]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'pdp') {
    return (
      <div className={cn('max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8', className)}>
        <Skeleton className="h-6 w-56 bg-[var(--dds-bg-subtle)]" />
        <Skeleton className="h-10 w-3/4 max-w-xl bg-[var(--dds-bg-subtle)]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Skeleton className="lg:col-span-8 aspect-[16/10] rounded-xl bg-[var(--dds-bg-subtle)]" />
          <div className="lg:col-span-4 grid grid-cols-2 lg:grid-cols-1 gap-4">
            <Skeleton className="aspect-[16/9] rounded-xl bg-[var(--dds-bg-subtle)]" />
            <Skeleton className="aspect-[16/9] rounded-xl bg-[var(--dds-bg-subtle)]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      {Array.from({ length: count }).map((_, idx) => (
        <Skeleton key={idx} className="h-16 w-full rounded-xl bg-[var(--dds-bg-subtle)]" />
      ))}
    </div>
  );
};
