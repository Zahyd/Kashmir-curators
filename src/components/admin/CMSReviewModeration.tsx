import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Search, ShieldCheck, Star, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import CMSTestimonials from '@/components/admin/CMSTestimonials';
import { cn } from '@/lib/utils';
import type { ReviewEntityType } from '@/components/reviews/ReviewSection';

interface QueueItem {
  id: string;
  entityType: ReviewEntityType;
  itemId: string;
  itemTitle: string;
  userName: string;
  rating: number;
  comment: string;
  verifiedBooking: boolean;
  bookingId: string | null;
  reservationId: string | null;
  cabReservationId: string | null;
  moderationStatus: 'PENDING' | 'PUBLISHED' | 'REJECTED';
  moderatedAt: string | null;
  rejectionReason: string | null;
  moderationHistory: Array<{ status: string; actorRole: string; at: string; note?: string }>;
  createdAt: string;
}

const ENTITY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'HOTEL', label: 'Hotels' },
  { value: 'PACKAGE', label: 'Packages' },
  { value: 'CAB', label: 'Cabs' },
  { value: 'DRIVER', label: 'Chauffeurs' },
  { value: 'VENDOR_LISTING', label: 'Experiences' },
];

export default function CMSReviewModeration() {
  const { teamUser } = useTeamAuth();
  const canModerate = ['admin', 'director', 'operations'].includes(teamUser?.role || '');
  const canManageTestimonials = ['admin', 'director', 'marketing'].includes(teamUser?.role || '');
  const [activeTab, setActiveTab] = useState<'queue' | 'testimonials'>(
    canModerate ? 'queue' : 'testimonials'
  );

  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'PUBLISHED' | 'REJECTED' | 'ALL'>('PENDING');
  const [entityFilter, setEntityFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<QueueItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const getToken = () => localStorage.getItem('auth_token') || localStorage.getItem('token') || '';

  const loadQueue = useCallback(async () => {
    if (!canModerate) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        limit: '15',
      });
      if (entityFilter) qs.set('entityType', entityFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await fetch(`${API_BASE_URL}/reviews/admin/queue?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Unable to load moderation queue.');
      const json = await res.json();
      setRows(Array.isArray(json?.reviews) ? json.reviews : []);
      setTotal(Number(json?.pagination?.total || 0));
      setTotalPages(Math.max(1, Number(json?.pagination?.totalPages || 1)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load review queue');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canModerate, statusFilter, entityFilter, search, page]);

  useEffect(() => {
    if (activeTab === 'queue') {
      loadQueue();
    }
  }, [activeTab, loadQueue]);

  const handleDecision = async (item: QueueItem, decision: 'PUBLISHED' | 'REJECTED') => {
    const key = `${item.entityType}:${item.id}`;
    if (decision === 'REJECTED' && rejectReason.trim().length < 5) {
      toast.error('Please enter a rejection reason of at least 5 characters.');
      return;
    }
    setBusyKey(key);
    try {
      const res = await fetch(
        `${API_BASE_URL}/reviews/admin/${encodeURIComponent(item.entityType)}/${encodeURIComponent(item.id)}/moderate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({
            decision,
            ...(decision === 'REJECTED' ? { reason: rejectReason.trim() } : {}),
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Moderation update failed.');
        return;
      }
      toast.success(decision === 'PUBLISHED' ? 'Verified review published.' : 'Review rejected with feedback.');
      setRejectingKey(null);
      setRejectReason('');
      await loadQueue();
    } catch {
      toast.error('Network error while moderating review.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#FAF9F6]">
            Guest Reviews &amp; Moderation
          </h1>
          <p className="text-sm text-[#FAF9F6]/65 mt-1">
            Apply consistent verification and policy checks across positive and negative feedback before publication.
          </p>
        </div>
        <div className="flex gap-2">
          {canModerate && (
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={cn(
                'min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors',
                activeTab === 'queue'
                  ? 'bg-[#C99A54] text-[#151A17]'
                  : 'bg-white/5 text-[#FAF9F6]/80 hover:bg-white/10'
              )}
            >
              Moderation Queue
            </button>
          )}
          {canManageTestimonials && (
            <button
              type="button"
              onClick={() => setActiveTab('testimonials')}
              className={cn(
                'min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors',
                activeTab === 'testimonials'
                  ? 'bg-[#C99A54] text-[#151A17]'
                  : 'bg-white/5 text-[#FAF9F6]/80 hover:bg-white/10'
              )}
            >
              Featured Testimonials
            </button>
          )}
        </div>
      </div>

      {activeTab === 'testimonials' ? (
        <CMSTestimonials />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-white/[0.03] border border-white/10 rounded-2xl p-4">
            <div className="flex flex-wrap gap-2">
              {(['PENDING', 'PUBLISHED', 'REJECTED', 'ALL'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(1);
                  }}
                  className={cn(
                    'min-h-[40px] px-3.5 rounded-xl text-xs font-semibold tracking-wide transition-colors',
                    statusFilter === st
                      ? 'bg-[#0B332B] text-[#FAF9F6] border border-[#C99A54]/60'
                      : 'bg-white/5 text-[#FAF9F6]/70 hover:bg-white/10'
                  )}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                aria-label="Filter by entity type"
                value={entityFilter}
                onChange={(e) => {
                  setEntityFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl bg-[#101714] border border-white/15 px-3 text-sm text-[#FAF9F6]"
              >
                {ENTITY_OPTIONS.map((opt) => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="h-4 w-4 text-[#FAF9F6]/45 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search item, guest, text..."
                  className="pl-9 min-h-[40px] bg-[#101714] border-white/15 text-[#FAF9F6]"
                />
              </div>
            </div>
          </div>

          <div className="text-xs text-[#FAF9F6]/60">{total} review(s) matched</div>

          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-28 rounded-2xl bg-white/5" />
              <div className="h-28 rounded-2xl bg-white/5" />
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm text-[#FAF9F6]/65">
              No reviews found for this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((item) => {
                const key = `${item.entityType}:${item.id}`;
                const isRejecting = rejectingKey === key;
                const isExpanded = expandedKey === key;
                return (
                  <div
                    key={key}
                    className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#C99A54]/15 text-[#C99A54]">
                            {item.entityType}
                          </span>
                          <span
                            className={cn(
                              'text-[11px] font-semibold uppercase px-2.5 py-0.5 rounded-full',
                              item.moderationStatus === 'PUBLISHED'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : item.moderationStatus === 'REJECTED'
                                  ? 'bg-red-500/15 text-red-300'
                                  : 'bg-amber-500/15 text-amber-300'
                            )}
                          >
                            {item.moderationStatus}
                          </span>
                          {item.verifiedBooking ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Booking Verified
                            </span>
                          ) : (
                            <span className="text-[11px] text-amber-300">
                              Unverified historical record
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-semibold text-[#FAF9F6]">{item.itemTitle}</h3>
                        <p className="text-xs text-[#FAF9F6]/60">
                          By {item.userName} · Ref:{' '}
                          {item.bookingId || item.reservationId || item.cabReservationId || 'None'}
                        </p>
                      </div>

                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            aria-hidden="true"
                            className={cn(
                              'h-4 w-4',
                              s <= item.rating ? 'fill-[#C99A54] text-[#C99A54]' : 'text-white/20'
                            )}
                          />
                        ))}
                      </div>
                    </div>

                    <p className="text-sm text-[#FAF9F6]/85 leading-relaxed">
                      {item.comment || '(Star rating submitted without written comment)'}
                    </p>

                    {item.rejectionReason && (
                      <div className="text-xs text-red-200 bg-red-500/10 border border-red-500/20 rounded-xl p-2.5">
                        Rejection reason: {item.rejectionReason}
                      </div>
                    )}

                    {isRejecting && (
                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <Textarea
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason for rejecting this review (visible to traveller)..."
                          className="bg-[#101714] border-white/15 text-[#FAF9F6]"
                          rows={2}
                        />
                        <div className="flex gap-2 justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              setRejectingKey(null);
                              setRejectReason('');
                            }}
                            className="min-h-[40px]"
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            disabled={busyKey === key || rejectReason.trim().length < 5}
                            onClick={() => handleDecision(item, 'REJECTED')}
                            className="min-h-[40px] bg-red-700 hover:bg-red-600 text-white"
                          >
                            Confirm Reject
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExpanded ? null : key)}
                        className="inline-flex items-center gap-1 text-xs text-[#FAF9F6]/65 hover:text-[#FAF9F6] min-h-[36px]"
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        Moderation history ({item.moderationHistory.length})
                      </button>

                      <div className="flex flex-wrap gap-2">
                        {item.moderationStatus !== 'PUBLISHED' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyKey === key || !item.verifiedBooking}
                            onClick={() => handleDecision(item, 'PUBLISHED')}
                            className="min-h-[40px] bg-emerald-700 hover:bg-emerald-600 text-white gap-1.5"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            Approve &amp; Publish
                          </Button>
                        )}
                        {item.moderationStatus !== 'REJECTED' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyKey === key}
                            onClick={() => {
                              setRejectingKey(key);
                              setRejectReason('');
                            }}
                            className="min-h-[40px] border-red-500/40 text-red-300 hover:bg-red-500/15 gap-1.5"
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            Reject
                          </Button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="rounded-xl bg-[#101714]/70 border border-white/10 p-3 space-y-1.5 text-xs">
                        {item.moderationHistory.length === 0 ? (
                          <div className="text-[#FAF9F6]/50">No moderation events recorded yet.</div>
                        ) : (
                          item.moderationHistory.map((h, i) => (
                            <div key={`${h.at}-${i}`} className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#C99A54]">
                                {h.status} · {h.actorRole}
                                {h.note ? ` — ${h.note}` : ''}
                              </span>
                              <span className="text-[#FAF9F6]/50">
                                {new Date(h.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[40px]"
              >
                Previous
              </Button>
              <span className="text-xs text-[#FAF9F6]/70">
                Page {page} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[40px]"
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
