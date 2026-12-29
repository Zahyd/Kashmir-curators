import React from 'react';
import { ShieldCheck, Clock, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SupplierReliabilityMetrics {
  verified: boolean;
  completedBookings?: number | null;
  fulfilmentPct?: number | null;
  avgResponseMinutes?: number | null;
  updatedAt?: string | null;
}

export interface SupplierReliabilityBadgeProps {
  metrics: SupplierReliabilityMetrics;
  className?: string;
}

/**
 * Displays backend-calculated supplier reliability signals only.
 * Renders an honest "Insufficient history" notice when metrics are missing
 * or below threshold — never fabricates ratings or fulfilment percentages.
 */
export const SupplierReliabilityBadge: React.FC<SupplierReliabilityBadgeProps> = ({
  metrics,
  className,
}) => {
  const hasFulfilment =
    typeof metrics.completedBookings === 'number' &&
    metrics.completedBookings > 0 &&
    typeof metrics.fulfilmentPct === 'number';
  const hasCountOnly =
    !hasFulfilment &&
    typeof metrics.completedBookings === 'number' &&
    metrics.completedBookings > 0;

  return (
    <div
      className={cn(
        'rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] px-3 py-2 text-xs space-y-1',
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {metrics.verified && (
          <span className="inline-flex items-center gap-1 font-semibold text-[var(--dds-brand-primary)]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Verified supplier
          </span>
        )}
        {hasFulfilment ? (
          <span className="font-mono dds-tabular text-[var(--dds-ink-primary)]">
            {metrics.fulfilmentPct}% fulfilment ({metrics.completedBookings} completed)
          </span>
        ) : (
          <>
            {hasCountOnly && (
              <span className="font-mono dds-tabular text-[var(--dds-ink-primary)]">
                {metrics.completedBookings} completed
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[var(--dds-ink-muted)]">
              <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
              Insufficient booking history for reliability score
            </span>
          </>
        )}
        {typeof metrics.avgResponseMinutes === 'number' && (
          <span className="inline-flex items-center gap-1 text-[var(--dds-ink-muted)] font-mono dds-tabular">
            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
            Avg response {metrics.avgResponseMinutes} min
          </span>
        )}
      </div>
      {metrics.updatedAt && (
        <p className="text-[10px] font-mono text-[var(--dds-ink-muted)]">
          Calculated {new Date(metrics.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
        </p>
      )}
    </div>
  );
};
