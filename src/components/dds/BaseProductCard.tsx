import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Heart, Scale, MapPin, Clock, ArrowUpRight, ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react';
import { ResilientImage } from './ResilientImage';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { withTrip } from '@/lib/storefront';
import type { MarketplaceProduct, PartnerContactCard } from '@/lib/marketplaceApi';
import { PartnerContactStrip } from '@/components/marketplace/PartnerContactStrip';
import { AvailabilityBadge } from '@/components/inventory/AvailabilityBadge';
import { VerificationBadge } from './VerificationBadge';
import { ReviewSummary } from './ReviewSummary';
import { cn } from '@/lib/utils';

export interface BaseProductCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  onCompareOffers?: (product: MarketplaceProduct) => void;
  contact?: PartnerContactCard | null;
  eyebrowSlot?: React.ReactNode;
  metaSlot?: React.ReactNode;
  ctaLabel?: string;
  aspectClassName?: string;
  variant?: 'default' | 'compact' | 'horizontal';
  className?: string;
}

const ELIGIBILITY_CTA_MAP: Record<string, string> = {
  INSTANT_BOOK: 'View stay',
  REQUEST_TO_BOOK: 'Check availability',
  PARTNER_OFFER: 'View offer',
  ASSISTED: 'Get assistance',
};

