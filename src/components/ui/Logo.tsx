import React from 'react';
import { cn } from '@/lib/utils';
import { BRAND_CONFIG } from '@/config/brand';

interface LogoProps extends React.SVGProps<SVGSVGElement> {
  isHero?: boolean;
  isDarkBg?: boolean;
  compact?: boolean;
}

export function Logo({ className, isHero: _isHero, isDarkBg = false, compact = false, ...props }: LogoProps) {
  const titleFill = isDarkBg ? '#FAF9F6' : 'var(--dds-ink-primary, #101714)';
  const subtitleFill = isDarkBg ? '#E4B169' : 'var(--dds-accent-saffron-ink, #8F5D1B)';
  const peakFill = isDarkBg ? '#FAF9F6' : 'var(--dds-brand-primary, #163D32)';
  const peakInnerFill = isDarkBg ? '#2A6B57' : '#2A6B57';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={compact ? '0 0 120 96' : '0 0 580 112'}
      aria-hidden="true"
      focusable="false"
      className={cn('w-auto select-none', className)}
      {...props}
    >
      {/* Architectural Zabarwan Crest */}
      <g transform="translate(8, 12)">
        <rect
          x="0"
          y="4"
          width="88"
          height="84"
          rx="14"
          fill={isDarkBg ? 'rgba(250,249,246,0.06)' : 'rgba(22,61,50,0.06)'}
          stroke={isDarkBg ? 'rgba(250,249,246,0.14)' : 'rgba(22,61,50,0.16)'}
          strokeWidth="1.5"
        />
        <path
          d="M14 68 L38 26 L54 52 L64 36 L76 68 Z"
          fill={peakFill}
          opacity="0.92"
        />
        <path d="M41 52 L54 32 L69 68 H48 Z" fill={peakInnerFill} opacity="0.88" />
        <circle cx="62" cy="24" r="6" fill="#C68B3C" />
        <path
          d="M14 75 C34 70, 56 79, 76 73"
          stroke="#C68B3C"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
      </g>

      {!compact && (
        <g transform="translate(116, 0)">
          <text
            x="0"
            y="58"
            fontFamily="'Cormorant Garamond', 'Cormorant Fallback', Georgia, serif"
            fontSize="46"
            fontWeight="600"
            letterSpacing="-0.5"
            fill={titleFill}
          >
            {BRAND_CONFIG.name}
          </text>
          <text
            x="2"
            y="82"
            fontFamily="'Plus Jakarta Sans', -apple-system, sans-serif"
            fontSize="11"
            fontWeight="700"
            letterSpacing="3.2"
            fill={subtitleFill}
          >
            {BRAND_CONFIG.marketplaceSubtitle.toUpperCase()}
          </text>
        </g>
      )}
    </svg>
  );
}
