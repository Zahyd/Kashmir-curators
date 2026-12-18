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
  { slug: 'hotels', label: 'Hotels & Resorts', tab: 'stays', queryValue: 'HOTEL' },
  { slug: 'houseboats', label: 'Houseboats', tab: 'stays', queryValue: 'HOMESTAY' },
  { slug: 'experiences', label: 'Experiences', tab: 'experiences', queryValue: 'ACTIVITY' },
  { slug: 'adventure', label: 'Alpine Treks', tab: 'packages', queryValue: 'Adventure' },
  { slug: 'transportation', label: '4x4 Transport', tab: 'transport', queryValue: 'CAB' },
  { slug: 'honeymoon', label: 'Honeymoon', tab: 'packages', queryValue: 'Honeymoon' },
  { slug: 'group-tours', label: 'Group Journeys', tab: 'packages', queryValue: 'Group Tours' },
  { slug: 'luxury', label: 'Luxury Retreats', tab: 'packages', queryValue: 'Luxury' },
  { slug: 'offbeat-kashmir', label: 'Offbeat Valleys', tab: 'packages', queryValue: 'Offbeat Kashmir' },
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
  activeSlug = '',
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
    <section
      aria-label="Curated category discovery rail"
      className="bg-[var(--dds-bg-surface)] border-b border-[var(--dds-border-strong)]"
    >
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 relative">
        <div className="flex items-stretch justify-start lg:justify-between divide-x divide-[var(--dds-border-subtle)] overflow-x-auto no-scrollbar">
          {items.map((tile, idx) => {
            const Icon = CATEGORY_ICON_MAP[tile.slug] || Compass;
            const isSelected = activeSlug === tile.slug;
            return (
              <button
                key={tile.slug}
                type="button"
                onClick={() => handleClick(tile)}
                className={cn(
                  'group relative min-h-[48px] px-3 py-2 flex items-center gap-2 text-left whitespace-nowrap shrink-0 transition-colors duration-150 dds-focus-ring',
                  isSelected
                    ? 'bg-[#0D1613] text-[#FAF9F6] font-bold'
                    : 'text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)]'
                )}
              >
                <span className="font-mono text-[9px] opacity-45 hidden 2xl:inline">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <Icon
                  className={cn(
                    'w-3.5 h-3.5 shrink-0 transition-colors duration-150',
                    isSelected
                      ? 'text-[#E4B169]'
                      : 'text-[var(--dds-accent-saffron-ink)] group-hover:text-[#163D32] dark:group-hover:text-[#E4B169]'
                  )}
                  aria-hidden="true"
                />
                <span className="text-[11.5px] xl:text-[12px] font-semibold tracking-[-0.01em]">
                  {tile.label}
                </span>
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-0 h-[2px] bg-[#C68B3C]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
