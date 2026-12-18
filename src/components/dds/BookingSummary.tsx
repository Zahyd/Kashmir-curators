import React from 'react';
import { ShieldCheck, Calendar as CalendarIcon, Users, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PriceBreakdown, type PriceLineItem } from './PriceBreakdown';
import { VerificationBadge } from './VerificationBadge';
import { cn } from '@/lib/utils';

interface BookingSummaryProps {
  title: string;
  baseAmountInr: number;
  quantity?: number;
  unitLabel?: string;
  taxRatePct?: number;
  extraLines?: PriceLineItem[];
  operatorName?: string | null;
  verifiedOperator?: boolean;
  dateLabel?: string;
  travellerLabel?: string;
  cancellationSummary?: string | null;
  primaryCtaLabel?: string;
  onPrimaryAction?: () => void;
  secondaryCtaLabel?: string;
  onSecondaryAction?: () => void;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export const BookingSummary: React.FC<BookingSummaryProps> = ({
  title,
  baseAmountInr,
  quantity = 1,
  unitLabel = 'booking',
  taxRatePct = 5,
  extraLines = [],
  operatorName,
  verifiedOperator,
  dateLabel,
  travellerLabel,
  cancellationSummary,
  primaryCtaLabel = 'Proceed to confirm',
  onPrimaryAction,
  secondaryCtaLabel,
  onSecondaryAction,
  loading = false,
  disabled = false,
  className,
  children,
}) => {
  return (
    <aside
      aria-label="Booking summary"
      className={cn(
        'rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 shadow-[var(--dds-shadow-raised)] space-y-5',
        className
      )}
    >
      <div className="space-y-2 border-b dds-hairline pb-4">
        <div className="flex items-center justify-between gap-2">
          {verifiedOperator && <VerificationBadge variant="verified" compact />}
          {operatorName && (
            <span className="text-xs font-medium text-[var(--dds-ink-muted)] truncate">
              {operatorName}
            </span>
          )}
        </div>
        <h3 className="text-lg font-semibold text-[var(--dds-ink-primary)] leading-snug">{title}</h3>

        {(dateLabel || travellerLabel) && (
          <div className="flex flex-wrap gap-3 pt-1 text-xs text-[var(--dds-ink-secondary)]">
            {dateLabel && (
              <span className="inline-flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                {dateLabel}
              </span>
            )}
            {travellerLabel && (
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                {travellerLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {children}

      <PriceBreakdown
        baseAmountInr={baseAmountInr}
        quantity={quantity}
        unitLabel={unitLabel}
        taxRatePct={taxRatePct}
        extraLines={extraLines}
        cancellationSummary={cancellationSummary}
        dense
      />

      <div className="space-y-2.5">
        {onPrimaryAction && (
          <Button
            type="button"
            disabled={disabled || loading}
            onClick={onPrimaryAction}
            className="w-full h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-sm inline-flex items-center justify-center gap-2"
          >
            <span>{loading ? 'Processing…' : primaryCtaLabel}</span>
            <ArrowRight className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
          </Button>
        )}

        {secondaryCtaLabel && onSecondaryAction && (
          <Button
            type="button"
            variant="outline"
            onClick={onSecondaryAction}
            className="w-full h-10 rounded-xl dds-hairline font-medium text-xs"
          >
            {secondaryCtaLabel}
          </Button>
        )}

        <p className="text-[11px] text-[var(--dds-ink-muted)] flex items-center justify-center gap-1.5 pt-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--dds-brand-primary)]" aria-hidden="true" />
          <span>Server-verified pricing & operator reservation SLA</span>
        </p>
      </div>
    </aside>
  );
};
