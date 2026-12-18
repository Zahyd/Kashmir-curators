import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin } from 'lucide-react';
import srinagarImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';
import { useCurrency } from '@/contexts/CurrencyContext';
import type { MarketplaceDestinationSummary } from '@/lib/marketplaceApi';

const DESTINATION_IMAGES: Record<string, string> = {
  srinagar: srinagarImg,
  gulmarg: gulmargImg,
  pahalgam: pahalgamImg,
  sonamarg: 'https://images.unsplash.com/photo-1597074866923-dc0589150358?w=720',
  yusmarg: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=720',
  doodhpathri: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=720',
};

export const DestinationGrid: React.FC<{ destinations?: MarketplaceDestinationSummary[] }> = ({
  destinations = [],
}) => {
  const { formatPrice } = useCurrency();
  const items =
    destinations.length > 0
      ? destinations
      : [
          { name: 'Srinagar', slug: 'srinagar', listingCount: 0, startingPriceInr: null },
          { name: 'Gulmarg', slug: 'gulmarg', listingCount: 0, startingPriceInr: null },
          { name: 'Pahalgam', slug: 'pahalgam', listingCount: 0, startingPriceInr: null },
          { name: 'Sonamarg', slug: 'sonamarg', listingCount: 0, startingPriceInr: null },
          { name: 'Yusmarg', slug: 'yusmarg', listingCount: 0, startingPriceInr: null },
          { name: 'Doodhpathri', slug: 'doodhpathri', listingCount: 0, startingPriceInr: null },
        ];

  return (
    <section
      id="destinations"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 border-t border-[#E7E2D8]"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
        <div>
          <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827]">
            Explore Top Destinations
          </h2>
          <p className="text-sm text-[#4B5563] mt-1">
            Iconic Kashmir valleys served by verified local operators.
          </p>
        </div>
        <Link
          to="/explore"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14362B] hover:text-[#D9822B] transition-colors shrink-0"
        >
          <span>Explore All Destinations</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {items.map((dest) => {
          const img = DESTINATION_IMAGES[dest.slug] || srinagarImg;
          return (
            <Link
              key={dest.slug}
              to={`/explore?destination=${encodeURIComponent(dest.name)}`}
              className="group relative aspect-[4/5] rounded-2xl overflow-hidden border border-[#E7E2D8] shadow-sm block"
            >
              <img
                src={img}
                alt={`${dest.name}, Kashmir`}
                loading="lazy"
                decoding="async"
                width={360}
                height={450}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C231B]/90 via-black/15 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                <div className="flex items-center gap-1 text-white/80 text-[10px] font-medium mb-0.5">
                  <MapPin className="w-3 h-3 text-[#D9822B]" />
                  <span>Kashmir</span>
                </div>
                <h3 className="font-editorial text-lg font-bold leading-tight">{dest.name}</h3>
                {dest.listingCount > 0 ? (
                  <p className="text-[11px] text-white/85 mt-0.5">
                    {dest.listingCount} {dest.listingCount === 1 ? 'listing' : 'listings'}
                    {dest.startingPriceInr ? ` · From ${formatPrice(dest.startingPriceInr)}` : ''}
                  </p>
                ) : (
                  <p className="text-[11px] text-white/75 mt-0.5">Custom quotes open</p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
};
