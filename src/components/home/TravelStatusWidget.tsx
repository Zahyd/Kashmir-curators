import { Link } from 'react-router-dom';
import { ShieldCheck, ArrowRight, Snowflake, Sun, Cloud } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';

const FALLBACK_CORRIDORS = [
  { location: 'NH-44 & Srinagar SXR', status: 'Open', severity: 'NORMAL', message: 'Airport expressway & Dal Lake circuits clear for all vehicles.' },
  { location: 'Gulmarg Gondola Ph 1 & 2', status: 'Open', severity: 'NORMAL', message: 'Cable car operating on schedule; 4x4 snow chains ready at Tangmarg.' },
  { location: 'Pahalgam Lidder Circuit', status: 'Open', severity: 'NORMAL', message: 'Aru, Betaab & Chandanwari routes verified safe for tourist transit.' },
  { location: 'Sonamarg & Zojila Pass', status: 'Caution', severity: 'WARNING', message: 'High-altitude window active; escorted 4x4 movement recommended.' },
  { location: 'Doodhpathri Meadows', status: 'Open', severity: 'NORMAL', message: 'Smooth tarmac corridor from Srinagar; serene zero-crowd conditions.' },
];

export default function TravelStatusWidget() {
  const { advisories, weatherAlerts } = useLandingPageContent();

  const corridors =
    Array.isArray(advisories) && advisories.length > 0 ? advisories.slice(0, 5) : FALLBACK_CORRIDORS;

  return (
    <section className="py-12 md:py-16 bg-white dark:bg-[#05080a] border-b border-[var(--dds-border-strong)] relative overflow-hidden transition-colors">
      <div className="container mx-auto px-4 sm:px-6 max-w-7xl">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 mb-8">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/25 text-[var(--dds-accent-saffron-ink)] text-[10px] font-bold uppercase tracking-widest mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
              <span>Ground Operations Telemetry</span>
            </div>
            <h2 className="font-display text-2xl md:text-3xl font-bold text-[var(--dds-ink-primary)] tracking-tight">
              Live Kashmir Corridor &amp; Weather Radar
            </h2>
            <p className="text-xs sm:text-sm text-[#4A5568] dark:text-white/60 mt-1">
              Real-time highway clearance, Gondola status, and valley temperatures synced directly from our Srinagar dispatch desk.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {Array.isArray(weatherAlerts) &&
              weatherAlerts.slice(0, 3).map((w) => (
                <div
                  key={w.destination}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F8F8F9] dark:bg-white/[0.05] border border-[var(--dds-border-strong)] text-[11px] font-bold text-[var(--dds-ink-primary)]/90"
                  title={w.marketingHook}
                >
                  {w.isSnowing ? (
                    <Snowflake className="w-3.5 h-3.5 text-sky-500" />
                  ) : w.temperature > 15 ? (
                    <Sun className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{w.destination}</span>
                  <span className="font-mono text-[var(--dds-accent-saffron-ink)]">{w.temperature}°C</span>
                </div>
              ))}

            <Link to="/travel-status">
              <Button
                variant="outline"
                className="border-slate-200 dark:border-white/15 hover:border-amber-400/50 text-[var(--dds-ink-primary)] bg-[var(--dds-bg-surface)] font-bold text-xs uppercase tracking-wider rounded-xl h-10 px-4 shadow-sm"
              >
                <span>Full Valley Radar</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1.5 text-[var(--dds-accent-saffron-ink)]" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Live Corridors Status Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {corridors.map((c: any, i: number) => {
            const isCaution = c.severity === 'WARNING' || c.status === 'Caution';
            const isClosed =
              c.severity === 'CRITICAL_EMERGENCY' || c.severity === 'SEVERE' || c.status === 'Closed';
            return (
              <Link
                key={c.id || c.location || i}
                to="/travel-status"
                className="p-4 rounded-2xl bg-[#F8F8F9] dark:bg-[#0a0f14] border border-[var(--dds-border-strong)] hover:border-amber-400/40 hover:shadow-md transition-all block"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-[var(--dds-ink-primary)] truncate">
                    {c.location}
                  </span>
                  <Badge
                    className={`text-[9px] uppercase font-bold tracking-wider flex items-center gap-1 shrink-0 ${
                      isClosed
                        ? 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-900/40'
                        : isCaution
                        ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-[#E4B169] dark:border-amber-900/40'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900/40'
                    }`}
                  >
                    {!isClosed && !isCaution && (
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                      </span>
                    )}
                    <span>{c.status || 'Open'}</span>
                  </Badge>
                </div>
                <p className="text-[11px] text-[#4A5568] dark:text-white/60 line-clamp-2 leading-relaxed">
                  {c.message || 'Pass clear and accessible for tourist light motor vehicles.'}
                </p>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
