import React from 'react';
import {
  ArrowRight,
  Calendar,
  Car,
  CloudSun,
  Compass,
  CreditCard,
  FileSpreadsheet,
  MapPin,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  Wallet,
  ShoppingBag,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  extractBookingDestination,
  formatInr,
  formatShortIstDate,
  getBookingImage,
  getGreetingByHour,
} from '../journeyEngine';
import type {
  CustomerBooking,
  JourneySelection,
  LiveAdvisoryItem,
  ProfileTabId,
  TravelerLedgerResponse,
  TravelerNotification,
  TravelerRecommendation,
} from '../types';
import { QueryErrorState } from './QueryStateBanner';

interface TravelerOverviewProps {
  userName?: string | null;
  journey: JourneySelection;
  bookingsLoading: boolean;
  bookingsError: string | null;
  bookingsUnauthorized: boolean;
  onRetryBookings: () => void;
  ledger?: TravelerLedgerResponse | null;
  advisories: LiveAdvisoryItem[];
  advisoriesError: boolean;
  notifications: TravelerNotification[];
  recommendations: TravelerRecommendation[];
  cartCount?: number;
  isOffline: boolean;
  onNavigateTab: (tab: ProfileTabId) => void;
  onOpenTripDetails: (booking: CustomerBooking) => void;
  onOpenSafetyCard: (bookingId: string) => void;
  onOpenTracking: (booking: CustomerBooking) => void;
  onOpenAi: (prompt?: string) => void;
}

