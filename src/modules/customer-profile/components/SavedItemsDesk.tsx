import React from 'react';
import { ArrowRight, Heart, ShoppingBag, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { formatInr } from '../journeyEngine';

export const SavedItemsDesk: React.FC = () => {
  const { wishlist, toggleWishlist } = useMarketplace();
  const { addItem, itemCount: cartCount } = useCart();

  const hrefFor = (itemType: string, itemId: string) => {
    if (itemType === 'PACKAGE') return `/packages/${encodeURIComponent(itemId)}`;
    if (itemType === 'HOTEL') return `/hotels?highlight=${encodeURIComponent(itemId)}`;
    if (itemType === 'CAB') return `/cabs`;
    return `/experiences?listing=${encodeURIComponent(itemId)}`;
  };

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Saved places & stays
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Synced across your signed-in devices via your Kashmir Curators account.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {cartCount > 0 && (
            <Link to="/cart" className="tos-btn-primary text-xs min-h-[38px] px-4">
              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Trip Cart ({cartCount})</span>
            </Link>
          )}
          <Link to="/wishlist" className="tos-btn-secondary text-xs">
            <span>Open full wishlist</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {wishlist.length === 0 ? (
        <div className="tos-card p-10 text-center space-y-3">
          <Heart className="w-10 h-10 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
          <h3 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Nothing saved yet
          </h3>
          <p className="text-sm max-w-sm mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
            Save stays, houseboats, packages, and experiences while exploring to compare and revisit later.
          </p>
          <Link to="/explore" className="tos-btn-primary text-xs inline-flex">
            Explore Kashmir
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {wishlist.map((item) => (
            <article key={`${item.itemType}-${item.itemId}`} className="tos-card overflow-hidden flex flex-col">
              <div className="aspect-[16/10] w-full overflow-hidden bg-[var(--tos-surface-soft)]">
                <img
                  src={item.imageSnapshot || '/images/kashmir/houseboats-640.webp'}
                  alt={item.titleSnapshot || 'Saved item'}
                  width={640}
                  height={400}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <span className="tos-pill tos-pill-neutral text-[10px] mb-1.5">{item.itemType}</span>
                  <h3 className="text-sm font-semibold line-clamp-2" style={{ color: 'var(--tos-ink)' }}>
                    {item.titleSnapshot || 'Saved Kashmir listing'}
                  </h3>
                  {typeof item.priceSnapshot === 'number' && item.priceSnapshot > 0 && (
                    <p className="text-sm font-semibold tos-num mt-1" style={{ color: 'var(--tos-ink)' }}>
                      {formatInr(item.priceSnapshot)}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void addItem({
                          itemType: item.itemType,
                          itemId: item.itemId,
                          preview: {
                            title: item.titleSnapshot || 'Saved Kashmir listing',
                            imageUrl: item.imageSnapshot || null,
                            unitPriceInr: item.priceSnapshot || 0,
                          },
                        })
                      }
                      className="tos-btn-primary text-xs min-h-[36px] px-3"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add to cart</span>
                    </button>
                    <Link to={hrefFor(item.itemType, item.itemId)} className="tos-btn-secondary text-xs min-h-[36px] px-3">
                      View
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.titleSnapshot || 'item'} from saved`}
                    onClick={() =>
                      void toggleWishlist({
                        itemType: item.itemType,
                        id: item.itemId,
                        title: item.titleSnapshot || '',
                        priceInr: item.priceSnapshot || 0,
                        image: item.imageSnapshot || '',
                        organization: null,
                      })
                    }
                    className="p-2 rounded-lg hover:bg-[var(--tos-err-bg)]"
                    style={{ color: 'var(--tos-err-ink)' }}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
