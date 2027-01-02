import { Eye, EyeOff } from 'lucide-react';

interface QuoteViewBadgeProps {
  quoteViewCount?: number | null;
  quoteFirstViewedAt?: string | null;
  quoteLastViewedAt?: string | null;
  stage?: string | null;
  className?: string;
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function formatIst(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

/**
 * Honest server-recorded quote-open telemetry badge for sales & B2B agent desks.
 * Never fabricates opens; preview bots and internal viewers are excluded server-side.
 */
export function QuoteViewBadge({
  quoteViewCount,
  quoteFirstViewedAt,
  quoteLastViewedAt,
  stage,
  className,
}: QuoteViewBadgeProps) {
  const count = Number(quoteViewCount || 0);
  const normalizedStage = String(stage || '').toUpperCase();

  if (count > 0) {
    const title = `First opened: ${formatIst(quoteFirstViewedAt)} IST • Last opened: ${formatIst(quoteLastViewedAt)} IST`;
    return (
      <span
        title={title}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 ${className || ''}`}
      >
        <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>
          Opened {count}×{quoteLastViewedAt ? ` · ${formatRelativeTime(quoteLastViewedAt)}` : ''}
        </span>
      </span>
    );
  }

  if (normalizedStage === 'QUOTE_SENT' || normalizedStage === 'QUOTED') {
    return (
      <span
        title="Customer has not opened the shared itinerary link yet."
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20 ${className || ''}`}
      >
        <EyeOff className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Not opened yet</span>
      </span>
    );
  }

  return null;
}
