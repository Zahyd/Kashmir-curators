import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Snowflake, Wallet } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useTheme } from '@/contexts/ThemeContext';

const WINTER_CORRIDOR_RATES = [
  { id: 'sxr', short: 'SXR Airport', route: 'SXR Airport → Srinagar Dal/Boulevard', baseFare: 1850, snowBonus: 0 },
  { id: 'gulmarg', short: 'Gulmarg', route: 'Srinagar → Tangmarg & Gulmarg Gondola', baseFare: 3950, snowBonus: 650 },
  { id: 'pahalgam', short: 'Pahalgam', route: 'Srinagar → Pahalgam Betaab/Aru Valley', baseFare: 4200, snowBonus: 500 },
  { id: 'sonamarg', short: 'Sonamarg', route: 'Srinagar → Sonamarg Thajiwas Corridor', baseFare: 4100, snowBonus: 650 },
] as const;

export function ChauffeurEarnings() {
  const [selectedCorridorId, setSelectedCorridorId] = useState<string>('gulmarg');
  const [weeklyTrips, setWeeklyTrips] = useState<number>(8);
  const [snowChainsActive, setSnowChainsActive] = useState<boolean>(true);
  const { formatPrice } = useCurrency();
  const { isDark } = useTheme();

  const corridor = WINTER_CORRIDOR_RATES.find((c) => c.id === selectedCorridorId) || WINTER_CORRIDOR_RATES[1];
  const perTripTotal = corridor.baseFare + (snowChainsActive ? corridor.snowBonus : 0);
  const weeklyProjected = perTripTotal * weeklyTrips;
  const monthlyProjected = weeklyProjected * 4;

  const chartData = useMemo(
    () =>
      WINTER_CORRIDOR_RATES.map((c) => ({
        id: c.id,
        name: c.short,
        monthly: (c.baseFare + (snowChainsActive ? c.snowBonus : 0)) * weeklyTrips * 4,
      })),
    [snowChainsActive, weeklyTrips]
  );

  const gridColor = isDark ? 'rgba(250,249,246,0.1)' : 'rgba(16,23,20,0.09)';
  const tickColor = isDark ? '#b0bbb5' : '#4f5b55';
  const activeBar = isDark ? '#efd59f' : '#0b3028';
  const mutedBar = isDark ? '#2f4f44' : '#c6d6cd';
  const tooltipBg = isDark ? '#151f1b' : '#ffffff';
  const tooltipBorder = isDark ? 'rgba(250,249,246,0.2)' : 'rgba(16,23,20,0.16)';

  return (
    <section id="earnings" className="pt-band" aria-labelledby="driver-earnings-title">
      <div className="kc-wrap">
        <div className="pt-heading-row">
          <div className="pt-heading-copy">
            <p className="pt-eyebrow">Chauffeur Payout Estimator</p>
            <h2 id="driver-earnings-title" className="pt-h2">
              Estimate your <em>corridor earnings.</em>
            </h2>
            <p className="pt-lead">
              Compare standard Srinagar, Gulmarg, Pahalgam, and Sonamarg dispatch tariffs with optional winter anti-skid snow-chain allowances.
            </p>
          </div>
          <span className="pt-badge">Illustrative gross estimate</span>
        </div>

        <div className="pt-calc-grid">
          <div className="pt-card pt-card-pad grid content-between gap-6">
            <div className="grid gap-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--pt-ink-muted)]">
                Select Primary Dispatch Corridor
              </p>
              <div className="grid gap-2">
                {WINTER_CORRIDOR_RATES.map((c) => {
                  const selected = c.id === selectedCorridorId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedCorridorId(c.id)}
                      className="pt-corridor-btn"
                    >
                      <span>{c.route}</span>
                      <strong className="shrink-0 font-semibold text-[var(--pt-accent)] tabular-nums">
                        {formatPrice(c.baseFare)}
                      </strong>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3">
              <div className="flex items-center justify-between gap-3 text-sm">
                <label htmlFor="driver-weekly-trips-slider" className="font-semibold text-[var(--pt-ink)]">
                  Trips Completed Per Week
                </label>
                <span className="pt-badge pt-badge-accent tabular-nums">{weeklyTrips} trips/wk</span>
              </div>
              <Slider
                id="driver-weekly-trips-slider"
                aria-label="Trips Completed Per Week"
                value={[weeklyTrips]}
                min={2}
                max={25}
                step={1}
                onValueChange={([v]) => setWeeklyTrips(v ?? 8)}
              />
            </div>

            <div className="pt-subpanel flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-sm font-medium text-[var(--pt-ink)]">
                <Snowflake size={16} className="text-[var(--pt-accent)]" aria-hidden="true" />
                Winter Anti-Skid Chains
              </span>
              <button
                type="button"
                aria-pressed={snowChainsActive}
                onClick={() => setSnowChainsActive((v) => !v)}
                className={snowChainsActive ? 'pt-btn-primary !min-h-[38px] !px-4 !text-xs' : 'pt-btn-secondary !min-h-[38px] !px-4 !text-xs'}
              >
                {snowChainsActive ? `+${formatPrice(corridor.snowBonus)}/trip` : 'Standard'}
              </button>
            </div>
          </div>

          <div className="pt-card pt-card-pad grid content-between gap-6">
            <div className="grid gap-4 border-b border-[var(--pt-border)] pb-5 sm:grid-cols-3">
              <div>
                <span className="text-xs text-[var(--pt-ink-muted)]">Per trip estimate</span>
                <p className="mt-1 font-display text-2xl font-semibold text-[var(--pt-ink)] tabular-nums">
                  {formatPrice(perTripTotal)}
                </p>
              </div>
              <div>
                <span className="text-xs text-[var(--pt-ink-muted)]">Projected weekly gross</span>
                <p className="mt-1 font-display text-2xl font-semibold text-[var(--pt-ink)] tabular-nums">
                  {formatPrice(weeklyProjected)}
                </p>
              </div>
              <div>
                <span className="text-xs text-[var(--pt-ink-muted)]">Estimated monthly earnings</span>
                <p className="mt-1 flex items-center gap-1.5 font-display text-2xl font-semibold text-[var(--pt-pine-ink)] tabular-nums">
                  <Wallet size={18} aria-hidden="true" />
                  <span>{formatPrice(monthlyProjected)}</span>
                </p>
              </div>
            </div>

            <div className="pt-chart-wrap" role="img" aria-label="Monthly gross comparison across Kashmir dispatch corridors">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: tickColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                    tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value: number) => [formatPrice(value), 'Est. monthly']}
                    contentStyle={{
                      background: tooltipBg,
                      border: `1px solid ${tooltipBorder}`,
                      borderRadius: 12,
                      color: isDark ? '#faf9f6' : '#121513',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="monthly" radius={[10, 10, 0, 0]}>
                    {chartData.map((entry) => (
                      <Cell key={entry.id} fill={entry.id === corridor.id ? activeBar : mutedBar} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <p className="text-xs leading-relaxed text-[var(--pt-ink-muted)]">
              Figures reflect illustrative gross corridor rates at {weeklyTrips} trips per week (4 weeks/month) and exclude fuel, tolls, parking, union fees, and seasonal dispatch fluctuations. Actual payouts depend on confirmed trips.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
