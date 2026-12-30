import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BedDouble,
  IndianRupee,
  Info,
  RefreshCw,
  TrendingUp,
  Wallet,
  Lock,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { hospitalityApi } from '@/lib/hospitalityApi';
import { canViewHospitalityFinance } from '@/lib/rbac';
import { SectionErrorBanner, SectionFreshness } from './shared/OperationalPrimitives';
import { formatInr } from '../utils/hospitalityFormatters';
import { calculateStayNights } from '../utils/istDate';
import type {
  HospitalityAnalyticsResponse,
  HospitalityKpiSummary,
  HotelOperationsDashboardSummary,
  ReservationRecord,
} from '../types/hospitality';

export interface RevenueAnalyticsViewProps {
  selectedHotelId: string;
  activeRole?: string | null;
  refreshSignal?: number;
  onOpenSettlements?: () => void;
}

/**
 * Honest Hospitality Revenue & Occupancy Analytics workspace.
 * Explicitly displays "Unavailable" for ADR, RevPAR, and historical occupancy
 * trends when the backend lacks consistent period-scoped room-revenue & room-night series.
 */
export const RevenueAnalyticsView: React.FC<RevenueAnalyticsViewProps> = ({
  selectedHotelId,
  activeRole,
  refreshSignal = 0,
  onOpenSettlements,
}) => {
  const canSeeFinance = canViewHospitalityFinance(activeRole);
  const [opsDash, setOpsDash] = useState<HotelOperationsDashboardSummary | null>(null);
  const [kpis, setKpis] = useState<HospitalityKpiSummary | null>(null);
  const [analytics, setAnalytics] = useState<HospitalityAnalyticsResponse | null>(null);
  const [periodDays, setPeriodDays] = useState<7 | 14 | 30>(14);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadAnalytics = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const [dash, kpiRes, resList, analyticsRes] = await Promise.all([
        hospitalityApi.getOperationsDashboard(selectedHotelId, controller.signal),
        hospitalityApi.getKpiSummary(selectedHotelId, controller.signal),
        hospitalityApi.getReservations({ hotelId: selectedHotelId }, controller.signal),
        hospitalityApi.getHospitalityAnalytics(selectedHotelId, periodDays, controller.signal),
      ]);
      if (seq !== reqSeqRef.current) return;
      setOpsDash(dash);
      setKpis(kpiRes);
      setAnalytics(analyticsRes);
      setReservations(Array.isArray(resList) ? resList : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load analytics snapshot.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId, periodDays]);

  useEffect(() => {
    loadAnalytics();
    return () => abortRef.current?.abort();
  }, [loadAnalytics, refreshSignal]);

  const roomMixData = useMemo(() => {
    if (!opsDash) return [];
    return [
      { label: 'Occupied', count: opsDash.occupiedRooms ?? 0, color: '#0B4137' },
      { label: 'Available', count: opsDash.availableRooms ?? 0, color: '#166534' },
      { label: 'Dirty', count: opsDash.housekeeping?.dirty ?? opsDash.dirtyRooms ?? 0, color: '#D4A052' },
      { label: 'Maint.', count: opsDash.maintenanceRooms ?? 0, color: '#B91C1C' },
    ];
  }, [opsDash]);

  const confirmedBookingSummary = useMemo(() => {
    const active = reservations.filter((r) => ['Confirmed', 'Checked-In', 'Checked-Out'].includes(r.status));
    const roomNights = active.reduce((sum, r) => sum + calculateStayNights(r.checkIn, r.checkOut) * (r.roomsCount || 1), 0);
    const grossBookingValue = active.reduce((sum, r) => sum + (Number(r.totalAmount) || 0), 0);
    const hotelDues = active.reduce((sum, r) => sum + (Number(r.hotelDues) || 0), 0);
    const hasAdvances = active.some((r) => typeof r.advanceReceived === 'number');
    const totalAdvances = hasAdvances
      ? active.reduce((sum, r) => sum + (Number(r.advanceReceived) || 0), 0)
      : null;
    return { count: active.length, roomNights, grossBookingValue, hotelDues, totalAdvances };
  }, [reservations]);

  return (
    <div className="space-y-6">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadAnalytics} preservedData={Boolean(opsDash)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight text-[var(--ws-ink)] flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Revenue &amp; Occupancy Analytics
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Verified snapshot room utilization and honest period-accounting availability indicators.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--ws-border)] p-0.5 bg-[var(--ws-surface-soft)]" role="group" aria-label="Analytics period">
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={periodDays === d}
                onClick={() => setPeriodDays(d)}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  periodDays === d
                    ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                    : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={loadAnalytics} className="h-9 rounded-xl text-xs gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </Button>
          {canSeeFinance && onOpenSettlements && (
            <Button
              size="sm"
              onClick={onOpenSettlements}
              className="h-9 rounded-xl text-xs gap-1.5 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" /> Settlements Ledger
            </Button>
          )}
        </div>
      </div>

      {/* Verified Snapshot Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="hosp-kpi p-4 space-y-1.5">
          <span className="text-xs text-[var(--ws-ink-muted)] flex items-center justify-between">
            Live Physical Occupancy
            <BedDouble className="h-4 w-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
          </span>
          {isLoading && !opsDash ? (
            <div className="ws-skeleton h-8 w-20" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {opsDash?.occupancyRate ?? 0}%
            </p>
          )}
          <p className="text-[11px] text-[var(--ws-ink-muted)] ws-num">
            {opsDash ? `${opsDash.occupiedRooms} / ${opsDash.totalRooms} physical rooms occupied now` : 'Current snapshot'}
          </p>
        </div>

        <div className="hosp-kpi p-4 space-y-1.5">
          <span className="text-xs text-[var(--ws-ink-muted)] flex items-center justify-between">
            Confirmed Gross Volume
            <IndianRupee className="h-4 w-4 text-[var(--ws-ok-ink)]" aria-hidden="true" />
          </span>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-24" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {formatInr(confirmedBookingSummary.grossBookingValue)}
            </p>
          )}
          <p className="text-[11px] text-[var(--ws-ink-muted)] ws-num">
            {confirmedBookingSummary.count} confirmed/in-house/checked-out stays (not recognized revenue)
          </p>
        </div>

        {/* Period-Aligned ADR */}
        <div className={`hosp-kpi p-4 space-y-1.5 ${analytics?.adrInr == null ? 'border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)]/40' : ''}`}>
          <span className="text-xs text-[var(--ws-ink-muted)] flex items-center justify-between">
            ADR ({periodDays}d IST)
            <Badge variant="outline" className="text-[10px]">
              {analytics?.adrInr != null ? (analytics.adrBasis === 'EXPLICIT_ROOM_TARIFF' ? 'Verified' : 'Partial') : 'Unavailable'}
            </Badge>
          </span>
          <p className={`ws-display text-2xl font-semibold ws-num ${analytics?.adrInr != null ? 'text-[var(--ws-ink)]' : 'text-[var(--ws-ink-muted)]'}`}>
            {analytics?.adrInr != null ? formatInr(analytics.adrInr) : '—'}
          </p>
          <p className="text-[11px] text-[var(--ws-ink-muted)] leading-snug">
            {analytics?.adrInr != null
              ? `${analytics.totalSoldRoomNights} sold room-nights · ${analytics.period.startDate} to ${analytics.period.endDate}`
              : 'No stays with explicit room-only contract/confirmed tariff in this period.'}
          </p>
        </div>

        {/* Period-Aligned RevPAR */}
        <div className={`hosp-kpi p-4 space-y-1.5 ${analytics?.revParInr == null ? 'border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)]/40' : ''}`}>
          <span className="text-xs text-[var(--ws-ink-muted)] flex items-center justify-between">
            RevPAR ({periodDays}d IST)
            <Badge variant="outline" className="text-[10px]">
              {analytics?.revParInr != null ? 'Verified' : 'Unavailable'}
            </Badge>
          </span>
          <p className={`ws-display text-2xl font-semibold ws-num ${analytics?.revParInr != null ? 'text-[var(--ws-ink)]' : 'text-[var(--ws-ink-muted)]'}`}>
            {analytics?.revParInr != null ? formatInr(analytics.revParInr) : '—'}
          </p>
          <p className="text-[11px] text-[var(--ws-ink-muted)] leading-snug">
            {analytics?.revParInr != null
              ? `Across ${analytics.totalAvailableRoomNights} sellable room-nights`
              : analytics && analytics.sellableRooms === 0
                ? 'Zero sellable physical rooms registered for this scope.'
                : 'Requires complete explicit room-tariff coverage across the period.'}
          </p>
        </div>
      </div>

      {/* Physical Room Mix Chart + Period Trend Honest Empty State */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 hosp-panel p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ws-ink)]">Current Physical Room Mix</h3>
              <p className="text-[11px] text-[var(--ws-ink-muted)]">Snapshot counts from active room matrix</p>
            </div>
            <Badge variant="outline" className="text-[10px]">Live Snapshot</Badge>
          </div>
          <div className="h-[230px] w-full">
            {opsDash && opsDash.totalRooms > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={roomMixData} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--ws-ink-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--ws-ink-muted)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--ws-surface)',
                      border: '1px solid var(--ws-border-strong)',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: 'var(--ws-ink)',
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={48}>
                    {roomMixData.map((entry) => (
                      <Cell key={entry.label} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--ws-ink-muted)] text-center px-4">
                No physical rooms registered for this property scope.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 hosp-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ws-ink)] flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
                Occupancy Trend ({periodDays}d · Asia/Kolkata)
              </h3>
              <Badge variant="outline" className="text-[10px]">
                {analytics?.occupancyRatePct != null ? `${analytics.occupancyRatePct}% avg` : 'No capacity'}
              </Badge>
            </div>
            {analytics && analytics.sellableRooms > 0 && analytics.dailySeries.length > 0 ? (
              <>
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.dailySeries} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                      <XAxis
                        dataKey="date"
                        tickFormatter={(d: string) => d.slice(5)}
                        tick={{ fontSize: 10, fill: 'var(--ws-ink-muted)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v: number) => `${v}%`}
                        tick={{ fontSize: 10, fill: 'var(--ws-ink-muted)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value) => [`${value ?? 0}%`, 'Occupancy']}
                        contentStyle={{
                          backgroundColor: 'var(--ws-surface)',
                          border: '1px solid var(--ws-border-strong)',
                          borderRadius: '10px',
                          fontSize: '12px',
                          color: 'var(--ws-ink)',
                        }}
                      />
                      <Bar dataKey="occupancyPct" radius={[4, 4, 0, 0]} maxBarSize={24} fill="#0B4137" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-[var(--ws-ink-muted)] leading-snug">
                  {analytics.mealPlanNote}
                </p>
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)]/50 p-6 text-center space-y-2">
                <Info className="h-6 w-6 mx-auto text-[var(--ws-ink-muted)]" aria-hidden="true" />
                <p className="text-sm font-medium text-[var(--ws-ink)]">
                  Sellable room capacity not registered for this period
                </p>
                <p className="text-xs text-[var(--ws-ink-muted)] max-w-lg mx-auto leading-relaxed">
                  Register active physical rooms to enable daily occupancy percentages and RevPAR calculations across Asia/Kolkata windows.
                </p>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--ws-border)] text-xs ws-num">
            <div>
              <span className="text-[var(--ws-ink-muted)] block text-[11px]">Booked Room-Nights (Loaded)</span>
              <span className="font-semibold text-[var(--ws-ink)] text-base">{confirmedBookingSummary.roomNights}</span>
            </div>
            <div>
              <span className="text-[var(--ws-ink-muted)] block text-[11px]">Est. Monthly Revenue (Dashboard)</span>
              <span className="font-semibold text-[var(--ws-ink)] text-base">
                {typeof opsDash?.monthlyRevenue === 'number' ? formatInr(opsDash.monthlyRevenue) : '—'}
              </span>
            </div>
            <div>
              <span className="text-[var(--ws-ink-muted)] block text-[11px]">Collected Advances (Reservations)</span>
              <span className="font-semibold text-[var(--ws-ink)] text-base">
                {confirmedBookingSummary.totalAdvances !== null ? formatInr(confirmedBookingSummary.totalAdvances) : '—'}
              </span>
            </div>
          </div>

          {!canSeeFinance && (
            <p className="text-[11px] text-[var(--ws-ink-muted)] inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Detailed supplier payouts, bank coordinates, and settlement reconciliations are restricted to Finance &amp; Admin roles.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default RevenueAnalyticsView;
