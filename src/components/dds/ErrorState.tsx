import React from 'react';
import { AlertCircle, RefreshCw, WifiOff, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface ErrorStateProps {
  title?: string;
  message: string;
  kind?: 'error' | 'conflict' | 'offline' | 'forbidden' | 'unavailable';
  onRetry?: () => void;
  retrying?: boolean;
  retryLabel?: string;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

const KIND_CONFIG = {
  error: {
    Icon: AlertCircle,
    bg: 'bg-[var(--dds-status-danger-bg)] border-[var(--dds-status-danger)]/25',
    iconClass: 'text-[var(--dds-status-danger)]',
    defaultTitle: 'Unable to load data',
  },
  conflict: {
    Icon: AlertCircle,
    bg: 'bg-[var(--dds-status-warning-bg)] border-[var(--dds-status-warning)]/30',
    iconClass: 'text-[var(--dds-status-warning)]',
    defaultTitle: 'Inventory changed while you worked',
  },
  offline: {
    Icon: WifiOff,
    bg: 'bg-[var(--dds-status-neutral-bg)] border-[var(--dds-border-strong)]',
    iconClass: 'text-[var(--dds-ink-secondary)]',
    defaultTitle: 'You are currently offline',
  },
  forbidden: {
    Icon: ShieldAlert,
    bg: 'bg-[var(--dds-status-danger-bg)] border-[var(--dds-status-danger)]/25',
    iconClass: 'text-[var(--dds-status-danger)]',
    defaultTitle: 'Permission required',
  },
  unavailable: {
    Icon: AlertCircle,
    bg: 'bg-[var(--dds-status-info-bg)] border-[var(--dds-status-info)]/20',
    iconClass: 'text-[var(--dds-status-info)]',
    defaultTitle: 'Backend endpoint not available',
  },
};

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  kind = 'error',
  onRetry,
  retrying = false,
  retryLabel = 'Retry',
  secondaryAction,
  compact = false,
  className,
}) => {
  const { Icon, bg, iconClass, defaultTitle } = KIND_CONFIG[kind];

  return (
    <div
      role="alert"
      className={cn(
        'rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        compact ? 'p-3.5' : 'p-5',
        bg,
        className
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className={cn('w-5 h-5 shrink-0 mt-0.5', iconClass)} aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-[var(--dds-ink-primary)]">
            {title || defaultTitle}
          </p>
          <p className="text-xs text-[var(--dds-ink-secondary)] leading-relaxed">
            {message}
          </p>
        </div>
      </div>

      {(onRetry || secondaryAction) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {secondaryAction}
          {onRetry && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={retrying}
              onClick={onRetry}
              className="h-9 px-3.5 rounded-xl bg-[var(--dds-bg-surface)] dds-hairline text-xs font-semibold gap-1.5"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', retrying && 'animate-spin')} aria-hidden="true" />
              <span>{retrying ? 'Retrying…' : retryLabel}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
