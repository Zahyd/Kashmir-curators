import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PageBreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: PageBreadcrumbItem[];
  statusSlot?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  eyebrow,
  breadcrumbs,
  statusSlot,
  actions,
  className,
}) => {
  return (
    <header className={cn('space-y-2', className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-[var(--dds-ink-muted)]">
          {breadcrumbs.map((item, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={`${item.label}-${idx}`}>
                {item.href && !isLast ? (
                  <Link
                    to={item.href}
                    className="hover:text-[var(--dds-ink-primary)] dds-transition-fast dds-focus-ring rounded"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined} className={isLast ? 'font-medium text-[var(--dds-ink-primary)]' : undefined}>
                    {item.label}
                  </span>
                )}
                {!isLast && <ChevronRight className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />}
              </React.Fragment>
            );
          })}
        </nav>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          {eyebrow && (
            <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              {eyebrow}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="dds-font-display text-2xl sm:text-3xl font-bold text-[var(--dds-ink-primary)] tracking-tight leading-tight">
              {title}
            </h1>
            {statusSlot}
          </div>
          {description && (
            <p className="text-sm text-[var(--dds-ink-muted)] max-w-2xl leading-relaxed">
              {description}
            </p>
          )}
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
};
