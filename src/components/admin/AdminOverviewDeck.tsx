import { Link } from 'react-router-dom';
import {
  Package,
  Building,
  Building2,
  Car,
  Users,
  TrendingUp,
  DollarSign,
  HelpCircle,
  Sparkles,
  Calendar,
  ChevronRight,
  Star,
  MapPin,
  CalendarCheck,
  ArrowUpRight,
  Compass,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ROLE_LABELS, type TeamRole } from '@/contexts/TeamAuthContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface LiveAdvisoryItem {
  id: string;
  location: string;
  status: string;
  emergencyModeActive?: boolean;
  severity?: string;
}

export interface RecentInquiryItem {
  id: string;
  customerName: string;
  destination: string;
  duration: number;
  assignedTo?: string | null;
  createdAt: string | number | Date;
}

export interface AdminDynamicStats {
  totalRevenue?: number;
  revenueGrowthPct?: string;
  pendingReservations?: number;
  dailyCheckIns?: number;
  dailyCheckOuts?: number;
  hotelDues?: number;
  profitMargins?: number;
  grossMarginPercent?: string;
  newReviews?: number;
  activeFaqs?: number;
  totalPackages?: number;
  hotelNodes?: number;
  totalWalletLiability?: number;
  totalBookings?: number;
  pendingBookings?: number;
  totalUsers?: number;
  pendingAgents?: number;
  activeInquiries?: number;
  unassignedLeads?: number;
  activeCabs?: number;
  totalCabs?: number;
  cabAvailability?: string;
  syncedAt?: string | number | Date;
  liveAdvisories?: LiveAdvisoryItem[];
  recentInquiries?: RecentInquiryItem[];
  revenueSeries?: Record<'Daily' | 'Weekly' | 'Monthly', Array<{ label: string; value: number; isCurrent?: boolean }>>;
}

export interface AdminOverviewDeckProps {
  dynamicStats: AdminDynamicStats | null;
  teamRole: TeamRole;
  operatorName?: string | null;
  systemEvents: Array<{ type?: string; message: string; timestamp: string | number | Date }>;
  selectedChartPeriod: 'Daily' | 'Weekly' | 'Monthly';
  onChangeChartPeriod: (period: 'Daily' | 'Weekly' | 'Monthly') => void;
  onSelectSection: (section: string) => void;
  onOpenAiCopilot: () => void;
}

