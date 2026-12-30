import React, { useState } from 'react';
import { AlertTriangle, Building2, Clock, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatIstTime } from '../../utils/istDate';
import { maskAccountNumber } from '../../utils/hospitalityFormatters';

export interface SectionFreshnessProps {
  syncedAt?: string | null;
  isSyncing?: boolean;
  label?: string;
  className?: string;
}

export const SectionFreshness: React.FC<SectionFreshnessProps> = ({
  syncedAt,
  isSyncing = false,
  label = 'Synced',
  className,
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 text-[11px] font-medium ws-num text-[var(--ws-ink-muted)] whitespace-nowrap',
      className
    )}
  >
    <Clock className={cn('h-3 w-3 shrink-0', isSyncing && 'animate-spin')} aria-hidden="true" />
    <span>{isSyncing ? 'Syncing…' : syncedAt ? `${label} ${formatIstTime(syncedAt)} IST` : 'Not synced yet'}</span>
  </span>
);

export interface SectionErrorBannerProps {
  message: string;
  onRetry?: () => void;
  preservedData?: boolean;
  className?: string;
}

export const SectionErrorBanner: React.FC<SectionErrorBannerProps> = ({
  message,
  onRetry,
  preservedData = false,
  className,
}) => (
  <div
    role="alert"
    className={cn(
      'rounded-xl border border-[var(--ws-err-ink)]/25 bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm',
      className
    )}
  >
    <div className="flex items-start gap-2.5 min-w-0">
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-medium break-words">{message}</p>
        {preservedData && (
          <p className="text-[11px] opacity-85 mt-0.5">
            Showing last verified records while the connection recovers.
          </p>
        )}
      </div>
    </div>
    {onRetry && (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onRetry}
        className="h-8 text-xs gap-1.5 bg-[var(--ws-surface)] border-[var(--ws-err-ink)]/25 text-[var(--ws-err-ink)] hover:bg-[var(--ws-surface-soft)] shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Retry
      </Button>
    )}
  </div>
);

export interface ExplicitPropertyNoticeProps {
  context?: string;
  className?: string;
}

export const ExplicitPropertyNotice: React.FC<ExplicitPropertyNoticeProps> = ({
  context = 'before creating records or saving property-specific changes',
  className,
}) => (
  <div
    className={cn(
      'rounded-xl border border-[var(--ws-gold)]/40 bg-[var(--ws-gold-soft)] text-[var(--ws-gold-ink)] px-3.5 py-2.5 flex items-center gap-2 text-xs',
      className
    )}
  >
    <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
    <span>
      <strong>All Properties</strong> is active — select a specific hotel or houseboat {context}.
    </span>
  </div>
);

export interface MaskedBankValueProps {
  value?: string | null;
  label?: string;
  className?: string;
}

export const MaskedBankValue: React.FC<MaskedBankValueProps> = ({
  value,
  label = 'account number',
  className,
}) => {
  const [revealed, setRevealed] = useState(false);

  if (!value) {
    return <span className={cn('font-mono text-[var(--ws-ink-muted)]', className)}>—</span>;
  }

  return (
    <span className={cn('inline-flex items-center gap-1.5 font-mono', className)}>
      <span className="ws-num">{revealed ? value : maskAccountNumber(value)}</span>
      <button
        type="button"
        onClick={() => setRevealed((r) => !r)}
        aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`}
        title={revealed ? `Hide ${label}` : `Reveal ${label}`}
        className="p-0.5 rounded text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-pine)]"
      >
        {revealed ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
    </span>
  );
};

export interface HospStatusPillProps {
  label: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold';
  className?: string;
}

const PILL_TONES: Record<NonNullable<HospStatusPillProps['tone']>, string> = {
  success: 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-[var(--ws-ok-ink)]/15',
  warning: 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] border-[var(--ws-warn-ink)]/20',
  danger: 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] border-[var(--ws-err-ink)]/20',
  info: 'bg-[var(--ws-info-bg)] text-[var(--ws-info-ink)] border-[var(--ws-info-ink)]/20',
  gold: 'bg-[var(--ws-gold-soft)] text-[var(--ws-gold-ink)] border-[var(--ws-gold)]/35',
  neutral: 'bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)] border-[var(--ws-border)]',
};

export const HospStatusPill: React.FC<HospStatusPillProps> = ({
  label,
  tone = 'neutral',
  className,
}) => (
  <span
    className={cn(
      'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap shrink-0',
      PILL_TONES[tone],
      className
    )}
  >
    {label}
  </span>
);
