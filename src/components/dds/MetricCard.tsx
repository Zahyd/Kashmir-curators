import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface MetricCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'danger';
  loading?: boolean;
  onClick?: () => void;
  className?: string;
}

const TONE_ICON_BG: Record<NonNullable<MetricCardProps['tone']>, string> = {
  default: 'bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]',
  brand: 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]',
  success: 'bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)]',
  warning: 'bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)]',
  danger: 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)]',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  subtitle,
  icon: Icon,
  tone = 'default',
  loading = false,
  onClick,
  className,
}) => {
  const Tag = onClick ? 'button' : 'div';

  if (loading) {
    return (
      <div
        aria-busy="true"
        className={cn(
          'rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-2.5 text-left',
          className
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-3.5 w-24 bg-[var(--dds-bg-subtle)]" />
          <Skeleton className="h-8 w-8 rounded-lg bg-[var(--dds-bg-subtle)]" />
        </div>
        <Skeleton className="h-7 w-28 bg-[var(--dds-bg-subtle)]" />
        <Skeleton className="h-3 w-36 bg-[var(--dds-bg-subtle)]" />
      </div>
    );
  }

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'w-full rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 text-left dds-transition',
        onClick && 'hover:border-[var(--dds-border-strong)] hover:-translate-y-0.5 hover:shadow-[var(--dds-shadow-raised)] dds-focus-ring cursor-pointer',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-[var(--dds-ink-muted)] leading-snug">
          {label}
        </span>
        {Icon && (
          <span className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', TONE_ICON_BG[tone])}>
            <Icon className="w-4 h-4" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="mt-2.5 dds-font-display dds-tabular text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--dds-ink-primary)] leading-none">
        {value}
      </div>
      {subtitle && (
        <p className="mt-2 text-xs text-[var(--dds-ink-muted)] leading-snug">
          {subtitle}
        </p>
      )}
    </Tag>
  );
};
