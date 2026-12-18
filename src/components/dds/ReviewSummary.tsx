import React from 'react';
import { Star, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ReviewItem {
  id: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt?: string | null;
  verifiedBooking?: boolean;
}

interface ReviewSummaryProps {
  rating: number | null;
  reviewCount: number;
  reviews?: ReviewItem[];
  className?: string;
  compact?: boolean;
}

export const ReviewSummary: React.FC<ReviewSummaryProps> = ({
  rating,
  reviewCount,
  reviews = [],
  className,
  compact = false,
}) => {
  const hasVerifiedScore = typeof rating === 'number' && rating > 0 && reviewCount > 0;

  if (compact) {
    return hasVerifiedScore ? (
      <span className={cn('inline-flex items-center gap-1 text-xs font-medium text-[var(--dds-ink-primary)]', className)}>
        <Star className="w-3.5 h-3.5 fill-[#C68B3C] text-[#C68B3C]" aria-hidden="true" />
        <span className="font-mono font-semibold tabular-nums">{rating.toFixed(1)}</span>
        <span className="text-[var(--dds-ink-muted)]">({reviewCount})</span>
      </span>
    ) : (
      <span className={cn('text-xs font-medium text-[var(--dds-ink-muted)]', className)}>
        Verified Partner
      </span>
    );
  }

  return (
    <section
      aria-label="Verified guest reviews"
      className={cn('rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-6 space-y-5', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b dds-hairline pb-4">
        <div>
          <h3 className="text-base font-semibold text-[var(--dds-ink-primary)]">Guest Reviews</h3>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5">
            Feedback is linked only to completed, verified bookings.
          </p>
        </div>

        {hasVerifiedScore ? (
          <div className="flex items-center gap-2.5 bg-[var(--dds-bg-subtle)] px-3.5 py-2 rounded-lg">
            <Star className="w-4 h-4 fill-[#C68B3C] text-[#C68B3C]" aria-hidden="true" />
            <span className="font-mono text-lg font-bold text-[var(--dds-ink-primary)] tabular-nums">
              {rating.toFixed(1)}
            </span>
            <span className="text-xs text-[var(--dds-ink-muted)]">
              from {reviewCount} verified {reviewCount === 1 ? 'review' : 'reviews'}
            </span>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--dds-brand-primary)] bg-[var(--dds-brand-primary-soft)] px-3 py-1.5 rounded-md">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Verified operator · Awaiting first guest reviews
          </span>
        )}
      </div>

      {reviews.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reviews.map((rev) => (
            <article key={rev.id} className="rounded-lg border dds-hairline bg-[var(--dds-bg-canvas)] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--dds-ink-primary)]">{rev.authorName}</span>
                <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[var(--dds-ink-primary)]">
                  <Star className="w-3 h-3 fill-[#C68B3C] text-[#C68B3C]" aria-hidden="true" />
                  {rev.rating.toFixed(1)}
                </span>
              </div>
              <p className="text-xs text-[var(--dds-ink-secondary)] leading-relaxed">{rev.comment}</p>
              {rev.verifiedBooking && (
                <p className="text-[11px] text-[var(--dds-status-success)] font-medium">
                  Confirmed stay/journey guest
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
          No guest review text has been published for this listing yet. Operator verification and registration details remain displayed transparently above.
        </p>
      )}
    </section>
  );
};