export const BaseProductCard: React.FC<BaseProductCardProps> = ({
  product,
  onQuickRequest,
  onCompareOffers,
  contact,
  eyebrowSlot,
  metaSlot,
  ctaLabel,
  aspectClassName = 'aspect-[4/3]',
  variant = 'default',
  className,
}) => {
  const { formatPrice } = useCurrency();
  const location = useLocation();
  const { isInWishlist, toggleWishlist, isInCompare, toggleCompare, trackEvent } = useMarketplace();
  const { addItem } = useCart();
  const [imgIdx, setImgIdx] = useState(0);

  const gallery = product.images && product.images.length > 0 ? product.images : product.image ? [product.image] : [];
  const activeImg = gallery[imgIdx] || product.image || '';
  const alternateImgs = gallery.filter((_, idx) => idx !== imgIdx);

  const saved = isInWishlist(product.itemType, product.id);
  const comparing = isInCompare(product.itemType, product.id);
  const operatorName = product.organization?.name || '';
  const operatorSlug = product.organization?.slug || null;
  const offerCount = product.offerCount ?? (product.offers?.length || 1);

  const resolvedCta =
    ctaLabel ||
    (product.bookingEligibility ? ELIGIBILITY_CTA_MAP[product.bookingEligibility] : 'View details');

  const trip = new URLSearchParams(location.search);
  const target = new URLSearchParams(product.detailHref.split('?')[1]);
  if (operatorSlug) target.set('operatorSlug',operatorSlug);
  const actionHref = withTrip(product.detailHref.split('?')[0] + '?' + target, trip);

  const isHorizontal = variant === 'horizontal';

  return (
    <article
      className={cn(
        'group relative flex bg-[var(--dds-bg-surface)] rounded-xl border dds-hairline overflow-hidden dds-transition',
        'shadow-[var(--dds-shadow-flat)] hover:shadow-[var(--dds-shadow-raised)] hover:border-[var(--dds-border-strong)]',
        isHorizontal ? 'flex-col sm:flex-row' : 'flex-col',
        !isHorizontal && 'kc-card', className
      )}
    >
      {/* Visual Surface with Gallery Controls */}
      <div
        className={cn(
          'relative overflow-hidden bg-[var(--dds-bg-subtle)] shrink-0',
          isHorizontal ? 'sm:w-64 md:w-72 aspect-[16/10] sm:aspect-auto' : cn('w-full', aspectClassName)
        )}
      >
        <Link
          to={actionHref}
          onClick={() =>
            trackEvent('PRODUCT_CLICK', {
              itemType: product.itemType,
              itemId: product.id,
              organizationId: product.organization?.id || null,
            })
          }
          className="block w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dds-border-focus)]"
        >
          {activeImg ? (
            <ResilientImage
              src={activeImg}
              fallbackSources={alternateImgs}
              alt={`${product.title} — ${product.destination}`}
              category={`${product.itemType} ${product.category} ${product.destination}`}
              optimizeWidth={720}
              width={640}
              height={480}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              imgClassName="transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <ResilientImage
              src=""
              alt={`${product.title} — ${product.destination}`}
              category={`${product.itemType} ${product.category} ${product.destination}`}
              placeholderLabel={product.category}
            />
          )}
        </Link>

        {/* Gallery Prev/Next when > 1 image */}
        {gallery.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.preventDefault();
                setImgIdx((prev) => (prev - 1 + gallery.length) % gallery.length);
              }}
              className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FAF9F6]/90 text-[#101714] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 dds-transition"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.preventDefault();
                setImgIdx((prev) => (prev + 1) % gallery.length);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FAF9F6]/90 text-[#101714] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 dds-transition"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="absolute bottom-2.5 inset-x-0 flex justify-center gap-1 pointer-events-none">
              {gallery.slice(0, 5).map((_, idx) => (
                <span
                  key={idx}
                  className={cn(
                    'h-1.5 rounded-full transition-all',
                    idx === imgIdx ? 'w-4 bg-[#FAF9F6]' : 'w-1.5 bg-[#FAF9F6]/60'
                  )}
                />
              ))}
            </div>
          </>
        )}

        {/* Top-left Verification & Category */}
        <div className="absolute top-3 left-3 right-24 flex flex-wrap items-center gap-1.5 pointer-events-none">
          {product.verifiedOperator && <VerificationBadge variant="verified" compact />}
          {eyebrowSlot || (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] text-[11px] font-medium border dds-hairline backdrop-blur-sm truncate max-w-full">
              {product.category}
            </span>
          )}
        </div>

        {/* Top-right Action Rail */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleWishlist(product)}
            aria-label={`Save ${product.title} to wishlist`}
            aria-pressed={saved}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center border backdrop-blur-sm dds-transition dds-focus-ring',
              saved
                ? 'bg-[#163D32] text-[#FAF9F6] border-[#163D32]'
                : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
            )}
          >
            <Heart className={cn('w-4 h-4', saved && 'fill-current')} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => toggleCompare(product)}
            aria-label={`Compare ${product.title}`}
            aria-pressed={comparing}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center border backdrop-blur-sm dds-transition dds-focus-ring',
              comparing
                ? 'bg-[#C68B3C] text-[#101714] border-[#C68B3C]'
                : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
            )}
          >
            <Scale className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Content Body */}
      <div className="flex-1 flex flex-col justify-between p-4 sm:p-5 gap-3.5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--dds-ink-muted)]">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
              <span className="truncate font-medium">{product.destination}</span>
            </span>
            <ReviewSummary compact rating={product.rating} reviewCount={product.reviewCount} />
          </div>

          <h3 className="text-base sm:text-[17px] font-semibold leading-snug text-[var(--dds-ink-primary)] tracking-tight line-clamp-2">
            <Link
              to={actionHref}
              onClick={() =>
                trackEvent('PRODUCT_CLICK', {
                  itemType: product.itemType,
                  itemId: product.id,
                  organizationId: product.organization?.id || null,
                })
              }
              className="hover:text-[var(--dds-brand-primary)] dds-transition dds-focus-ring rounded"
            >
              {product.title}
            </Link>
          </h3>

          {metaSlot ? (
            metaSlot
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dds-ink-muted)]">
              {product.durationLabel && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{product.durationLabel}</span>
                </span>
              )}
              {product.cancellationPolicy && (
                <span className="text-[var(--dds-status-success)] font-medium truncate max-w-[180px]">
                  {product.cancellationPolicy}
                </span>
              )}
            </div>
          )}

          <AvailabilityBadge
            status={product.availabilityStatus}
            availableUnits={product.availableUnits ?? null}
            hasSelectedDates={trip.has('checkIn')}
            updatedAt={product.availabilityUpdatedAt}
            requireConfirmationNote={product.bookingEligibility === 'REQUEST_TO_BOOK'}
            compact
          />

          {product.highlights.length > 0 && variant !== 'compact' && (
            <ul className="flex flex-wrap gap-1.5 pt-0.5">
              {product.highlights.slice(0, 3).map((tag) => (
                <li
                  key={tag}
                  className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Auth-Gated Direct Supplier Contact Card */}
        {product.organization?.id && (
          <details className="text-xs">
          <summary className="cursor-pointer py-2">Contact {operatorName}</summary>
          <PartnerContactStrip
            orgId={product.organization.id}
            partnerName={operatorName}
            contact={contact}
            compact
          />
          </details>
        )}

        {/* Footer: Operator Attribution & Transparent Price */}
        <div className="pt-3 border-t dds-hairline flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] text-[var(--dds-ink-muted)] uppercase tracking-wider font-medium">
              {operatorName ? 'Supplied by' : product.category}
            </p>
            {operatorSlug ? (
              <Link
                to={`/operators/${operatorSlug}`}
                className="text-xs font-semibold text-[var(--dds-ink-primary)] hover:text-[var(--dds-brand-primary)] truncate block dds-focus-ring rounded"
              >
                {operatorName}
              </Link>
            ) : (
              <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate">{operatorName}</p>
            )}
            {offerCount > 1 && !onCompareOffers && (
              <span>
                {offerCount} offers
              </span>
            )}
          </div>

          <div className="text-right shrink-0">
            {product.originalPriceInr > product.priceInr && (
              <p className="text-[11px] font-mono line-through text-[var(--dds-ink-muted)] tabular-nums">
                {formatPrice(product.originalPriceInr)}
              </p>
            )}
            <p className="font-mono text-base sm:text-lg font-bold text-[var(--dds-ink-primary)] tabular-nums leading-none">
              {offerCount > 1 && product.priceInr > 0 ? 'from ' : ''}
              {product.priceInr > 0 ? formatPrice(product.priceInr) : 'On request'}
            </p>
            <p className="text-[11px] text-[var(--dds-ink-muted)] mt-1">
              {product.priceUnitLabel}{['HOTEL','PACKAGE'].includes(product.itemType) && product.offers?.[0]?.sourceItemType !== 'LISTING' && product.taxRatePct > 0 && ` · +${product.taxRatePct}% GST`}
            </p>
          </div>
        </div>

        {/* Differentiated Transactional Action Row */}
        <div className="flex items-center gap-2 pt-0.5">
          {offerCount > 1 && onCompareOffers ? (
            <button
              type="button"
              onClick={() => onCompareOffers(product)}
              className="flex-1 h-10 px-3.5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition dds-focus-ring"
            >
              <span>Compare {offerCount} offers</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : (
            <Link
              to={actionHref}
              onClick={() =>
                trackEvent(
                  product.bookingEligibility === 'INSTANT_BOOK' ? 'BOOKING_INITIATED' : 'PRODUCT_CLICK',
                  {
                    itemType: product.itemType,
                    itemId: product.id,
                    organizationId: product.organization?.id || null,
                  }
                )
              }
              className="flex-1 h-10 px-3.5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition dds-focus-ring"
            >
              <span>{variant === 'compact' || product.itemType === 'LISTING' ? 'View details' : resolvedCta}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          )}
          {onQuickRequest && (offerCount === 1 || !onCompareOffers) && (
            <button
              type="button"
              onClick={() => onQuickRequest(product)}
              className="h-10 px-3 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-xs font-semibold text-[var(--dds-ink-primary)] dds-transition dds-focus-ring whitespace-nowrap"
            >
              Get Assistance
            </button>
          )}
          {variant !== 'compact' && product.priceInr > 0 && (
            <button
              type="button"
              onClick={() =>
                void addItem({
                  itemType: product.itemType,
                  itemId: product.id,
                  checkIn: trip.get('checkIn') || undefined,
                  checkOut: trip.get('checkOut') || undefined,
                  guests: Math.max(1, Number(trip.get('adults') || 2) + Number(trip.get('children') || 0)),
                  preview: {
                    title: product.title,
                    location: product.destination,
                    imageUrl: activeImg || null,
                    unitPriceInr: product.priceInr,
                  },
                })
              }
              aria-label={`Add ${product.title} to trip cart`}
              title="Add to trip cart"
              className="h-10 w-10 shrink-0 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-brand-primary)] inline-flex items-center justify-center dds-transition dds-focus-ring"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
