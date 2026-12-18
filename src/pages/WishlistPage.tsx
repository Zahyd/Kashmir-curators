import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Trash2, ArrowRight, Compass } from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useAuth } from '@/contexts/AuthContext';
import { optimizeImageUrl } from '@/lib/imageOptimizer';

export default function WishlistPage() {
  const { wishlist, toggleWishlist } = useMarketplace();
  const { formatPrice } = useCurrency();
  const { isAuthenticated } = useAuth();

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#111827] pb-20 lg:pb-0">
      <SeoMeta
        title="Saved Wishlist | Kashmir Curators Marketplace"
        description="Review your saved Kashmir holiday packages, stays, experiences, and transport choices."
      />
      <Navbar />

      <main className="pt-24 sm:pt-28 pb-16 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E7E2D8]">
          <div>
            <h1 className="font-editorial text-3xl font-bold text-[#111827] flex items-center gap-2.5">
              <Heart className="w-7 h-7 text-[#D9822B] fill-[#D9822B]" />
              Saved Wishlist ({wishlist.length})
            </h1>
            <p className="text-sm text-[#4B5563] mt-1">
              {isAuthenticated
                ? 'Synced across your Kashmir Curators account.'
                : 'Saved locally on this browser. Sign in anytime to sync across devices.'}
            </p>
          </div>
          {!isAuthenticated && (
            <Link
              to="/auth"
              className="px-4 py-2.5 rounded-xl bg-[#14362B] text-white text-xs font-bold self-start sm:self-auto"
            >
              Sign In to Sync Wishlist
            </Link>
          )}
        </div>

        {wishlist.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#E7E2D8] p-12 text-center space-y-4">
            <Compass className="w-10 h-10 text-[#14362B] mx-auto" />
            <h2 className="font-editorial text-xl font-bold">Your Wishlist is Empty</h2>
            <p className="text-xs text-[#4B5563] max-w-md mx-auto">
              Tap the heart icon on any package, boutique stay, experience, or 4x4 cab to save and shortlist options cleanly.
            </p>
            <Link
              to="/explore"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
            >
              <span>Explore Marketplace</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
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
                <div
                  key={`${item.itemType}-${item.itemId}`}
                  className="bg-white rounded-2xl border border-[#E7E2D8] overflow-hidden flex flex-col shadow-sm"
                >
                  {item.imageSnapshot && (
                    <img
                      src={optimizeImageUrl(item.imageSnapshot, 600)}
                      alt={item.titleSnapshot || item.itemId}
                      className="w-full aspect-[16/10] object-cover"
                    />
                  )}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#FAF7F2] border border-[#E7E2D8] text-[#14362B]">
                        {item.itemType}
                      </span>
                      <h3 className="font-editorial text-lg font-bold text-[#111827] mt-2">
                        {item.titleSnapshot || item.itemId}
                      </h3>
                      {typeof item.priceSnapshot === 'number' && item.priceSnapshot > 0 && (
                        <p className="text-sm font-bold text-[#14362B] mt-1">
                          {formatPrice(item.priceSnapshot)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E7E2D8]">
                      <Link
                        to={detailHref}
                        className="flex-1 h-9 rounded-lg bg-[#14362B] text-white text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <span>View</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          toggleWishlist({
                            itemType: item.itemType,
                            id: item.itemId,
                            title: item.titleSnapshot || '',
                            priceInr: item.priceSnapshot || 0,
                            image: item.imageSnapshot || '',
                            organization: null,
                          })
                        }
                        aria-label="Remove from wishlist"
                        className="w-9 h-9 rounded-lg border border-[#E7E2D8] text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <Footer />
      <MarketplaceMobileBottomBar />
    </div>
  );
}
