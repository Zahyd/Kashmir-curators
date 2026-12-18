import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import heroImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import type { SeasonalCampaignSummary } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const DEFAULT_SEASONS = [
  {
    season: 'Winter',
    title: 'Winter Wonderland',
    subtitle: 'Gulmarg Gondola powder lines, snowbound timber chalets & heated 4x4 transfers.',
    image: gulmargImg,
    href: '/explore?tab=packages&destination=Gulmarg',
  },
  {
    season: 'Spring',
    title: 'Spring Blossoms',
    subtitle: 'Indira Gandhi Tulip terraces, almond orchards & tranquil Dal shikara mornings.',
    image: heroImg,
    href: '/explore?tab=packages&search=Spring',
  },
  {
    season: 'Summer',
    title: 'Summer Meadows',
    subtitle: 'Lidder Valley trout rivers, alpine lakes & glacier treks across Pahalgam.',
    image: pahalgamImg,
    href: '/explore?tab=packages&destination=Pahalgam',
  },
  {
    season: 'Autumn',
    title: 'Chinar Gold Trails',
    subtitle: 'Crisp saffron harvests, copper-leaf boulevards & heritage Nigeen retreats.',
    image: heroImg,
    href: '/explore?tab=packages&search=Autumn',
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
      season: def.season,
      title: matched?.name || def.title,
      subtitle: matched?.description || def.subtitle,
      image: matched?.bannerImage ? optimizeImageUrl(matched.bannerImage, 960) : def.image,
      href: def.href,
    };
  });

  return (
    <section className="w-full bg-[#090F0D] text-[#FAF9F6] py-16 sm:py-24 border-y border-white/10 dds-os-grid-bg">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10 pb-6 border-b border-white/10">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[#E4B169] font-semibold">
              <span>02 /</span>
              <span>Seasonal Operating Atlas</span>
            </p>
            <h2 className="dds-os-display text-4xl sm:text-5xl text-[#FAF9F6] mt-2 leading-[0.98]">
              Explore Kashmir by Season
            </h2>
          </div>
          <Link
            to="/explore?tab=packages"
            className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[#E4B169] hover:text-[#FAF9F6] transition-colors shrink-0"
          >
            <span>All seasonal departures</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {/* Asymmetric Balanced 7+5 / 5+7 Architectural Bento */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4">
          {cards.map((card, idx) => {
            const isWide = idx === 0 || idx === 3;
            const isTopRow = idx < 2;
            return (
              <Link
                key={card.season}
                to={card.href}
                className={cn(
                  'group relative rounded-xl overflow-hidden bg-[#131E1A] border border-white/15 dds-focus-ring block',
                  isWide ? 'md:col-span-6 lg:col-span-7' : 'md:col-span-6 lg:col-span-5',
                  isTopRow ? 'min-h-[280px] sm:min-h-[360px]' : 'min-h-[260px] sm:min-h-[320px]'
                )}
              >
                <img
                  src={card.image}
                  alt={card.title}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#090F0D]/90 via-[#090F0D]/45 to-transparent"
                />

                <span className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-[#090F0D]/80 backdrop-blur-md text-[#E4B169] font-mono text-[10px] uppercase tracking-[0.18em] border border-white/20">
                  {String(idx + 1).padStart(2, '0')} · {card.season}
                </span>

                <span
                  aria-hidden="true"
                  className="absolute top-4 right-4 w-9 h-9 rounded-lg bg-[#090F0D]/70 border border-white/25 backdrop-blur-md text-[#FAF9F6] flex items-center justify-center group-hover:bg-[#E4B169] group-hover:text-[#090F0D] group-hover:border-[#E4B169] transition-colors duration-200"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </span>

                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7 text-[#FAF9F6]">
                  <h3 className="dds-os-display text-3xl sm:text-[34px] leading-[1.02] drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">{card.title}</h3>
                  <p className="mt-2 text-xs sm:text-sm text-[#FAF9F6]/85 line-clamp-2 max-w-md leading-relaxed">
                    {card.subtitle}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
};
