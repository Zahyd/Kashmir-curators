import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Trash2, ArrowRight, Compass } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { PublicMarketplaceShell, EmptyState } from '@/components/dds';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useAuth } from '@/contexts/AuthContext';
import { optimizeImageUrl } from '@/lib/imageOptimizer';

export default function WishlistPage() {
  const { wishlist, toggleWishlist } = useMarketplace();
  const { formatPrice } = useCurrency();
  const { isAuthenticated } = useAuth();

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`Saved Wishlist | ${BRAND_CONFIG.name}`}
        description="Review your saved Kashmir holiday packages, stays, experiences, and transport choices."
      />

      <div className="pt-24 sm:pt-28 pb-16 max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b dds-hairline">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              Shortlisted Curations
            </p>
            <h1 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] flex items-center gap-3 mt-1">
              <Heart className="w-7 h-7 text-[#C68B3C] fill-[#C68B3C]" aria-hidden="true" />
              <span>Saved Wishlist ({wishlist.length})</span>
            </h1>
            <p className="text-sm text-[var(--dds-ink-muted)] mt-1">
              {isAuthenticated
                ? `Synced across your ${BRAND_CONFIG.name} account.`
                : 'Saved locally on this browser. Sign in anytime to sync across devices.'}
            </p>
          </div>
          {!isAuthenticated && (
            <Link
              to="/auth"
              className="h-10 px-4 rounded-xl bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center self-start sm:self-auto"
            >
              Sign In to Sync Wishlist
            </Link>
          )}
        </div>

        {wishlist.length === 0 ? (
          <EmptyState
            icon={<Compass className="w-5 h-5" />}
            title="Your Wishlist is Empty"
            description="Tap the heart icon on any Kashmir holiday package, boutique stay, experience, or 4x4 cab to shortlist choices side by side."
            actionLabel="Explore Marketplace"
            actionHref="/explore"
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {wishlist.map((item) => {
              const detailHref =
                item.itemType === 'PACKAGE'
                  ? `/packages/${item.itemId}`
                  : item.itemType === 'HOTEL'
                    ? `/hotels?highlight=${item.itemId}`
                    : item.itemType === 'CAB'
                      ? `/cabs?highlight=${item.itemId}`
                      : `/experiences?listing=${item.itemId}`;
              return (
                <article
                  key={`${item.itemType}-${item.itemId}`}
                  className="bg-[var(--dds-bg-surface)] rounded-xl border dds-hairline overflow-hidden flex flex-col shadow-xs"
                >
                  {item.imageSnapshot && (
                    <img
                      src={optimizeImageUrl(item.imageSnapshot, 640)}
                      alt={item.titleSnapshot || item.itemId}
                      loading="lazy"
                      className="w-full aspect-[16/10] object-cover bg-[var(--dds-bg-subtle)]"
                    />
                  )}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <span className="inline-block text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--dds-bg-subtle)] text-[var(--dds-brand-primary)]">
                        {item.itemType}
                      </span>
                      <h2 className="text-base font-semibold text-[var(--dds-ink-primary)] line-clamp-2">
                        {item.titleSnapshot || item.itemId}
                      </h2>
                      {item.priceSnapshotInr ? (
                        <p className="font-mono text-base font-bold text-[var(--dds-ink-primary)] tabular-nums">
                          {formatPrice(item.priceSnapshotInr)}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t dds-hairline">
                      <Link
                        to={detailHref}
                        className="flex-1 h-10 px-3.5 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition"
                      >
                        <span>View details</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          toggleWishlist({
                            itemType: item.itemType,
                            id: item.itemId,
                            title: item.titleSnapshot || item.itemId,
                            priceInr: item.priceSnapshotInr || 0,
                            image: item.imageSnapshot || '',
                            organization: null,
                          })
                        }
                        aria-label={`Remove ${item.titleSnapshot || item.itemId}`}
                        className="w-10 h-10 rounded-lg border dds-hairline hover:bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] flex items-center justify-center dds-transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </PublicMarketplaceShell>
  );
}
