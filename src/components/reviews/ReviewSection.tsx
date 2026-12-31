import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquare, ShieldCheck, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { API_BASE_URL } from '@/lib/api';

export type ReviewEntityType = 'HOTEL' | 'PACKAGE' | 'CAB' | 'DRIVER' | 'VENDOR_LISTING';

export interface PublishedReviewItem {
  id: string;
  entityType?: ReviewEntityType;
  itemId?: string;
  userName: string;
  rating: number;
  comment?: string;
  text?: string;
  tripType?: string | null;
  helpful?: number;
  verifiedBooking?: boolean;
  isVerified?: boolean;
  createdAt?: string;
  date?: string;
}

interface ReviewSummaryPayload {
  averageRating: number | null;
  reviewCount: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  reviews: PublishedReviewItem[];
}

interface ReviewSectionProps {
  entityType?: ReviewEntityType;
  itemId?: string;
  itemName?: string;
  /** Backward-compatible props for PackageDetail */
  packageId?: string;
  packageName?: string;
  averageRating?: number | null;
  totalReviews?: number;
  variant?: 'dark' | 'light';
  className?: string;
}

const EMPTY_DIST: Record<'1' | '2' | '3' | '4' | '5', number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };

function formatIstDate(raw?: string) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export default function ReviewSection({
  entityType = 'PACKAGE',
  itemId,
  itemName,
  packageId,
  packageName,
  variant = 'dark',
  className,
}: ReviewSectionProps) {
  const resolvedId = itemId || packageId || '';
  const resolvedName = itemName || packageName || 'this service';
  const [summary, setSummary] = useState<ReviewSummaryPayload>({
    averageRating: null,
    reviewCount: 0,
    distribution: EMPTY_DIST,
    reviews: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!resolvedId) {
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError(null);
    fetch(`${API_BASE_URL}/reviews/${encodeURIComponent(entityType)}/${encodeURIComponent(resolvedId)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load verified reviews right now.');
        return res.json();
      })
      .then((data) => {
        const list = Array.isArray(data?.reviews) ? data.reviews : [];
        const count = typeof data?.reviewCount === 'number' ? data.reviewCount : list.length;
        const avg =
          count > 0 && typeof data?.averageRating === 'number' && data.averageRating > 0
            ? data.averageRating
            : null;
        setSummary({
          averageRating: avg,
          reviewCount: count,
          distribution: { ...EMPTY_DIST, ...(data?.distribution || {}) },
          reviews: list,
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setLoadError('Verified reviews are temporarily unavailable.');
        setSummary({ averageRating: null, reviewCount: 0, distribution: EMPTY_DIST, reviews: [] });
      })
      .finally(() => {
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [entityType, resolvedId]);

  const isLight = variant === 'light';
  const cardSurface = isLight
    ? 'bg-[#FAF9F6] border border-[#151A17]/10 text-[#151A17]'
    : 'bg-[#101714]/80 border border-white/10 text-[#FAF9F6]';
  const mutedText = isLight ? 'text-[#151A17]/65' : 'text-[#FAF9F6]/65';
  const divider = isLight ? 'border-[#151A17]/10' : 'border-white/10';
  const barTrack = isLight ? 'bg-[#151A17]/10' : 'bg-white/10';

  return (
    <section
      aria-label={`Verified reviews for ${resolvedName}`}
      className={cn('rounded-2xl p-6 sm:p-8 transition-colors duration-200', cardSurface, className)}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
        <div>
          <h3 className="font-display text-2xl font-semibold tracking-tight">Verified Traveller Reviews</h3>
          <p className={cn('text-sm mt-1', mutedText)}>
            {summary.reviewCount > 0
              ? `${summary.reviewCount} published verified ${summary.reviewCount === 1 ? 'review' : 'reviews'}`
              : 'Only completed, moderated bookings are published here.'}
          </p>
        </div>
        <Button
          asChild
          variant="outline"
          className={cn(
            'min-h-[44px] rounded-xl px-5 font-semibold shrink-0',
            isLight
              ? 'border-[#0B332B]/25 text-[#0B332B] hover:bg-[#0B332B] hover:text-[#FAF9F6]'
              : 'border-[#C99A54]/40 text-[#C99A54] hover:bg-[#C99A54] hover:text-[#151A17]'
          )}
        >
          <Link to="/profile?tab=trips">Rate a completed trip</Link>
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading verified reviews">
          <div className={cn('h-24 rounded-xl', barTrack)} />
          <div className={cn('h-16 rounded-xl', barTrack)} />
        </div>
      ) : loadError ? (
        <div className={cn('rounded-xl border p-5 text-sm', divider, mutedText)} role="status">
          {loadError}
        </div>
      ) : summary.reviewCount === 0 || summary.averageRating === null ? (
        <div className={cn('rounded-xl border border-dashed p-8 text-center flex flex-col items-center gap-3', divider)}>
          <div className="h-11 w-11 rounded-full bg-[#C99A54]/15 text-[#C99A54] flex items-center justify-center">
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </div>
          <h4 className="text-base font-semibold">No verified reviews yet</h4>
          <p className={cn('text-sm max-w-md', mutedText)}>
            Reviews for {resolvedName} appear after travellers complete their stay, ride, or experience and pass
            moderation.
          </p>
        </div>
      ) : (
        <>
          <div className={cn('grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 pb-6 mb-6 border-b', divider)}>
            <div className="flex flex-col items-start md:items-center justify-center">
              <div className="text-5xl font-bold tabular-nums tracking-tight">
                {summary.averageRating.toFixed(1)}
              </div>
              <div className="flex items-center gap-1 mt-2" aria-label={`${summary.averageRating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4',
                      star <= Math.round(summary.averageRating!)
                        ? 'fill-[#C99A54] text-[#C99A54]'
                        : mutedText
                    )}
                  />
                ))}
              </div>
              <span className={cn('text-xs mt-1.5', mutedText)}>
                Based on {summary.reviewCount} verified {summary.reviewCount === 1 ? 'review' : 'reviews'}
              </span>
            </div>

            <div className="space-y-2.5 justify-center flex flex-col">
              {(['5', '4', '3', '2', '1'] as const).map((starKey) => {
                const count = summary.distribution[starKey] || 0;
                const pct = summary.reviewCount > 0 ? Math.round((count / summary.reviewCount) * 100) : 0;
                return (
                  <div key={starKey} className="flex items-center gap-3 text-sm">
                    <span className={cn('w-8 tabular-nums font-medium shrink-0', mutedText)}>{starKey} ★</span>
                    <div className={cn('flex-1 h-2 rounded-full overflow-hidden', barTrack)}>
                      <div
                        className="h-full rounded-full bg-[#C99A54] transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className={cn('w-10 text-right tabular-nums text-xs shrink-0', mutedText)}>
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-5">
            {summary.reviews.map((review) => {
              const body = review.comment || review.text || '';
              return (
                <article key={review.id} className={cn('pb-5 border-b last:border-0 last:pb-0', divider)}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm sm:text-base">{review.userName}</h4>
                        {review.verifiedBooking && (
                          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-[#0B332B]/15 text-[#0B332B] dark:bg-[#C99A54]/15 dark:text-[#C99A54]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Verified Booking
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="flex gap-0.5" aria-label={`${review.rating} out of 5 stars`}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              aria-hidden="true"
                              className={cn(
                                'h-3.5 w-3.5',
                                star <= review.rating ? 'fill-[#C99A54] text-[#C99A54]' : mutedText
                              )}
                            />
                          ))}
                        </div>
                        {review.tripType && (
                          <span className={cn('text-xs', mutedText)}>· {review.tripType}</span>
                        )}
                      </div>
                    </div>
                    <time className={cn('text-xs', mutedText)}>{formatIstDate(review.date || review.createdAt)}</time>
                  </div>
                  {body && <p className={cn('text-sm leading-relaxed mt-2.5', isLight ? 'text-[#151A17]/85' : 'text-[#FAF9F6]/85')}>{body}</p>}
                </article>
              );
            })}
          </div>

          <div className={cn('mt-6 pt-4 border-t flex items-center gap-2 text-xs', divider, mutedText)}>
            <ShieldCheck className="h-4 w-4 text-[#C99A54] shrink-0" aria-hidden="true" />
            <span>
              Customer satisfaction scores are distinct from supplier operational reliability metrics. Every review is
              moderated before publication.
            </span>
          </div>
        </>
      )}
    </section>
  );
}
