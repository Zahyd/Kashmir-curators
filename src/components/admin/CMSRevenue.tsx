import { useState, useEffect, useCallback } from 'react';
import {
  DollarSign,
  TrendingUp,
  Download,
  RefreshCw,
  AlertTriangle,
  Loader2,
  Building,
  ReceiptIndianRupee,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { API_BASE_URL } from '@/lib/api';
import { getAdminAuthHeaders } from '@/lib/adminAuth';
import { downloadCsvFile } from '@/lib/csvUtils';
import { toast } from 'sonner';

interface RevenuePoint {
  label: string;
  value: number;
  isCurrent?: boolean;
}

interface FinanceOverview {
  totalRevenue: number;
  advancePaid: number;
  balanceDues: number;
  hotelCost: number;
  netProfit: number;
}

interface AdminDashboardStats {
  totalBookings?: number;
  totalRevenue?: number;
  hotelDues?: number;
  profitMargins?: number;
  grossMarginPercent?: string;
  revenueGrowthPct?: string;
  revenueSeries?: {
    Daily?: RevenuePoint[];
    Weekly?: RevenuePoint[];
    Monthly?: RevenuePoint[];
  };
}

export default function CMSRevenue() {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [finance, setFinance] = useState<FinanceOverview | null>(null);
  const [period, setPeriod] = useState<'Daily' | 'Weekly' | 'Monthly'>('Monthly');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchFinancials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = getAdminAuthHeaders();
      const [statsRes, finRes] = await Promise.all([
        fetch(`${API_BASE_URL}/dashboard/admin`, { headers }),
        fetch(`${API_BASE_URL}/finance/overview`, { headers }),
      ]);
      if (!statsRes.ok) {
        const body = await statsRes.json().catch(() => ({}));
        throw new Error(body?.error || `Dashboard API HTTP ${statsRes.status}`);
      }
      const statsData = (await statsRes.json()) as AdminDashboardStats;
      setStats(statsData);

      if (finRes.ok) {
        setFinance((await finRes.json()) as FinanceOverview);
      } else {
        setFinance(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load financial analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFinancials();
  }, [fetchFinancials]);

  const series: RevenuePoint[] = stats?.revenueSeries?.[period] || [];
  const maxPoint = Math.max(1, ...series.map((pt) => Number(pt.value || 0)));
  const totalRevenue = Number(finance?.totalRevenue ?? stats?.totalRevenue ?? 0);
  const netProfit = Number(finance?.netProfit ?? stats?.profitMargins ?? 0);
  const hotelCost = Number(finance?.hotelCost ?? stats?.hotelDues ?? 0);
  const advancePaid = Number(finance?.advancePaid ?? 0);
  const balanceDues = Number(finance?.balanceDues ?? 0);
  const totalBookings = Number(stats?.totalBookings ?? 0);
  const avgOrder = totalBookings > 0 ? Math.round(totalRevenue / totalBookings) : 0;

  const handleExport = () => {
    const rows: (string | number)[][] = [
      ['Metric', 'Value (INR)'],
      ['Total Confirmed Revenue', totalRevenue],
      ['Advance Collected (Ledger)', advancePaid],
      ['Outstanding Customer Balance', balanceDues],
      ['Hotel Payables / Dues', hotelCost],
      ['Recorded Net Profit', netProfit],
      ['Total Bookings', totalBookings],
      ['Average Order Value', avgOrder],
      [],
      [`${period} Revenue Series`, 'Amount (INR)'],
      ...series.map((pt) => [pt.label, pt.value]),
    ];
    downloadCsvFile(`kashmir_revenue_${period.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`, null, rows);
    toast.success('Revenue CSV exported from live data.');
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#E4B169] text-xs font-semibold uppercase tracking-[0.2em] mb-1.5">
            <DollarSign className="w-4 h-4" />
            <span>Financial Intelligence</span>
          </div>
          <h1 className="text-3xl font-display font-bold text-white tracking-tight">Revenue Analytics</h1>
          <p className="text-xs text-white/60 mt-1">
            Verified Neon PostgreSQL booking totals, ledger receipts, and hotel supplier payables.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
            {(['Daily', 'Weekly', 'Monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  period === p ? 'bg-[#C68B3C] text-[#090F0D]' : 'text-white/70 hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={fetchFinancials} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExport} disabled={loading || !stats}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-sm text-rose-200">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</span>
          <Button type="button" size="sm" variant="outline" onClick={fetchFinancials}>Retry</Button>
        </div>
      )}

      {loading && !stats ? (
        <div className="flex items-center gap-2 text-sm text-white/60 py-12">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading live revenue intelligence...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 bg-[#0f1714] border border-white/10 p-6 sm:p-8 rounded-3xl">
            <div className="flex flex-wrap justify-between items-start gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-white/55 mb-1">Confirmed Gross Revenue</p>
                <h2 className="text-4xl font-display font-bold text-white ws-num">
                  ₹{totalRevenue.toLocaleString('en-IN')}
                </h2>
              </div>
              <div className="text-right">
                <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold text-xs px-3 py-1">
                  <TrendingUp className="w-3.5 h-3.5 mr-1" /> {stats?.revenueGrowthPct || '0%'} (30d)
                </Badge>
                <p className="text-[11px] text-white/55 mt-1">Compared vs prior 30-day window</p>
              </div>
            </div>

            {series.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-white/50 border border-dashed border-white/10 rounded-2xl">
                No confirmed booking series data available for this window.
              </div>
            ) : (
              <div className="h-56 flex items-end gap-2 mb-6" aria-label={`${period} confirmed revenue chart`}>
                {series.map((pt) => {
                  const pct = pt.value > 0 ? Math.max(8, Math.round((pt.value / maxPoint) * 100)) : 3;
                  return (
                    <div key={pt.label} className="flex-1 h-full flex flex-col justify-end items-center gap-1.5 group relative">
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 bg-white text-[#0f1714] text-[10px] font-semibold px-2 py-0.5 rounded whitespace-nowrap pointer-events-none z-10">
                        {pt.label}: ₹{Number(pt.value || 0).toLocaleString('en-IN')}
                      </div>
                      <div
                        className={`w-full rounded-t-md transition-all ${pt.isCurrent ? 'bg-[#C68B3C]' : 'bg-[#C68B3C]/50 group-hover:bg-[#C68B3C]/85'}`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] text-white/55 truncate max-w-full">{pt.label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-white/10">
              <div>
                <p className="text-xs text-white/55 mb-1">Recorded Margin</p>
                <p className="text-xl font-bold text-white ws-num">₹{netProfit.toLocaleString('en-IN')}</p>
                <p className="text-[11px] text-white/45">{stats?.grossMarginPercent || '0%'} margin</p>
              </div>
              <div>
                <p className="text-xs text-white/55 mb-1">Average Order Value</p>
                <p className="text-xl font-bold text-white ws-num">₹{avgOrder.toLocaleString('en-IN')}</p>
                <p className="text-[11px] text-white/45">{totalBookings} total bookings</p>
              </div>
              <div>
                <p className="text-xs text-white/55 mb-1">Hotel Dues Payable</p>
                <p className="text-xl font-bold text-amber-300 ws-num">₹{hotelCost.toLocaleString('en-IN')}</p>
                <p className="text-[11px] text-white/45">Active reservations</p>
              </div>
            </div>
          </Card>

          <Card className="bg-[#0f1714] border border-white/10 p-6 sm:p-8 rounded-3xl flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <h3 className="text-lg font-display font-bold text-white flex items-center gap-2">
                <ReceiptIndianRupee className="w-5 h-5 text-[#E4B169]" />
                Ledger Position
              </h3>
              <div className="space-y-3 text-sm">
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                  <span className="text-white/65">Verified Receipts</span>
                  <span className="font-bold text-emerald-300 ws-num">₹{advancePaid.toLocaleString('en-IN')}</span>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                  <span className="text-white/65">Customer Balance Due</span>
                  <span className="font-bold text-amber-300 ws-num">₹{balanceDues.toLocaleString('en-IN')}</span>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                  <span className="text-white/65 flex items-center gap-1.5"><Building className="w-4 h-4" /> Hotel Payables</span>
                  <span className="font-bold text-white ws-num">₹{hotelCost.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            {!finance && (
              <p className="text-xs text-white/50 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                Finance ledger summary requires Admin, Director, or Finance role permissions.
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
