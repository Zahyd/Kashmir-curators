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
    <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
            Four Distinct Valleys Every Year
          </p>
          <h2 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
            Explore Kashmir by Season
          </h2>
        </div>
        <Link
          to="/explore?tab=packages"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition shrink-0"
        >
          <span>View seasonal departures</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>

      {/* Asymmetric Bento Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
        {cards.map((card, idx) => {
          const isLead = idx === 0;
          const isWide = idx === 3;
          return (
            <Link
              key={card.season}
              to={card.href}
              className={cn(
                'group relative rounded-2xl overflow-hidden border dds-hairline bg-[#101714] dds-focus-ring block',
                isLead
                  ? 'md:col-span-6 lg:col-span-6 min-h-[260px] sm:min-h-[320px]'
                  : isWide
                    ? 'md:col-span-6 lg:col-span-6 min-h-[220px] sm:min-h-[240px]'
                    : 'md:col-span-6 lg:col-span-3 min-h-[220px] sm:min-h-[320px]'
              )}
            >
              <img
                src={card.image}
                alt={card.title}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#101714]/90 via-[#101714]/35 to-transparent"
              />

              <span className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-[#101714]/75 backdrop-blur-sm text-[#E4B169] font-mono text-[10px] uppercase tracking-[0.16em] border border-white/15">
                {card.season}
              </span>

              <span
                aria-hidden="true"
                className="absolute top-4 right-4 w-9 h-9 rounded-lg bg-[#FAF9F6]/15 backdrop-blur-sm text-[#FAF9F6] flex items-center justify-center group-hover:bg-[#C68B3C] group-hover:text-[#101714] dds-transition"
              >
                <ArrowUpRight className="w-4 h-4" />
              </span>

              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 text-[#FAF9F6]">
                <h3 className="dds-editorial-title text-2xl sm:text-[28px] leading-tight">{card.title}</h3>
                <p className="mt-1.5 text-xs sm:text-sm text-white/80 line-clamp-2 max-w-md leading-relaxed">
                  {card.subtitle}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
};
