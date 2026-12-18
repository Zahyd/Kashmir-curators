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

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={compact ? '0 0 120 96' : '0 0 580 112'}
      aria-hidden="true"
      focusable="false"
      className={cn('w-auto select-none', className)}
      {...props}
    >
      {/* Precision OS Geometric Mark */}
      <g transform="translate(8, 14)">
        <rect
          x="0"
          y="2"
          width="84"
          height="80"
          rx="10"
          fill={isDarkBg ? '#13211C' : '#163D32'}
          stroke={isDarkBg ? 'rgba(228,177,105,0.45)' : 'rgba(22,61,50,0.25)'}
          strokeWidth="2"
        />
        <path d="M16 62 L36 24 L50 48 L60 32 L70 62 Z" fill="#FAF9F6" />
        <path d="M40 48 L50 30 L62 62 H46 Z" fill="#2A6B57" />
        <rect x="16" y="68" width="54" height="3.5" rx="1.5" fill="#C68B3C" />
        <circle cx="62" cy="20" r="5" fill="#E4B169" />
      </g>

      {!compact && (
        <g transform="translate(112, 0)">
          <text
            x="0"
            y="56"
            fontFamily="'Bricolage Grotesque', 'Bricolage Fallback', Arial, sans-serif"
            fontSize="44"
            fontWeight="800"
            letterSpacing="-1.4"
            fill={titleFill}
          >
            {BRAND_CONFIG.name}
          </text>
          <text
            x="2"
            y="80"
            fontFamily="'JetBrains Mono', ui-monospace, monospace"
            fontSize="11.5"
            fontWeight="600"
            letterSpacing="2.4"
            fill={subtitleFill}
          >
            DESTINATION OS · 34.08°N
          </text>
        </g>
      )}
    </svg>
  );
}
