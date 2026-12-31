import React, { useEffect, useMemo, useState } from 'react';
import { BedDouble, Car, Compass, Mountain, Trees, UtensilsCrossed, Waves } from 'lucide-react';
import { buildResponsiveSrcSet, optimizeImageUrl } from '@/lib/imageOptimizer';
import { cn } from '@/lib/utils';

export interface ResilientImageProps {
  src?: string | null;
  fallbackSources?: Array<string | null | undefined>;
  alt: string;
  category?: string;
  width?: number;
  height?: number;
  sizes?: string;
  optimizeWidth?: number;
  quality?: number;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
  placeholderLabel?: string;
  objectFit?: 'cover' | 'contain';
}

function pickCategoryIcon(category?: string) {
  const c = String(category || '').toLowerCase();
  if (c.includes('houseboat') || c.includes('lake') || c.includes('shikara') || c.includes('dal') || c.includes('nigeen')) {
    return { Icon: Waves, label: 'Houseboat & lake stay', unavailable: 'Property photo unavailable' };
  }
  if (c.includes('chalet') || c.includes('ski') || c.includes('gulmarg') || c.includes('mountain') || c.includes('alpine')) {
    return { Icon: Mountain, label: 'Alpine retreat', unavailable: 'Property photo unavailable' };
  }
  if (c.includes('cottage') || c.includes('pine') || c.includes('pahalgam') || c.includes('forest')) {
    return { Icon: Trees, label: 'Valley cottage', unavailable: 'Property photo unavailable' };
  }
  if (c.includes('cab') || c.includes('fleet') || c.includes('transport') || c.includes('suv') || c.includes('innova') || c.includes('sedan') || c.includes('vehicle')) {
    return { Icon: Car, label: 'Kashmir transport', unavailable: 'Vehicle photo unavailable' };
  }
  if (c.includes('dining') || c.includes('restaurant') || c.includes('cuisine') || c.includes('wazwan')) {
    return { Icon: UtensilsCrossed, label: 'Kashmiri dining', unavailable: 'Photo unavailable' };
  }
  if (c.includes('experience') || c.includes('activity') || c.includes('package') || c.includes('community')) {
    return { Icon: Compass, label: 'Kashmir experience', unavailable: 'Photo unavailable' };
  }
  return { Icon: BedDouble, label: 'Verified stay', unavailable: 'Property photo unavailable' };
}

/**
 * Progressive, failure-safe image component.
 * - Shows a subtle shimmer skeleton while loading.
 * - Walks alternate candidate sources on error (e.g., gallery images).
 * - Renders an editorial, category-specific fallback placeholder when all
 *   sources are missing or fail — never displays a broken browser icon or a
 *   misleading photograph of another property.
 */
export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  fallbackSources = [],
  alt,
  category,
  width = 800,
  height = 600,
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw',
  optimizeWidth = 800,
  quality = 80,
  priority = false,
  className,
  imgClassName,
  placeholderLabel,
  objectFit = 'cover',
}) => {
  const candidates = useMemo(() => {
    const raw = [src, ...fallbackSources];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of raw) {
      if (list.length >= 8) break;
      if (!item || typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      const optimized = optimizeImageUrl(trimmed, optimizeWidth, quality);
      if (optimized && !seen.has(optimized)) {
        seen.add(optimized);
        list.push(optimized);
      }
      // Keep original URL as a secondary retry when Cloudinary/Unsplash transform fails
      if (list.length < 8 && optimized && optimized !== trimmed && /^https?:\/\//i.test(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        list.push(trimmed);
      }
    }
    return list;
  }, [src, fallbackSources, optimizeWidth, quality]);

  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const signature = candidates.join('|');
  useEffect(() => {
    setIndex(0);
    setLoaded(false);
  }, [signature]);

  const currentSrc = candidates[index];
  const srcSet = currentSrc ? buildResponsiveSrcSet(currentSrc, [480, 768, 1200], quality) : undefined;
  const { Icon, label, unavailable } = pickCategoryIcon(category);

  if (!currentSrc) {
    return (
      <div
        role="img"
        aria-label={alt || label}
        className={cn(
          'w-full h-full flex flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-[#0B332B] via-[#104238] to-[#0B332B] text-[#FAF9F6] px-4 text-center select-none',
          className
        )}
      >
        <span className="w-11 h-11 rounded-2xl bg-white/10 border border-[#C99A54]/35 flex items-center justify-center text-[#E4B169]">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="space-y-0.5">
          <p className="text-xs font-semibold tracking-wide text-[#FAF9F6]">
            {placeholderLabel || label}
          </p>
          <p className="text-[11px] text-[#FAF9F6]/65">
            {unavailable}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('relative w-full h-full overflow-hidden', !loaded && 'dds-shimmer', className)}>
      <img
        key={currentSrc}
        src={currentSrc}
        srcSet={srcSet}
        sizes={srcSet ? sizes : undefined}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        fetchPriority={priority ? 'high' : 'auto'}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setIndex((prev) => prev + 1);
        }}
        className={cn(
          'w-full h-full transition-opacity duration-300 ease-out',
          objectFit === 'contain' ? 'object-contain' : 'object-cover',
          loaded ? 'opacity-100' : 'opacity-0',
          imgClassName
        )}
      />
    </div>
  );
};
