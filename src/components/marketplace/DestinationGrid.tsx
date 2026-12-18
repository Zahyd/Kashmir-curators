import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import srinagarImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';
import { DestinationCard } from '@/components/dds/DestinationCard';
import type { MarketplaceDestinationSummary } from '@/lib/marketplaceApi';

const DESTINATION_METADATA: Record<
  string,
  { subtitle: string; altitude: string; image: string }
> = {
  srinagar: { subtitle: 'Lakes & Heritage', altitude: '1,585m', image: srinagarImg },
  gulmarg: { subtitle: 'Alpine Ski Bowl', altitude: '2,650m', image: gulmargImg },
  pahalgam: { subtitle: 'Lidder River Valley', altitude: '2,130m', image: pahalgamImg },
  sonamarg: { subtitle: 'Glacier Gateway', altitude: '2,730m', image: pahalgamImg },
  yusmarg: { subtitle: 'Cedar Pastures', altitude: '2,396m', image: srinagarImg },
  doodhpathri: { subtitle: 'Pine Meadows', altitude: '2,730m', image: gulmargImg },
};

export const DestinationGrid: React.FC<{ destinations?: MarketplaceDestinationSummary[] }> = ({
  destinations = [],
}) => {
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
      className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-[var(--dds-border-strong)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
            03 / Geographic Corridors
          </p>
          <h2 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
            Explore Top Destinations
          </h2>
        </div>
        <Link
          to="/explore"
          className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition shrink-0"
        >
          <span>Topographic explorer</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {items.map((dest) => {
          const meta = DESTINATION_METADATA[dest.slug] || DESTINATION_METADATA.srinagar;
          return (
            <DestinationCard
              key={dest.slug}
              name={dest.name}
              regionSubtitle={meta.subtitle}
              altitudeLabel={meta.altitude}
              listingCount={dest.listingCount}
              image={meta.image}
            />
          );
        })}
      </div>
    </section>
  );
};
