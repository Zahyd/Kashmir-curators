import React, { useEffect, useState } from 'react';
import {
  Package,
  Building,
  Car,
  Calendar,
  Ticket,
  ShieldCheck,
  AlertCircle,
  Loader2,
  MapPin,
  Search,
  ArrowRight,
  Compass,
  Star,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { extractBookingDestination, formatInr, formatShortIstDate } from '../journeyEngine';
import { commerceApi, type CancellationPreview } from '@/lib/commerceApi';
import type { CustomerBooking } from '../types';
import { DashboardSkeletonCards, QueryErrorState } from './QueryStateBanner';
import RateExperienceDrawer from './RateExperienceDrawer';
import { ActivePriceFreezesPanel } from '@/components/inventory/PriceFreezeControl';
import { OfflinePassportBanner } from '@/components/common/OfflinePassportBanner';

interface MyTripsWorkspaceProps {
  bookings: CustomerBooking[];
  isLoading: boolean;
  error: string | null;
  isOffline: boolean;
  isUnauthorized: boolean;
  onRetry: () => void;
  onCancelBooking: (id: string) => Promise<void>;
  cancellingId: string | null;
  onShowSlip: (slip: { type: 'hotel' | 'flight' | 'cab'; booking: CustomerBooking }) => void;
  onShowSafetyCard: (bookingId?: string) => void;
  onOpenTripDetails: (booking: CustomerBooking) => void;
  onOpenDriverTracking: (booking: CustomerBooking) => void;
  highlightedBookingId?: string | null;
}

export const MyTripsWorkspace: React.FC<MyTripsWorkspaceProps> = ({
  bookings,
  isLoading,
  error,
  isOffline,
  isUnauthorized,
  onRetry,
  onCancelBooking,
  cancellingId,
  onShowSlip,
  onShowSafetyCard,
  onOpenTripDetails,
  onOpenDriverTracking,
  highlightedBookingId,
}) => {
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [cancelModalBooking, setCancelModalBooking] = useState<CustomerBooking | null>(null);
  const [cancelPreview, setCancelPreview] = useState<CancellationPreview | null>(null);
  const [cancelPreviewLoading, setCancelPreviewLoading] = useState(false);
  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false);
  const [reviewFocusBookingId, setReviewFocusBookingId] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightedBookingId) return;
    const node = document.getElementById(`booking-card-${highlightedBookingId}`);
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightedBookingId, bookings.length]);

  useEffect(() => {
    if (!cancelModalBooking) {
      setCancelPreview(null);
      setCancelPreviewLoading(false);
      return;
    }
    let active = true;
    setCancelPreviewLoading(true);
    commerceApi
      .previewCancellation(cancelModalBooking.id)
      .then((res) => {
        if (active) setCancelPreview(res);
      })
      .catch(() => {
        if (active) setCancelPreview(null);
      })
      .finally(() => {
        if (active) setCancelPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cancelModalBooking]);

  const filteredBookings = bookings.filter((b) => {
    if (filterStatus === 'ACTIVE' && !['confirmed', 'pending', 'pending_payment'].includes(b.status)) return false;
    if (filterStatus === 'COMPLETED' && b.status !== 'completed') return false;
    if (filterStatus === 'CANCELLED' && !['cancelled', 'refunded'].includes(b.status)) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return b.itemName.toLowerCase().includes(q) || b.id.toLowerCase().includes(q);
    }
    return true;
  });

  const getStatusClass = (status: string, paymentUnderReview?: boolean) => {
    if (paymentUnderReview) return 'tos-pill-warn';
    switch (status) {
      case 'confirmed':
        return 'tos-pill-ok';
      case 'pending':
      case 'pending_payment':
        return 'tos-pill-warn';
      case 'cancelled':
      case 'refunded':
        return 'tos-pill-err';
      default:
        return 'tos-pill-neutral';
    }
  };

  const getTypeIcon = (type: string) => {
    if (type === 'hotel') return <Building className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />;
    if (type === 'cab') return <Car className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />;
    return <Package className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />;
  };

  return (
    <div className="space-y-5 text-left">
      <OfflinePassportBanner bookings={bookings} isOffline={isOffline} onRefresh={onRetry} />
      <ActivePriceFreezesPanel />
      <section className="tos-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
              My Trips & Bookings
            </h2>
            <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
              Review confirmed stays, transfers, packages, and supplier responses.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--tos-ink-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search bookings"
              placeholder="Search reference or stay..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="tos-input pl-10"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-t pt-3" style={{ borderColor: 'var(--tos-border)' }}>
          {[
            { id: 'ALL', label: `All (${bookings.length})` },
            {
              id: 'ACTIVE',
              label: `Active (${bookings.filter((b) => ['confirmed', 'pending', 'pending_payment'].includes(b.status)).length})`,
            },
            { id: 'COMPLETED', label: `Completed (${bookings.filter((b) => b.status === 'completed').length})` },
            { id: 'CANCELLED', label: `Cancelled (${bookings.filter((b) => ['cancelled', 'refunded'].includes(b.status)).length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filterStatus === tab.id}
              onClick={() => setFilterStatus(tab.id as typeof filterStatus)}
              className="tos-tab-chip tos-num"
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setReviewFocusBookingId(null);
              setReviewDrawerOpen(true);
            }}
            className="ml-auto shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full text-xs font-semibold border border-[#C99A54]/45 text-[#0B332B] hover:bg-[#C99A54]/15 transition-colors"
          >
            <Star className="w-3.5 h-3.5 text-[#C99A54]" aria-hidden="true" />
            <span>Rate Experiences</span>
          </button>
        </div>
      </section>

      {isLoading ? (
        <DashboardSkeletonCards count={3} />
      ) : error ? (
        <QueryErrorState
          title="Could not load your bookings"
          message={error}
          isOffline={isOffline}
          isUnauthorized={isUnauthorized}
          onRetry={onRetry}
        />
      ) : filteredBookings.length === 0 ? (
        <div className="tos-card p-10 sm:p-12 text-center space-y-3">
          <Ticket className="w-10 h-10 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
          <h3 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
            {bookings.length === 0 ? 'No Bookings Yet' : 'No Matching Bookings'}
          </h3>
          <p className="text-sm max-w-sm mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
            {searchQuery.trim()
              ? `No bookings match "${searchQuery}". Try clearing your search.`
              : bookings.length === 0
                ? 'When you reserve a stay, chauffeur transfer, or custom package, it appears here.'
                : 'No reservations match this status filter.'}
          </p>
          <Link to="/explore" className="tos-btn-primary text-xs inline-flex mt-1">
            <Compass className="w-4 h-4" aria-hidden="true" />
            <span>Explore Kashmir</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((booking) => {
            const isConfirmed = booking.status === 'confirmed' && !booking.paymentUnderReview;
            const isPending = booking.status === 'pending' || booking.status === 'pending_payment';
            const details = booking.details || {};
            const marketplace = Boolean(details.inquiryId && details.quoteId);
            const destination = extractBookingDestination(booking);
            const statusText = booking.paymentUnderReview ? 'Payment under review' : booking.status;

            const isHighlighted = Boolean(highlightedBookingId && booking.id === highlightedBookingId);

            return (
              <article
                id={`booking-card-${booking.id}`}
                key={booking.id}
                className="tos-card overflow-hidden flex flex-col md:flex-row transition-colors hover:border-[var(--tos-border-strong)]"
                style={isHighlighted ? { borderColor: 'var(--tos-gold)', boxShadow: '0 0 0 2px var(--tos-gold)' } : undefined}
              >
                <div
                  className="md:w-44 p-5 flex flex-row md:flex-col items-center justify-between md:justify-center gap-3 border-b md:border-b-0 md:border-r shrink-0"
                  style={{ background: 'var(--tos-surface-soft)', borderColor: 'var(--tos-border)' }}
                >
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center border shrink-0"
                    style={{ background: 'var(--tos-surface)', borderColor: 'var(--tos-border)' }}
                  >
                    {getTypeIcon(booking.type)}
                  </div>
                  <span className={`tos-pill ${getStatusClass(booking.status, booking.paymentUnderReview)}`}>
                    {statusText}
                  </span>
                </div>

                <div className="flex-1 p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--tos-border)' }}>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold" style={{ color: 'var(--tos-gold-ink)' }}>
                          #{booking.id.toUpperCase().slice(0, 8)}
                        </span>
                        <span style={{ color: 'var(--tos-ink-muted)' }}>
                          {{ package: 'Trip', hotel: 'Stay', cab: 'Transport', listing: 'Partner booking' }[booking.type] || 'Booking'}
                        </span>
                      </div>
                      <h3 className="tos-display text-xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
                        {booking.itemName}
                      </h3>
                    </div>

                    <div className="sm:text-right shrink-0">
                      <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>
                        Booking total
                      </span>
                      <span className="tos-display tos-num text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        {formatInr(booking.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="tos-pill tos-pill-neutral">
                      <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {marketplace && !details.checkIn
                          ? 'Travel dates pending'
                          : formatShortIstDate(details.checkIn || booking.bookingDate)}
                      </span>
                    </span>
                    <span className="tos-pill tos-pill-neutral">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{destination}</span>
                    </span>
                  </div>

                  {marketplace && (
                    <div className="tos-card-soft p-3.5 text-xs sm:text-sm space-y-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                      {details.operatorName && <p>Operator: {details.operatorName}</p>}
                      {Number(details.amountReceived) > 0 && (
                        <p className="tos-num">Payment received: {formatInr(Number(details.amountReceived))}</p>
                      )}
                      {Number(details.amountRefunded) > 0 && (
                        <p className="tos-num font-semibold" style={{ color: 'var(--tos-ink)' }}>
                          Refunded: {formatInr(Number(details.amountRefunded))}
                        </p>
                      )}
                      {booking.paymentUnderReview ? (
                        <p>Contact your operator before making another payment.</p>
                      ) : isPending ? (
                        <p>
                          {details.needsReview
                            ? 'Your operator is reviewing availability.'
                            : 'Awaiting supplier confirmation.'}
                        </p>
                      ) : null}
                      <Link
                        reloadDocument
                        className="inline-flex items-center gap-1 min-h-[40px] font-semibold underline underline-offset-4"
                        style={{ color: 'var(--tos-accent-ink)' }}
                        to={`/itinerary/${encodeURIComponent(details.inquiryId)}`}
                      >
                        <span>View quote and booking status</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenTripDetails(booking)}
                      className="tos-btn-primary text-xs min-h-[38px] px-4"
                    >
                      <span>Trip details</span>
                    </button>

                    {isConfirmed && (booking.type === 'hotel' || details.hotelName) && (
                      <button
                        type="button"
                        onClick={() => onShowSlip({ type: 'hotel', booking })}
                        className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                      >
                        <Building className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Stay details</span>
                      </button>
                    )}

                    {isConfirmed && details.flightNo && (
                      <button
                        type="button"
                        onClick={() => onShowSlip({ type: 'flight', booking })}
                        className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                      >
                        <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Flight details</span>
                      </button>
                    )}

                    {isConfirmed && (booking.type === 'cab' || details.driverName || details.cabAllocation?.driverName) && (
                      <button
                        type="button"
                        onClick={() => onOpenDriverTracking(booking)}
                        className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                      >
                        <Car className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Chauffeur status</span>
                      </button>
                    )}

                    {isConfirmed && (
                      <button
                        type="button"
                        onClick={() => onShowSafetyCard(booking.id)}
                        className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Safety pass</span>
                      </button>
                    )}

                    {booking.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewFocusBookingId(booking.id);
                          setReviewDrawerOpen(true);
                        }}
                        className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                      >
                        <Star className="w-3.5 h-3.5 text-[#C99A54]" aria-hidden="true" />
                        <span>Rate Experience</span>
                      </button>
                    )}

                    {(booking.status === 'confirmed' || isPending) && (
                      <button
                        type="button"
                        onClick={() => setCancelModalBooking(booking)}
                        className="min-h-[38px] px-3 rounded-full text-xs font-semibold ml-auto transition-colors hover:bg-[var(--tos-err-bg)]"
                        style={{ color: 'var(--tos-err-ink)' }}
                      >
                        Cancel Booking
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Cancel Booking Dialog */}
      <Dialog open={!!cancelModalBooking} onOpenChange={(open) => !open && setCancelModalBooking(null)}>
        {cancelModalBooking && (
          <DialogContent className="tos-dialog p-6 max-w-md">
            <DialogHeader className="text-left">
              <DialogTitle
                className="tos-display text-xl font-semibold flex items-center gap-2"
                style={{ color: 'var(--tos-err-ink)' }}
              >
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
                <span>Cancel Reservation</span>
              </DialogTitle>
            </DialogHeader>

            <div className="py-3 space-y-4 text-left text-sm">
              <p
                className="p-4 rounded-2xl leading-relaxed"
                style={{ background: 'var(--tos-err-bg)', color: 'var(--tos-err-ink)' }}
              >
                {cancelPreviewLoading
                  ? 'Checking applicable cancellation policy slab…'
                  : cancelPreview
                    ? `${cancelPreview.appliedSlab.label}: ${cancelPreview.refundPct}% refundable (${formatInr(cancelPreview.refundAmountInr)} refund, ${formatInr(cancelPreview.cancellationFeeInr)} fee).`
                    : 'Cancel this booking? Your operator’s cancellation terms apply. Contact the operator about any refund.'}
              </p>

              {cancelPreview && cancelPreview.slabs.length > 0 && (
                <ul className="tos-card-soft p-3 space-y-1 text-xs">
                  {cancelPreview.slabs.map((slab) => (
                    <li key={slab.label} className="flex justify-between gap-2">
                      <span style={{ color: 'var(--tos-ink-muted)' }}>{slab.label}</span>
                      <span className="font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>
                        {slab.refundPct}% refund
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="tos-card-soft p-4 space-y-1">
                <p className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                  {cancelModalBooking.itemName}
                </p>
                <p className="text-xs font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                  Ref: #{cancelModalBooking.id.toUpperCase().slice(0, 10)}
                </p>
                <p className="text-sm font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>
                  Total: {formatInr(cancelModalBooking.totalAmount)}
                </p>
              </div>
            </div>

            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={() => setCancelModalBooking(null)}
                className="tos-btn-secondary text-xs"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={cancellingId === cancelModalBooking.id}
                onClick={async () => {
                  await onCancelBooking(cancelModalBooking.id);
                  setCancelModalBooking(null);
                }}
                className="min-h-[44px] px-5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                style={{ background: '#b91c1c', color: '#FFFFFF' }}
              >
                {cancellingId === cancelModalBooking.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Cancelling...</span>
                  </>
                ) : (
                  'Confirm Cancellation'
                )}
              </button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <RateExperienceDrawer
        open={reviewDrawerOpen}
        onOpenChange={setReviewDrawerOpen}
        focusBookingId={reviewFocusBookingId}
      />
    </div>
  );
};

export default MyTripsWorkspace;
