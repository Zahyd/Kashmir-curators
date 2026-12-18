import React from 'react';
import { Link } from 'react-router-dom';
import {
  Heart,
  Scale,
  MapPin,
  Clock,
  Star,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

interface MarketplaceProductCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  variant?: 'default' | 'compact';
}

export const MarketplaceProductCard: React.FC<MarketplaceProductCardProps> = ({
  product,
  onQuickRequest,
  variant = 'default',
}) => {
  const { formatPrice } = useCurrency();
  const { isInWishlist, toggleWishlist, isInCompare, toggleCompare, trackEvent } = useMarketplace();

  const saved = isInWishlist(product.itemType, product.id);
  const comparing = isInCompare(product.itemType, product.id);
  const optimizedImg = optimizeImageUrl(product.image, 720, 80);
  const operatorName = product.organization?.name || 'Kashmir Curators Verified Partner';
  const operatorSlug = product.organization?.slug || null;
  const initials = operatorName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <article
      className={cn(
        'group relative flex flex-col bg-white rounded-2xl border border-[#E7E2D8] overflow-hidden transition-all duration-300',
        'shadow-[0_4px_16px_rgba(20,54,43,0.05)] hover:shadow-[0_12px_28px_rgba(20,54,43,0.12)] hover:-translate-y-0.5'
      )}
    >
      {/* Image Surface */}
      <div className={cn('relative w-full overflow-hidden bg-[#F3EDE2]', variant === 'compact' ? 'aspect-[16/10]' : 'aspect-[16/10]')}>
        <Link
          to={product.detailHref}
          onClick={() =>
            trackEvent('PRODUCT_CLICK', {
              itemType: product.itemType,
              itemId: product.id,
              organizationId: product.organization?.id || null,
            })
          }
          className="block w-full h-full"
        >
          {optimizedImg ? (
            <img
              src={optimizedImg}
              alt={`${product.title} — ${product.destination}`}
              loading="lazy"
              decoding="async"
              width={640}
              height={400}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#14362B] to-[#1f5242] text-white/90 px-4 text-center">
              <Sparkles className="w-7 h-7 text-[#D9822B] mb-2" />
              <span className="text-xs font-semibold tracking-wide uppercase">{product.category}</span>
            </div>
          )}
        </Link>

        {/* Verification Badge Top-Left */}
        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 pointer-events-none">
          {product.verifiedOperator && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#14362B]/95 text-white text-[11px] font-semibold tracking-tight shadow-sm backdrop-blur-sm">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D9822B]" />
              Verified Operator
            </span>
          )}
          <span className="inline-flex items-center px-2 py-1 rounded-full bg-white/90 text-[#111827] text-[10px] font-semibold border border-[#E7E2D8]">
            {product.category}
          </span>
        </div>

        {/* Wishlist & Compare Top-Right */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleWishlist(product)}
            aria-label={`Save ${product.title} to wishlist`}
            aria-pressed={saved}
            title={saved ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`}
            className={cn(
              'w-9 h-9 rounded-full flex items-center justify-center border transition-all backdrop-blur-sm shadow-sm',
              saved
                ? 'bg-[#B45309] border-[#B45309] text-white'
                : 'bg-white/95 border-[#E7E2D8] text-[#111827] hover:bg-white hover:border-[#B45309]'
            )}
          >
            <Heart className={cn('w-4 h-4', saved && 'fill-white')} />
          </button>

          <button
            type="button"
            onClick={() => toggleCompare(product)}
            aria-label={`Compare ${product.title}`}
            aria-pressed={comparing}
            title={comparing ? `Remove ${product.title} from comparison` : 'Compare side-by-side'}
            className={cn(
              'w-9 h-9 rounded-full flex items-center justify-center border transition-all backdrop-blur-sm shadow-sm',
              comparing
                ? 'bg-[#14362B] border-[#14362B] text-white'
                : 'bg-white/95 border-[#E7E2D8] text-[#111827] hover:bg-white hover:border-[#14362B]'
            )}
          >
            <Scale className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex flex-col flex-1 p-4 gap-3">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={product.detailHref}
            onClick={() =>
              trackEvent('PRODUCT_CLICK', {
                itemType: product.itemType,
                itemId: product.id,
                organizationId: product.organization?.id || null,
              })
            }
            className="flex-1 min-w-0"
          >
            <h3 className="font-editorial text-lg font-bold text-[#111827] leading-snug line-clamp-2 group-hover:text-[#14362B] transition-colors">
              {product.title}
            </h3>
          </Link>

          {/* Honest Rating Badge (only real booking/review rating; zero fabricated scores) */}
          {product.rating !== null && product.reviewCount > 0 ? (
            <div className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-lg bg-[#FAF7F2] border border-[#E7E2D8] text-xs font-semibold text-[#111827]">
              <Star className="w-3.5 h-3.5 fill-[#D9822B] text-[#D9822B]" />
              <span>{product.rating.toFixed(1)}</span>
              <span className="text-[#6B7280] font-normal">({product.reviewCount})</span>
            </div>
          ) : (
            <span className="shrink-0 px-2 py-0.5 rounded-lg bg-[#FAF7F2] border border-[#E7E2D8] text-[11px] font-semibold text-[#14362B]">
              New Listing
            </span>
          )}
        </div>

        {/* Metadata strip */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4B5563]">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-[#14362B]" />
            {product.durationLabel}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-[#D9822B]" />
            <span className="truncate max-w-[160px]">{product.destination}</span>
          </span>
        </div>

        {/* Highlights strip */}
        {product.highlights.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {product.highlights.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FAF7F2] text-[#374151] border border-[#E7E2D8]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Bottom Attribution + Pricing */}
        <div className="mt-auto pt-3 border-t border-[#E7E2D8] flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            {operatorSlug ? (
              <Link
                to={`/operators/${operatorSlug}`}
                className="inline-flex items-center gap-2 group/op max-w-full"
              >
                <span className="w-7 h-7 rounded-full bg-[#14362B] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  {initials || 'KC'}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-[#111827] truncate group-hover/op:text-[#9A4D06] transition-colors">
                    {operatorName}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#0F5132] font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    Verified Operator
                  </span>
                </span>
              </Link>
            ) : (
              <div className="inline-flex items-center gap-2 max-w-full">
                <span className="w-7 h-7 rounded-full bg-[#14362B] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  KC
                </span>
                <span className="text-xs font-semibold text-[#111827] truncate">{operatorName}</span>
              </div>
            )}
          </div>

          <div className="text-right shrink-0">
            <div className="flex items-baseline justify-end gap-1">
              <span className="text-lg font-extrabold text-[#111827] font-sans">
                {product.priceInr > 0 ? formatPrice(product.priceInr) : 'On Request'}
              </span>
            </div>
            {product.priceInr > 0 && (
              <span className="block text-[10px] font-medium text-[#6B7280]">
                / {product.priceUnitLabel.replace(/^per\s+/i, '')} + {product.taxRatePct}% tax
              </span>
            )}
          </div>
        </div>

        {/* Contextual Action Footer */}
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
            className="flex-1 h-9 rounded-lg border border-[#14362B] text-[#14362B] hover:bg-[#14362B] hover:text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
          >
            <span>View Details</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
          {onQuickRequest && (
            <button
              type="button"
              onClick={() => onQuickRequest(product)}
              className="h-9 px-3 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Get Quotes
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
