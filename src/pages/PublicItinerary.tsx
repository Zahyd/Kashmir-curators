import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  FileText,
  Hotel as HotelIcon,
  Loader2,
  MapPin,
  MessageSquare,
  Printer,
  Users,
  XCircle,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { TransactionCheckoutShell } from '@/components/dds';
import { ResilientImage } from '@/components/dds/ResilientImage';
import {
  formatDisplayDateIst,
  formatDisplayTime12h,
  formatInr,
  isSafeUrl,
} from '@/components/itinerary/types';
import '@/components/itinerary/ItineraryPrintStyles.css';

interface PublicDayItem {
  day: number;
  date?: string;
  time?: string;
  title: string;
  location?: string;
  activities?: string;
  description?: string;
  hotelName?: string;
  hotelImage?: string | null;
  roomType?: string;
  mealPlan?: string;
  bedCount?: string;
  transport?: string;
  inclusions?: string[];
  exclusions?: string[];
  tips?: string;
}

interface PublicEnvelope {
  version?: number;
  title?: string;
  summary?: string;
  travelStartDate?: string;
  travelEndDate?: string;
  currency?: string;
  inclusions?: string[];
  exclusions?: string[];
  cancellationPolicy?: string;
  validityDays?: number;
  days?: PublicDayItem[];
}

