import React, { useState, useEffect, useCallback } from 'react';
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
  ShieldCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { CustomerInquiry } from '../types';
import {
  fetchMyTripQuoteRequests,
  acceptMarketplaceQuoteApi,
  type TravelerTripRequest,
} from '@/lib/marketplaceApi';

interface CustomProposalsDeskProps {
  inquiries: CustomerInquiry[];
  onUpdateInquiryFeedback: (inquiryId: string, feedback: string) => Promise<boolean>;
  onNavigateToConcierge: (contextMsg?: string) => void;
}

export const CustomProposalsDesk: React.FC<CustomProposalsDeskProps> = ({
  inquiries,
  onUpdateInquiryFeedback,
  onNavigateToConcierge
}) => {
  const [selectedInquiry, setSelectedInquiry] = useState<CustomerInquiry | null>(null);
  const [itineraryDays, setItineraryDays] = useState<any[]>([]);
  const [activeDayNumber, setActiveDayNumber] = useState(1);
  const [feedbackInput, setFeedbackInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [filterTab, setFilterTab] = useState<'ALL' | 'READY' | 'CURATING' | 'BOOKED'>('ALL');
  const [marketplaceRequests, setMarketplaceRequests] = useState<TravelerTripRequest[]>([]);
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadMarketplaceQuotes = useCallback(async () => {
    setLoading(true);
    try {
      const reqs = await fetchMyTripQuoteRequests();
      setMarketplaceRequests(reqs.filter(r => r.sourceCta === 'TRIP_REQUEST_WIZARD' || r.quotes.length));
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMarketplaceQuotes();
  }, [loadMarketplaceQuotes]);

  const handleAcceptOperatorQuote = async (quoteId: string) => {
    setAcceptingQuoteId(quoteId);
    try {
      await acceptMarketplaceQuoteApi(quoteId);
      toast.success('Quote accepted. Payment is pending.');
      await loadMarketplaceQuotes();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to accept quote');
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  const legacy = inquiries.filter(inq => !marketplaceRequests.some(req => req.id === inq.id));
  const stage = (inq: CustomerInquiry | TravelerTripRequest) => {
    if ('leadStage' in inq) {
      if (['CONFIRMED','COMPLETED'].includes(inq.leadStage)) return 'BOOKED';
      if (['LOST','CANCELLED'].includes(inq.leadStage)) return 'CLOSED';
      if (inq.leadStage === 'PAYMENT_RECEIVED') return 'CURATING';
      if (inq.quotes.some(q => ['SUBMITTED','ACCEPTED'].includes(q.status))) return 'READY';
    }
    return inq.status === 'Booked' ? 'BOOKED' : inq.status === 'Ready for Review' ? 'READY' : 'CURATING';
  };
  const allRequests = [...legacy, ...marketplaceRequests];
  const visible = (inq: CustomerInquiry | TravelerTripRequest) => filterTab === 'ALL' || stage(inq) === filterTab;
  const filteredInquiries = legacy.filter(visible);
  const filteredRequests = marketplaceRequests.filter(visible);

  const handleOpenItinerary = (inq: CustomerInquiry) => {
    setSelectedInquiry(inq);
    setFeedbackInput(inq.feedback || '');

    // Parse quoteData days if available, else generate structured schedule
    let parsedDays: any[] = [];
    if (inq.quoteData) {
      try {
        const parsed = JSON.parse(inq.quoteData);
        if (Array.isArray(parsed.days)) {
          parsedDays = parsed.days;
        } else if (Array.isArray(parsed)) {
          parsedDays = parsed;
        }
      } catch (e) {
        console.warn('Failed to parse quoteData JSON');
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
      setSelectedInquiry(prev => prev ? { ...prev, feedback: feedbackInput.trim() } : null);
      toast.success('Revision request sent.');
    }
  };

  const activeDay = itineraryDays.find(d => d.day === activeDayNumber) || itineraryDays[0];

  return (
    <div className="space-y-6 text-left animate-fade-in">
      
      {/* Header & Controls */}
      <div className="bg-slate-900/80 border border-white/10 rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Your trip requests</h2>
            <p className="text-xs text-white/50">
              Review quotes, payments and supplier confirmations.
            </p>
          </div>

          <Button
            onClick={() => window.location.href = '/planner'}
            className="rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] gap-1.5 shadow-md self-start sm:self-auto"
          >
            <Sparkles className="w-4 h-4" />
            <span>+ Request New Proposal</span>
          </Button>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none border-t border-white/10 pt-3">
          {[
            { id: 'ALL', label: `All (${allRequests.length})` },
            { id: 'READY', label: `Review (${allRequests.filter(i => stage(i) === 'READY').length})` },
            { id: 'CURATING', label: `Waiting for a reply (${allRequests.filter(i => stage(i) === 'CURATING').length})` },
            { id: 'BOOKED', label: `Booked (${allRequests.filter(i => stage(i) === 'BOOKED').length})` },
          ].map(tab => (
            <button
              key={tab.id}
              aria-pressed={filterTab === tab.id}
              onClick={() => setFilterTab(tab.id as any)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                filterTab === tab.id
                  ? 'bg-[#C68B3C] text-[#090F0D] font-bold shadow-sm'
                  : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700 border border-white/5'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Proposals Cards List */}
      {loading && <p role="status">Loading proposals…</p>}
      {loadError && <p role="alert">Could not refresh proposals. <button className="underline" onClick={loadMarketplaceQuotes}>Retry</button></p>}
      {filteredRequests.length > 0 && (
        <div className="bg-slate-900/90 border border-[#C68B3C]/30 rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-[#E4B169]">
                Operator requests
              </span>
              <h3 className="font-display text-lg font-bold text-white">
                Quotes and booking status
              </h3>
            </div>
          </div>

          <div className="space-y-4">
            {filteredRequests
              .map((req) => (
                <div key={req.id} className="space-y-3 border-t border-white/10 pt-3">
                  <p className="text-xs text-white/75 font-semibold">
                    {req.destination} · {req.duration} ({req.travelers}) — Ref{' '}
                    <span className="font-mono text-amber-300">{req.leadId || req.id.slice(0, 8)}</span>
                  </p>
                  <p className="text-sm text-white">
                    {req.paymentUnderReview ? 'Your operator is reviewing a payment. Please contact them before paying again.'
                      : req.leadStage === 'PAYMENT_RECEIVED' ? 'Payment received · Awaiting supplier confirmation'
                      : req.leadStage === 'PAYMENT_PENDING' ? 'Quote accepted · Payment pending'
                      : stage(req) === 'CLOSED' ? 'Request closed'
                      : stage(req) === 'BOOKED' ? 'Booking confirmed'
                      : !req.quotes.length ? 'Awaiting operator quote' : 'Review quotes'}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {req.quotes.map((q) => {
                      const expired = q.validUntil && Date.parse(q.validUntil) <= Date.now();
                      const priced = q.priceInr > 0 && (!q.currency || q.currency === 'INR');
                      return (
                      <div
                        key={q.id}
                        className="p-4 rounded-2xl bg-black/40 border border-white/10 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-emerald-300 inline-flex items-center gap-1">
                              {q.organization?.isMarketplaceVerified && <ShieldCheck aria-label="Verified operator" className="w-3.5 h-3.5" />}
                              {q.organization?.name || 'Operator'}
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 text-white">
                              {expired && q.status === 'SUBMITTED' ? 'Expired' : q.status}
                            </span>
                          </div>
                          <h4 className="font-bold text-white text-sm">{q.title}</h4>
                          {q.summary && <p className="text-xs text-white/65">{q.summary}</p>}
                          <p className="text-lg font-bold text-[#E4B169]">
                            {priced ? `₹${Number(q.priceInr).toLocaleString('en-IN')}` : 'Ask for a revised quote'}
                          </p>
                          {q.validUntil && q.status === 'SUBMITTED' && <p className="text-xs text-white/80">
                            Valid until {new Date(q.validUntil).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST
                          </p>}
                          {Array.isArray(q.inclusionsJson) && q.inclusionsJson.length > 0 &&
                            <p className="text-sm text-white/80">Includes: {q.inclusionsJson.join(', ')}</p>}
                          {q.cancellationPolicy && (
                            <p className="text-[11px] text-white/55">
                              Cancellation: {q.cancellationPolicy}
                            </p>
                          )}
                        </div>
                        {q.status === 'ACCEPTED' && <a className="kc-pill" href={`/itinerary/${encodeURIComponent(req.id)}`}>
                          {req.leadStage === 'PAYMENT_PENDING' && !req.paymentUnderReview ? 'Review and pay' : 'View booking status'}
                        </a>}
                        {q.status === 'SUBMITTED' && !expired && priced && !req.paymentUnderReview && stage(req) === 'READY' && req.leadStage !== 'PAYMENT_PENDING' && (
                          <Button
                            size="sm"
                            disabled={!!acceptingQuoteId || loading || loadError}
                            onClick={() => handleAcceptOperatorQuote(q.id)}
                            className="w-full h-9 rounded-xl bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold text-xs"
                          >
                            {acceptingQuoteId === q.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              'Accept Operator Quote'
                            )}
                          </Button>
                        )}
                      </div>
                    );})}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Proposals Cards List */}
      {!loading && !loadError && filteredInquiries.length + filteredRequests.length === 0 ? (
        <div className="bg-slate-900/60 border border-dashed border-white/15 p-12 rounded-3xl text-center space-y-3">
          <Compass className="w-12 h-12 text-white/20 mx-auto" />
          <h3 className="text-lg font-bold text-white">No Proposals Found</h3>
          <p className="text-xs text-white/50 max-w-sm mx-auto">
            You don't have any bespoke trip proposals in this stage. Click below to craft a tailored itinerary.
          </p>
          <Button
            onClick={() => window.location.href = '/planner'}
            className="rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] mt-2"
          >
            Curate Custom Trip
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredInquiries.map(inq => {
            const isReady = inq.status === 'Ready for Review';
            const isBooked = inq.status === 'Booked';

            return (
              <div 
                key={inq.id}
                className="bg-slate-900/80 border border-white/10 hover:border-[#C68B3C]/60 rounded-3xl p-5 sm:p-6 space-y-4 transition-all shadow-md flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-white/5 pb-3">
                    <div>
                      <span className="text-[10px] font-mono text-[#E4B169] uppercase font-bold bg-[var(--dds-accent-saffron-soft)] px-2 py-0.5 rounded">
                        PROPOSAL #{inq.id.toUpperCase().slice(0, 8)}
                      </span>
                      <h3 className="font-display text-lg font-bold text-white mt-1.5">{inq.destination} Escape</h3>
                    </div>

                    <Badge className={`text-[10px] font-bold uppercase ${
                      isReady ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30 animate-pulse' :
                      isBooked ? 'bg-sky-500/20 text-sky-300 border-sky-500/30' :
                      'bg-[#C68B3C]/20 text-amber-300 border-[#C68B3C]/30'
                    }`}>
                      {inq.status}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-white/[0.02] border border-white/5 p-2.5 rounded-xl">
                      <span className="text-[10px] text-white/40 block font-bold">Duration</span>
                      <span className="font-semibold text-white">{inq.duration}</span>
                    </div>
                    <div className="bg-white/[0.02] border border-white/5 p-2.5 rounded-xl">
                      <span className="text-[10px] text-white/40 block font-bold">Travelers</span>
                      <span className="font-semibold text-white">{inq.travelers}</span>
                    </div>
                    <div className="bg-white/[0.02] border border-white/5 p-2.5 rounded-xl col-span-2 sm:col-span-1">
                      <span className="text-[10px] text-white/40 block font-bold">Budget Tier</span>
                      <span className="font-semibold text-[#E4B169]">{inq.budget}</span>
                    </div>
                  </div>

                  {inq.feedback && (
                    <div className="p-3 bg-amber-500/5 border border-[#C68B3C]/25 rounded-xl text-xs">
                      <span className="text-[10px] font-bold text-[#E4B169] block mb-0.5">Your Feedback to Curator:</span>
                      <p className="text-white/70 italic">"{inq.feedback}"</p>
                    </div>
                  )}
                </div>

                {/* Card Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/5">
                  <Button
                    size="sm"
                    onClick={() => handleOpenItinerary(inq)}
                    className="flex-1 h-9 rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] gap-1.5 shadow-sm"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Inspect Daily Route</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onNavigateToConcierge(`Hello, I'd like to discuss my custom proposal #${inq.id.slice(0, 8)} for ${inq.destination}.`)}
                    className="h-9 px-3 rounded-xl text-xs font-bold bg-slate-900/80 border-white/15 hover:bg-white/10 text-white hover:text-white gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#E4B169]" />
                    <span>Chat Curator</span>
                  </Button>

                  {inq.proposalUrl && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(inq.proposalUrl, '_blank')}
                      className="h-9 px-3 rounded-xl text-xs font-bold bg-slate-900/80 border-white/15 hover:bg-white/10 text-white hover:text-white"
                      title="Download PDF"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Day-by-Day Itinerary Viewer Dialog */}
      <Dialog open={!!selectedInquiry} onOpenChange={(open) => !open && setSelectedInquiry(null)}>
        {selectedInquiry && (
          <DialogContent className="kc-sheet rounded-3xl bg-slate-950 text-white border-white/10 shadow-2xl p-6 sm:p-8 max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader className="text-left border-b border-white/10 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <DialogTitle className="font-display text-2xl text-white">
                  {selectedInquiry.destination} Custom Curation
                </DialogTitle>
                <Badge variant="outline" className="text-[#E4B169] border-[#C68B3C]/40 text-xs">
                  {selectedInquiry.duration} • {selectedInquiry.travelers}
                </Badge>
              </div>
            </DialogHeader>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 py-4">
              
              {/* Left Column: Day Route Selector */}
              <div className="space-y-2 lg:border-r border-white/10 lg:pr-4 max-h-[400px] overflow-y-auto scrollbar-thin">
                <span className="text-[10px] font-bold uppercase text-white/40 tracking-widest block mb-2">
                  Daily Journey Map
                </span>
                {itineraryDays.map(d => (
                  <button
                    key={d.day}
                    onClick={() => setActiveDayNumber(d.day)}
                    className={`w-full p-3 rounded-2xl text-left border transition-all flex items-center justify-between ${
                      activeDayNumber === d.day
                        ? 'bg-[#C68B3C] text-[#090F0D] font-bold border-amber-500 shadow-md'
                        : 'bg-white/[0.02] border-white/5 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <div>
                      <span className={`text-[10px] uppercase font-bold block ${activeDayNumber === d.day ? 'text-slate-950' : 'text-[#E4B169]'}`}>
                        Day {d.day}
                      </span>
                      <h4 className="text-xs font-bold truncate max-w-[170px] mt-0.5">{d.title}</h4>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 ${activeDayNumber === d.day ? 'text-slate-950' : 'opacity-40'}`} />
                  </button>
                ))}
              </div>

              {/* Right Column: Active Day Plan Details & Feedback Loop */}
              <div className="lg:col-span-2 space-y-6 flex flex-col justify-between">
                {!activeDay && <p>There’s no day-by-day itinerary attached yet.</p>}
                {activeDay && (
                  <div className="space-y-5 animate-fade-in text-left">
                    <div>
                      <Badge className="bg-[#C68B3C]/20 text-amber-300 border-[#C68B3C]/30 text-[10px] font-bold uppercase mb-2">
                        Day {activeDay.day} Expedition
                      </Badge>
                      <h3 className="font-display text-2xl font-bold text-white">{activeDay.title}</h3>
                      <p className="text-xs text-white/70 mt-2 leading-relaxed whitespace-pre-wrap">
                        {activeDay.activities}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-white/10">
                      {activeDay.hotelName && <div className="bg-black/40 border border-white/10 p-3.5 rounded-2xl">
                        <span className="text-[10px] font-bold uppercase text-[#E4B169] tracking-wider flex items-center gap-1.5 mb-1">
                          <Building className="w-3.5 h-3.5" />
                          <span>Curated Estate</span>
                        </span>
                        <h5 className="font-bold text-white text-xs truncate">{activeDay.hotelName}</h5>
                        <p className="text-[10px] text-white/50 mt-0.5">{[activeDay.roomType, activeDay.mealPlan].filter(Boolean).join(' • ')}</p>
                      </div>}

                      {activeDay.transport && <div className="bg-black/40 border border-white/10 p-3.5 rounded-2xl">
                        <span className="text-[10px] font-bold uppercase text-[#E4B169] tracking-wider flex items-center gap-1.5 mb-1">
                          <Car className="w-3.5 h-3.5" />
                          <span>Chauffeur Transit</span>
                        </span>
                        <h5 className="font-bold text-white text-xs truncate">{activeDay.transport}</h5>
                      </div>}
                    </div>
                  </div>
                )}

                {/* Feedback Form */}
                <div className="pt-4 border-t border-white/10 space-y-2">
                  <span className="text-[11px] font-bold text-white/80 block">
                    Request a change
                  </span>
                  <form onSubmit={handleFeedbackSubmit} className="flex gap-2">
                    <Input
                      aria-label="Requested itinerary change"
                      placeholder="e.g. Can we change Day 3 hotel to a heritage houseboat on Nigeen Lake?..."
                      value={feedbackInput}
                      onChange={(e) => setFeedbackInput(e.target.value)}
                      className="bg-black/40 border-white/10 h-10 rounded-xl text-xs text-white placeholder:text-white/30"
                    />
                    <Button
                      type="submit"
                      disabled={isSubmitting || !feedbackInput.trim()}
                      className="h-10 px-4 rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shrink-0 gap-1.5"
                    >
                      {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Submit</span>
                    </Button>
                  </form>
                </div>
              </div>

            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setSelectedInquiry(null)}
                className="w-full rounded-xl bg-slate-900/80 border-white/10 text-white hover:bg-white/10 hover:text-white"
              >
                Close Itinerary
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

    </div>
  );
};

export default CustomProposalsDesk;
