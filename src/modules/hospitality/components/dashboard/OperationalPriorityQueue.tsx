import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  BedDouble,
  Clock,
  MailWarning,
  MessageSquareWarning,
  Sparkles,
  Wrench,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatExpiryRelative, formatIstDateTime } from '../../utils/istDate';
import type { PriorityCategory, PriorityQueueItem } from '../../utils/hospitalityFormatters';

export interface OperationalPriorityQueueProps {
  items: PriorityQueueItem[];
  loading?: boolean;
  onAction: (item: PriorityQueueItem) => void;
  maxVisible?: number;
  className?: string;
}

const CATEGORY_ICON: Record<PriorityCategory, React.ComponentType<{ className?: string }>> = {
  OVERDUE_CONFIRMATION: Clock,
  EXPIRING_HOLD: AlertCircle,
  APPROACHING_ARRIVAL: BedDouble,
  MISSING_ROOM: BedDouble,
  CLARIFICATION: MessageSquareWarning,
  FAILED_DISPATCH: MailWarning,
  HOUSEKEEPING_DELAY: Sparkles,
  MAINTENANCE_BLOCK: Wrench,
};

const SEVERITY_STYLES: Record<PriorityQueueItem['severity'], string> = {
  critical: 'border-l-[3px] border-l-[var(--ws-err-ink)] bg-[var(--ws-err-bg)]/45',
  warning: 'border-l-[3px] border-l-[var(--ws-gold)] bg-[var(--ws-gold-soft)]/50',
  info: 'border-l-[3px] border-l-[var(--ws-pine)] bg-[var(--ws-surface-soft)]/60',
};

const SEVERITY_BADGE: Record<PriorityQueueItem['severity'], string> = {
  critical: 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)]',
  warning: 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)]',
  info: 'bg-[var(--ws-info-bg)] text-[var(--ws-info-ink)]',
};

export const OperationalPriorityQueue: React.FC<OperationalPriorityQueueProps> = ({
  items,
  loading = false,
  onAction,
  maxVisible = 8,
  className,
}) => {
  const visible = items.slice(0, maxVisible);
  const criticalCount = items.filter((i) => i.severity === 'critical').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;

  return (
    <section
      aria-label="Operational priority queue"
      className={cn('hosp-panel overflow-hidden', className)}
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--ws-surface-soft)]/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <h3 className="text-sm font-semibold text-[var(--ws-ink)] tracking-tight">
            Operational Priority Queue
          </h3>
          {criticalCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] ws-num">
              {criticalCount} urgent
            </span>
          )}
          {warningCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] ws-num">
              {warningCount} attention
            </span>
          )}
        </div>
        <span className="text-[11px] text-[var(--ws-ink-muted)] ws-num">
          {items.length} active {items.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {loading ? (
        <div className="p-4 space-y-2.5 h-[288px] overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ws-skeleton h-14 w-full" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="px-5 h-[288px] flex flex-col items-center justify-center text-center space-y-1.5">
          <CheckCircle2 className="h-6 w-6 mx-auto text-[var(--ws-ok-ink)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--ws-ink)]">All priority queues clear</p>
          <p className="text-xs text-[var(--ws-ink-muted)]">
            No overdue confirmations, expiring holds, failed dispatches, or missing room assignments in this scope.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--ws-border)] h-[288px] overflow-y-auto hosp-scroll-thin">
          {visible.map((item) => {
            const Icon = CATEGORY_ICON[item.category] || AlertCircle;
            const expiry =
              item.category === 'EXPIRING_HOLD' || item.category === 'OVERDUE_CONFIRMATION'
                ? formatExpiryRelative(item.timestamp)
                : null;

            return (
              <div
                key={item.id}
                className={cn(
                  'px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5',
                  SEVERITY_STYLES[item.severity]
                )}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={cn(
                      'h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                      SEVERITY_BADGE[item.severity]
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--ws-ink)] truncate">
                        {item.title}
                      </p>
                      {expiry && (
                        <span
                          className={cn(
                            'text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md',
                            expiry.expired
                              ? 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)]'
                              : 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)]'
                          )}
                        >
                          {expiry.label}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] truncate mt-0.5">
                      {item.subtitle}
                      {item.timestamp && !expiry && ` · ${formatIstDateTime(item.timestamp)}`}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onAction(item)}
                  className="h-8 px-3 text-xs gap-1 rounded-lg bg-[var(--ws-surface)] border-[var(--ws-border-strong)] shrink-0 self-start sm:self-center"
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {items.length > maxVisible && (
        <div className="px-4 sm:px-5 py-2 border-t border-[var(--ws-border)] text-[11px] text-[var(--ws-ink-muted)] bg-[var(--ws-surface-soft)]/30">
          Showing {visible.length} highest-priority items out of {items.length}.
        </div>
      )}
    </section>
  );
};
