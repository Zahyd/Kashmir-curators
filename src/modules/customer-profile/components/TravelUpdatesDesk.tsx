import React, { useState } from 'react';
import {
  CloudSun,
  AlertTriangle,
  RefreshCw,
  Phone,
  Info,
  Clock,
} from 'lucide-react';
import { formatIstTimestamp } from '../journeyEngine';
import type { LiveAdvisoryItem, SeasonalWeatherEstimate } from '../types';
import { QueryErrorState } from './QueryStateBanner';

interface TravelUpdatesDeskProps {
  advisories: LiveAdvisoryItem[];
  advisoriesError: string | null;
  advisoriesLoading: boolean;
  weatherEstimates: SeasonalWeatherEstimate[];
  weatherError: string | null;
  isOffline: boolean;
  lastSyncedAt?: number;
  onRefresh: () => Promise<void>;
}

export const TravelUpdatesDesk: React.FC<TravelUpdatesDeskProps> = ({
  advisories,
  advisoriesError,
  advisoriesLoading,
  weatherEstimates,
  weatherError,
  isOffline,
  lastSyncedAt,
  onRefresh,
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Travel Updates & Advisories
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Published operations advisories and seasonal climate notes. No unverified highway status is shown.
          </p>
          {lastSyncedAt && !advisoriesError && (
            <p className="text-xs mt-1.5 inline-flex items-center gap-1.5" style={{ color: 'var(--tos-ink-muted)' }}>
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Last fetched {formatIstTimestamp(new Date(lastSyncedAt).toISOString())} IST</span>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="tos-btn-secondary text-xs shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh updates'}</span>
        </button>
      </section>

      {/* Verified Database Advisories */}
      <section aria-label="Published travel advisories" className="space-y-3">
        <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <AlertTriangle className="w-4 h-4" style={{ color: 'var(--tos-gold-ink)' }} aria-hidden="true" />
          <span>Published advisories</span>
        </h3>

        {advisoriesError ? (
          <QueryErrorState
            title="Advisory feed unavailable"
            message="Could not retrieve published advisories right now. Do not assume mountain highways or passes are open — verify with Traffic Police Control Room before departure."
            isOffline={isOffline}
            onRetry={() => void handleRefresh()}
          />
        ) : advisoriesLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="tos-skeleton h-32" />
            <div className="tos-skeleton h-32" />
          </div>
        ) : advisories.length === 0 ? (
          <div className="tos-card p-6 space-y-2">
            <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
              No active advisories published
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
              There are currently zero bulletins recorded in the operations database. This does not certify NH-44, Mughal Road, Zojila, or Gondola clearance — check the official helplines below on the morning of travel.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {advisories.map((adv) => {
              const isSevere =
                adv.emergencyModeActive ||
                /closed|restrict/i.test(adv.status) ||
                ['SEVERE', 'CRITICAL_EMERGENCY'].includes(String(adv.severity || '').toUpperCase());
              const isCaution = /caution|delay|warning/i.test(`${adv.status} ${adv.severity || ''}`);
              return (
                <article key={adv.id} className="tos-card p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                      {adv.location}
                    </h4>
                    <span className={`tos-pill ${isSevere ? 'tos-pill-err' : isCaution ? 'tos-pill-warn' : 'tos-pill-ok'}`}>
                      {adv.status}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--tos-ink-soft)' }}>
                    {adv.message}
                  </p>
                  {adv.recommendedAction && (
                    <p className="text-xs rounded-xl p-3" style={{ background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)' }}>
                      <strong>Guidance:</strong> {adv.recommendedAction}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--tos-border)', color: 'var(--tos-ink-muted)' }}>
                    <span>Source: {adv.source || 'Operations Desk'}</span>
                    {adv.lastUpdated && <span>Updated {formatIstTimestamp(adv.lastUpdated)} IST</span>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Seasonal Weather Estimates (Honesty-Labeled) */}
      <section aria-label="Seasonal climate baseline" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
            <CloudSun className="w-4 h-4" style={{ color: 'var(--tos-gold-ink)' }} aria-hidden="true" />
            <span>Seasonal climate guide</span>
          </h3>
          <span className="tos-pill tos-pill-neutral">
            <Info className="w-3 h-3" aria-hidden="true" />
            <span>Monthly baseline · not live sensor telemetry</span>
          </span>
        </div>

        {weatherError ? (
          <QueryErrorState compact message="Seasonal weather guide is unavailable right now." onRetry={() => void handleRefresh()} />
        ) : weatherEstimates.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
            No seasonal climate notes available.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {weatherEstimates.map((w) => (
              <article key={w.destination} className="tos-card p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {w.destination}
                  </h4>
                  <span className="tos-display tos-num text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    ~{w.temperature}°C
                  </span>
                </div>
                <p className="text-xs font-medium" style={{ color: 'var(--tos-gold-ink)' }}>
                  {w.condition}
                </p>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                  {w.marketingHook}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Official Emergency & Control Room Contacts */}
      <section className="tos-card p-5 sm:p-6 space-y-3">
        <h3 className="tos-display text-base font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <Phone className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <span>Official control room & emergency numbers</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <a href="tel:112" className="tos-card-soft p-4 hover:border-[var(--tos-pine)] transition-colors">
            <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Emergency Response</span>
            <span className="font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>112</span>
          </a>
          <a href="tel:01942452224" className="tos-card-soft p-4 hover:border-[var(--tos-pine)] transition-colors">
            <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Tourist Police Srinagar</span>
            <span className="font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>0194-2452224</span>
          </a>
          <a href="tel:01942450022" className="tos-card-soft p-4 hover:border-[var(--tos-pine)] transition-colors">
            <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Traffic Police Control</span>
            <span className="font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>0194-2450022</span>
          </a>
        </div>
      </section>
    </div>
  );
};
