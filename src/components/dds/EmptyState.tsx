import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  className,
}) => {
  return (
    <div
      className={cn(
        'rounded-2xl border border-dashed dds-hairline bg-[var(--dds-bg-surface)] px-6 py-12 text-center flex flex-col items-center justify-center max-w-2xl mx-auto',
        className
      )}
    >
      <div className="w-12 h-12 rounded-xl bg-[var(--dds-bg-subtle)] text-[var(--dds-brand-primary)] flex items-center justify-center mb-4">
        {icon || <Compass className="w-5 h-5" aria-hidden="true" />}
      </div>
      <h3 className="text-lg font-semibold text-[var(--dds-ink-primary)] tracking-tight">{title}</h3>
      <p className="mt-2 text-sm text-[var(--dds-ink-muted)] max-w-md leading-relaxed">{description}</p>

      {(actionLabel || secondaryLabel) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {actionLabel && actionHref && (
            <Button asChild className="h-10 px-5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)]">
              <Link to={actionHref}>{actionLabel}</Link>
            </Button>
          )}
          {actionLabel && !actionHref && onAction && (
            <Button
              type="button"
              onClick={onAction}
              className="h-10 px-5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)]"
            >
              {actionLabel}
            </Button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <Button type="button" variant="outline" onClick={onSecondaryAction} className="h-10 px-4 rounded-lg dds-hairline">
              {secondaryLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

interface ErrorRecoveryBannerProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

export const ErrorRecoveryBanner: React.FC<ErrorRecoveryBannerProps> = ({
  title = 'Live inventory service is waking up',
  message = 'The Kashmir Curators server or database may be spinning up from idle. Retry in a moment without losing your current view.',
  onRetry,
  retrying = false,
  className,
}) => {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] px-5 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm',
        className
      )}
    >
      <div className="space-y-0.5 max-w-2xl">
        <p className="text-sm font-semibold text-[var(--dds-ink-primary)]">{title}</p>
        <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">{message}</p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={retrying}
          onClick={onRetry}
          className="h-9 px-4 rounded-lg dds-hairline font-medium inline-flex items-center gap-2 shrink-0"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', retrying && 'animate-spin')} aria-hidden="true" />
          <span>{retrying ? 'Retrying…' : 'Retry connection'}</span>
        </Button>
      )}
    </div>
  );
};