export const TravelerOverview: React.FC<TravelerOverviewProps> = ({
  userName,
  journey,
  bookingsLoading,
  bookingsError,
  bookingsUnauthorized,
  onRetryBookings,
  ledger,
  advisories,
  advisoriesError,
  notifications,
  recommendations,
  cartCount = 0,
  isOffline,
  onNavigateTab,
  onOpenTripDetails,
  onOpenSafetyCard,
  onOpenTracking,
  onOpenAi,
}) => {
  const { primaryBooking, customerState, countdown, primaryReason } = journey;
  const greeting = getGreetingByHour(userName);

  const stateHeadline: Record<typeof customerState, string> = {
    new_traveler: 'Ready to shape your first Kashmir journey.',
    trip_planning: 'Your proposals and requests are in progress.',
    active_journey:
      primaryReason === 'in_progress'
        ? 'Your Kashmir journey is underway.'
        : 'Your upcoming journey is confirmed.',
    completed_journey: 'Welcome back from the valley.',
  };

  const primaryImage = primaryBooking ? getBookingImage(primaryBooking) : '/images/kashmir/dal-1280.webp';
  const primaryDestination = primaryBooking ? extractBookingDestination(primaryBooking) : 'Kashmir';
  const primaryStartRaw = primaryBooking?.details?.checkIn || primaryBooking?.details?.startDate || primaryBooking?.bookingDate;
  const primaryLedgerItem = primaryBooking
    ? ledger?.items.find((item) => item.bookingId === primaryBooking.id)
    : null;
  const balanceDueInr = primaryLedgerItem ? primaryLedgerItem.balanceDueInr : 0;

  const warningAdvisories = advisories.filter((a) =>
    ['WARNING', 'SEVERE', 'CRITICAL_EMERGENCY'].includes(String(a.severity || '').toUpperCase()) ||
    /closed|restrict|caution/i.test(String(a.status || ''))
  );

  return (
    <div className="space-y-6 text-left">
      {/* Greeting Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--tos-gold-ink)' }}>
            Personal travel desk
          </p>
          <h1 className="tos-display text-2xl sm:text-4xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
            {greeting}
          </h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
            {stateHeadline[customerState]}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => onOpenAi()} className="tos-btn-secondary text-xs">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ask concierge</span>
          </button>
          <Link to="/planner" className="tos-btn-primary text-xs">
            <span>Plan a trip</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Conditional Trip Cart Reminder (only when cart has items) */}
      {cartCount > 0 && (
        <section
          aria-label="Trip cart reminder"
          className="tos-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border"
          style={{ borderColor: 'var(--tos-gold)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <ShoppingBag className="w-5 h-5 shrink-0" style={{ color: 'var(--tos-gold-ink)' }} aria-hidden="true" />
            <p className="text-sm font-medium" style={{ color: 'var(--tos-ink)' }}>
              You have <strong>{cartCount}</strong> {cartCount === 1 ? 'item' : 'items'} waiting in your Trip Cart.
            </p>
          </div>
          <Link to="/cart" className="tos-btn-primary text-xs min-h-[38px] px-4 shrink-0">
            <span>Review cart &amp; GST</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </section>
      )}

      {/* Primary Journey Card (Always visible in first mobile viewport) */}
      {bookingsLoading ? (
        <div
          aria-busy="true"
          aria-label="Loading primary journey"
          className="tos-skeleton min-h-[290px] sm:min-h-[320px] w-full rounded-[24px]"
        />
      ) : bookingsError ? (
        <QueryErrorState
          message={bookingsError}
          isOffline={isOffline}
          isUnauthorized={bookingsUnauthorized}
          onRetry={onRetryBookings}
        />
      ) : primaryBooking ? (
        <section
          aria-label="Primary journey"
          className="relative overflow-hidden rounded-[24px] min-h-[290px] sm:min-h-[320px] flex flex-col justify-end"
          style={{ boxShadow: 'var(--tos-shadow-hero)' }}
        >
          <img
            src={primaryImage}
            alt={`${primaryDestination} destination view`}
            width={1280}
            height={720}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(16, 23, 20, 0.24) 0%, rgba(16, 23, 20, 0.72) 56%, rgba(16, 23, 20, 0.92) 100%)',
            }}
          />

          <div className="relative z-10 p-5 sm:p-8 text-[#FAF9F6] space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#101714]/75 border border-white/25 text-[#FAF9F6]">
                {primaryBooking.paymentUnderReview
                  ? 'Payment under review'
                  : primaryBooking.status.replace(/_/g, ' ')}
              </span>
              {countdown && (
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#C6A354] text-[#151917]">
                  {countdown.label}
                </span>
              )}
              <span className="px-3 py-1 rounded-full text-xs font-mono bg-[#101714]/75 text-white">
                #{primaryBooking.id.slice(0, 8).toUpperCase()}
              </span>
            </div>

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5 max-w-xl">
                <h2 className="tos-display text-2xl sm:text-3xl font-semibold text-white leading-tight">
                  {primaryBooking.itemName}
                </h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-white/85">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#EFD59F]" aria-hidden="true" />
                    <span>{primaryDestination}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#EFD59F]" aria-hidden="true" />
                    <span>{formatShortIstDate(primaryStartRaw)}</span>
                  </span>
                  {balanceDueInr > 0 && (
                    <span className="inline-flex items-center gap-1.5 tos-num text-[#EFD59F] font-semibold">
                      <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Balance due {formatInr(balanceDueInr)}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenTripDetails(primaryBooking)}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#FAF9F6] text-[#151917] font-semibold text-sm hover:bg-[#EFECE4] transition-colors"
                >
                  <span>Open trip</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                {primaryBooking.status === 'confirmed' && !primaryBooking.paymentUnderReview && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenTracking(primaryBooking)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#101714]/70 border border-white/30 text-white font-semibold text-sm hover:bg-[#101714]/90 transition-colors"
                    >
                      <Car className="w-4 h-4" aria-hidden="true" />
                      <span>Chauffeur</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSafetyCard(primaryBooking.id)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#101714]/70 border border-white/30 text-white font-semibold text-sm hover:bg-[#101714]/90 transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      <span>Safety pass</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-label="Start your Kashmir journey"
          className="relative overflow-hidden rounded-[24px] min-h-[280px] flex flex-col justify-end"
          style={{ boxShadow: 'var(--tos-shadow-hero)' }}
        >
          <img
            src="/images/kashmir/dal-1280.webp"
            alt="Dal Lake in Srinagar at dawn"
            width={1280}
            height={720}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(16, 23, 20, 0.25) 0%, rgba(16, 23, 20, 0.78) 65%, rgba(16, 23, 20, 0.92) 100%)',
            }}
          />
          <div className="relative z-10 p-6 sm:p-9 text-[#FAF9F6] space-y-4">
            <h2 className="tos-display text-2xl sm:text-4xl font-semibold text-white max-w-lg leading-tight">
              {customerState === 'trip_planning'
                ? 'Review quotes from verified operators.'
                : 'Craft your stay across Dal Lake, Gulmarg & Pahalgam.'}
            </h2>
            <p className="text-sm text-white/85 max-w-lg">
              {customerState === 'trip_planning'
                ? `You have ${journey.actionableQuoteCount} active request(s). Compare inclusions, cancellation policies, and total prices before paying.`
                : 'Browse verified houseboats, alpine resorts, chauffeurs, and local experiences — all synced to this dashboard.'}
            </p>
            <div className="flex flex-wrap gap-2.5">
              {customerState === 'trip_planning' ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab('quotes')}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[#FAF9F6] text-[#151917] font-semibold text-sm hover:bg-[#EFECE4] transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  <span>Review quotes</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateTab('explore')}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[#FAF9F6] text-[#151917] font-semibold text-sm hover:bg-[#EFECE4] transition-colors"
                >
                  <Compass className="w-4 h-4" aria-hidden="true" />
                  <span>Explore Kashmir</span>
                </button>
              )}
              <Link
                to="/planner"
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-white/15 border border-white/25 text-white font-semibold text-sm hover:bg-white/25 transition-colors"
              >
                <span>Request custom itinerary</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Calm Actionable Summary Strip (4 tight, factual tiles) */}
      <section aria-label="Account summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('trips')}
          className="tos-card p-4 sm:p-5 text-left transition-colors hover:border-[var(--tos-pine)] min-h-[104px]"
        >
          <span className="text-xs font-medium" style={{ color: 'var(--tos-ink-muted)' }}>
            Active & upcoming
          </span>
          <p className="tos-display tos-num text-2xl sm:text-3xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
            {bookingsLoading ? '—' : journey.activeBookings.length}
          </p>
          <span className="text-xs mt-1 block" style={{ color: 'var(--tos-accent-ink)' }}>
            View trips
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('quotes')}
          className="tos-card p-4 sm:p-5 text-left transition-colors hover:border-[var(--tos-pine)] min-h-[104px]"
        >
          <span className="text-xs font-medium" style={{ color: 'var(--tos-ink-muted)' }}>
            Open quotes
          </span>
          <p className="tos-display tos-num text-2xl sm:text-3xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
            {journey.actionableQuoteCount}
          </p>
          <span className="text-xs mt-1 block" style={{ color: 'var(--tos-accent-ink)' }}>
            Compare offers
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('payments')}
          className="tos-card p-4 sm:p-5 text-left transition-colors hover:border-[var(--tos-pine)] min-h-[104px]"
        >
          <span className="text-xs font-medium" style={{ color: 'var(--tos-ink-muted)' }}>
            Balance due
          </span>
          <p className="tos-display tos-num text-2xl sm:text-3xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
            {ledger ? formatInr(ledger.summary.totalOutstandingInr) : '—'}
          </p>
          <span className="text-xs mt-1 block" style={{ color: 'var(--tos-accent-ink)' }}>
            Open ledger
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('rewards')}
          className="tos-card p-4 sm:p-5 text-left transition-colors hover:border-[var(--tos-pine)] min-h-[104px]"
        >
          <span className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--tos-ink-muted)' }}>
            <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Travel wallet</span>
          </span>
          <p className="tos-display tos-num text-2xl sm:text-3xl font-semibold mt-1" style={{ color: 'var(--tos-ink)' }}>
            {ledger ? formatInr(ledger.summary.walletBalanceInr) : '—'}
          </p>
          <span className="text-xs mt-1 block" style={{ color: 'var(--tos-accent-ink)' }}>
            Wallet & rewards
          </span>
        </button>
      </section>

      {/* Two-Column Editorial Split: Travel Updates + Recent Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <section className="tos-card p-5 sm:p-6 space-y-4 min-h-[176px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
              <CloudSun className="w-5 h-5" style={{ color: 'var(--tos-gold-ink)' }} aria-hidden="true" />
              <span>Travel updates</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('updates')}
              className="text-xs font-semibold underline-offset-4 hover:underline"
              style={{ color: 'var(--tos-accent-ink)' }}
            >
              See all
            </button>
          </div>

          {advisoriesError ? (
            <p className="text-sm rounded-xl p-3.5" style={{ background: 'var(--tos-warn-bg)', color: 'var(--tos-warn-ink)' }}>
              Advisory feed is temporarily unavailable. Check official J&K Traffic Police updates before mountain travel.
            </p>
          ) : advisories.length === 0 ? (
            <p className="text-sm leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
              No road or weather bulletins are currently published in the advisory desk. Absence of an alert does not confirm pass clearance — verify locally before departure.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {(warningAdvisories.length > 0 ? warningAdvisories : advisories).slice(0, 3).map((adv) => {
                const isAlert = /closed|restrict/i.test(adv.status) || adv.emergencyModeActive;
                const isCaution = /caution|delay/i.test(adv.status);
                return (
                  <li key={adv.id} className="tos-card-soft p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold flex items-center gap-1.5" style={{ color: 'var(--tos-ink)' }}>
                        {isAlert && <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--tos-err-ink)' }} aria-hidden="true" />}
                        {adv.location}
                      </span>
                      <span className={`tos-pill ${isAlert ? 'tos-pill-err' : isCaution ? 'tos-pill-warn' : 'tos-pill-neutral'}`}>
                        {adv.status}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                      {adv.message}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="tos-card p-5 sm:p-6 space-y-4 min-h-[176px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
              Recent activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('support')}
              className="text-xs font-semibold underline-offset-4 hover:underline"
              style={{ color: 'var(--tos-accent-ink)' }}
            >
              Contact desk
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
              Booking confirmations, driver assignments, voucher issuances, and payment verifications will appear here automatically.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {notifications.slice(0, 3).map((n) => (
                <li key={n.id} className="tos-card-soft p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate" style={{ color: 'var(--tos-ink)' }}>
                      {n.title}
                    </span>
                    {!n.read && <span className="tos-pill tos-pill-gold">New</span>}
                  </div>
                  <p className="text-xs line-clamp-2" style={{ color: 'var(--tos-ink-muted)' }}>
                    {n.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Personalized Recommendations Strip */}
      {recommendations.length > 0 && (
        <section aria-label="Recommended for your journey" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="tos-display text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                Curated for you
              </h2>
              <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                Verified stays, journeys, and experiences from partner operators.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('explore')}
              className="text-xs font-semibold inline-flex items-center gap-1"
              style={{ color: 'var(--tos-accent-ink)' }}
            >
              <span>Browse all</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {recommendations.slice(0, 3).map((item) => (
              <Link
                key={`${item.itemType}-${item.id}`}
                to={item.detailHref}
                className="tos-card overflow-hidden flex flex-col group transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="aspect-[16/10] w-full overflow-hidden bg-[var(--tos-surface-soft)]">
                  <img
                    src={item.image || '/images/kashmir/meadow-640.webp'}
                    alt={item.title}
                    width={640}
                    height={400}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--tos-gold-ink)' }}>
                      {item.destination} · {item.category}
                    </p>
                    <h3 className="text-sm font-semibold mt-1 line-clamp-2" style={{ color: 'var(--tos-ink)' }}>
                      {item.title}
                    </h3>
                    {item.operatorName && (
                      <p className="text-xs mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
                        By {item.operatorName}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                    <span className="text-sm font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>
                      {item.priceInr > 0 ? formatInr(item.priceInr) : 'On request'}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                      {item.priceUnitLabel}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
