import React from 'react';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatIstTimestamp } from '../journeyEngine';
import type { TravelerNotification } from '../types';

interface NotificationsCenterProps {
  notifications: TravelerNotification[];
  unreadCount: number;
  isError: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export const NotificationsCenter: React.FC<NotificationsCenterProps> = ({
  notifications,
  unreadCount,
  isError,
  onMarkRead,
  onMarkAllRead,
}) => {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
          className="relative w-10 h-10 rounded-full inline-flex items-center justify-center border transition-colors"
          style={{
            background: 'var(--tos-surface)',
            borderColor: 'var(--tos-border)',
            color: 'var(--tos-ink)',
          }}
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tos-num"
              style={{ background: 'var(--tos-pine)', color: 'var(--tos-on-pine)' }}
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="tos-dialog w-[340px] sm:w-[380px] p-0 overflow-hidden">
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--tos-border)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Notifications
          </h3>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 text-xs font-semibold"
              style={{ color: 'var(--tos-accent-ink)' }}
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        <div className="max-h-[360px] overflow-y-auto divide-y" style={{ borderColor: 'var(--tos-border)' }}>
          {isError ? (
            <p className="p-4 text-xs" style={{ color: 'var(--tos-err-ink)' }}>
              Could not load notifications right now.
            </p>
          ) : notifications.length === 0 ? (
            <p className="p-6 text-center text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
              You are all caught up. Updates on bookings, quotes, and vouchers appear here.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="p-4 space-y-1.5 text-left"
                style={{ background: n.read ? 'transparent' : 'var(--tos-pine-soft)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {n.title}
                  </p>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      className="text-[11px] font-semibold shrink-0 underline-offset-2 hover:underline"
                      style={{ color: 'var(--tos-accent-ink)' }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                  {n.message}
                </p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                    {formatIstTimestamp(n.createdAt)}
                  </span>
                  {n.link && n.link.startsWith('/') && (
                    <Link
                      to={n.link}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold"
                      style={{ color: 'var(--tos-accent-ink)' }}
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
