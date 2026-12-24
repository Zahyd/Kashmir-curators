import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { 
  Calendar, 
  MapPin, 
  Users, 
  Clock, 
  FileText, 
  MessageSquare, 
  Compass, 
  Loader2
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { ItineraryTimeline, TransactionCheckoutShell } from '@/components/dds';

interface ItineraryDay {
  day: number;
  title: string;
  activities: string;
  description?: string;
  hotelName?: string;
  roomType?: string;
  mealPlan?: string;
  transport?: string;
  hotelImage?: string;
}

interface PublicItineraryData {
  id: string;
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  quoteData: string; // JSON string
  proposalUrl?: string | null;
  status: string;
  leadStage?: string;
  netPrice?: number;
  bookingStatus?: string | null;
  bookingNeedsReview?: boolean;
  paymentUnderReview?: boolean;
  depositInr?: number | null;
  canPay?: boolean;
  travelStartDate?:string;
  travelEndDate?:string;
  acceptedQuote?:{title:string;summary?:string;inclusionsJson?:string[];cancellationPolicy?:string};
  createdAt: string;
}

interface AgencyBrandingConfig {
  companyName?: string;
  agencyName?: string;
  agencyTagline?: string;
  primaryColor?: string;
  logoUrl?: string;
  phone?: string;
  email?: string;
}

export default function PublicItinerary() {
  const { inquiryId } = useParams<{ inquiryId: string }>();
  const {token} = useAuth();
  const [refresh,setRefresh] = useState(0);
  const returned = new URLSearchParams(window.location.search).get('payment') === 'success';
  const [itinerary, setItinerary] = useState<PublicItineraryData | null>(null);
  const [days, setDays] = useState<ItineraryDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedDay, setExpandedDay] = useState<number | null>(1); // Default expand day 1
  const [isPaying, setIsPaying] = useState(false);
  const [agencyBranding, setAgencyBranding] = useState<AgencyBrandingConfig | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'cancelled') {
      toast.warning('Payment cancelled. You can complete the deposit at any time to hold reservations.');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handlePayAdvance = async (payFull = false) => {
    if (!token) {
      window.location.assign(`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setIsPaying(true);
    const toastId = toast.loading('Opening secure checkout…');
    try {
      const depositAmount = payFull ? itinerary?.netPrice : itinerary?.depositInr;
      if (!depositAmount || depositAmount <= 0) throw new Error('Please request an updated quote.');

      const provider = import.meta.env.VITE_CHECKOUT_PROVIDER === 'stripe' ? 'stripe/create-checkout-session' : 'razorpay/create-payment-link';
      const response = await fetch(`${API_BASE_URL}/payments/${provider}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization:`Bearer ${token}`,
        },
        body: JSON.stringify({
          inquiryId: itinerary?.id,
          amount: depositAmount,
          customerEmail: ''
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to initialize payment');
      }
      if (data.sessionUrl && !data.isMock) {
        try {
          const parsedCheckout = new URL(data.sessionUrl, window.location.origin);
          const allowedPaymentHost =
            /(^|\.)(razorpay\.com|rzp\.io|stripe\.com)$/i.test(parsedCheckout.hostname);
          if (parsedCheckout.protocol === 'https:' && allowedPaymentHost) {
            window.location.href = parsedCheckout.toString();
          } else {
            throw new Error('Untrusted checkout gateway URL');
          }
        } catch {
          throw new Error('Invalid payment checkout redirect URL');
        }
      } else {
        throw new Error('No session URL returned');
      }
    } catch (err: unknown) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Unable to process payment';
      toast.error('Payment error: ' + message, { id: toastId });
    } finally {
      setIsPaying(false);
    }
  };

  useEffect(() => {
    const ctrl = new AbortController();
    const fetchItinerary = async () => {
      try {
        setLoading(true);
        setItinerary(null);
        setDays([]);
        setAgencyBranding(null);
        const response = await fetch(`${API_BASE_URL}/inquiries/public/${inquiryId}`,{cache:'no-store',signal:ctrl.signal});
        if (!response.ok) {
          throw new Error('Itinerary not found or expired');
        }
        const data = await response.json();
        setItinerary(data);
        if (data.organizationBranding) {
          setAgencyBranding(data.organizationBranding);
        }
        
        if (data.quoteData) {
          const parsed = typeof data.quoteData === 'string' ? JSON.parse(data.quoteData) : data.quoteData;
          const parsedDays = parsed?.days || parsed;
          if (Array.isArray(parsedDays)) {
            setDays(parsedDays);
          }
        }
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return;
        console.error(err);
        toast.error('Failed to load itinerary. Please verify link.');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    };

    if (inquiryId) {
      fetchItinerary();
    }
    return () => ctrl.abort();
  }, [inquiryId,refresh]);

  if (loading) {
    return (
      <TransactionCheckoutShell titleBadge="Loading Proposal">
        <div className="min-h-[60vh] flex flex-col items-center justify-center">
          <Loader2 className="w-10 h-10 text-[var(--dds-brand-primary)] animate-spin mb-3" />
          <p className="text-xs font-mono uppercase tracking-widest text-[var(--dds-ink-muted)]">
            Loading Curated Proposal…
          </p>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (!itinerary) {
    return (
      <TransactionCheckoutShell titleBadge="Proposal Restricted">
        <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
          <Compass className="w-14 h-14 text-[var(--dds-accent-saffron-ink)] mb-5" />
          <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)] mb-2">
            Itinerary Link Unavailable
          </h1>
          <p className="text-sm text-[var(--dds-ink-muted)] max-w-md mb-6 leading-relaxed">
            This shareable link is invalid, expired, or restricted by operations.
          </p>
          <Button
            onClick={() => (window.location.href = '/')}
            className="h-11 px-6 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs"
          >
            Return to Marketplace
          </Button>
        </div>
      </TransactionCheckoutShell>
    );
  }

  const destinationMain = itinerary.destination.split(',')[0].trim();
  const stage = itinerary.leadStage;
  const closed = ['cancelled','refunded'].includes(itinerary.bookingStatus || '') || ['LOST','CANCELLED'].includes(stage || '');
  const confirmed = !closed && !itinerary.paymentUnderReview && (itinerary.bookingStatus
    ? itinerary.bookingStatus === 'confirmed'
    : !itinerary.acceptedQuote && (stage === 'CONFIRMED' || stage === 'COMPLETED'));
  const payable = !returned && !itinerary.paymentUnderReview && !itinerary.bookingStatus && !confirmed && !closed && itinerary.canPay && Number(itinerary.netPrice)>0;
  const offer = itinerary.acceptedQuote;

  return (
    <TransactionCheckoutShell
      titleBadge={agencyBranding?.agencyName || agencyBranding?.companyName || 'Personalized Itinerary Proposal'}
      maxWidthClassName="max-w-5xl"
    >
      {/* White-Label Partner Header */}
      {agencyBranding && (
        <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] px-5 py-3.5 mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center font-mono font-bold text-white text-xs"
              style={{ backgroundColor: agencyBranding.primaryColor || '#163D32' }}
            >
              {(agencyBranding.agencyName || agencyBranding.companyName || 'K').charAt(0)}
            </div>
            <div>
              <span className="font-semibold text-xs text-[var(--dds-ink-primary)] block">
                {agencyBranding.agencyName || agencyBranding.companyName}
              </span>
              {agencyBranding.agencyTagline && (
                <span className="text-[11px] text-[var(--dds-ink-muted)]">
                  {agencyBranding.agencyTagline}
                </span>
              )}
            </div>
          </div>

          {agencyBranding.phone && (
            <a
              href={`https://wa.me/${agencyBranding.phone.replace(/[^0-9]/g, '')}?text=Hi,%20I%20am%20viewing%20my%20Kashmir%20Itinerary%20(${itinerary.customerName})`}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3.5 rounded-lg bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <span>WhatsApp Specialist</span>
            </a>
          )}
        </div>
      )}

      {/* Editorial Banner */}
      <div className="rounded-2xl bg-[#101714] text-[#FAF9F6] p-6 sm:p-9 border border-white/10 space-y-3 mb-6">
        <span className="inline-block px-2.5 py-1 rounded-md bg-white/10 text-[#E4B169] font-mono text-[11px] uppercase tracking-[0.16em]">
          Custom Proposal · {itinerary.customerName}
        </span>
        <h1 className="dds-editorial-title text-3xl sm:text-5xl text-[#FAF9F6]">
          {offer?.title || 'Your Kashmir experience'}
        </h1>
        <p className="text-sm text-white/75 max-w-xl">
          {offer?.summary || itinerary.destination}
        </p>
        {itinerary.travelStartDate && <p>{itinerary.travelStartDate.slice(0,10)}{itinerary.travelEndDate && ` – ${itinerary.travelEndDate.slice(0,10)}`} · Kashmir local time</p>}
        {!!offer?.inclusionsJson?.length && <p>Includes: {offer.inclusionsJson.join(' · ')}</p>}
        {offer?.cancellationPolicy && <p>Cancellation: {offer.cancellationPolicy}</p>}
      </div>

      {/* Meta Stats Panel */}
      <Card className="bg-[var(--dds-bg-surface)] border dds-hairline p-5 rounded-2xl mb-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-5 text-center divide-y md:divide-y-0 md:divide-x divide-[var(--dds-border-subtle)]">
          <div className="pt-2 md:pt-0">
            <MapPin className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] mx-auto mb-1" />
            <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] uppercase">Destination</p>
            <p className="text-sm font-semibold text-[var(--dds-ink-primary)] mt-0.5">{destinationMain}</p>
          </div>
          <div className="pt-2 md:pt-0">
            <Clock className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] mx-auto mb-1" />
            <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] uppercase">Duration</p>
            <p className="text-sm font-semibold text-[var(--dds-ink-primary)] mt-0.5">{itinerary.duration}</p>
          </div>
          <div className="pt-2 md:pt-0">
            <Users className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] mx-auto mb-1" />
            <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] uppercase">Travelers</p>
            <p className="text-sm font-semibold text-[var(--dds-ink-primary)] mt-0.5">{itinerary.travelers} Guests</p>
          </div>
          <div className="pt-2 md:pt-0">
            <Calendar className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] mx-auto mb-1" />
            <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] uppercase">Prepared</p>
            <p className="text-sm font-semibold text-[var(--dds-ink-primary)] mt-0.5">
              {new Date(itinerary.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
            </p>
          </div>
        </div>
      </Card>

      {/* Advance Payment Action Banner */}
      <div role="status" className="mb-6 p-5 rounded-xl border">
        {itinerary.bookingStatus === 'refunded' ? 'This booking is closed. Your payment has been refunded.' :
          closed ? 'This proposal is closed.' : itinerary.paymentUnderReview ? 'Your operator is checking a payment for this trip. Please contact them before paying again.' :
          confirmed ? 'Booking confirmed.' :
          itinerary.bookingNeedsReview ? 'Payment received. Your operator is reviewing availability. Please contact them before making another payment.' :
          (itinerary.acceptedQuote ? itinerary.bookingStatus === 'pending' : stage === 'PAYMENT_RECEIVED') ? 'Payment received. Booking confirmation is pending.' :
          returned ? 'Waiting for payment verification. Please check the status before paying again.' :
          payable ? 'Payment pending.' : stage === 'PAYMENT_PENDING' ? 'Contact your operator for an updated proposal.' : 'Awaiting a final proposal.'}
        {!confirmed && !closed && <button className="kc-link ml-3" onClick={()=>setRefresh(n=>n+1)}>Check status</button>}
      </div>
      {payable && (
        <Card className="bg-[var(--dds-bg-surface)] border dds-hairline p-6 sm:p-8 rounded-2xl mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-6 shadow-[var(--dds-shadow-raised)]">
          <div className="space-y-2 max-w-lg">
            <Badge className="bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] border-none text-[11px] font-semibold">
              Secure checkout
            </Badge>
            <h2 className="dds-editorial-title text-2xl sm:text-3xl text-[var(--dds-ink-primary)]">
              Review your payment
            </h2>
            <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)] leading-relaxed">
              Your operator’s proposal lists the services included. Check the booking status here after payment.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col items-start md:items-end gap-3 w-full md:w-auto">
            <div className="md:text-right">
              <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] uppercase">Amount due now</p>
              <p className="font-mono text-2xl sm:text-3xl font-bold text-[var(--dds-brand-primary)] tabular-nums">
                ₹{(itinerary.depositInr || itinerary.netPrice)?.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-[var(--dds-ink-muted)]">
                Total quote: ₹{itinerary.netPrice?.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              {Number(itinerary.depositInr)>0 && itinerary.depositInr !== itinerary.netPrice && <Button
                onClick={() => handlePayAdvance(false)}
                disabled={isPaying}
                className="flex-1 sm:flex-none h-11 px-5 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs"
              >
                {isPaying ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Pay deposit
              </Button>}
              <Button
                onClick={() => handlePayAdvance(true)}
                disabled={isPaying}
                variant="outline"
                className="flex-1 sm:flex-none h-11 px-4 rounded-xl dds-hairline font-semibold text-xs"
              >
                Pay Full (100%)
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Day-by-Day Timeline */}
      <div className="space-y-4 mb-10">
        <h2 className="text-sm font-mono uppercase tracking-[0.16em] text-[var(--dds-ink-muted)] font-semibold">
          Detailed Schedule & Accommodations
        </h2>
        {!days.length && <p>Your operator has not published a daily schedule yet.</p>}
        <ItineraryTimeline
          days={days.map((day) => ({
            day: day.day,
            title: day.title,
            description: day.activities || '',
            stayNote: [day.hotelName, day.roomType, day.mealPlan, day.transport].filter(Boolean).join(' · ') || null,
          }))}
        />
      </div>

      {/* Concierge Footer Strip */}
      <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--dds-ink-primary)]">Need itinerary adjustments?</p>
          <p className="text-xs text-[var(--dds-ink-muted)]">Download your PDF copy or message the curation desk directly.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {itinerary.proposalUrl && (
            <Button
              variant="outline"
              onClick={() => window.open(itinerary.proposalUrl || '', '_blank')}
              className="flex-1 sm:flex-none h-10 px-4 rounded-xl dds-hairline text-xs font-semibold gap-2"
            >
              <FileText className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
              <span>PDF Proposal</span>
            </Button>
          )}
          <Button
            onClick={() => {
              const message = `Hello Kashmir Curators, I am reviewing my custom itinerary proposal (ID: ${itinerary.id}). I would like to discuss some details.`;
              window.open(`https://api.whatsapp.com/send?phone=919103798448&text=${encodeURIComponent(message)}`, '_blank');
            }}
            className="flex-1 sm:flex-none h-10 px-5 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-2"
          >
            <MessageSquare className="w-4 h-4 text-[#E4B169]" />
            <span>Chat on WhatsApp</span>
          </Button>
        </div>
      </div>
    </TransactionCheckoutShell>
  );
}
