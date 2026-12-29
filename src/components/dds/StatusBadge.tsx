import React from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  Ban,
  AlertTriangle,
  HelpCircle,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type InventoryStatusKey =
  | 'AVAILABLE'
  | 'LIMITED'
  | 'HELD'
  | 'RESERVED'
  | 'BLOCKED'
  | 'SOLD_OUT'
  | 'EXPIRED'
  | 'ON_REQUEST'
  | 'CONFIRMED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'UNKNOWN';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface StatusBadgeProps {
  status: string;
  label?: string;
  tone?: StatusTone;
  showIcon?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

const STATUS_META: Record<string, { label: string; tone: StatusTone; Icon: React.ComponentType<{ className?: string }> }> = {
  AVAILABLE: { label: 'Available', tone: 'success', Icon: CheckCircle2 },
  CONFIRMED: { label: 'Confirmed', tone: 'success', Icon: CheckCircle2 },
  VERIFIED: { label: 'Verified', tone: 'success', Icon: CheckCircle2 },
  APPROVED: { label: 'Approved', tone: 'success', Icon: CheckCircle2 },
  LIMITED: { label: 'Limited capacity', tone: 'warning', Icon: AlertTriangle },
  HELD: { label: 'Temporarily held', tone: 'warning', Icon: Lock },
  HOLD: { label: 'On hold', tone: 'warning', Icon: Lock },
  PENDING: { label: 'Pending confirmation', tone: 'warning', Icon: Clock },
  ON_REQUEST: { label: 'Supplier confirmation required', tone: 'info', Icon: Clock },
  RESERVED: { label: 'Reserved', tone: 'info', Icon: Lock },
  BLOCKED: { label: 'Blocked', tone: 'neutral', Icon: Ban },
  SOLD_OUT: { label: 'Sold out', tone: 'danger', Icon: XCircle },
  EXPIRED: { label: 'Hold expired', tone: 'danger', Icon: Clock },
  REJECTED: { label: 'Declined', tone: 'danger', Icon: XCircle },
  SUSPENDED: { label: 'Suspended', tone: 'danger', Icon: Ban },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', Icon: Ban },
  UNKNOWN: { label: 'Status unknown', tone: 'neutral', Icon: HelpCircle },
};

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] border-[var(--dds-status-success)]/20',
  warning: 'bg-[var(--dds-status-warning-bg)] text-[var(--dds-status-warning)] border-[var(--dds-status-warning)]/25',
  danger: 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-[var(--dds-status-danger)]/25',
  info: 'bg-[var(--dds-status-info-bg)] text-[var(--dds-status-info)] border-[var(--dds-status-info)]/20',
  neutral: 'bg-[var(--dds-status-neutral-bg)] text-[var(--dds-status-neutral)] border-[var(--dds-border-subtle)]',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  tone,
  showIcon = true,
  size = 'sm',
  className,
}) => {
  const key = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const meta = STATUS_META[key] || {
    label: status || 'Unknown',
    tone: 'neutral' as StatusTone,
    Icon: HelpCircle,
  };
  const resolvedTone = tone ?? meta.tone;
  const Icon = meta.Icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap shrink-0',
        size === 'sm' ? 'px-2.5 py-0.5 text-[11px] leading-4' : 'px-3 py-1 text-xs leading-4',
        TONE_CLASSES[resolvedTone],
        className
      )}
    >
      {showIcon && <Icon className={cn(size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5', 'shrink-0')} aria-hidden="true" />}
      <span>{label ?? meta.label}</span>
    </span>
  );
};
