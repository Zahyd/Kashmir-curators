import React from 'react';
import { MapPin, CheckCircle2, Compass } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ItineraryDayItem {
  day: number;
  title: string;
  description: string;
  location?: string | null;
  highlights?: string[];
  stayNote?: string | null;
}

interface ItineraryTimelineProps {
  days: ItineraryDayItem[];
  className?: string;
}

export const ItineraryTimeline: React.FC<ItineraryTimelineProps> = ({ days, className }) => {
  if (!days || days.length === 0) {
    return (
      <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)]/50 p-5 text-xs text-[var(--dds-ink-muted)]">
        Detailed day-by-day routing will be confirmed in your personalized itinerary voucher.
      </div>
    );
  }

  return (
    <ol className={cn('relative space-y-4 before:absolute before:left-[15px] before:top-3 before:bottom-3 before:w-px before:bg-[var(--dds-border-strong)]', className)}>
      {days.map((item, idx) => (
        <li key={`${item.day}-${idx}`} className="relative pl-11">
          <span
            aria-hidden="true"
            className="absolute left-0 top-1 w-8 h-8 rounded-full bg-[var(--dds-bg-surface)] border border-[var(--dds-brand-primary)] text-[var(--dds-brand-primary)] font-mono text-xs font-bold flex items-center justify-center shadow-xs"
          >
            {item.day || idx + 1}
          </span>

          <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm sm:text-base font-semibold text-[var(--dds-ink-primary)]">
                {item.title}
              </h4>
              {item.location && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--dds-accent-saffron-ink)] bg-[var(--dds-accent-saffron-soft)] px-2.5 py-0.5 rounded-md">
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  {item.location}
                </span>
              )}
            </div>

            {item.description && (
              <p className="text-xs sm:text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
                {item.description}
              </p>
            )}

            {item.highlights && item.highlights.length > 0 && (
              <ul className="flex flex-wrap gap-2 pt-1">
                {item.highlights.map((hl) => (
                  <li
                    key={hl}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--dds-ink-muted)] bg-[var(--dds-bg-subtle)] px-2.5 py-1 rounded-md"
                  >
                    <CheckCircle2 className="w-3 h-3 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                    {hl}
                  </li>
                ))}
              </ul>
            )}

            {item.stayNote && (
              <p className="text-[11px] text-[var(--dds-ink-muted)] pt-2 border-t dds-hairline inline-flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                <span>Overnight / Operations: {item.stayNote}</span>
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
};
