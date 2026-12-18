import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Scale, MapPin, Clock, ArrowUpRight, Sparkles } from 'lucide-react';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { VerificationBadge } from './VerificationBadge';
import { ReviewSummary } from './ReviewSummary';
import { cn } from '@/lib/utils';

export interface BaseProductCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  eyebrowSlot?: React.ReactNode;
  metaSlot?: React.ReactNode;
  ctaLabel?: string;
  aspectClassName?: string;
  variant?: 'default' | 'compact' | 'horizontal';
  className?: string;
}

export const BaseProductCard: React.FC<BaseProductCardProps> = ({
  product,
  onQuickRequest,
  eyebrowSlot,
  metaSlot,
  ctaLabel = 'View details',
  aspectClassName = 'aspect-[16/10]',
  variant = 'default',
  className,
}) => {
  const { formatPrice } = useCurrency();
  const { isInWishlist, toggleWishlist, isInCompare, toggleCompare, trackEvent } = useMarketplace();

  const saved = isInWishlist(product.itemType, product.id);
  const comparing = isInCompare(product.itemType, product.id);
  const img640 = optimizeImageUrl(product.image, 640, 80);
  const img960 = optimizeImageUrl(product.image, 960, 82);
  const operatorName = product.organization?.name || 'Verified Kashmir Partner';
  const operatorSlug = product.organization?.slug || null;

  const isHorizontal = variant === 'horizontal';

  return (
    <article
      className={cn(
        'group relative flex bg-[var(--dds-bg-surface)] rounded-xl border dds-hairline overflow-hidden dds-transition',
        'shadow-[var(--dds-shadow-flat)] hover:shadow-[var(--dds-shadow-raised)] hover:border-[var(--dds-border-strong)]',
        isHorizontal ? 'flex-col sm:flex-row' : 'flex-col',
        className
      )}
    >
      {/* Visual Surface */}
      <div
        className={cn(
          'relative overflow-hidden bg-[var(--dds-bg-subtle)] shrink-0',
          isHorizontal ? 'sm:w-64 md:w-72 aspect-[16/10] sm:aspect-auto' : cn('w-full', aspectClassName)
        )}
      >
        <Link
          to={product.detailHref}
          onClick={() =>
            trackEvent('PRODUCT_CLICK', {
              itemType: product.itemType,
              itemId: product.id,
              organizationId: product.organization?.id || null,
            })
          }
          className="block w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dds-border-focus)]"
        >
          {img640 ? (
            <img
              src={img640}
              srcSet={img960 && img960 !== img640 ? `${img640} 640w, ${img960} 960w` : undefined}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              alt={`${product.title} — ${product.destination}`}
              loading="lazy"
              decoding="async"
              width={640}
              height={400}
              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#163D32] text-[#FAF9F6] px-4 text-center">
              <Sparkles className="w-6 h-6 text-[#C68B3C] mb-2" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wider">{product.category}</span>
            </div>
          )}
        </Link>

        {/* Top-left Verification & Category */}
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none">
          {product.verifiedOperator && <VerificationBadge variant="verified" compact />}
          {eyebrowSlot || (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--dds-bg-surface)]/95 text-[var(--dds-ink-primary)] text-[11px] font-medium border dds-hairline backdrop-blur-sm">
              {product.category}
            </span>
          )}
        </div>

        {/* Top-right Action Rail */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleWishlist(product)}
            aria-label={saved ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`}
            aria-pressed={saved}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center border backdrop-blur-sm dds-transition dds-focus-ring',
              saved
                ? 'bg-[#163D32] text-[#FAF9F6] border-[#163D32]'
                : 'bg-[var(--dds-bg-surface)]/90 text-[var(--dds-ink-primary)] dds-hairline hover:bg-[var(--dds-bg-surface)]'
            )}
          >
            <Heart className={cn('w-4 h-4', saved && 'fill-current')} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => toggleCompare(product)}
            aria-label={comparing ? `Remove ${product.title} from comparison` : `Compare ${product.title}`}
            aria-pressed={comparing}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center border backdrop-blur-sm dds-transition dds-focus-ring',
              comparing
                ? 'bg-[#C68B3C] text-[#101714] border-[#C68B3C]'
                : 'bg-[var(--dds-bg-surface)]/90 text-[var(--dds-ink-primary)] dds-hairline hover:bg-[var(--dds-bg-surface)]'
            )}
          >
            <Scale className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Content Body */}
      <div className="flex-1 flex flex-col justify-between p-4 sm:p-5 gap-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--dds-ink-muted)]">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
              <span className="truncate font-medium">{product.destination}</span>
            </span>
            <ReviewSummary compact rating={product.rating} reviewCount={product.reviewCount} />
          </div>

          <h3 className="text-base sm:text-[17px] font-semibold leading-snug text-[var(--dds-ink-primary)] tracking-tight line-clamp-2">
            <Link
              to={product.detailHref}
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
              {product.bestSeason && <span>Season: {product.bestSeason}</span>}
              {product.cancellationPolicy && (
                <span className="text-[var(--dds-status-success)] font-medium truncate max-w-[180px]">
                  {product.cancellationPolicy}
                </span>
              )}
            </div>
          )}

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

        {/* Footer: Operator Attribution & Transparent Price */}
        <div className="pt-3.5 border-t dds-hairline flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--dds-ink-muted)] uppercase tracking-wider font-medium">
              Operated by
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
          </div>

          <div className="text-right shrink-0">
            {product.originalPriceInr > product.priceInr && (
              <p className="text-[11px] font-mono line-through text-[var(--dds-ink-muted)] tabular-nums">
                {formatPrice(product.originalPriceInr)}
              </p>
            )}
            <p className="font-mono text-base sm:text-lg font-bold text-[var(--dds-ink-primary)] tabular-nums leading-none">
              {formatPrice(product.priceInr)}
            </p>
            <p className="text-[11px] text-[var(--dds-ink-muted)] mt-1">
              {product.priceUnitLabel || 'per booking'} · +{product.taxRatePct ?? 5}% GST
            </p>
          </div>
        </div>

        {/* Action Row */}
        <div className="flex items-center gap-2 pt-1">
          <Link
            to={product.detailHref}
            onClick={() =>
              trackEvent('PRODUCT_CLICK', {
                itemType: product.itemType,
                itemId: product.id,
                organizationId: product.organization?.id || null,
              })
            }
            className="flex-1 h-10 px-3.5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition dds-focus-ring"
          >
            <span>{ctaLabel}</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          {onQuickRequest && (
            <button
              type="button"
              onClick={() => onQuickRequest(product)}
              className="h-10 px-3.5 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-xs font-semibold text-[var(--dds-ink-primary)] dds-transition dds-focus-ring"
            >
              Request quote
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
