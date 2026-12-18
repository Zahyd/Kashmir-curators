import React from 'react';
import { useCurrency } from '@/contexts/CurrencyContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ContextualActionBarProps {
  priceInr: number;
  unitLabel?: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  disabled?: boolean;
  className?: string;
}

export const ContextualActionBar: React.FC<ContextualActionBarProps> = ({
  priceInr,
  unitLabel = 'per person',
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  disabled = false,
  className,
}) => {
  const { formatPrice } = useCurrency();

  return (
    <div
      className={cn(
        'lg:hidden fixed inset-x-0 bottom-0 z-40 border-t dds-hairline bg-[var(--dds-bg-surface)]/95 backdrop-blur-lg px-4 py-3 safe-bottom shadow-[0_-8px_24px_rgba(16,23,20,0.08)]',
        className
      )}
    >
      <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-base font-bold text-[var(--dds-ink-primary)] tabular-nums leading-none">
            {formatPrice(priceInr)}
          </p>
          <p className="text-[11px] text-[var(--dds-ink-muted)] mt-1 truncate">{unitLabel}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {secondaryLabel && onSecondaryAction && (
            <Button
              type="button"
              variant="outline"
              onClick={onSecondaryAction}
              className="h-11 px-3.5 rounded-xl dds-hairline text-xs font-semibold"
            >
              {secondaryLabel}
            </Button>
          )}
          <Button
            type="button"
            disabled={disabled}
            onClick={onAction}
            className="h-11 px-5 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold"
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
