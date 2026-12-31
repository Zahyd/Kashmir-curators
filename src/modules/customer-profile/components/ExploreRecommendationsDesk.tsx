import React, { useState } from 'react';
import { ArrowRight, Compass, Heart, ShieldCheck, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { formatInr } from '../journeyEngine';
import type { TravelerRecommendation } from '../types';
import { DashboardSkeletonCards, QueryErrorState } from './QueryStateBanner';

interface ExploreRecommendationsDeskProps {
  recommendations: TravelerRecommendation[];
  personalizedFor: string[];
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onRetry: () => void;
}

export const ExploreRecommendationsDesk: React.FC<ExploreRecommendationsDeskProps> = ({
  recommendations,
  personalizedFor,
  loading,
  error,
  isOffline,
  onRetry,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'PACKAGE' | 'HOTEL' | 'LISTING'>('ALL');
  const { isInWishlist, toggleWishlist } = useMarketplace();
  const { addItem } = useCart();

  const visible = recommendations.filter((item) => filter === 'ALL' || item.itemType === filter);

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
              Explore Kashmir
            </h2>
            <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
              {personalizedFor.length > 0
                ? `Curated around your interest in ${personalizedFor.slice(0, 3).join(', ')}.`
                : 'Verified stays, houseboats, packages, and local experiences from our marketplace.'}
            </p>
          </div>
          <Link to="/explore" className="tos-btn-primary text-xs self-start sm:self-auto">
            <span>Full marketplace</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-t pt-3" style={{ borderColor: 'var(--tos-border)' }}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'PACKAGE', label: 'Packages' },
            { id: 'HOTEL', label: 'Stays & Houseboats' },
            { id: 'LISTING', label: 'Experiences & Dining' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id as typeof filter)}
              className="tos-tab-chip"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <DashboardSkeletonCards count={3} />
      ) : error ? (
        <QueryErrorState
          title="Could not load recommendations"
          message={error}
          isOffline={isOffline}
          onRetry={onRetry}
        />
      ) : visible.length === 0 ? (
        <div className="tos-card p-10 text-center space-y-3">
          <Compass className="w-10 h-10 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
          <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
            No matching listings found
          </p>
          <Link to="/explore" className="tos-btn-primary text-xs inline-flex">
            Open full marketplace
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((item) => {
            const saved = isInWishlist(item.itemType, item.id);
            return (
              <article key={`${item.itemType}-${item.id}`} className="tos-card overflow-hidden flex flex-col">
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--tos-surface-soft)]">
                  <img
                    src={item.image || '/images/kashmir/sunrise-640.webp'}
                    alt={item.title}
                    width={640}
                    height={400}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-pressed={saved}
                    aria-label={saved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
                    onClick={() =>
                      void toggleWishlist({
                        itemType: item.itemType,
                        id: item.id,
                        title: item.title,
                        priceInr: item.priceInr,
                        image: item.image,
                        organization: item.organizationId
                          ? {
                              id: item.organizationId,
                              name: item.operatorName || 'Partner',
                              slug: item.operatorSlug || '',
                              type: 'AGENCY',
                              isMarketplaceVerified: item.verifiedOperator,
                            }
                          : null,
                      })
                    }
                    className="absolute top-3 right-3 w-9 h-9 rounded-full inline-flex items-center justify-center border bg-white/90 text-[#151917] shadow-sm"
                  >
                    <Heart className={`w-4 h-4 ${saved ? 'fill-[#103D32] text-[#103D32]' : ''}`} aria-hidden="true" />
                  </button>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--tos-gold-ink)' }}>
                      {item.destination} · {item.category}
                    </p>
                    <h3 className="text-sm font-semibold line-clamp-2" style={{ color: 'var(--tos-ink)' }}>
                      {item.title}
                    </h3>
                    {item.operatorName && item.operatorSlug ? (
                      <Link
                        to={`/operators/${encodeURIComponent(item.operatorSlug)}`}
                        className="inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline"
                        style={{ color: 'var(--tos-accent-ink)' }}
                      >
                        {item.verifiedOperator && <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{item.operatorName}</span>
                      </Link>
                    ) : null}
                    <p className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                      {item.reason}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                    <div>
                      <span className="text-sm font-semibold tos-num block" style={{ color: 'var(--tos-ink)' }}>
                        {item.priceInr > 0 ? formatInr(item.priceInr) : 'On request'}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                        {item.priceUnitLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {item.priceInr > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void addItem({
                              itemType: item.itemType,
                              itemId: item.id,
                              preview: {
                                title: item.title,
                                location: item.destination,
                                imageUrl: item.image || null,
                                unitPriceInr: item.priceInr,
                              },
                            })
                          }
                          aria-label={`Add ${item.title} to trip cart`}
                          title="Add to trip cart"
                          className="tos-btn-primary text-xs min-h-[36px] w-9 px-0 inline-flex items-center justify-center"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <Link to={item.detailHref} className="tos-btn-secondary text-xs min-h-[36px] px-3.5">
                        View
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
