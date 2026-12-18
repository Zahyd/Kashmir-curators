import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import heroImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import type { SeasonalCampaignSummary } from '@/lib/marketplaceApi';

const DEFAULT_SEASONS = [
  {
    season: 'Spring',
    title: 'Spring in Kashmir',
    subtitle: 'Tulips, blossoms and Srinagar lake views',
    image: heroImg,
    href: '/explore?tab=packages&search=Spring',
  },
  {
    season: 'Summer',
    title: 'Summer Escapes',
    subtitle: 'Alpine lakes, meadows and family holidays',
    image: pahalgamImg,
    href: '/explore?tab=packages&destination=Pahalgam',
  },
  {
    season: 'Autumn',
    title: 'Autumn Trails',
    subtitle: 'Chinar avenues, heritage stays and valleys',
    image: 'https://images.unsplash.com/photo-1595815771614-ade9d652a65d?w=900',
    href: '/explore?tab=packages&search=Autumn',
  },
  {
    season: 'Winter',
    title: 'Winter Wonderland',
    subtitle: 'Gulmarg Gondola powder, chalets & 4x4 fleet',
    image: gulmargImg,
    href: '/explore?tab=packages&destination=Gulmarg',
  },
];

export const SeasonalCollection: React.FC<{ campaigns?: SeasonalCampaignSummary[] }> = ({
  campaigns = [],
}) => {
  const cards = DEFAULT_SEASONS.map((def) => {
    const matched = campaigns.find(
      (c) => String(c.season || '').toLowerCase() === def.season.toLowerCase()
    );
    return {
      title: matched?.name || def.title,
      subtitle: matched?.description || def.subtitle,
      image: matched?.bannerImage ? optimizeImageUrl(matched.bannerImage, 800) : def.image,
      href: def.href,
    };
  });

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
        <div>
          <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827]">
            Explore Kashmir by Season
          </h2>
          <p className="text-sm text-[#4B5563] mt-1">
            Every season brings a distinct journey across the valley.
          </p>
        </div>
        <Link
          to="/explore?tab=packages"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14362B] hover:text-[#D9822B] transition-colors shrink-0"
        >
          <span>View All Collections</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <Link
            key={card.title}
            to={card.href}
            className="group relative h-44 sm:h-48 rounded-2xl overflow-hidden border border-[#E7E2D8] shadow-sm block"
          >
            <img
              src={card.image}
              alt={card.title}
              loading="lazy"
              decoding="async"
              width={480}
              height={260}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C231B]/90 via-[#0C231B]/35 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between gap-2 text-white">
              <div className="min-w-0">
                <h3 className="font-editorial text-lg font-bold leading-tight">{card.title}</h3>
                <p className="text-xs text-white/85 line-clamp-2 mt-0.5">{card.subtitle}</p>
              </div>
              <span className="w-8 h-8 rounded-full bg-white text-[#14362B] flex items-center justify-center shrink-0 shadow group-hover:bg-[#B45309] group-hover:text-white transition-colors">
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};
