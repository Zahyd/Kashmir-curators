import React from 'react';
import { Bell, CheckCheck, Clock } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

export interface NotificationEntry {
  id: string;
  title: string;
  message: string;
  createdAt?: string | null;
  read?: boolean;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  onSelect?: () => void;
}

export interface NotificationCenterProps {
  items: NotificationEntry[];
  onMarkAllRead?: () => void;
  onMarkRead?: (id: string) => void;
  emptyText?: string;
  label?: string;
  className?: string;
}

const DOT_TONES: Record<NonNullable<NotificationEntry['tone']>, string> = {
  info: 'bg-[var(--dds-brand-primary)]',
  success: 'bg-[var(--dds-status-success)]',
  warning: 'bg-[var(--dds-status-warning)]',
  danger: 'bg-[var(--dds-status-danger)]',
};

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  items,
  onMarkAllRead,
  onMarkRead,
  emptyText = 'No notifications right now.',
  label = 'Notifications',
  className,
}) => {
  const unreadCount = items.filter((item) => !item.read).length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={unreadCount > 0 ? `${label}, ${unreadCount} unread` : label}
          className={cn('relative h-10 w-10 rounded-xl dds-hairline bg-[var(--dds-bg-surface)]', className)}
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--dds-status-danger)] text-white text-[10px] font-bold flex items-center justify-center dds-tabular"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(360px,calc(100vw-2rem))] p-0 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] shadow-[var(--dds-shadow-floating)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b dds-hairline flex items-center justify-between gap-2 bg-[var(--dds-bg-subtle)]">
          <div>
            <p className="text-sm font-semibold text-[var(--dds-ink-primary)]">{label}</p>
            <p className="text-[11px] text-[var(--dds-ink-muted)] dds-tabular">
              {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
            </p>
          </div>
          {onMarkAllRead && unreadCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onMarkAllRead}
              className="h-8 px-2.5 text-xs gap-1"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mark all read</span>
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--dds-ink-muted)]">
            {emptyText}
          </div>
        ) : (
          <ScrollArea className="max-h-80">
            <ul className="divide-y divide-[var(--dds-border-subtle)]">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onMarkRead?.(item.id);
                      item.onSelect?.();
                    }}
                    className={cn(
                      'w-full text-left px-4 py-3 hover:bg-[var(--dds-bg-subtle)] dds-transition-fast dds-focus-ring flex items-start gap-2.5',
                      !item.read && 'bg-[var(--dds-brand-primary-soft)]'
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'w-2 h-2 rounded-full mt-1.5 shrink-0',
                        item.read ? 'bg-[var(--dds-border-strong)]' : DOT_TONES[item.tone || 'info']
                      )}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-xs font-semibold text-[var(--dds-ink-primary)] leading-snug">
                        {item.title}
                      </span>
                      <span className="block text-xs text-[var(--dds-ink-muted)] leading-relaxed line-clamp-2">
                        {item.message}
                      </span>
                      {item.createdAt && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--dds-ink-muted)] pt-0.5">
                          <Clock className="w-2.5 h-2.5" aria-hidden="true" />
                          {new Date(item.createdAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}
      </PopoverContent>
    </Popover>
  );
};
