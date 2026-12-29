import React, { useState } from 'react';
import {
  Compass,
  Building,
  Car,
  MessageSquare,
  Download,
  ChevronRight,
  Sparkles,
  Send,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { acceptMarketplaceQuoteApi, type TravelerTripRequest } from '@/lib/marketplaceApi';
import { ErrorState } from '@/components/dds/ErrorState';
import { formatInr, formatIstTimestamp } from '../journeyEngine';
import type { CustomerInquiry } from '../types';
import { DashboardSkeletonCards, QueryErrorState } from './QueryStateBanner';

interface CustomProposalsDeskProps {
  inquiries: CustomerInquiry[];
  marketplaceRequests: TravelerTripRequest[];
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onRetry: () => void;
  onUpdateInquiryFeedback: (inquiryId: string, feedback: string) => Promise<boolean>;
  onNavigateToConcierge: (contextMsg?: string) => void;
}

interface ProposalDayItem {
  day: number;
  title: string;
  activities?: string;
  hotelName?: string;
  transport?: string;
}

export const CustomProposalsDesk: React.FC<CustomProposalsDeskProps> = ({
  inquiries,
  marketplaceRequests,
  loading,
  error,
  isOffline,
  onRetry,
  onUpdateInquiryFeedback,
  onNavigateToConcierge,
}) => {
  const [selectedInquiry, setSelectedInquiry] = useState<CustomerInquiry | null>(null);
  const [itineraryDays, setItineraryDays] = useState<ProposalDayItem[]>([]);
  const [activeDayNumber, setActiveDayNumber] = useState(1);
  const [feedbackInput, setFeedbackInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [filterTab, setFilterTab] = useState<'ALL' | 'READY' | 'CURATING' | 'BOOKED'>('ALL');
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<string | null>(null);
  const [quoteConflictError, setQuoteConflictError] = useState<string | null>(null);

  const handleAcceptOperatorQuote = async (quoteId: string) => {
    setAcceptingQuoteId(quoteId);
    setQuoteConflictError(null);
    try {
      await acceptMarketplaceQuoteApi(quoteId);
      toast.success('Quote accepted. Payment is pending.');
      onRetry();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to accept quote';
      setQuoteConflictError(msg);
      toast.error(msg);
      onRetry();
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  const filteredRequests = marketplaceRequests;
  const legacy = inquiries.filter((inq) => !filteredRequests.some((req) => req.id === inq.id));

  const stage = (inq: CustomerInquiry | TravelerTripRequest) => {
    if ('quotes' in inq) {
      if (['CONFIRMED', 'COMPLETED'].includes(inq.leadStage)) return 'BOOKED';
      if (['LOST', 'CANCELLED'].includes(inq.leadStage)) return 'CLOSED';
      if (inq.leadStage === 'PAYMENT_RECEIVED') return 'CURATING';
      if (inq.quotes.some((q) => ['SUBMITTED', 'ACCEPTED'].includes(q.status))) return 'READY';
    }
    return inq.status === 'Booked' ? 'BOOKED' : inq.status === 'Ready for Review' ? 'READY' : 'CURATING';
  };

  const allRequests = [...legacy, ...filteredRequests];
  const visible = (inq: CustomerInquiry | TravelerTripRequest) => filterTab === 'ALL' || stage(inq) === filterTab;
  const visibleLegacy = legacy.filter(visible);
  const visibleMarketplace = filteredRequests.filter(visible);

  const handleOpenItinerary = (inq: CustomerInquiry) => {
    setSelectedInquiry(inq);
    setFeedbackInput(inq.feedback || '');
    let parsedDays: ProposalDayItem[] = [];
    if (inq.quoteData) {
      try {
        const parsed = JSON.parse(inq.quoteData);
        if (Array.isArray(parsed.days)) parsedDays = parsed.days;
        else if (Array.isArray(parsed)) parsedDays = parsed;
      } catch {
        parsedDays = [];
      }
    }
    setItineraryDays(parsedDays);
    setActiveDayNumber(1);
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInquiry || !feedbackInput.trim()) return;
    setIsSubmitting(true);
    const success = await onUpdateInquiryFeedback(selectedInquiry.id, feedbackInput.trim());
    setIsSubmitting(false);
    if (success) {
      setSelectedInquiry((prev) => (prev ? { ...prev, feedback: feedbackInput.trim() } : null));
      toast.success('Revision request sent.');
    }
  };

  const activeDay = itineraryDays.find((d) => d.day === activeDayNumber) || itineraryDays[0];

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
              Quotes & Proposals
            </h2>
            <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
              Compare verified operator pricing, inclusions, cancellation terms, and supplier confirmations.
            </p>
          </div>
          <Link to="/planner" className="tos-btn-primary text-xs self-start sm:self-auto">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Request new quote</span>
          </Link>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-t pt-3" style={{ borderColor: 'var(--tos-border)' }}>
          {[
            { id: 'ALL', label: `All (${allRequests.length})` },
            { id: 'READY', label: `Review (${allRequests.filter((i) => stage(i) === 'READY').length})` },
            { id: 'CURATING', label: `Pending (${allRequests.filter((i) => stage(i) === 'CURATING').length})` },
            { id: 'BOOKED', label: `Booked (${allRequests.filter((i) => stage(i) === 'BOOKED').length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filterTab === tab.id}
              onClick={() => setFilterTab(tab.id as typeof filterTab)}
              className="tos-tab-chip tos-num"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <DashboardSkeletonCards count={2} />
      ) : error ? (
        <QueryErrorState
          title="Could not refresh quotes"
          message={error}
          isOffline={isOffline}
          onRetry={onRetry}
        />
      ) : null}

      {quoteConflictError && (
        <ErrorState
          kind="conflict"
          compact
          title="Proposal or availability changed"
          message={`${quoteConflictError} Proposals were refreshed so you can review the latest status before continuing.`}
          onRetry={() => {
            setQuoteConflictError(null);
            onRetry();
          }}
          retryLabel="Refresh quotes"
        />
      )}

      {visibleMarketplace.length > 0 && (
        <section className="space-y-4">
          {visibleMarketplace.map((req) => (
            <article key={req.id} className="tos-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--tos-border)' }}>
                <div>
                  <span className="text-xs font-mono font-semibold" style={{ color: 'var(--tos-gold-ink)' }}>
                    {req.leadId || req.id.slice(0, 8)}
                  </span>
                  <h3 className="tos-display text-lg font-semibold mt-0.5" style={{ color: 'var(--tos-ink)' }}>
                    {req.destination} · {req.duration} ({req.travelers})
                  </h3>
                </div>
                <span className={`tos-pill ${req.paymentUnderReview ? 'tos-pill-warn' : stage(req) === 'BOOKED' ? 'tos-pill-ok' : 'tos-pill-neutral'}`}>
                  {req.paymentUnderReview
                    ? 'Payment under review'
                    : req.leadStage === 'PAYMENT_RECEIVED'
                      ? 'Payment received'
                      : req.leadStage === 'PAYMENT_PENDING'
                        ? 'Payment pending'
                        : stage(req) === 'CLOSED'
                          ? 'Closed'
                          : stage(req) === 'BOOKED'
                            ? 'Confirmed'
                            : !req.quotes.length
                              ? 'Awaiting quote'
                              : 'Quotes ready'}
                </span>
              </div>

              {req.quotes.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
                  Your brief has been routed to matched operators. Offers will appear here as soon as they respond.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {req.quotes.map((q) => {
                    const expired = Boolean(q.validUntil && Date.parse(q.validUntil) <= Date.now());
                    const priced = q.priceInr > 0 && (!q.currency || q.currency === 'INR');
                    return (
                      <div key={q.id} className="tos-card-soft p-4 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: 'var(--tos-accent-ink)' }}>
                              {q.organization?.isMarketplaceVerified && (
                                <ShieldCheck className="w-3.5 h-3.5" aria-label="Verified operator" />
                              )}
                              {q.organization?.name || 'Operator'}
                            </span>
                            <span className="tos-pill tos-pill-neutral text-[10px]">
                              {expired && q.status === 'SUBMITTED' ? 'Expired' : q.status}
                            </span>
                          </div>
                          <h4 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
                            {q.title}
                          </h4>
                          {q.summary && (
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                              {q.summary}
                            </p>
                          )}
                          <p className="tos-display tos-num text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                            {priced ? formatInr(Number(q.priceInr)) : 'Ask for revised quote'}
                          </p>
                          {q.validUntil && q.status === 'SUBMITTED' && (
                            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                              Valid until {formatIstTimestamp(q.validUntil)} IST
                            </p>
                          )}
                          {Array.isArray(q.inclusionsJson) && q.inclusionsJson.length > 0 && (
                            <p className="text-xs" style={{ color: 'var(--tos-ink-soft)' }}>
                              <strong>Includes:</strong> {q.inclusionsJson.join(', ')}
                            </p>
                          )}
                          {q.cancellationPolicy && (
                            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                              <strong>Cancellation:</strong> {q.cancellationPolicy}
                            </p>
                          )}
                        </div>

                        <div className="space-y-2">
                          {q.status === 'ACCEPTED' && (
                            <a
                              className="tos-btn-primary text-xs w-full"
                              href={`/itinerary/${encodeURIComponent(req.id)}`}
                            >
                              {req.leadStage === 'PAYMENT_PENDING' && !req.paymentUnderReview
                                ? 'Review and pay'
                                : 'View booking status'}
                            </a>
                          )}
                          {q.status === 'SUBMITTED' &&
                            !expired &&
                            priced &&
                            !req.paymentUnderReview &&
                            stage(req) === 'READY' &&
                            req.leadStage !== 'PAYMENT_PENDING' && (
                              <button
                                type="button"
                                disabled={Boolean(acceptingQuoteId) || loading || Boolean(error)}
                                onClick={() => void handleAcceptOperatorQuote(q.id)}
                                className="tos-btn-primary text-xs w-full"
                              >
                                {acceptingQuoteId === q.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  'Accept Operator Quote'
                                )}
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      {visibleLegacy.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleLegacy.map((inq) => (
            <article key={inq.id} className="tos-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--tos-border)' }}>
                  <div>
                    <span className="text-xs font-mono font-semibold" style={{ color: 'var(--tos-gold-ink)' }}>
                      #{inq.id.slice(0, 8).toUpperCase()}
                    </span>
                    <h3 className="tos-display text-lg font-semibold mt-0.5" style={{ color: 'var(--tos-ink)' }}>
                      {inq.destination}
                    </h3>
                  </div>
                  <span className="tos-pill tos-pill-neutral">{inq.status}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="tos-card-soft p-2.5">
                    <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Duration</span>
                    <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{inq.duration}</span>
                  </div>
                  <div className="tos-card-soft p-2.5">
                    <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Travellers</span>
                    <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{inq.travelers}</span>
                  </div>
                  <div className="tos-card-soft p-2.5">
                    <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Budget</span>
                    <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{inq.budget}</span>
                  </div>
                </div>
                {inq.feedback && (
                  <p className="tos-card-soft p-3 text-xs italic" style={{ color: 'var(--tos-ink-soft)' }}>
                    “{inq.feedback}”
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                <button type="button" onClick={() => handleOpenItinerary(inq)} className="tos-btn-primary text-xs min-h-[38px] flex-1">
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Inspect route</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateToConcierge(`Discuss proposal #${inq.id.slice(0, 8)} for ${inq.destination}.`)}
                  className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ask</span>
                </button>
                {inq.proposalUrl && /^https?:\/\//i.test(inq.proposalUrl) && (
                  <a href={inq.proposalUrl} target="_blank" rel="noreferrer" className="tos-btn-secondary text-xs min-h-[38px] px-3" aria-label="Download proposal PDF">
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !error && visibleLegacy.length + visibleMarketplace.length === 0 && (
        <div className="tos-card p-10 text-center space-y-3">
          <Compass className="w-10 h-10 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
          <h3 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
            No quotes yet
          </h3>
          <p className="text-sm max-w-sm mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
            Submit a brief from any stay or the trip planner to compare offers from verified Kashmir operators.
          </p>
          <Link to="/planner" className="tos-btn-primary text-xs inline-flex">
            Plan a custom trip
          </Link>
        </div>
      )}

      <Dialog open={!!selectedInquiry} onOpenChange={(open) => !open && setSelectedInquiry(null)}>
        {selectedInquiry && (
          <DialogContent className="tos-dialog p-6 max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader className="text-left border-b pb-4" style={{ borderColor: 'var(--tos-border)' }}>
              <DialogTitle className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                {selectedInquiry.destination} — {selectedInquiry.duration}
              </DialogTitle>
            </DialogHeader>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 py-4 text-left">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tos-ink-muted)' }}>
                  Schedule
                </p>
                {itineraryDays.map((d) => (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setActiveDayNumber(d.day)}
                    className="w-full p-3 rounded-xl text-left border flex items-center justify-between gap-2 text-xs transition-colors"
                    style={
                      activeDayNumber === d.day
                        ? { background: 'var(--tos-pine)', color: 'var(--tos-on-pine)', borderColor: 'var(--tos-pine)' }
                        : { background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)', borderColor: 'var(--tos-border)' }
                    }
                  >
                    <span className="truncate font-semibold">Day {d.day}: {d.title}</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>

              <div className="lg:col-span-2 space-y-5">
                {!activeDay ? (
                  <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
                    There is no day-by-day schedule attached to this proposal yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <span className="tos-pill tos-pill-gold">Day {activeDay.day}</span>
                    <h3 className="tos-display text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                      {activeDay.title}
                    </h3>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--tos-ink-soft)' }}>
                      {activeDay.activities}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      {activeDay.hotelName && (
                        <div className="tos-card-soft p-3 text-xs">
                          <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--tos-accent-ink)' }}>
                            <Building className="w-3.5 h-3.5" aria-hidden="true" /> Stay
                          </span>
                          <p className="font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>{activeDay.hotelName}</p>
                        </div>
                      )}
                      {activeDay.transport && (
                        <div className="tos-card-soft p-3 text-xs">
                          <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--tos-accent-ink)' }}>
                            <Car className="w-3.5 h-3.5" aria-hidden="true" /> Transport
                          </span>
                          <p className="font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>{activeDay.transport}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <form onSubmit={handleFeedbackSubmit} className="pt-4 border-t space-y-2" style={{ borderColor: 'var(--tos-border)' }}>
                  <label htmlFor="rev-feedback" className="text-xs font-semibold block" style={{ color: 'var(--tos-ink)' }}>
                    Request a revision
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="rev-feedback"
                      value={feedbackInput}
                      onChange={(e) => setFeedbackInput(e.target.value)}
                      placeholder="e.g. Swap Day 2 stay to a Nigeen Lake houseboat..."
                      className="tos-input flex-1"
                    />
                    <button
                      type="submit"
                      disabled={isSubmitting || !feedbackInput.trim()}
                      className="tos-btn-primary text-xs px-5 shrink-0"
                    >
                      {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Send className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>Submit</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <DialogFooter>
              <button type="button" onClick={() => setSelectedInquiry(null)} className="tos-btn-secondary text-xs">
                Close
              </button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
};

export default CustomProposalsDesk;
