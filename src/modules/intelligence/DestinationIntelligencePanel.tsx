import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CloudSun, MapPin, Clock, RefreshCw } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import { StatusBadge } from '@/components/dds/StatusBadge';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { ErrorState } from '@/components/dds/ErrorState';
import { cn } from '@/lib/utils';

interface WeatherEntry {
  location?: string;
  destination?: string;
  tempC?: number | null;
  condition?: string | null;
  source?: string | null;
  isEstimate?: boolean;
  updatedAt?: string | null;
}

interface DestinationIntelligencePanelProps {
  destination?: string;
  className?: string;
}

export const DestinationIntelligencePanel: React.FC<DestinationIntelligencePanelProps> = ({
  destination = 'Srinagar',
  className,
}) => {
  const weatherQuery = useQuery({
    queryKey: ['intelligence', 'weather', destination],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/weather?location=${encodeURIComponent(destination)}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Weather service unavailable (${res.status})`);
      return (await res.json()) as WeatherEntry;
    },
    staleTime: 1000 * 60 * 10,
    retry: 1,
  });

  const data = weatherQuery.data;

  return (
    <section
      aria-label={`Destination intelligence for ${destination}`}
      className={cn('rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-3', className)}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
          <span>{destination} Conditions</span>
        </h3>
        <button
          type="button"
          onClick={() => void weatherQuery.refetch()}
          aria-label="Refresh destination conditions"
          className="h-8 w-8 rounded-lg border dds-hairline inline-flex items-center justify-center hover:bg-[var(--dds-bg-subtle)] dds-focus-ring"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', weatherQuery.isFetching && 'animate-spin')} aria-hidden="true" />
        </button>
      </div>

      {weatherQuery.isLoading ? (
        <LoadingSkeleton variant="detail" label="Fetching conditions…" />
      ) : weatherQuery.isError || !data ? (
        <ErrorState
          kind="unavailable"
          compact
          title="Live conditions unavailable"
          message="External weather or corridor telemetry could not be loaded right now. Check official advisories before travel."
          onRetry={() => void weatherQuery.refetch()}
        />
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CloudSun className="w-5 h-5 text-[var(--dds-brand-primary)]" aria-hidden="true" />
              <span className="text-lg font-bold font-mono dds-tabular text-[var(--dds-ink-primary)]">
                {typeof data.tempC === 'number' ? `${Math.round(data.tempC)}°C` : 'Temp N/A'}
              </span>
              {data.condition && (
                <span className="text-xs text-[var(--dds-ink-secondary)]">{data.condition}</span>
              )}
            </div>
            <StatusBadge
              status={data.isEstimate ? 'PENDING' : 'VERIFIED'}
              label={data.isEstimate ? 'Seasonal estimate' : 'Reported reading'}
              tone={data.isEstimate ? 'warning' : 'success'}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--dds-ink-muted)] border-t dds-hairline pt-2">
            <span>Source: {data.source || 'Unattributed'}</span>
            {data.updatedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {new Date(data.updatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