export default function AdminOverviewDeck({
  dynamicStats,
  teamRole,
  operatorName,
  systemEvents,
  selectedChartPeriod,
  onChangeChartPeriod,
  onSelectSection,
  onOpenAiCopilot,
}: AdminOverviewDeckProps) {
  const getDisplayStats = () => {
    const s = dynamicStats || {};
    const revLakhs = `₹${((Number(s.totalRevenue) || 0) / 100000).toFixed(2)}L`;

    if (teamRole === 'operations') {
      return [
        { label: 'Pending Reservations', value: (s.pendingReservations ?? 0).toLocaleString(), icon: CalendarCheck, badge: (s.pendingReservations ?? 0) > 0 ? 'Action Needed' : 'Clear', trend: 'neutral', section: 'reservations' },
        { label: 'Today Check-ins / Outs', value: `${s.dailyCheckIns ?? 0} In / ${s.dailyCheckOuts ?? 0} Out`, icon: Calendar, badge: 'Live Today', trend: 'up', section: 'reservations' },
        { label: 'Hotel Dues Pending', value: `₹${Number(s.hotelDues || 0).toLocaleString('en-IN')}`, icon: DollarSign, badge: 'Payables', trend: 'neutral', section: 'reservations' },
        { label: 'Net Profit Margin', value: `₹${Number(s.profitMargins || 0).toLocaleString('en-IN')}`, icon: TrendingUp, badge: s.grossMarginPercent || '0%', trend: 'up', section: 'revenue' },
      ];
    }

    if (teamRole === 'marketing') {
      return [
        { label: 'Guest Reviews', value: (s.newReviews ?? 0).toLocaleString(), icon: Star, badge: 'Verified', trend: 'up', section: 'reviews' },
        { label: 'Active FAQs', value: (s.activeFaqs ?? 0).toLocaleString(), icon: HelpCircle, badge: 'Published', trend: 'neutral', section: 'faqs' },
        { label: 'Active Packages', value: (s.totalPackages ?? 0).toLocaleString(), icon: Package, badge: 'Catalog', trend: 'up', section: 'packages' },
        { label: 'Hotel Nodes', value: (s.hotelNodes ?? 0).toLocaleString(), icon: Building, badge: 'Partner stays', trend: 'up', section: 'hotels' },
      ];
    }

    if (teamRole === 'finance') {
      return [
        { label: 'Confirmed Revenue', value: revLakhs, icon: DollarSign, badge: s.revenueGrowthPct || 'Live', trend: 'up', section: 'revenue' },
        { label: 'Hotel Dues Pending', value: `₹${Number(s.hotelDues || 0).toLocaleString('en-IN')}`, icon: CalendarCheck, badge: 'Settlements', trend: 'neutral', section: 'payments' },
        { label: 'Customer Wallets', value: `₹${Number(s.totalWalletLiability || 0).toLocaleString('en-IN')}`, icon: Wallet, badge: 'Credits Liability', trend: 'neutral', section: 'users' },
        { label: 'Gross Margin', value: s.grossMarginPercent || '0%', icon: TrendingUp, badge: `₹${Number(s.profitMargins || 0).toLocaleString('en-IN')}`, trend: 'up', section: 'reports' },
      ];
    }

    return [
      { label: 'Total Bookings', value: (s.totalBookings ?? 0).toLocaleString(), icon: Package, badge: `${s.pendingBookings ?? 0} pending`, trend: 'up', section: 'bookings' },
      { label: 'Confirmed Revenue', value: revLakhs, icon: DollarSign, badge: s.revenueGrowthPct || 'Live DB', trend: 'up', section: 'revenue' },
      { label: 'Traveler Accounts', value: (s.totalUsers ?? 0).toLocaleString(), icon: Users, badge: `${s.pendingAgents ?? 0} B2B pending`, trend: 'up', section: 'users' },
      { label: 'Active Packages', value: (s.totalPackages ?? 0).toLocaleString(), icon: Compass, badge: `${s.hotelNodes ?? 0} hotels`, trend: 'neutral', section: 'packages' },
    ];
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  };

  const activeSeries: Array<{ label: string; value: number; isCurrent?: boolean }> =
    dynamicStats?.revenueSeries?.[selectedChartPeriod] || [];
  const maxSeriesVal = Math.max(1, ...activeSeries.map((item) => Number(item.value || 0)));
  const periodSum = activeSeries.reduce((acc, item) => acc + Number(item.value || 0), 0);

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      {/* EXECUTIVE HERO RADAR */}
      <div className="relative overflow-hidden p-4 sm:p-6 lg:p-8 rounded-2xl bg-[#16201C] border border-white/10 shadow-sm">
        <div className="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5 sm:gap-6">
          {/* Greeting & Live Advisories */}
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="px-2 sm:px-2.5 py-0.5 rounded-md bg-[#C68B3C]/15 border border-[#C68B3C]/35 text-[#E4B169] text-[10px] font-semibold uppercase tracking-wider">
                COMMAND RADAR
              </span>
              <span className="text-white/65 text-[10px] font-mono">
                {new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
              <span className="text-white/25">•</span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Neon Synced
              </span>
            </div>

            <h1 className="dds-os-display text-2xl sm:text-3xl lg:text-4xl font-medium text-[#FAF9F6] tracking-tight">
              {getGreeting()},{' '}
              <span className="text-[#E4B169]">
                {operatorName?.split(' ')[0] || ROLE_LABELS[teamRole]}
              </span>
            </h1>

            <p className="text-white/65 text-xs sm:text-sm font-normal leading-relaxed">
              Unified live control tower across Bookings, Hospitality CRS, Fleet Dispatch, B2B Agent Licensing, and Customer Travel Wallets.
            </p>

            {/* Live Neon Ground Corridor Status Chips */}
            <div className="pt-1 flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10px]">
              {(dynamicStats?.liveAdvisories || []).length > 0 ? (
                (dynamicStats?.liveAdvisories || []).slice(0, 3).map((adv) => (
                  <button
                    key={adv.id}
                    type="button"
                    onClick={() => onSelectSection('disruptions')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-colors text-[10px]',
                      adv.emergencyModeActive || adv.severity === 'CRITICAL_EMERGENCY'
                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                        : 'bg-[#101714]/70 border-white/10 text-white/80 hover:border-[#C68B3C]/40'
                    )}
                  >
                    <MapPin className="w-3 h-3 text-[#E4B169] shrink-0" />
                    <span>
                      {adv.location}: <b>{adv.status}</b>
                    </span>
                  </button>
                ))
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectSection('disruptions')}
                  className="px-2.5 py-1 rounded-lg bg-[#163D32]/40 border border-[#163D32] text-emerald-200 flex items-center gap-1.5 text-[10px]"
                >
                  <Compass className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span>All Corridors Clear • 0 Active Disruption Alerts</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Operations Snapshot Pills */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-2.5 w-full lg:w-auto">
            <div
              onClick={() => onSelectSection('inquiries')}
              className="flex-1 sm:w-36 p-2.5 sm:p-3.5 rounded-xl bg-[#101714] border border-white/10 hover:border-[#C68B3C]/45 transition-colors cursor-pointer group text-center"
            >
              <p className="text-[9px] font-semibold uppercase tracking-wider text-white/60 mb-0.5">Active Queue</p>
              <p className="text-lg sm:text-xl font-semibold text-[#FAF9F6] group-hover:text-[#E4B169] transition-colors">
                {dynamicStats?.activeInquiries ?? 0} <span className="text-[10px] sm:text-xs text-[#E4B169] font-mono">leads</span>
              </p>
            </div>

            <div
              onClick={() => onSelectSection('cabs')}
              className="flex-1 sm:w-36 p-2.5 sm:p-3.5 rounded-xl bg-[#101714] border border-white/10 hover:border-[#C68B3C]/45 transition-colors cursor-pointer group text-center"
            >
              <p className="text-[9px] font-semibold uppercase tracking-wider text-white/60 mb-0.5">Active Fleet</p>
              <p className="text-lg sm:text-xl font-semibold text-emerald-300 transition-colors">
                {dynamicStats?.cabAvailability ?? '0%'}{' '}
                <span className="text-[9px] sm:text-[10px] text-white/60 font-mono">
                  ({dynamicStats?.activeCabs ?? 0}/{dynamicStats?.totalCabs ?? 0})
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenAiCopilot}
              className="col-span-2 sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#C68B3C] text-[#101714] hover:bg-[#B0782F] transition-colors cursor-pointer font-bold text-xs flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask Ops AI</span>
            </button>
          </div>
        </div>
      </div>

      {/* REAL-TIME KPI STATS GRID */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {getDisplayStats().map((stat) => (
          <Card
            key={stat.label}
            onClick={() => stat.section && onSelectSection(stat.section)}
            className="bg-[#16201C] border-white/10 p-3.5 sm:p-5 rounded-xl sm:rounded-2xl transition-colors hover:border-[#C68B3C]/40 cursor-pointer group relative overflow-hidden"
          >
            <div className="flex items-start justify-between mb-2 sm:mb-3">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-[#101714] border border-white/10 flex items-center justify-center group-hover:border-[#C68B3C]/40 transition-colors shrink-0">
                <stat.icon className="w-4 h-4 sm:w-5 sm:h-5 text-[#E4B169]" />
              </div>
              <Badge
                variant="outline"
                className={cn(
                  'text-[9px] font-semibold uppercase tracking-wider px-1.5 sm:px-2 py-0.5 rounded-md',
                  stat.trend === 'up'
                    ? 'bg-[#163D32]/40 text-emerald-300 border-[#163D32]'
                    : 'bg-white/5 text-white/65 border-white/10'
                )}
              >
                {stat.badge}
              </Badge>
            </div>

            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/60 truncate">{stat.label}</p>
              <div className="text-lg sm:text-2xl lg:text-3xl font-semibold text-[#FAF9F6] tracking-tight truncate">
                {stat.value}
              </div>
            </div>

            <div className="mt-2.5 sm:mt-4 pt-2 sm:pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-white/60 group-hover:text-[#E4B169] transition-colors">
              <span>Manage</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </Card>
        ))}
      </div>

      {/* MULTI-OS ECOSYSTEM CONTROL STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          to="/hospitality"
          className="p-4 rounded-xl bg-[#16201C] border border-white/10 hover:border-[#C68B3C]/45 transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#C68B3C]/15 border border-[#C68B3C]/30 flex items-center justify-center text-[#E4B169] shrink-0">
              <Building className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#FAF9F6] group-hover:text-[#E4B169] truncate">Hospitality OS</p>
              <p className="text-[10px] text-white/65 truncate">
                {dynamicStats?.pendingReservations ?? 0} pending CRS • ₹{Number(dynamicStats?.hotelDues || 0).toLocaleString('en-IN')} dues
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-white/35 group-hover:text-[#E4B169] shrink-0" />
        </Link>

        <Link
          to="/sales/portal"
          className="p-4 rounded-xl bg-[#16201C] border border-white/10 hover:border-[#C68B3C]/45 transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-[#E4B169] shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#FAF9F6] group-hover:text-[#E4B169] truncate">Sales CRM Desk</p>
              <p className="text-[10px] text-white/65 truncate">
                {dynamicStats?.unassignedLeads ?? 0} unassigned leads
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-white/35 group-hover:text-[#E4B169] shrink-0" />
        </Link>

        <Link
          to="/agent"
          className="p-4 rounded-xl bg-[#16201C] border border-white/10 hover:border-[#163D32] transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#163D32]/35 border border-[#163D32] flex items-center justify-center text-emerald-300 shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#FAF9F6] group-hover:text-emerald-300 truncate">B2B Agent CRM</p>
              <p className="text-[10px] text-white/65 truncate">
                {dynamicStats?.pendingAgents ?? 0} license approvals
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-white/35 group-hover:text-emerald-300 shrink-0" />
        </Link>

        <Link
          to="/driver"
          className="p-4 rounded-xl bg-[#16201C] border border-white/10 hover:border-[#C68B3C]/45 transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-[#FAF9F6] shrink-0">
              <Car className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#FAF9F6] group-hover:text-[#E4B169] truncate">Driver Cockpit</p>
              <p className="text-[10px] text-white/65 truncate">
                {dynamicStats?.activeCabs ?? 0} active vehicles
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-white/35 group-hover:text-[#E4B169] shrink-0" />
        </Link>
      </div>

      {/* OPERATIONS DISPATCH & LEAD QUEUE */}
      {(teamRole === 'operations' || teamRole === 'admin' || teamRole === 'director') && (
        <Card className="bg-[#16201C] border-white/10 p-6 rounded-2xl shadow-sm">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-6">
            <div>
              <h2 className="text-lg font-semibold text-[#FAF9F6]">Operational Dispatch</h2>
              <p className="text-xs text-[#E4B169] uppercase tracking-widest font-semibold">
                Unassigned Lead Queue ({dynamicStats?.unassignedLeads ?? 0})
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSelectSection('inquiries')}
              className="rounded-lg bg-[#101714] border-white/15 text-[#FAF9F6] hover:bg-white/10 text-xs font-semibold"
            >
              View All Leads ({dynamicStats?.activeInquiries ?? 0}) <ChevronRight className="w-3.5 h-3.5 ml-1.5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(dynamicStats?.recentInquiries || [])
              .filter((inq) => !inq.assignedTo)
              .slice(0, 3)
              .map((inq) => (
                <div
                  key={inq.id}
                  className="p-4 rounded-xl bg-[#101714] border border-white/10 hover:border-[#C68B3C]/40 transition-colors group flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex justify-between items-start">
                      <Badge className="bg-[#C68B3C]/15 text-[#E4B169] border-none px-2 py-0.5 rounded text-[9px] font-semibold uppercase">
                        Unassigned
                      </Badge>
                      <span className="text-[10px] text-white/60 font-mono">
                        {new Date(inq.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#FAF9F6] group-hover:text-[#E4B169] transition-colors">
                      {inq.customerName}
                    </h3>
                    <p className="text-xs text-white/60 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 text-[#E4B169]" />
                      <span>
                        {inq.destination} • {inq.duration} Days
                      </span>
                    </p>
                  </div>

                  <Button
                    size="sm"
                    onClick={() => onSelectSection('inquiries')}
                    className="mt-4 w-full rounded-lg bg-[#163D32] text-[#FAF9F6] hover:bg-[#1E4F41] transition-colors text-xs font-semibold h-9"
                  >
                    Assign Agent
                  </Button>
                </div>
              ))}

            {(dynamicStats?.recentInquiries || []).filter((inq) => !inq.assignedTo).length === 0 && (
              <div className="col-span-full py-10 text-center bg-[#101714] border border-dashed border-white/10 rounded-xl">
                <Sparkles className="w-6 h-6 text-emerald-400/50 mx-auto mb-2" />
                <p className="text-white/55 text-xs font-semibold uppercase tracking-wider">All leads currently assigned</p>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* REAL NEON REVENUE TELEMETRY & LIVE EVENT STREAM */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Real Database Revenue Chart */}
        <Card className="lg:col-span-8 bg-[#16201C] border-white/10 p-6 rounded-2xl shadow-sm">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div>
              <h2 className="text-lg font-semibold text-[#FAF9F6]">Live Revenue Telemetry</h2>
              <p className="text-xs text-white/65 uppercase tracking-widest font-semibold">
                Neon DB Booking Volume • {selectedChartPeriod}: ₹{periodSum.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="flex gap-1.5 p-1 rounded-lg bg-[#101714] border border-white/10 text-[10px] font-semibold">
              {(['Daily', 'Weekly', 'Monthly'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => onChangeChartPeriod(period)}
                  className={cn(
                    'px-3 py-1.5 rounded-md transition-colors',
                    selectedChartPeriod === period ? 'bg-[#C68B3C] text-[#101714] font-bold' : 'text-white/70 hover:text-white'
                  )}
                >
                  {period}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto pb-2 custom-scrollbar">
            <div className="min-w-[320px] sm:min-w-0 h-[200px] sm:h-[240px] w-full flex items-end gap-1.5 sm:gap-2 relative px-1 sm:px-2 pt-6">
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none opacity-20">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="w-full h-px bg-white/20" />
                ))}
              </div>

              {activeSeries.length > 0 ? (
                activeSeries.map((bucket) => {
                  const pct = bucket.value > 0
                    ? Math.max(12, Math.min(100, Math.round((bucket.value / maxSeriesVal) * 95)))
                    : 6;
                  return (
                    <div key={bucket.label} className="flex-1 flex flex-col items-center gap-2 group/bar">
                      <div className="w-full relative h-[150px] sm:h-[180px] flex items-end">
                        <div
                          className={cn(
                            'w-full rounded-t-md transition-all duration-300',
                            bucket.isCurrent
                              ? 'bg-[#C68B3C]'
                              : bucket.value > 0
                                ? 'bg-[#C68B3C]/45 group-hover/bar:bg-[#C68B3C]/75'
                                : 'bg-white/[0.08] group-hover/bar:bg-white/15'
                          )}
                          style={{ height: `${pct}%` }}
                        >
                          <div className="absolute -top-7 left-1/2 -translate-x-1/2 opacity-0 group-hover/bar:opacity-100 transition-opacity bg-[#C68B3C] text-[#101714] font-bold text-[10px] px-2 py-0.5 rounded shadow whitespace-nowrap z-20 pointer-events-none">
                            ₹{bucket.value.toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cn(
                          'text-[9px] font-semibold uppercase truncate max-w-full text-center',
                          bucket.isCurrent ? 'text-[#E4B169] font-bold' : 'text-white/60'
                        )}
                      >
                        {bucket.label}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-white/65 font-mono">
                  Loading Neon revenue series...
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between text-[10px] text-white/65 gap-2">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C68B3C]" /> Current Period
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C68B3C]/45" /> Recorded Bookings
              </span>
            </div>
            <span className="font-mono text-emerald-300">
              Synced: {dynamicStats?.syncedAt ? new Date(dynamicStats.syncedAt).toLocaleTimeString('en-IN') : 'Live'}
            </span>
          </div>
        </Card>

        {/* Live System Activity Feed */}
        <Card className="lg:col-span-4 bg-[#16201C] border-white/10 p-6 rounded-2xl shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold text-[#FAF9F6]">Live Event Stream</h2>
              <p className="text-xs text-[#E4B169] uppercase tracking-widest font-semibold">Real-time Socket Feed</p>
            </div>
            <div className="w-2 h-2 rounded-full bg-emerald-400" />
          </div>

          <div className="space-y-3 flex-1 overflow-y-auto max-h-[300px] pr-1 custom-scrollbar">
            {systemEvents.length > 0 ? (
              systemEvents.slice(0, 8).map((event, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded-xl bg-[#101714] border border-white/10 hover:border-[#C68B3C]/30 transition-colors flex items-start gap-3"
                >
                  <div className="w-7 h-7 rounded-lg bg-[#C68B3C]/15 border border-[#C68B3C]/25 flex items-center justify-center shrink-0 text-[#E4B169] mt-0.5">
                    {event.type === 'CREATE' ? <Package className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[#FAF9F6] font-medium truncate">{event.message}</p>
                    <p className="text-[11px] text-white/70 font-mono mt-0.5">
                      {new Date(event.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center text-white/70 space-y-2">
                <Sparkles className="w-6 h-6 text-[#E4B169]/80" />
                <p className="text-xs font-mono">Listening for live dispatch events...</p>
              </div>
            )}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSelectSection('audit_logs')}
            className="mt-4 w-full rounded-lg bg-[#101714] border border-white/10 text-[10px] font-semibold uppercase tracking-wider text-white/70 hover:text-white"
          >
            Inspect Full Audit Log
          </Button>
        </Card>
      </div>
    </div>
  );
}
