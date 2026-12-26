import React from 'react';
import { AlertCircle, CloudOff, Lock, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

interface QueryErrorStateProps {
  title?: string;
  message: string;
  isOffline?: boolean;
  isUnauthorized?: boolean;
  onRetry?: () => void;
  compact?: boolean;
}

export const QueryErrorState: React.FC<QueryErrorStateProps> = ({
  title,
  message,
  isOffline = false,
  isUnauthorized = false,
  onRetry,
  compact = false,
}) => {
  const Icon = isUnauthorized ? Lock : isOffline ? CloudOff : AlertCircle;
  const heading =
    title ||
    (isUnauthorized
      ? 'Session expired'
      : isOffline
        ? 'You are offline'
        : 'Unable to load latest data');

  return (
    <div
      role="alert"
      className={
        compact
          ? 'tos-card-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left'
          : 'tos-card p-6 sm:p-8 flex flex-col items-start gap-4 text-left'
      }
    >
      <div className="flex items-start gap-3.5">
        <span
          className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center"
          style={{
            background: isUnauthorized ? 'var(--tos-warn-bg)' : 'var(--tos-err-bg)',
            color: isUnauthorized ? 'var(--tos-warn-ink)' : 'var(--tos-err-ink)',
          }}
        >
          <Icon className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h3 className="text-sm sm:text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
            {heading}
          </h3>
          <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
            {message}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isUnauthorized ? (
          <Link to="/auth?redirect=/profile" className="tos-btn-primary text-xs px-4">
            Sign in again
          </Link>
        ) : (
          onRetry && (
            <button type="button" onClick={onRetry} className="tos-btn-secondary text-xs px-4">
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )
        )}
      </div>
    </div>
  );
};

export const DashboardSkeletonCards: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div aria-busy="true" aria-label="Loading" className="space-y-4">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="tos-skeleton h-28 w-full" />
    ))}
  </div>
);
