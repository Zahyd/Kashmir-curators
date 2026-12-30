import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Phone,
  Clock,
  RefreshCw,
  AlertCircle,
  Snowflake,
  Car,
  Mountain,
  Plane,
  Search,
  Sparkles,
  Compass,
  ArrowUpRight,
  Info,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import {
  PublicMarketplaceShell,
  PageHeader,
  StatusBadge,
  LoadingSkeleton,
  ErrorState,
  EmptyState,
} from '@/components/dds';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { DestinationIntelligencePanel } from '@/modules/intelligence/DestinationIntelligencePanel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import TripSafetyCardModal from '@/components/common/TripSafetyCardModal';
import { cn } from '@/lib/utils';

interface Advisory {
  id: string;
  location: string;
  status: string;
  message: string;
  severity: string;
  category?: string;
  corridors?: string;
  source?: string;
  sourceUrl?: string;
  validFrom?: string;
  validUntil?: string;
  recommendedAction?: string | null;
  isVerified?: boolean;
  emergencyModeActive?: boolean;
  lastUpdated?: string;
  updatedAt?: string;
}

const FILTER_OPTIONS = [
  { id: 'ALL', label: 'All Corridors' },
  { id: 'NORMAL', label: 'Open / Normal' },
  { id: 'CAUTION', label: 'Caution' },
  { id: 'CRITICAL', label: 'Restricted / Closed' },
] as const;

