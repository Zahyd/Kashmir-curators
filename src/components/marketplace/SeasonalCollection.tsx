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
    <section className="w-full bg-[#0E1613] text-[#FAF9F6] py-16 sm:py-24">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[#E4B169] font-semibold">
              <span className="w-5 h-px bg-[#E4B169]" aria-hidden="true" />
              <span>Four Distinct Valleys Every Year</span>
            </p>
            <h2 className="dds-editorial-title text-4xl sm:text-5xl text-[#FAF9F6] mt-2 leading-tight">
              Explore Kashmir by Season
            </h2>
          </div>
          <Link
            to="/explore?tab=packages"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#E4B169] hover:text-[#FAF9F6] transition-colors shrink-0"
          >
            <span>View seasonal departures</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {/* Asymmetric Balanced 7+5 / 5+7 Editorial Bento */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
          {cards.map((card, idx) => {
            const isWide = idx === 0 || idx === 3;
            const isTopRow = idx < 2;
            return (
              <Link
                key={card.season}
                to={card.href}
                className={cn(
                  'group relative rounded-2xl overflow-hidden bg-[#16211D] dds-focus-ring block',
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
                  className="absolute inset-0 bg-gradient-to-t from-[#0A110E]/90 via-[#0A110E]/45 to-transparent"
                />

                <span className="absolute top-4 left-4 px-2.5 py-1 rounded-full bg-[#0A110E]/70 backdrop-blur-md text-[#E4B169] font-mono text-[10px] uppercase tracking-[0.18em] border border-white/20">
                  {card.season}
                </span>

                <span
                  aria-hidden="true"
                  className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#0A110E]/60 border border-white/25 backdrop-blur-md text-[#FAF9F6] flex items-center justify-center group-hover:bg-[#E4B169] group-hover:text-[#101714] group-hover:border-[#E4B169] transition-colors duration-200"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </span>

                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7 text-[#FAF9F6]">
                  <h3 className="dds-editorial-title text-3xl sm:text-[34px] leading-[1.05] drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">{card.title}</h3>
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
