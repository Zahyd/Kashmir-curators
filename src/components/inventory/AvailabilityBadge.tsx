import React, { useEffect, useState } from 'react';
import { Clock, Lock, AlertTriangle, CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AvailabilityStatusValue =
  | 'AVAILABLE'
  | 'LIMITED'
  | 'HELD'
  | 'RESERVED'
  | 'BLOCKED'
  | 'SOLD_OUT'
  | 'EXPIRED'
  | 'ON_REQUEST';

export interface AvailabilityBadgeProps {
  status?: AvailabilityStatusValue | string | null;
  availableUnits?: number | null;
  hasSelectedDates?: boolean;
  updatedAt?: string | null;
  /** Label shown beside the timestamp. Never claim "Verified live" unless server-confirmed. */
  timestampPrefix?: string;
  requireConfirmationNote?: boolean;
  compact?: boolean;
  className?: string;
}

function formatVerificationTime(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isTimestampStale(iso?: string | null, staleAfterMs = 15 * 60_000): boolean {
  if (!iso) return true;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return true;
  return Date.now() - ms > staleAfterMs;
}

/**
 * Pure, honest availability indicator shared across Marketplace, Hospitality CRS,
 * Agent Dashboard, Sales Portal, and Supplier Portal.
 * Never fabricates scarcity, counts, or live status.
 */
export const AvailabilityBadge: React.FC<AvailabilityBadgeProps> = ({
  status,
  availableUnits = null,
  hasSelectedDates = false,
  updatedAt,
  timestampPrefix = 'Checked',
  requireConfirmationNote = false,
  compact = false,
  className,
}) => {
  const normalized = String(status || '').trim().toUpperCase();
  const hasRealCount = typeof availableUnits === 'number' && Number.isFinite(availableUnits);
  const formattedTime = formatVerificationTime(updatedAt);
  const stale = updatedAt ? isTimestampStale(updatedAt) : false;

  // Derive strictly from server-returned values
  let resolvedStatus: AvailabilityStatusValue = 'ON_REQUEST';
  if (normalized === 'SOLD_OUT' || (hasSelectedDates && hasRealCount && availableUnits <= 0)) {
    resolvedStatus = 'SOLD_OUT';
  } else if (normalized === 'BLOCKED') {
    resolvedStatus = 'BLOCKED';
  } else if (normalized === 'HELD') {
    resolvedStatus = 'HELD';
  } else if (normalized === 'RESERVED') {
    resolvedStatus = 'RESERVED';
  } else if (normalized === 'EXPIRED') {
    resolvedStatus = 'EXPIRED';
  } else if (hasSelectedDates && hasRealCount && availableUnits > 0) {
    resolvedStatus = normalized === 'LIMITED' || availableUnits <= 2 ? 'LIMITED' : 'AVAILABLE';
  } else if (normalized === 'AVAILABLE' && hasSelectedDates) {
    resolvedStatus = 'AVAILABLE';
  } else if (normalized === 'LIMITED' && hasSelectedDates && hasRealCount) {
    resolvedStatus = 'LIMITED';
  } else {
    resolvedStatus = 'ON_REQUEST';
  }

  const config: Record<
    AvailabilityStatusValue,
    { label: string; tone: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    AVAILABLE: {
      label: hasRealCount
        ? `${availableUnits} ${availableUnits === 1 ? 'unit' : 'units'} available`
        : 'Available for selected dates',
      tone: 'bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] border-[var(--dds-status-success)]/20',
      Icon: CheckCircle2,
    },
    LIMITED: {
      label: hasRealCount
        ? `${availableUnits} ${availableUnits === 1 ? 'unit' : 'units'} remaining`
        : 'Limited capacity',
      tone: 'bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)] border-[var(--dds-status-warning)]/25',
      Icon: AlertTriangle,
    },
    HELD: {
      label: 'Temporarily held',
      tone: 'bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)] border-[var(--dds-status-warning)]/25',
      Icon: Lock,
    },
    RESERVED: {
      label: 'Reserved',
      tone: 'bg-[var(--dds-status-info-bg)] text-[var(--dds-status-info)] border-[var(--dds-status-info)]/20',
      Icon: Lock,
    },
    BLOCKED: {
      label: 'Blocked by supplier',
      tone: 'bg-[var(--dds-status-neutral-bg)] text-[var(--dds-status-neutral)] border-[var(--dds-border-subtle)]',
      Icon: XCircle,
    },
    SOLD_OUT: {
      label: 'Sold out for selected dates',
      tone: 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-[var(--dds-status-danger)]/25',
      Icon: XCircle,
    },
    EXPIRED: {
      label: 'Hold expired',
      tone: 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-[var(--dds-status-danger)]/25',
      Icon: Clock,
    },
    ON_REQUEST: {
      label: 'Supplier confirmation required',
      tone: 'bg-[var(--dds-status-info-bg)] text-[var(--dds-status-info)] border-[var(--dds-status-info)]/20',
      Icon: Clock,
    },
  };

  const { label, tone, Icon } = config[resolvedStatus];

  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1', className)}>
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap',
          compact ? 'px-2 py-0.5 text-[11px] leading-4' : 'px-2.5 py-0.5 text-[11px] leading-4',
          tone
        )}
      >
        <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span className="dds-tabular">{label}</span>
      </span>

      {requireConfirmationNote && resolvedStatus !== 'ON_REQUEST' && resolvedStatus !== 'SOLD_OUT' && resolvedStatus !== 'BLOCKED' && (
        <span className="text-[11px] text-[var(--dds-ink-muted)] inline-flex items-center gap-1">
          <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Confirmed by supplier after request</span>
        </span>
      )}

      {formattedTime && !compact && (
        <span
          className={cn(
            'text-[11px] font-mono inline-flex items-center gap-1',
            stale ? 'text-[var(--dds-status-warning)]' : 'text-[var(--dds-ink-muted)]'
          )}
          title={stale ? 'Data may be outdated — refresh to verify current availability.' : undefined}
        >
          {stale && <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />}
          <span>
            {timestampPrefix} {formattedTime}
            {stale ? ' (refresh recommended)' : ''}
          </span>
        </span>
      )}
    </div>
  );
};