export default function TravelStatusPage() {
  const [advisories, setAdvisories] = useState<Advisory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [filterSeverity, setFilterSeverity] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [emergencyActive, setEmergencyActive] = useState(false);
  const [lookupToken, setLookupToken] = useState('');
  const [selectedSafetyToken, setSelectedSafetyToken] = useState<string | null>(null);
  const [conditionTown, setConditionTown] = useState<'Srinagar' | 'Gulmarg' | 'Pahalgam'>('Srinagar');

  const fetchAdvisories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/advisories`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Advisory service returned ${res.status}`);
      }
      const data = await res.json();
      const rows = (Array.isArray(data) ? data : data?.advisories || []) as Advisory[];
      setAdvisories(rows);
      setEmergencyActive(
        rows.some((a) => a.emergencyModeActive || String(a.severity || '').toUpperCase() === 'CRITICAL_EMERGENCY')
      );
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      console.error('Failed to fetch advisories:', err);
      setAdvisories([]);
      setEmergencyActive(false);
      setError('Could not retrieve verified advisories right now. Treat route conditions as unknown until verified.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAdvisories();

    const socket = io(SOCKET_URL, DEFAULT_SOCKET_OPTIONS);
    const refresh = () => void fetchAdvisories();
    socket.on('advisory-created', refresh);
    socket.on('advisory-updated', refresh);
    socket.on('emergency-mode-toggled', refresh);

    return () => {
      socket.disconnect();
    };
  }, [fetchAdvisories]);

  const filteredAdvisories = advisories.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.location.toLowerCase().includes(q) ||
      item.message.toLowerCase().includes(q) ||
      (item.source || '').toLowerCase().includes(q);
    if (!matchesSearch) return false;
    const sev = String(item.severity || '').toUpperCase();
    const st = String(item.status || '').toUpperCase();
    if (filterSeverity === 'ALL') return true;
    if (filterSeverity === 'CRITICAL') {
      return sev === 'CRITICAL_EMERGENCY' || sev === 'SEVERE' || st === 'CLOSED' || st === 'RESTRICTED';
    }
    if (filterSeverity === 'CAUTION') {
      return sev === 'WARNING' || sev === 'ADVISORY' || st === 'CAUTION';
    }
    if (filterSeverity === 'NORMAL') {
      return sev === 'NORMAL' || st === 'OPEN';
    }
    return true;
  });

  const getSeverityProps = (advisory: Advisory) => {
    if (advisory.isVerified === false) {
      return { label: 'Unverified', tone: 'neutral' as const };
    }
    const sev = String(advisory.severity || '').toUpperCase();
    const st = String(advisory.status || '').toUpperCase();
    if (sev === 'CRITICAL_EMERGENCY' || st === 'CLOSED') {
      return { label: 'Critical / Closed', tone: 'danger' as const };
    }
    if (sev === 'SEVERE' || st === 'RESTRICTED') {
      return { label: 'Restricted', tone: 'danger' as const };
    }
    if (sev === 'WARNING' || sev === 'ADVISORY' || st === 'CAUTION') {
      return { label: 'Caution Advised', tone: 'warning' as const };
    }
    if (st === 'OPEN') {
      return { label: 'Verified Open', tone: 'success' as const };
    }
    return { label: advisory.status || 'Reported', tone: 'neutral' as const };
  };

  const helplines = [
    {
      label: 'Emergency Response (Police / Fire / Ambulance)',
      detail: '112 · National Unified Helpline',
      href: 'tel:112',
      badge: '112',
      tone: 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)]',
    },
    {
      label: 'J&K Tourist Police (Srinagar)',
      detail: '+91 194 245 2224',
      href: 'tel:+911942452224',
      icon: Phone,
      tone: 'bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)]',
    },
    {
      label: 'SDRF Disaster Rescue Control Room',
      detail: '+91 194 245 5113',
      href: 'tel:+911942455113',
      icon: ShieldCheck,
      tone: 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]',
    },
    {
      label: 'Gulmarg Gondola Helpline',
      detail: '+91 1954 254 477',
      href: 'tel:+911954254477',
      icon: Mountain,
      tone: 'bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)]',
    },
    {
      label: 'Srinagar International Airport (SXR)',
      detail: '+91 194 230 3000',
      href: 'tel:+911942303000',
      icon: Plane,
      tone: 'bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]',
    },
    {
      label: `${BRAND_CONFIG.name} Support Desk`,
      detail: BRAND_CONFIG.supportPhoneDisplay,
      href: `tel:${BRAND_CONFIG.supportPhoneE164.replace(/\s+/g, '')}`,
      icon: Sparkles,
      tone: 'bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)]',
    },
  ];

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`Verified Transit & Destination Status | ${BRAND_CONFIG.name}`}
        description="Verified Kashmir road advisories, mountain-pass updates, airport connectivity, seasonal climate baselines, and emergency support contacts."
      />

      <div className="kc-wrap py-8 sm:py-12 space-y-8">
        <PageHeader
          eyebrow="Official Kashmir Travel Radar"
          title="Verified transit & destination status"
          description="Live operations-verified road advisories, pass restrictions, and emergency contacts. Routes without a verified bulletin are never marked open or safe."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {lastSyncedAt && (
                <span className="text-[11px] font-mono text-[var(--dds-ink-muted)] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--dds-bg-subtle)] border dds-hairline">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  Checked {new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void fetchAdvisories()}
                disabled={loading}
                className="h-9 rounded-xl dds-hairline gap-1.5 text-xs font-semibold"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} aria-hidden="true" />
                <span>Refresh</span>
              </Button>
            </div>
          }
        />

        {emergencyActive && (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--dds-status-danger)] bg-[var(--dds-status-danger-bg)] p-5 flex items-start gap-3.5"
          >
            <AlertCircle className="w-5 h-5 text-[var(--dds-status-danger)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[var(--dds-status-danger)] uppercase tracking-wide">
                Active emergency transit advisory in effect
              </h2>
              <p className="text-xs sm:text-sm text-[var(--dds-ink-primary)] leading-relaxed">
                High-priority transit restrictions are published for selected corridors. Confirm clearance with dispatch or contact the official helplines below before travelling.
              </p>
            </div>
          </div>
        )}

        {/* Digital Trip Safety Card Lookup */}
        <section
          aria-label="Digital trip safety card lookup"
          className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 shadow-[var(--dds-shadow-flat)]"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)]">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Traveller Safety Protocol</span>
              </p>
              <h2 className="text-lg sm:text-xl font-semibold text-[var(--dds-ink-primary)]">
                Shareable Digital Trip Safety Card
              </h2>
              <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)] max-w-2xl">
                Open your booking safety card for assigned driver details, stay contacts, and emergency dispatch numbers.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!lookupToken.trim()) {
                  toast.error('Please enter a booking ID or share token.');
                  return;
                }
                setSelectedSafetyToken(lookupToken.trim());
              }}
              className="flex flex-col sm:flex-row w-full lg:w-auto items-stretch sm:items-center gap-2.5"
            >
              <Input
                placeholder="Enter Booking ID or Share Token…"
                aria-label="Booking ID or share token"
                value={lookupToken}
                onChange={(e) => setLookupToken(e.target.value)}
                className="h-11 w-full sm:w-72 rounded-xl bg-[var(--dds-bg-canvas)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] placeholder:text-[var(--dds-ink-muted)] text-xs sm:text-sm"
              />
              <Button
                type="submit"
                className="h-11 px-5 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs sm:text-sm shrink-0"
              >
                View Safety Card
              </Button>
            </form>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Live Advisories */}
          <div className="lg:col-span-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter advisories by severity">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={filterSeverity === opt.id}
                    onClick={() => setFilterSeverity(opt.id)}
                    className={cn(
                      'min-h-[38px] px-3.5 rounded-full border text-xs font-semibold transition-colors dds-focus-ring',
                      filterSeverity === opt.id
                        ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                        : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[var(--dds-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search corridor or pass…"
                  aria-label="Search corridor advisories"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-10 pl-9 rounded-xl bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] placeholder:text-[var(--dds-ink-muted)] text-xs"
                />
              </div>
            </div>

            {loading ? (
              <LoadingSkeleton variant="cards" rows={4} label="Loading verified advisories…" />
            ) : error ? (
              <ErrorState
                title="Unable to verify current route advisories"
                message={error}
                onRetry={() => void fetchAdvisories()}
              />
            ) : filteredAdvisories.length === 0 ? (
              <EmptyState
                icon={<Compass className="w-5 h-5" aria-hidden="true" />}
                title={advisories.length === 0 ? 'No published advisories right now' : 'No advisories match your filter'}
                description={
                  advisories.length === 0
                    ? 'No verified bulletins were returned by the operations feed. Confirm mountain-pass conditions with dispatch or the helplines before departure.'
                    : 'Clear the search or select All Corridors to see every published bulletin.'
                }
                actionLabel={advisories.length > 0 ? 'Show all corridors' : undefined}
                onAction={
                  advisories.length > 0
                    ? () => {
                        setFilterSeverity('ALL');
                        setSearchQuery('');
                      }
                    : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredAdvisories.map((advisory) => {
                  const badge = getSeverityProps(advisory);
                  const stamp = advisory.lastUpdated || advisory.updatedAt;
                  const CategoryIcon =
                    advisory.category === 'FLIGHT_AIRPORT'
                      ? Plane
                      : advisory.category === 'DESTINATION_RESTRICTION'
                        ? Mountain
                        : advisory.category === 'WEATHER_SNOW'
                          ? Snowflake
                          : Car;

                  return (
                    <article
                      key={advisory.id}
                      className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 space-y-3.5 flex flex-col justify-between shadow-[var(--dds-shadow-flat)]"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="w-10 h-10 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline flex items-center justify-center shrink-0 text-[var(--dds-brand-primary)]">
                              <CategoryIcon className="w-5 h-5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <h3 className="text-sm sm:text-base font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                                <span className="truncate">{advisory.location}</span>
                                {advisory.isVerified !== false && (
                                  <ShieldCheck className="w-4 h-4 text-[var(--dds-status-success)] shrink-0" aria-label="Verified bulletin" />
                                )}
                              </h3>
                              <p className="text-[11px] font-mono text-[var(--dds-ink-muted)] mt-0.5 truncate">
                                {advisory.source || 'Source not listed'}
                              </p>
                            </div>
                          </div>
                          <StatusBadge status={advisory.status} label={badge.label} tone={badge.tone} />
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold">
                            Reported conditions
                          </p>
                          <p className="text-xs sm:text-sm text-[var(--dds-ink-secondary)] leading-relaxed bg-[var(--dds-bg-subtle)] p-3 rounded-xl border dds-hairline">
                            {advisory.message}
                          </p>
                        </div>

                        {advisory.recommendedAction && (
                          <p className="text-xs text-[var(--dds-ink-primary)] bg-[var(--dds-accent-saffron-soft)] border border-[var(--dds-accent-saffron)]/30 p-3 rounded-xl leading-relaxed">
                            <strong className="text-[var(--dds-accent-saffron-ink)]">Recommended action:</strong>{' '}
                            {advisory.recommendedAction}
                          </p>
                        )}
                      </div>

                      <div className="pt-2.5 border-t dds-hairline flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--dds-ink-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Info className="w-3.5 h-3.5" aria-hidden="true" />
                          {advisory.isVerified === false ? 'Unverified notice' : 'Operations verified'}
                        </span>
                        {stamp && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {new Date(stamp).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 4 cols: Seasonal Climate Baseline & Quick Actions */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Select destination climate baseline">
                {(['Srinagar', 'Gulmarg', 'Pahalgam'] as const).map((town) => (
                  <button
                    key={town}
                    type="button"
                    aria-pressed={conditionTown === town}
                    onClick={() => setConditionTown(town)}
                    className={cn(
                      'min-h-[36px] px-3 rounded-full border text-xs font-semibold transition-colors dds-focus-ring',
                      conditionTown === town
                        ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                        : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                    )}
                  >
                    {town}
                  </button>
                ))}
              </div>
              <DestinationIntelligencePanel destination={conditionTown} />
            </div>

            <div className="rounded-2xl border dds-hairline bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] p-5 space-y-3">
              <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#f3d8a7] font-semibold">
                Booking Continuity
              </p>
              <h3 className="text-base font-semibold">Disruption support &amp; rescheduling</h3>
              <p className="text-xs text-white/80 leading-relaxed">
                Eligible bookings impacted by verified road closures or severe advisories can request rescheduling or alternate accommodation through operations.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  to="/profile?tab=updates"
                  className="h-9 px-3.5 rounded-xl bg-[#f8f7f4] text-[#0b3028] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#efe0c5] transition-colors"
                >
                  <span>My Trip Updates</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
                <Link
                  to="/community"
                  className="h-9 px-3.5 rounded-xl border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-white/10 transition-colors"
                >
                  <span>North Kashmir</span>
                </Link>
              </div>
            </div>
          </aside>
        </div>

        {/* Official Helplines */}
        <section
          aria-labelledby="helplines-heading"
          className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-6 sm:p-8 space-y-6"
        >
          <div className="max-w-xl space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              24/7 Assistance Directory
            </p>
            <h2 id="helplines-heading" className="text-xl sm:text-2xl font-semibold text-[var(--dds-ink-primary)]">
              Official Kashmir Tourist Helplines
            </h2>
            <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)]">
              Direct contact numbers for emergency dispatch, tourist police, airport transit, and operations support.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {helplines.map((line) => {
              const Icon = line.icon;
              return (
                <a
                  key={line.label}
                  href={line.href}
                  className="flex items-center gap-3.5 p-4 rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] hover:border-[var(--dds-border-strong)] hover:bg-[var(--dds-bg-subtle)] transition-colors"
                >
                  <span className={cn('w-11 h-11 rounded-xl flex items-center justify-center shrink-0 font-bold text-sm', line.tone)}>
                    {Icon ? <Icon className="w-5 h-5" aria-hidden="true" /> : line.badge}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[var(--dds-ink-primary)] leading-snug">
                      {line.label}
                    </p>
                    <p className="text-xs font-mono text-[var(--dds-ink-muted)] mt-0.5 truncate">{line.detail}</p>
                  </div>
                </a>
              );
            })}
          </div>
        </section>
      </div>

      {selectedSafetyToken && (
        <TripSafetyCardModal
          shareToken={selectedSafetyToken}
          isOpen={Boolean(selectedSafetyToken)}
          onClose={() => setSelectedSafetyToken(null)}
        />
      )}
    </PublicMarketplaceShell>
  );
}