interface PublicItineraryData {
  id: string;
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  quoteData?: string;
  publicItinerary?: PublicEnvelope;
  proposalUrl?: string | null;
  status: string;
  leadStage?: string;
  netPrice?: number;
  bookingStatus?: string | null;
  bookingNeedsReview?: boolean;
  paymentUnderReview?: boolean;
  depositInr?: number | null;
  canPay?: boolean;
  travelStartDate?: string;
  travelEndDate?: string;
  acceptedQuote?: {
    title: string;
    summary?: string;
    inclusionsJson?: string[];
    cancellationPolicy?: string;
  };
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
  const { token } = useAuth();
  const [refresh, setRefresh] = useState(0);
  const returned = new URLSearchParams(window.location.search).get('payment') === 'success';
  const [itinerary, setItinerary] = useState<PublicItineraryData | null>(null);
  const [envelope, setEnvelope] = useState<PublicEnvelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPaying, setIsPaying] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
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

      const provider =
        import.meta.env.VITE_CHECKOUT_PROVIDER === 'stripe'
          ? 'stripe/create-checkout-session'
          : 'razorpay/create-payment-link';
      const response = await fetch(`${API_BASE_URL}/payments/${provider}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          inquiryId: itinerary?.id,
          amount: depositAmount,
          customerEmail: '',
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to initialize payment');
      }
      if (data.sessionUrl && !data.isMock) {
        try {
          const parsedCheckout = new URL(data.sessionUrl, window.location.origin);
          const allowedPaymentHost = /(^|\.)(razorpay\.com|rzp\.io|stripe\.com)$/i.test(parsedCheckout.hostname);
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
        setEnvelope(null);
        setAgencyBranding(null);
        const response = await fetch(`${API_BASE_URL}/inquiries/public/${inquiryId}`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        if (!response.ok) {
          throw new Error('Itinerary not found or expired');
        }
        const data = (await response.json()) as PublicItineraryData & {
          organizationBranding?: AgencyBrandingConfig;
        };
        setItinerary(data);
        if (data.organizationBranding) {
          setAgencyBranding(data.organizationBranding);
        }

        if (data.publicItinerary && typeof data.publicItinerary === 'object') {
          setEnvelope(data.publicItinerary);
        } else if (data.quoteData) {
          try {
            const parsed = typeof data.quoteData === 'string' ? JSON.parse(data.quoteData) : data.quoteData;
            if (Array.isArray(parsed)) {
              setEnvelope({ version: 2, days: parsed });
            } else if (parsed && typeof parsed === 'object') {
              setEnvelope(parsed as PublicEnvelope);
            }
          } catch {
            setEnvelope({ version: 2, days: [] });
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
      void fetchItinerary();
    }
    return () => ctrl.abort();
  }, [inquiryId, refresh]);

  const days = useMemo(() => (Array.isArray(envelope?.days) ? envelope!.days : []), [envelope]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      toast.success('Proposal link copied to clipboard.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Could not copy link automatically.');
    }
  };

  if (loading) {
    return (
      <TransactionCheckoutShell titleBadge="Loading Proposal">
        <div className="min-h-[60vh] flex flex-col items-center justify-center">
          <Loader2 className="w-10 h-10 text-[#0B332B] animate-spin mb-3" />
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
          <Compass className="w-14 h-14 text-[#73440A] mb-5" />
          <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)] mb-2">
            Itinerary Link Unavailable
          </h1>
          <p className="text-sm text-[var(--dds-ink-muted)] max-w-md mb-6 leading-relaxed">
            This shareable link is invalid, expired, or restricted by operations.
          </p>
          <Button
            onClick={() => (window.location.href = '/')}
            className="h-11 px-6 rounded-xl bg-[#0B332B] hover:bg-[#12483D] text-[#FAF9F6] font-semibold text-xs"
          >
            Return to Marketplace
          </Button>
        </div>
      </TransactionCheckoutShell>
    );
  }

  const destinationMain = itinerary.destination.split(',')[0].trim();
  const stage = itinerary.leadStage;
  const closed =
    ['cancelled', 'refunded'].includes(itinerary.bookingStatus || '') ||
    ['LOST', 'CANCELLED'].includes(stage || '');
  const confirmed =
    !closed &&
    !itinerary.paymentUnderReview &&
    (itinerary.bookingStatus
      ? itinerary.bookingStatus === 'confirmed'
      : !itinerary.acceptedQuote && (stage === 'CONFIRMED' || stage === 'COMPLETED'));
  const payable =
    !returned &&
    !itinerary.paymentUnderReview &&
    !itinerary.bookingStatus &&
    !confirmed &&
    !closed &&
    itinerary.canPay &&
    Number(itinerary.netPrice) > 0;
  const offer = itinerary.acceptedQuote;

  const inclusionsList =
    offer?.inclusionsJson && offer.inclusionsJson.length > 0
      ? offer.inclusionsJson
      : envelope?.inclusions || [];
  const exclusionsList = envelope?.exclusions || [];
  const cancellationText = offer?.cancellationPolicy || envelope?.cancellationPolicy || '';
  const agencyDisplayName =
    agencyBranding?.agencyName || agencyBranding?.companyName || 'Kashmir Curators';
  const contactPhoneClean = (agencyBranding?.phone || '919103798448').replace(/[^0-9]/g, '');
  const travelStart = itinerary.travelStartDate || envelope?.travelStartDate;
  const travelEnd = itinerary.travelEndDate || envelope?.travelEndDate;

  return (
    <TransactionCheckoutShell
      titleBadge={agencyDisplayName}
      maxWidthClassName="max-w-5xl"
    >
      <div className="kc-print-surface space-y-6">
        {/* White-Label Partner Header */}
        {agencyBranding && (
          <div className="kc-no-print rounded-2xl border border-[#151A17]/10 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3">
              {agencyBranding.logoUrl && isSafeUrl(agencyBranding.logoUrl) ? (
                <div className="w-10 h-10 rounded-xl overflow-hidden border border-[#151A17]/10 bg-[#FAF9F6]">
                  <ResilientImage
                    src={agencyBranding.logoUrl}
                    alt={agencyDisplayName}
                    objectFit="contain"
                    optimizeWidth={160}
                  />
                </div>
              ) : (
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center font-mono font-bold text-white text-sm"
                  style={{ backgroundColor: agencyBranding.primaryColor || '#0B332B' }}
                >
                  {agencyDisplayName.charAt(0)}
                </div>
              )}
              <div>
                <span className="font-semibold text-sm text-[#151A17] block">
                  {agencyDisplayName}
                </span>
                {agencyBranding.agencyTagline && (
                  <span className="text-xs text-[#526058]">
                    {agencyBranding.agencyTagline}
                  </span>
                )}
              </div>
            </div>

            {agencyBranding.phone && (
              <a
                href={`https://wa.me/${contactPhoneClean}?text=${encodeURIComponent(
                  `Hi, I am viewing my Kashmir Itinerary (${itinerary.customerName})`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 rounded-xl bg-[#E5F3EB] text-[#14532D] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#d5ebd9] transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                WhatsApp Specialist
              </a>
            )}
          </div>
        )}

        {/* Cinematic Himalayan Emerald Hero Banner */}
        <section className="rounded-3xl bg-[#0B332B] text-[#FAF9F6] p-7 sm:p-10 border border-[#C99A54]/30 space-y-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-block px-3 py-1 rounded-full bg-white/10 text-[#E4B169] font-mono text-[11px] uppercase tracking-[0.16em]">
              Custom Proposal · {itinerary.customerName}
            </span>
            {envelope?.validityDays ? (
              <span className="text-xs text-[#FAF9F6]/70">
                Quote valid for {envelope.validityDays} days
              </span>
            ) : null}
          </div>

          <h1 className="dds-editorial-title text-3xl sm:text-5xl text-[#FAF9F6] leading-tight">
            {offer?.title || envelope?.title || 'Your Kashmir experience'}
          </h1>

          <p className="text-sm sm:text-base text-[#FAF9F6]/80 max-w-2xl leading-relaxed">
            {offer?.summary || envelope?.summary || itinerary.destination}
          </p>

          {travelStart && (
            <p className="inline-flex items-center gap-2 text-xs text-[#E4B169] font-medium">
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              {formatDisplayDateIst(travelStart)}
              {travelEnd ? ` – ${formatDisplayDateIst(travelEnd)}` : ''} · Kashmir local time (IST)
            </p>
          )}

          {!!offer?.inclusionsJson?.length && (
            <p className="text-xs text-[#FAF9F6]/80">
              Includes: {offer.inclusionsJson.join(' · ')}
            </p>
          )}
          {offer?.cancellationPolicy && (
            <p className="text-xs text-[#FAF9F6]/75">
              Cancellation: {offer.cancellationPolicy}
            </p>
          )}
        </section>

        {/* Quick Actions Bar (Print / Copy Link) */}
        <div className="kc-no-print flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#526058]">
            Prepared on{' '}
            {new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              dateStyle: 'medium',
            }).format(new Date(itinerary.createdAt))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyShareLink}
              className="h-9 rounded-xl border-[#151A17]/15 bg-white text-xs font-semibold gap-1.5"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#14532D]" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Link
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="h-9 rounded-xl border-[#151A17]/15 bg-white text-xs font-semibold gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Save PDF
            </Button>
          </div>
        </div>

        {/* Meta Stats Strip */}
        <Card className="bg-white border border-[#151A17]/10 p-5 rounded-2xl shadow-sm">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-5 text-center md:divide-x divide-[#151A17]/10">
            <div>
              <MapPin className="w-4 h-4 text-[#C99A54] mx-auto mb-1" aria-hidden="true" />
              <p className="text-[10px] font-mono text-[#526058] uppercase tracking-wider">Destination</p>
              <p className="text-sm font-semibold text-[#151A17] mt-0.5">{destinationMain}</p>
            </div>
            <div>
              <Clock className="w-4 h-4 text-[#C99A54] mx-auto mb-1" aria-hidden="true" />
              <p className="text-[10px] font-mono text-[#526058] uppercase tracking-wider">Duration</p>
              <p className="text-sm font-semibold text-[#151A17] mt-0.5">{itinerary.duration}</p>
            </div>
            <div>
              <Users className="w-4 h-4 text-[#C99A54] mx-auto mb-1" aria-hidden="true" />
              <p className="text-[10px] font-mono text-[#526058] uppercase tracking-wider">Travelers</p>
              <p className="text-sm font-semibold text-[#151A17] mt-0.5">{itinerary.travelers} Guests</p>
            </div>
            <div>
              <Calendar className="w-4 h-4 text-[#C99A54] mx-auto mb-1" aria-hidden="true" />
              <p className="text-[10px] font-mono text-[#526058] uppercase tracking-wider">Package Quote</p>
              <p className="text-sm font-mono font-bold text-[#0B332B] mt-0.5 tabular-nums">
                {Number(itinerary.netPrice) > 0 ? formatInr(itinerary.netPrice) : 'Pending'}
              </p>
            </div>
          </div>
        </Card>

        {/* Booking / Payment Status Banner — preserves exact server-verified copy */}
        <div
          role="status"
          className="rounded-2xl border border-[#151A17]/15 bg-white px-5 py-4 text-sm font-medium text-[#151A17] flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            {itinerary.bookingStatus === 'refunded'
              ? 'This booking is closed. Your payment has been refunded.'
              : closed
                ? 'This proposal is closed.'
                : itinerary.paymentUnderReview
                  ? 'Your operator is checking a payment for this trip. Please contact them before paying again.'
                  : confirmed
                    ? 'Booking confirmed.'
                    : itinerary.bookingNeedsReview
                      ? 'Payment received. Your operator is reviewing availability. Please contact them before making another payment.'
                      : (itinerary.acceptedQuote ? itinerary.bookingStatus === 'pending' : stage === 'PAYMENT_RECEIVED')
                        ? 'Payment received. Booking confirmation is pending.'
                        : returned
                          ? 'Waiting for payment verification. Please check the status before paying again.'
                          : payable
                            ? 'Payment pending.'
                            : stage === 'PAYMENT_PENDING'
                              ? 'Contact your operator for an updated proposal.'
                              : 'Awaiting a final proposal.'}
          </span>
          {!confirmed && !closed && (
            <button
              type="button"
              className="kc-link text-xs font-semibold text-[#0B332B] underline underline-offset-4"
              onClick={() => setRefresh((n) => n + 1)}
            >
              Check status
            </button>
          )}
        </div>

        {/* Secure Advance Payment Card */}
        {payable && (
          <Card className="kc-no-print bg-white border border-[#0B332B]/20 p-6 sm:p-8 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 shadow-md">
            <div className="space-y-2 max-w-lg">
              <Badge className="bg-[#E5F3EB] text-[#14532D] border-none text-[11px] font-semibold">
                Secure checkout
              </Badge>
              <h2 className="dds-editorial-title text-2xl sm:text-3xl text-[#151A17]">
                Review your payment
              </h2>
              <p className="text-xs sm:text-sm text-[#526058] leading-relaxed">
                Your operator’s proposal lists the services included. Check the booking status here after payment.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row md:flex-col items-start md:items-end gap-3 w-full md:w-auto">
              <div className="md:text-right">
                <p className="text-[10px] font-mono text-[#526058] uppercase">Amount due now</p>
                <p className="font-mono text-2xl sm:text-3xl font-bold text-[#0B332B] tabular-nums">
                  ₹{(itinerary.depositInr || itinerary.netPrice)?.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-[#526058]">
                  Total quote: ₹{itinerary.netPrice?.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                {Number(itinerary.depositInr) > 0 && itinerary.depositInr !== itinerary.netPrice && (
                  <Button
                    onClick={() => handlePayAdvance(false)}
                    disabled={isPaying}
                    className="flex-1 sm:flex-none h-11 px-5 rounded-xl bg-[#0B332B] hover:bg-[#12483D] text-[#FAF9F6] font-semibold text-xs"
                  >
                    {isPaying ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Pay deposit
                  </Button>
                )}
                <Button
                  onClick={() => handlePayAdvance(true)}
                  disabled={isPaying}
                  variant="outline"
                  className="flex-1 sm:flex-none h-11 px-4 rounded-xl border-[#151A17]/20 font-semibold text-xs"
                >
                  Pay Full (100%)
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Day-by-Day Rich Itinerary Cards */}
        <section className="space-y-4">
          <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-[#526058] font-semibold">
            Detailed Schedule &amp; Accommodations
          </h2>
          {!days.length ? (
            <div className="rounded-2xl border border-[#151A17]/10 bg-white p-8 text-center text-sm text-[#526058]">
              Your operator has not published a daily schedule yet.
            </div>
          ) : (
            <ol className="space-y-4">
              {days.map((day, idx) => {
                const imgOk = Boolean(day.hotelImage && isSafeUrl(day.hotelImage));
                const narrative = day.activities || day.description || '';
                const dateLabel = formatDisplayDateIst(day.date);
                const timeLabel = formatDisplayTime12h(day.time);
                return (
                  <li
                    key={`${day.day}-${idx}`}
                    className="kc-print-avoid-break rounded-2xl border border-[#151A17]/10 bg-white overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12"
                  >
                    {imgOk && (
                      <div className="md:col-span-4 aspect-[4/3] md:aspect-auto bg-[#0B332B]">
                        <ResilientImage
                          src={day.hotelImage || undefined}
                          alt={day.hotelName || day.title}
                          category={day.hotelName || day.location || 'stay'}
                          optimizeWidth={640}
                        />
                      </div>
                    )}
                    <div className={`${imgOk ? 'md:col-span-8' : 'md:col-span-12'} p-5 sm:p-6 space-y-3`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-lg bg-[#0B332B] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#FAF9F6]">
                          DAY {day.day || idx + 1}
                        </span>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#526058]">
                          {day.location && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#73440A]">
                              <MapPin className="w-3 h-3" aria-hidden="true" />
                              {day.location}
                            </span>
                          )}
                          {dateLabel && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3" aria-hidden="true" />
                              {dateLabel}
                              {timeLabel ? ` · ${timeLabel}` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="text-lg font-semibold text-[#151A17]">{day.title}</h3>

                      {narrative && (
                        <p className="text-sm text-[#34403A] whitespace-pre-line leading-relaxed">
                          {narrative}
                        </p>
                      )}

                      {(day.hotelName || day.mealPlan || day.transport || day.roomType) && (
                        <div className="flex flex-wrap gap-2 pt-1 text-xs">
                          {day.hotelName && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F0E9] px-3 py-1 text-[#151A17] font-medium">
                              <HotelIcon className="w-3.5 h-3.5 text-[#73440A]" aria-hidden="true" />
                              {day.hotelName}
                              {day.roomType ? ` · ${day.roomType}` : ''}
                            </span>
                          )}
                          {day.mealPlan && (
                            <span className="rounded-full bg-[#E5F3EB] px-3 py-1 font-semibold text-[#14532D]">
                              {day.mealPlan}
                            </span>
                          )}
                          {day.transport && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F0E9] px-3 py-1 text-[#151A17] font-medium">
                              <Car className="w-3.5 h-3.5 text-[#0B332B]" aria-hidden="true" />
                              {day.transport}
                            </span>
                          )}
                        </div>
                      )}

                      {((day.inclusions && day.inclusions.length > 0) ||
                        (day.exclusions && day.exclusions.length > 0)) && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {(day.inclusions || []).map((inc, i) => (
                            <span
                              key={`inc-${i}`}
                              className="inline-flex items-center gap-1 rounded-full bg-[#E5F3EB]/75 px-2.5 py-0.5 text-[11px] text-[#14532D]"
                            >
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              {inc}
                            </span>
                          ))}
                          {(day.exclusions || []).map((exc, i) => (
                            <span
                              key={`exc-${i}`}
                              className="inline-flex items-center gap-1 rounded-full bg-[#FAE8E8]/80 px-2.5 py-0.5 text-[11px] text-[#8A1C1C]"
                            >
                              <XCircle className="w-3 h-3" aria-hidden="true" />
                              {exc}
                            </span>
                          ))}
                        </div>
                      )}

                      {day.tips && (
                        <p className="rounded-xl bg-[#FBF1DE] px-3.5 py-2 text-xs text-[#73440A]">
                          Traveler tip: {day.tips}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Trip-Level Inclusions, Exclusions & Cancellation */}
        {(inclusionsList.length > 0 || exclusionsList.length > 0) && (
          <section className="kc-print-avoid-break grid grid-cols-1 md:grid-cols-2 gap-4">
            {inclusionsList.length > 0 && (
              <div className="rounded-2xl border border-[#14532D]/15 bg-white p-5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#14532D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Inclusions
                </h3>
                <ul className="space-y-1.5 text-sm text-[#34403A]">
                  {inclusionsList.map((inc, i) => (
                    <li key={`${inc}-${i}`}>• {inc}</li>
                  ))}
                </ul>
              </div>
            )}
            {exclusionsList.length > 0 && (
              <div className="rounded-2xl border border-[#8A1C1C]/15 bg-white p-5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8A1C1C] flex items-center gap-1.5">
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  Exclusions
                </h3>
                <ul className="space-y-1.5 text-sm text-[#34403A]">
                  {exclusionsList.map((exc, i) => (
                    <li key={`${exc}-${i}`}>• {exc}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {cancellationText && (
          <section className="kc-print-avoid-break rounded-2xl border border-[#151A17]/10 bg-white p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#526058] mb-1.5">
              Cancellation Policy
            </h3>
            <p className="text-sm text-[#34403A] leading-relaxed whitespace-pre-line">
              {cancellationText}
            </p>
          </section>
        )}

        {/* Concierge Footer Strip */}
        <div className="kc-no-print rounded-2xl border border-[#151A17]/10 bg-white p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
          <div>
            <p className="text-sm font-semibold text-[#151A17]">Need itinerary adjustments?</p>
            <p className="text-xs text-[#526058]">
              Save your A4 PDF copy or message the curation desk directly on WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {itinerary.proposalUrl && isSafeUrl(itinerary.proposalUrl) && (
              <Button
                variant="outline"
                onClick={() => window.open(itinerary.proposalUrl || '', '_blank', 'noopener,noreferrer')}
                className="flex-1 sm:flex-none h-10 px-4 rounded-xl border-[#151A17]/15 text-xs font-semibold gap-2"
              >
                <FileText className="w-4 h-4 text-[#C99A54]" aria-hidden="true" />
                <span>PDF Proposal</span>
              </Button>
            )}
            <Button
              onClick={() => {
                const message = `Hello ${agencyDisplayName}, I am reviewing my custom itinerary proposal (ID: ${itinerary.id}). I would like to discuss some details.`;
                window.open(
                  `https://wa.me/${contactPhoneClean}?text=${encodeURIComponent(message)}`,
                  '_blank',
                  'noopener,noreferrer'
                );
              }}
              className="flex-1 sm:flex-none h-10 px-5 rounded-xl bg-[#0B332B] hover:bg-[#12483D] text-[#FAF9F6] text-xs font-semibold gap-2"
            >
              <MessageSquare className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
              <span>Chat on WhatsApp</span>
            </Button>
          </div>
        </div>
      </div>
    </TransactionCheckoutShell>
  );
}
