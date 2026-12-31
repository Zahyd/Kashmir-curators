import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { withTrip } from '@/lib/storefront';
import { Loader2, ShieldCheck, ExternalLink, ArrowRight, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { AvailabilityBadge } from '@/components/inventory/AvailabilityBadge';
import { ErrorState } from '@/components/dds/ErrorState';
import {
  MarketplaceRevalidateError,
  revalidateMarketplaceOfferApi,
  type MarketplaceProduct,
  type PartnerContactCard,
  type PublicSupplierOffer,
} from '@/lib/marketplaceApi';
import { PartnerContactStrip } from './PartnerContactStrip';

interface OfferComparisonSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: MarketplaceProduct | null;
  contactsByOrgId: Record<string, PartnerContactCard>;
  onRefreshOffers?: () => void;
}

export const OfferComparisonSheet: React.FC<OfferComparisonSheetProps> = ({
  open,
  onOpenChange,
  product,
  contactsByOrgId,
  onRefreshOffers,
}) => {
  const { formatPrice } = useCurrency();
  const { trackEvent } = useMarketplace();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [checkingOfferId, setCheckingOfferId] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<{ offerId: string; message: string; updatedPriceInr?: number } | null>(null);
  const [verifiedByOfferId, setVerifiedByOfferId] = useState<Record<string, { lastVerifiedAt: string | null; version?: string; availableUnits: number | null; availabilityStatus?: string }>>({});

  if (!product) return null;
  const offers = product.offers && product.offers.length > 0 ? product.offers : [];
  const hasDates = params.has('checkIn');

  const handleSelectOffer = async (offer: PublicSupplierOffer) => {
    setConflictState(null);
    if (offer.bookingEligibility === 'PARTNER_OFFER' && offer.externalUrl) {
      trackEvent('AFFILIATE_REDIRECT', {
        organizationId: offer.organizationId,
        itemType: offer.sourceItemType,
        itemId: offer.sourceItemId,
      });
      window.open(offer.externalUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setCheckingOfferId(offer.offerId);
    try {
      const check = await revalidateMarketplaceOfferApi({
        offerId: offer.offerId,
        sourceItemType: offer.sourceItemType,
        sourceItemId: offer.sourceItemId,
        quantity: Number(params.get('rooms') || 1),
        checkIn: params.get('checkIn') || undefined,
        checkOut: params.get('checkOut') || undefined,
        expectedVersion: verifiedByOfferId[offer.offerId]?.version,
      });
      setVerifiedByOfferId((prev) => ({
        ...prev,
        [offer.offerId]: {
          lastVerifiedAt: check.lastVerifiedAt ?? null,
          version: check.version,
          availableUnits: check.availableUnits,
          availabilityStatus: check.availabilityStatus,
        },
      }));
      if (!check.valid) {
        const msg = 'Availability changed and this offer can no longer fulfil your selected dates or quantity.';
        setConflictState({ offerId: offer.offerId, message: msg });
        toast.error(msg);
        return;
      }
      if (check.priceInr !== offer.priceInr) {
        const msg = `The supplier updated this rate from ${formatPrice(offer.priceInr)} to ${formatPrice(check.priceInr)}. Refresh results before continuing.`;
        setConflictState({ offerId: offer.offerId, message: msg, updatedPriceInr: check.priceInr });
        toast.error(msg);
        return;
      }
      trackEvent('BOOKING_INITIATED', {
        organizationId: offer.organizationId,
        itemType: offer.sourceItemType,
        itemId: offer.sourceItemId,
        metadata: { offerId: offer.offerId, verifiedPriceInr: check.priceInr },
      });
      onOpenChange(false);
      const target = new URL(withTrip(offer.detailHref,params),window.location.origin);
      if (offer.supplierSlug) target.searchParams.set('operatorSlug',offer.supplierSlug);
      navigate(target.pathname + target.search);
    } catch (err: unknown) {
      if (err instanceof MarketplaceRevalidateError && (err.status === 409 || err.stale)) {
        const msg = err.message || 'This offer changed while checking availability. Refresh to review current terms.';
        setConflictState({ offerId: offer.offerId, message: msg });
        toast.error(msg);
      } else {
        toast.error(err instanceof Error ? err.message : 'Unable to verify live availability');
      }
    } finally {
      setCheckingOfferId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-lenis-prevent className="kc-sheet max-w-2xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-xl p-6 max-h-[85vh] overflow-y-auto">
        <DialogHeader className="space-y-1.5 border-b dds-hairline pb-4">
          <DialogTitle className="dds-serif-display text-2xl sm:text-3xl text-[var(--dds-ink-primary)]">
            {product.title}
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--dds-ink-muted)]">
            Compare {offers.length} supplier {offers.length === 1 ? 'offer' : 'offers'}. Rates are checked again when you select an offer.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-2">
          {conflictState && (
            <ErrorState
              kind="conflict"
              compact
              title="Offer changed during verification"
              message={conflictState.message}
              onRetry={() => {
                setConflictState(null);
                onRefreshOffers?.();
              }}
              retryLabel="Refresh offers"
            />
          )}

          {offers.map((offer) => {
            const contact = offer.organizationId ? contactsByOrgId[offer.organizationId] : null;
            const isBusy = checkingOfferId === offer.offerId;
            const isSoldOut = offer.availabilityStatus === 'SOLD_OUT' || (hasDates && offer.availableUnits === 0);
            const ctaText = isSoldOut
              ? 'Sold out'
              : offer.bookingEligibility === 'INSTANT_BOOK'
                ? 'Review stay'
                : offer.bookingEligibility === 'PARTNER_OFFER'
                  ? 'View Partner Offer'
                  : 'Request to Book';

            return (
              <div
                key={offer.offerId}
                className="rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--dds-ink-primary)]">
                        {offer.supplierName}
                      </span>
                      {offer.verifiedSupplier && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--dds-brand-primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dds-brand-primary)]">
                          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                          Verified
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-[var(--dds-ink-secondary)]">
                      {offer.ratePlanLabel}
                    </p>
                    <AvailabilityBadge
                      status={verifiedByOfferId[offer.offerId]?.availabilityStatus || offer.availabilityStatus}
                      availableUnits={
                        verifiedByOfferId[offer.offerId] !== undefined
                          ? verifiedByOfferId[offer.offerId].availableUnits
                          : offer.availableUnits
                      }
                      hasSelectedDates={hasDates}
                      updatedAt={verifiedByOfferId[offer.offerId]?.lastVerifiedAt || offer.availabilityUpdatedAt}
                      timestampPrefix={verifiedByOfferId[offer.offerId]?.lastVerifiedAt ? 'Last verified' : 'Checked'}
                      requireConfirmationNote={offer.bookingEligibility === 'REQUEST_TO_BOOK'}
                    />
                    {offer.cancellationPolicy && (
                      <p className="text-[11px] text-[var(--dds-status-success)] font-medium">
                        {offer.cancellationPolicy}
                      </p>
                    )}
                  </div>

                  <div className="sm:text-right shrink-0 space-y-2">
                    <div>
                      <p className="font-mono text-lg font-bold text-[var(--dds-ink-primary)] tabular-nums">
                        {offer.priceInr > 0 ? formatPrice(offer.priceInr) : 'On request'}
                      </p>
                      <p className="text-[11px] text-[var(--dds-ink-muted)]">
                        {offer.priceUnitLabel}{['HOTEL', 'PACKAGE'].includes(offer.sourceItemType) && offer.taxRatePct > 0 && ` · +${offer.taxRatePct}% GST`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!!checkingOfferId || isSoldOut}
                      onClick={() => handleSelectOffer(offer)}
                      className="h-9 px-4 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-55 disabled:cursor-not-allowed dds-transition"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : offer.bookingEligibility === 'PARTNER_OFFER' ? (
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : isSoldOut ? (
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{ctaText}</span>
                    </button>
                  </div>
                </div>

                <PartnerContactStrip
                  orgId={offer.organizationId}
                  partnerName={offer.supplierName}
                  contact={contact}
                  compact
                />
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
};
