import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Star, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ReviewEntityType } from '@/components/reviews/ReviewSection';

interface EligibleItem {
  entityType: ReviewEntityType;
  itemId: string;
  title: string;
  subtitle: string;
  completedAt: string;
  bookingId?: string;
  reservationId?: string;
  cabReservationId?: string;
}

interface SubmittedReview {
  id: string;
  entityType: ReviewEntityType;
  itemId: string;
  rating: number;
  comment: string;
  moderationStatus: 'PENDING' | 'PUBLISHED' | 'REJECTED';
  rejectionReason: string | null;
  createdAt: string;
}

interface RateExperienceDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  focusBookingId?: string | null;
}

const ENTITY_LABELS: Record<ReviewEntityType, string> = {
  HOTEL: 'Hotel Stay',
  PACKAGE: 'Holiday Package',
  CAB: 'Transfer Vehicle',
  DRIVER: 'Chauffeur',
  VENDOR_LISTING: 'Local Experience',
};

function getAuthToken(): string {
  return (
    localStorage.getItem('token') ||
    localStorage.getItem('auth_token') ||
    localStorage.getItem('kc_token') ||
    ''
  );
}

export default function RateExperienceDrawer({
  open,
  onOpenChange,
  focusBookingId,
}: RateExperienceDrawerProps) {
  const [eligible, setEligible] = useState<EligibleItem[]>([]);
  const [mine, setMine] = useState<SubmittedReview[]>([]);
  const [selected, setSelected] = useState<EligibleItem | null>(null);
  const [rating, setRating] = useState<number>(0);
  const [comment, setComment] = useState('');
  const [tripType, setTripType] = useState('Family');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'eligible' | 'submitted'>('eligible');

  const fetchData = useCallback(async () => {
    const token = getAuthToken();
    if (!token) {
      setError('Please sign in again to manage your verified reviews.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [eligRes, mineRes] = await Promise.all([
        fetch(`${API_BASE_URL}/reviews/eligible`, { headers }),
        fetch(`${API_BASE_URL}/reviews/mine`, { headers }),
      ]);
      if (!eligRes.ok || !mineRes.ok) {
        throw new Error('Could not load your completed services right now.');
      }
      const eligJson = await eligRes.json();
      const mineJson = await mineRes.json();
      const nextElig: EligibleItem[] = Array.isArray(eligJson?.eligible) ? eligJson.eligible : [];
      setEligible(nextElig);
      setMine(Array.isArray(mineJson?.reviews) ? mineJson.reviews : []);
      if (focusBookingId) {
        const match = nextElig.find((item) => item.bookingId === focusBookingId);
        if (match) setSelected(match);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load review options.');
    } finally {
      setLoading(false);
    }
  }, [focusBookingId]);

  useEffect(() => {
    if (open) {
      fetchData();
    } else {
      setSelected(null);
      setRating(0);
      setComment('');
    }
  }, [open, fetchData]);

  const handleSubmit = async () => {
    if (!selected) return;
    if (rating < 1 || rating > 5) {
      toast.error('Please select a star rating from 1 to 5.');
      return;
    }
    const token = getAuthToken();
    if (!token) {
      toast.error('Authentication required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entityType: selected.entityType,
          itemId: selected.itemId,
          ...(selected.bookingId ? { bookingId: selected.bookingId } : {}),
          ...(selected.reservationId ? { reservationId: selected.reservationId } : {}),
          ...(selected.cabReservationId ? { cabReservationId: selected.cabReservationId } : {}),
          rating,
          comment: comment.trim(),
          tripType,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Could not submit your review.');
        return;
      }
      toast.success(json?.message || 'Review submitted for moderation.');
      setSelected(null);
      setRating(0);
      setComment('');
      setTab('submitted');
      await fetchData();
    } catch {
      toast.error('Network error while submitting your review.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[88vh] overflow-y-auto bg-[#FAF9F6] text-[#151A17] border border-[#151A17]/15 p-5 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-2xl font-semibold text-[#0B332B]">
            Rate Your Experience
          </DialogTitle>
          <p className="text-xs sm:text-sm text-[#151A17]/70 mt-1">
            Verified reviews are moderated before publication to keep scores accurate and fair for every traveller.
          </p>
        </DialogHeader>

        <div className="flex gap-2 border-b border-[#151A17]/10 pb-3 mt-2">
          <button
            type="button"
            onClick={() => {
              setTab('eligible');
              setSelected(null);
            }}
            className={cn(
              'min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors duration-150',
              tab === 'eligible'
                ? 'bg-[#0B332B] text-[#FAF9F6]'
                : 'bg-[#151A17]/5 text-[#151A17]/75 hover:bg-[#151A17]/10'
            )}
          >
            Ready to review ({eligible.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('submitted');
              setSelected(null);
            }}
            className={cn(
              'min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors duration-150',
              tab === 'submitted'
                ? 'bg-[#0B332B] text-[#FAF9F6]'
                : 'bg-[#151A17]/5 text-[#151A17]/75 hover:bg-[#151A17]/10'
            )}
          >
            My submissions ({mine.length})
          </button>
        </div>

        {loading ? (
          <div className="space-y-3 py-4 animate-pulse" aria-busy="true">
            <div className="h-20 rounded-xl bg-[#151A17]/10" />
            <div className="h-20 rounded-xl bg-[#151A17]/10" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
        ) : selected ? (
          <div className="space-y-5 pt-2">
            <div className="rounded-xl border border-[#0B332B]/15 bg-white p-4">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-[#C99A54]">
                {ENTITY_LABELS[selected.entityType]}
              </span>
              <h4 className="font-semibold text-base text-[#0B332B] mt-0.5">{selected.title}</h4>
              <p className="text-xs text-[#151A17]/65 mt-0.5">{selected.subtitle}</p>
            </div>

            <div>
              <span className="block text-sm font-semibold text-[#151A17] mb-2">Your rating</span>
              <div
                role="radiogroup"
                aria-label="Star rating from 1 to 5"
                className="flex items-center gap-1.5"
              >
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
                    onClick={() => setRating(value)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        setRating(Math.min(5, (rating || 0) + 1));
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        setRating(Math.max(1, (rating || 2) - 1));
                      }
                    }}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-[#151A17]/15 flex items-center justify-center transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B332B]"
                  >
                    <Star
                      aria-hidden="true"
                      className={cn(
                        'h-6 w-6',
                        rating >= value ? 'fill-[#C99A54] text-[#C99A54]' : 'text-[#151A17]/25'
                      )}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="review-trip-type" className="block text-sm font-semibold text-[#151A17] mb-1.5">
                Trip type
              </label>
              <select
                id="review-trip-type"
                value={tripType}
                onChange={(e) => setTripType(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#151A17]/20 bg-white px-3 text-sm"
              >
                <option value="Family">Family</option>
                <option value="Couple">Couple</option>
                <option value="Solo">Solo</option>
                <option value="Friends">Friends</option>
                <option value="Business">Business</option>
              </select>
            </div>

            <div>
              <label htmlFor="review-comment" className="block text-sm font-semibold text-[#151A17] mb-1.5">
                Share your experience (optional)
              </label>
              <Textarea
                id="review-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={2000}
                rows={4}
                placeholder="What stood out about the service, comfort, punctuality, or hospitality?"
                className="bg-white border-[#151A17]/20 text-[#151A17]"
              />
              <p className="text-xs text-[#151A17]/55 mt-1">{comment.length}/2000 characters</p>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelected(null)}
                className="min-h-[44px] px-4 rounded-xl"
              >
                Back
              </Button>
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || rating < 1}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90"
              >
                {submitting ? 'Submitting...' : 'Submit for Moderation'}
              </Button>
            </div>
          </div>
        ) : tab === 'eligible' ? (
          <div className="space-y-3 pt-2">
            {eligible.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#151A17]/20 p-6 text-center text-sm text-[#151A17]/70">
                No completed stays, rides, or experiences are waiting for your review right now.
              </div>
            ) : (
              eligible.map((item) => (
                <div
                  key={`${item.entityType}:${item.itemId}:${item.bookingId || item.reservationId || item.cabReservationId}`}
                  className="rounded-xl border border-[#151A17]/10 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-[#C99A54]">
                      {ENTITY_LABELS[item.entityType]}
                    </span>
                    <h4 className="font-semibold text-sm sm:text-base text-[#0B332B]">{item.title}</h4>
                    <p className="text-xs text-[#151A17]/65">{item.subtitle}</p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => {
                      setSelected(item);
                      setRating(0);
                      setComment('');
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90 shrink-0"
                  >
                    Write Review
                  </Button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-3 pt-2">
            {mine.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#151A17]/20 p-6 text-center text-sm text-[#151A17]/70">
                You haven&apos;t submitted any verified reviews yet.
              </div>
            ) : (
              mine.map((rev) => (
                <div
                  key={`${rev.entityType}:${rev.id}`}
                  className="rounded-xl border border-[#151A17]/10 bg-white p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-[#0B332B]">
                      {ENTITY_LABELS[rev.entityType]}
                    </span>
                    {rev.moderationStatus === 'PUBLISHED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 px-2.5 py-0.5 text-xs font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Published
                      </span>
                    ) : rev.moderationStatus === 'REJECTED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 text-red-800 px-2.5 py-0.5 text-xs font-semibold">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Declined
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-900 px-2.5 py-0.5 text-xs font-semibold">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Under Review
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        aria-hidden="true"
                        className={cn('h-4 w-4', s <= rev.rating ? 'fill-[#C99A54] text-[#C99A54]' : 'text-[#151A17]/20')}
                      />
                    ))}
                  </div>
                  {rev.comment && <p className="text-sm text-[#151A17]/80">{rev.comment}</p>}
                  {rev.moderationStatus === 'REJECTED' && rev.rejectionReason && (
                    <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-2.5">
                      Moderation note: {rev.rejectionReason}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
