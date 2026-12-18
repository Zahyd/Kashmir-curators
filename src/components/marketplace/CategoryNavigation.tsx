import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Luggage,
  Building2,
  Ship,
  Compass,
  Mountain,
  Car,
  HeartHandshake,
  Users,
  Crown,
  Trees,
} from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceCategoryTile } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const DEFAULT_CATEGORY_TILES: MarketplaceCategoryTile[] = [
  { slug: 'holiday-packages', label: 'Holiday Packages', tab: 'packages', queryValue: 'Holiday Packages' },
  { slug: 'hotels', label: 'Hotels', tab: 'stays', queryValue: 'HOTEL' },
  { slug: 'houseboats', label: 'Houseboats', tab: 'stays', queryValue: 'HOMESTAY' },
  { slug: 'experiences', label: 'Experiences', tab: 'experiences', queryValue: 'ACTIVITY' },
  { slug: 'adventure', label: 'Adventure', tab: 'packages', queryValue: 'Adventure' },
  { slug: 'transportation', label: 'Transportation', tab: 'transport', queryValue: 'CAB' },
  { slug: 'honeymoon', label: 'Honeymoon', tab: 'packages', queryValue: 'Honeymoon' },
  { slug: 'group-tours', label: 'Group Tours', tab: 'packages', queryValue: 'Group Tours' },
  { slug: 'luxury', label: 'Luxury', tab: 'packages', queryValue: 'Luxury' },
  { slug: 'offbeat-kashmir', label: 'Offbeat Kashmir', tab: 'packages', queryValue: 'Offbeat Kashmir' },
];

const CATEGORY_ICON_MAP: Record<string, typeof Luggage> = {
  'holiday-packages': Luggage,
  hotels: Building2,
  houseboats: Ship,
  experiences: Compass,
  adventure: Mountain,
  transportation: Car,
  honeymoon: HeartHandshake,
  'group-tours': Users,
  luxury: Crown,
  'offbeat-kashmir': Trees,
};

interface CategoryNavigationProps {
  categories?: MarketplaceCategoryTile[];
  activeSlug?: string;
  onSelectCategory?: (tile: MarketplaceCategoryTile) => void;
}

export const CategoryNavigation: React.FC<CategoryNavigationProps> = ({
  categories = DEFAULT_CATEGORY_TILES,
  activeSlug = 'holiday-packages',
  onSelectCategory,
}) => {
  const navigate = useNavigate();
  const { trackEvent } = useMarketplace();
  const items = categories.length > 0 ? categories : DEFAULT_CATEGORY_TILES;

  const handleClick = (tile: MarketplaceCategoryTile) => {
    trackEvent('CATEGORY_CLICK', { metadata: { slug: tile.slug, label: tile.label } });
    if (onSelectCategory) {
      onSelectCategory(tile);
      return;
    }
    const qs = new URLSearchParams();
    qs.set('tab', tile.tab);
    qs.set('category', tile.queryValue);
    navigate(`/explore?${qs.toString()}`);
  };

  return (
    <section aria-label="Marketplace categories" className="bg-[#FAF7F2] border-b border-[#E7E2D8] py-6">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex xl:grid xl:grid-cols-10 gap-3 overflow-x-auto no-scrollbar pb-1">
          {items.map((tile) => {
            const Icon = CATEGORY_ICON_MAP[tile.slug] || Compass;
            const isSelected = activeSlug === tile.slug;
            return (
              <button
                key={tile.slug}
                type="button"
                onClick={() => handleClick(tile)}
                className={cn(
                  'min-w-[104px] xl:min-w-0 min-h-[76px] px-3 py-3 rounded-xl border flex flex-col items-center justify-center gap-2 text-center transition-all shrink-0',
                  isSelected
                    ? 'bg-white border-2 border-[#D9822B] text-[#14362B] shadow-sm'
                    : 'bg-white border-[#E7E2D8] text-[#374151] hover:border-[#14362B] hover:text-[#14362B]'
                )}
              >
                <Icon
                  className={cn('w-5 h-5', isSelected ? 'text-[#D9822B]' : 'text-[#14362B]')}
                />
                <span className="text-[11px] font-semibold leading-tight line-clamp-2">
                  {tile.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
