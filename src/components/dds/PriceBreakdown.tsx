import React from 'react';
import { Info } from 'lucide-react';
import { useCurrency } from '@/contexts/CurrencyContext';
import { cn } from '@/lib/utils';

export interface PriceLineItem {
  label: string;
  amountInr: number;
  emphasis?: 'default' | 'discount' | 'muted';
}

interface PriceBreakdownProps {
  baseAmountInr: number;
  quantity?: number;
  unitLabel?: string;
  taxRatePct?: number;
  extraLines?: PriceLineItem[];
  totalOverrideInr?: number;
  cancellationSummary?: string | null;
  className?: string;
  dense?: boolean;
}

export const PriceBreakdown: React.FC<PriceBreakdownProps> = ({
  baseAmountInr,
  quantity = 1,
  unitLabel = 'booking',
  taxRatePct = 5,
  extraLines = [],
  totalOverrideInr,
  cancellationSummary,
  className,
  dense = false,
}) => {
  const { formatPrice, currency } = useCurrency();

  const safeBase = Math.max(0, Number(baseAmountInr) || 0);
  const safeQty = Math.max(1, Number(quantity) || 1);
  const subtotal = safeBase * safeQty;
  const extrasTotal = extraLines.reduce((acc, item) => acc + (Number(item.amountInr) || 0), 0);
  const taxable = Math.max(0, subtotal + extrasTotal);
  const estimatedTax = Math.round((taxable * Math.max(0, taxRatePct)) / 100);
  const totalInr =
    typeof totalOverrideInr === 'number' && !Number.isNaN(totalOverrideInr)
      ? totalOverrideInr
      : taxable + estimatedTax;

  return (
    <div
      className={cn(
        'rounded-xl border bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] dds-hairline',
        dense ? 'p-3.5 text-xs space-y-2' : 'p-5 text-sm space-y-3',
        className
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[var(--dds-ink-muted)]">
          {formatPrice(safeBase)} × {safeQty} {unitLabel}
          {safeQty > 1 && !unitLabel.endsWith('s') ? 's' : ''}
        </span>
        <span className="font-mono font-medium tabular-nums">{formatPrice(subtotal)}</span>
      </div>

      {extraLines.map((line) => (
        <div key={line.label} className="flex items-baseline justify-between gap-2">
          <span
            className={cn(
              line.emphasis === 'discount'
                ? 'text-[var(--dds-status-success)] font-medium'
                : 'text-[var(--dds-ink-muted)]'
            )}
          >
            {line.label}
          </span>
          <span
            className={cn(
              'font-mono tabular-nums',
              line.emphasis === 'discount' && 'text-[var(--dds-status-success)] font-semibold'
            )}
          >
            {line.amountInr < 0 ? `-${formatPrice(Math.abs(line.amountInr))}` : formatPrice(line.amountInr)}
          </span>
        </div>
      ))}

      {taxRatePct > 0 && (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[var(--dds-ink-muted)] inline-flex items-center gap-1">
            <span>Taxes & statutory GST ({taxRatePct}%)</span>
          </span>
          <span className="font-mono tabular-nums">{formatPrice(estimatedTax)}</span>
        </div>
      )}

      <div className="pt-3 border-t dds-hairline flex items-baseline justify-between gap-2">
        <div>
          <span className="font-semibold text-[var(--dds-ink-primary)]">Total</span>
          {currency !== 'INR' && (
            <p className="text-[11px] text-[var(--dds-ink-muted)]">
              Charged in {currency} estimate ({formatPrice(totalInr)})
            </p>
          )}
        </div>
        <span className="font-mono text-lg font-bold tabular-nums text-[var(--dds-ink-primary)]">
          {formatPrice(totalInr)}
        </span>
      </div>

      {cancellationSummary && (
        <p className="pt-2 border-t dds-hairline text-xs text-[var(--dds-ink-muted)] flex items-start gap-2 leading-relaxed">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
          <span>{cancellationSummary}</span>
        </p>
      )}
    </div>
  );
};
