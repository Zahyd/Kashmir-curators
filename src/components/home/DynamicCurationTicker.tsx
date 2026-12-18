import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Compass, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';

interface CuratedTickerItem {
  id: string;
  message: string;
  time: string;
  type: 'booking' | 'curation' | 'advisory' | 'warning';
  href?: string;
}

function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return 'Live';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export default function DynamicCurationTicker() {
  const { ticker, recentBookings, advisories } = useLandingPageContent();

  const items = useMemo<CuratedTickerItem[]>(() => {
    const liveFeed: CuratedTickerItem[] = [];

    // 1. Live anonymized guest bookings & inquiry curations from PostgreSQL + Socket.IO
    if (Array.isArray(recentBookings) && recentBookings.length > 0) {
      recentBookings.slice(0, 4).forEach((entry) => {
        liveFeed.push({
          id: `booking-${entry.id}`,
          message: entry.details ? `${entry.message} (${entry.details})` : entry.message,
          time: formatRelativeTime(entry.createdAt),
          type: 'booking',
        });
      });
    }

    // 2. Live travel advisories from PostgreSQL + Socket.IO
    if (Array.isArray(advisories) && advisories.length > 0) {
      advisories.slice(0, 4).forEach((adv) => {
        const isWarn = adv.severity === 'WARNING' || adv.severity === 'SEVERE' || adv.severity === 'CRITICAL_EMERGENCY';
        liveFeed.push({
          id: `adv-${adv.id}`,
          message: `${adv.location}: ${adv.status} — ${adv.message}`,
          time: formatRelativeTime(adv.lastUpdated),
          type: isWarn ? 'warning' : 'advisory',
          href: '/travel-status',
        });
      });
    }

    if (liveFeed.length > 0) {
      return liveFeed;
    }

    // 3. CMS / system fallback only when DB feeds have zero records
    const cmsAnnouncements: string[] = Array.isArray(ticker?.announcements) ? ticker.announcements : [];
    return cmsAnnouncements.map((msg, idx) => ({
      id: `cms-${idx}`,
      message: msg,
      time: 'Verified',
      type: idx % 2 === 0 ? 'curation' : 'advisory',
      href: '/travel-status',
    }));
  }, [recentBookings, advisories, ticker?.announcements]);

  if (ticker?.isEnabled === false || items.length === 0) {
    return null;
  }

  const speed = ticker?.speed || 35;

  return (
    <div className="w-full bg-[var(--dds-bg-surface)] border-y border-[var(--dds-border-strong)] py-3.5 overflow-hidden relative z-20 shadow-sm transition-colors">
      {/* Live Dispatch Pill */}
      <div className="hidden md:flex items-center gap-2 absolute left-4 top-1/2 -translate-y-1/2 z-20 px-3 py-1 rounded-full bg-[#111439] dark:bg-amber-400 text-white dark:text-black text-[9px] font-mono font-bold uppercase tracking-widest shadow-md">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 dark:bg-black animate-pulse" />
        <span>{ticker?.badgeText || 'LIVE OS FEED'}</span>
      </div>

      {/* Decorative side fades */}
      <div className="absolute left-0 top-0 bottom-0 w-24 md:w-44 bg-gradient-to-r from-white dark:from-[#070b0e] via-white/80 dark:via-[#070b0e]/80 to-transparent z-10 pointer-events-none" />
      <div className="absolute right-0 top-0 bottom-0 w-24 bg-gradient-to-l from-white dark:from-[#070b0e] to-transparent z-10 pointer-events-none" />

      <style>{`
        @keyframes marquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .animate-marquee {
          animation: marquee ${speed}s linear infinite;
        }
        .animate-marquee:hover {
          animation-play-state: paused;
        }
      `}</style>

      <div className="flex w-max animate-marquee whitespace-nowrap gap-14 items-center">
        {[...items, ...items].map((item, idx) => {
          const content = (
            <div className="inline-flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-[#4A5568] dark:text-white/60 hover:text-[#111439] dark:hover:text-white transition-colors duration-300">
              {item.type === 'booking' && <ShieldCheck className="w-4 h-4 text-[var(--dds-status-success)] shrink-0" />}
              {item.type === 'curation' && <Sparkles className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] animate-pulse shrink-0" />}
              {item.type === 'advisory' && <Compass className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />}
              {item.type === 'warning' && <AlertTriangle className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0" />}

              <span className="text-[var(--dds-ink-primary)] font-bold">{item.message}</span>
              <span className="text-[9px] font-mono font-semibold text-[var(--dds-ink-muted)] bg-slate-100 dark:bg-white/10 border border-[var(--dds-border-strong)] px-2.5 py-0.5 rounded-full tabular-nums">
                {item.time}
              </span>
            </div>
          );

          return item.href ? (
            <Link key={`${item.id}-${idx}`} to={item.href}>
              {content}
            </Link>
          ) : (
            <div key={`${item.id}-${idx}`} className="cursor-default">
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
