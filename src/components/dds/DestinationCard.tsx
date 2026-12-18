import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Compass } from 'lucide-react';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { cn } from '@/lib/utils';

export interface DestinationCardProps {
  name: string;
  regionSubtitle: string;
  altitudeLabel?: string;
  listingCount?: number | null;
  image?: string | null;
  href?: string;
  aspectClassName?: string;
  className?: string;
}

export const DestinationCard: React.FC<DestinationCardProps> = ({
  name,
  regionSubtitle,
  altitudeLabel,
  listingCount,
  image,
  href,
  aspectClassName = 'aspect-[4/5]',
  className,
}) => {
  const targetHref = href || `/explore?destination=${encodeURIComponent(name)}`;
  const optimizedImg = optimizeImageUrl(image, 760, 82);

  return (
    <Link
      to={targetHref}
      className={cn(
        'group relative block rounded-xl overflow-hidden border dds-hairline bg-[#163D32] dds-focus-ring',
        aspectClassName,
        className
      )}
    >
      {optimizedImg ? (
        <img
          src={optimizedImg}
          alt={`${name} valley destination`}
          loading="lazy"
          decoding="async"
          width={640}
          height={800}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-[#163D32]">
          <Compass className="w-8 h-8 text-[#C68B3C]/80" aria-hidden="true" />
        </div>
      )}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#101714]/90 via-[#101714]/30 to-transparent"
      />

      {altitudeLabel && (
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#101714]/75 backdrop-blur-sm text-[#FAF9F6] font-mono text-[11px] border border-white/15">
          {altitudeLabel}
        </span>
      )}

      <span
        aria-hidden="true"
        className="absolute top-3 right-3 w-8 h-8 rounded-lg bg-[#FAF9F6]/15 backdrop-blur-sm text-[#FAF9F6] flex items-center justify-center opacity-85 group-hover:opacity-100 group-hover:bg-[#C68B3C] group-hover:text-[#101714] dds-transition"
      >
        <ArrowUpRight className="w-4 h-4" />
      </span>

      <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 text-[#FAF9F6]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[#E4B169] font-semibold">
          {regionSubtitle}
        </p>
        <h3 className="dds-editorial-title text-2xl sm:text-[26px] leading-tight mt-0.5">{name}</h3>
        {typeof listingCount === 'number' && listingCount > 0 && (
          <p className="mt-1.5 text-xs text-white/80 font-mono">
            {listingCount} verified {listingCount === 1 ? 'listing' : 'listings'}
          </p>
        )}
      </div>
    </Link>
  );
};