export interface HoldCountdownProps {
  expiresAt?: string | null;
  onExpire?: () => void;
  prefix?: string;
  expiredLabel?: string;
  className?: string;
}

/**
 * Accurate real-time countdown driven solely by a server-issued `expiresAt` ISO timestamp.
 * Renders nothing if `expiresAt` is missing or unparseable (never invents timers).
 */
export const HoldCountdown: React.FC<HoldCountdownProps> = ({
  expiresAt,
  onExpire,
  prefix = 'Hold expires in',
  expiredLabel = 'Hold expired',
  className,
}) => {
  const targetMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [firedExpire, setFiredExpire] = useState(false);

  useEffect(() => {
    setFiredExpire(false);
    if (!Number.isFinite(targetMs)) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= targetMs) {
        window.clearInterval(interval);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [targetMs]);

  useEffect(() => {
    if (!Number.isFinite(targetMs) || firedExpire) return;
    if (nowMs >= targetMs) {
      setFiredExpire(true);
      onExpire?.();
    }
  }, [nowMs, targetMs, firedExpire, onExpire]);

  if (!Number.isFinite(targetMs)) return null;

  const remainingMs = Math.max(0, targetMs - nowMs);
  if (remainingMs <= 0) {
    return (
      <span
        role="status"
        className={cn(
          'inline-flex items-center gap-1 rounded-full border border-[var(--dds-status-danger)]/25 bg-[var(--dds-status-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dds-status-danger)] dds-tabular',
          className
        )}
      >
        <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{expiredLabel}</span>
      </span>
    );
  }

  const totalSec = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatted = hours > 0 ? `${hours}h ${pad(mins)}m ${pad(secs)}s` : `${pad(mins)}:${pad(secs)}`;
  const urgent = totalSec <= 300;

  return (
    <span
      role="timer"
      aria-live="off"
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono font-semibold dds-tabular',
        urgent
          ? 'border-[var(--dds-status-danger)]/30 bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)]'
          : 'border-[var(--dds-status-warning)]/25 bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)]',
        className
      )}
    >
      <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>
        {prefix} {formatted}
      </span>
    </span>
  );
};
