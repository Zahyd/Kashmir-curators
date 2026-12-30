import React, { useState, useEffect, useCallback } from 'react';
import {
  TrendingUp,
  IndianRupee,
  Users,
  Award,
  Compass,
  BarChart3,
  RefreshCw,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { agentApi, type CRMBIMetricsData, getErrMsg } from '../lib/agentApi';
import { CRM_STAGES, formatInr, formatIstTime } from '../lib/crmStages';

interface CRMBIDashboardProps {
  refreshTrigger?: number;
  liveConnected?: boolean;
  lastSyncedAt?: string | null;
  onRefreshRequested?: () => void;
  onSelectStage?: (stageId: string) => void;
}

export const CRMBIDashboard: React.FC<CRMBIDashboardProps> = ({
  refreshTrigger = 0,
  lastSyncedAt = null,
  onRefreshRequested,
  onSelectStage,
}) => {
  const { token } = useAuth();
  const [metrics, setMetrics] = useState<CRMBIMetricsData | null>(null);
  const [metricsSyncedAt, setMetricsSyncedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await agentApi.getCRMBIMetrics(token);
      setMetrics(data);
      setMetricsSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      // Preserve last-known-good metrics & previous freshness timestamp on failure
      setError(getErrMsg(err, 'Failed to compute pipeline analytics'));
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchMetrics();
  }, [fetchMetrics, refreshTrigger]);

  if (!metrics && isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-[112px] ws-skeleton" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-[380px] ws-skeleton" />
          <div className="h-[380px] ws-skeleton" />
        </div>
      </div>
    );
  }

  if (!metrics && error) {
    return (
      <Card className="rounded-2xl border-rose-500/30 bg-[#FAE8E8] dark:bg-rose-500/10 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-[#8A1C1C] dark:text-[#FDB4B4]">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <p className="text-xs font-medium">{error}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void fetchMetrics()} className="rounded-lg text-xs gap-1.5">
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry</span>
        </Button>
      </Card>
    );
  }

  if (!metrics) return null;

  const freshness = metricsSyncedAt || lastSyncedAt;

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-[#FAE8E8] dark:bg-rose-500/15 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-[#8A1C1C] dark:text-[#FDB4B4]">
          <span>Analytics refresh failed ({error}).{freshness ? ` Showing sync from ${formatIstTime(freshness)}.` : ''}</span>
          <Button size="sm" variant="outline" onClick={() => void fetchMetrics()} className="h-7 text-xs rounded-lg">
            Retry
          </Button>
        </div>
      )}

      {/* 4 Explicit, Period-Honest Analytics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)]">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <h2 className="text-xs font-medium text-[var(--ws-ink-muted)]">Total Enquiries</h2>
            <Users className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold ws-display ws-num text-[var(--ws-ink)]">
              {metrics.totalInquiries || 0}
            </div>
            <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
              Across {CRM_STAGES.length} canonical stages · all time
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)]">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <h2 className="text-xs font-medium text-[var(--ws-ink-muted)]">Pipeline Estimate</h2>
            <TrendingUp className="w-4 h-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ink)]">
              {formatInr(metrics.totalPipelineValue ?? 0)}
            </div>
            <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
              Unconfirmed enquiry valuations
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)]">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <h2 className="text-xs font-medium text-[var(--ws-ink-muted)]">Confirmed Booking Value</h2>
            <IndianRupee className="w-4 h-4 text-[var(--ws-ok-ink)]" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ok-ink)]">
              {formatInr(metrics.confirmedRevenue ?? 0)}
            </div>
            <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
              {metrics.confirmedCount || 0} confirmed · excludes earned check
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)]">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <h2 className="text-xs font-medium text-[var(--ws-ink-muted)]">Conversion Rate</h2>
            <Award className="w-4 h-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold font-mono ws-num text-[var(--ws-gold-ink)]">
              {metrics.totalInquiries > 0 ? `${metrics.overallConversionRate}%` : '—'}
            </div>
            <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1 ws-num">
              {metrics.confirmedCount || 0} of {metrics.totalInquiries || 0} enquiries
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Clickable Canonical Stage Funnel */}
        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ws-ink)] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
              <span>Pipeline Stage Distribution</span>
            </h3>
            <span className="text-[11px] text-[var(--ws-ink-muted)] font-mono ws-num">
              {CRM_STAGES.length} Stages ({metrics.totalInquiries} Total)
            </span>
          </div>

          <div className="space-y-1.5">
            {CRM_STAGES.map((item) => {
              const count = metrics.stageCounts?.[item.id] || 0;
              const pct = metrics.totalInquiries > 0 ? Math.round((count / metrics.totalInquiries) * 100) : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectStage?.(item.id)}
                  className="w-full text-left p-1.5 -mx-1.5 rounded-lg hover:bg-[var(--ws-surface-soft)] transition-colors space-y-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C99A54]"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--ws-ink)] inline-flex items-center gap-1.5">
                      <span>{item.label}</span>
                      {item.group === 'closed' && (
                        <span className="text-[10px] text-[var(--ws-ink-muted)]">(closed)</span>
                      )}
                      {onSelectStage && count > 0 && (
                        <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-[var(--ws-accent-ink)]" aria-hidden="true" />
                      )}
                    </span>
                    <span className="font-mono text-[var(--ws-ink-muted)] ws-num">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--ws-surface-soft)] overflow-hidden">
                    <div
                      className={`h-full ${item.barColor} transition-all duration-300`}
                      style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ws-ink)] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
              <span>Top Kashmir Destinations</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--ws-ink-muted)]">
              {freshness ? `Synced ${formatIstTime(freshness)}` : 'Not synced'}
            </span>
          </div>

          <div className="space-y-2.5">
            {Object.entries(metrics.destinationStats || {}).length === 0 ? (
              <p className="text-xs text-[var(--ws-ink-muted)]">No destination demand recorded yet.</p>
            ) : (
              Object.entries(metrics.destinationStats || {})
                .sort((a: [string, number], b: [string, number]) => b[1] - a[1])
                .slice(0, 6)
                .map(([dest, count]: [string, number]) => (
                  <div
                    key={dest}
                    className="p-3 rounded-xl bg-[var(--ws-surface-soft)]/70 border border-[var(--ws-border)] flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-[var(--ws-ink)] truncate">{dest}</span>
                    <Badge variant="outline" className="font-mono text-[11px] ws-num">
                      {count} {count === 1 ? 'enquiry' : 'enquiries'}
                    </Badge>
                  </div>
                ))
            )}
          </div>
        </Card>
      </div>

      {metrics.agentPerformance?.length > 0 && (
        <Card className="rounded-2xl border-[var(--ws-border)] bg-[var(--ws-surface)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ws-ink)] flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
              <span>Sales Ownership &amp; Conversion</span>
            </h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void fetchMetrics();
                onRefreshRequested?.();
              }}
              className="h-7 text-xs gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[520px]">
              <thead className="bg-[var(--ws-surface-soft)]/55 text-[var(--ws-ink-muted)] uppercase font-semibold text-[10px] border-b border-[var(--ws-border)]">
                <tr>
                  <th className="p-2.5">Agent Email / Code</th>
                  <th className="p-2.5">Total Leads</th>
                  <th className="p-2.5">Confirmed</th>
                  <th className="p-2.5">Conversion %</th>
                  <th className="p-2.5 text-right">Booking Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-border)]">
                {metrics.agentPerformance.map((a) => (
                  <tr key={a.agent} className="hover:bg-[var(--ws-surface-soft)]/50 transition-colors">
                    <td className="p-2.5 font-semibold text-[var(--ws-ink)]">{a.agent}</td>
                    <td className="p-2.5 font-mono ws-num">{a.total}</td>
                    <td className="p-2.5 font-mono text-[var(--ws-ok-ink)] font-semibold ws-num">{a.confirmed}</td>
                    <td className="p-2.5 font-mono ws-num">{a.conversionRate}%</td>
                    <td className="p-2.5 font-mono font-semibold text-right text-[var(--ws-ink)] ws-num">
                      {formatInr(a.revenue ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};

export default CRMBIDashboard;
