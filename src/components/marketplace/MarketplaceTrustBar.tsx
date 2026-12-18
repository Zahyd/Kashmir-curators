import React from 'react';
import { ShieldCheck, CreditCard, CalendarCheck2, Headphones } from 'lucide-react';
import { cn } from '@/lib/utils';

const HERO_TRUST_ITEMS = [
  { icon: ShieldCheck, label: 'J&K KYC-Vetted Operators' },
  { icon: CreditCard, label: 'Server-Verified Checkout' },
  { icon: CalendarCheck2, label: 'Operator Cancellation Rules' },
  { icon: Headphones, label: 'Srinagar Ground Desk' },
];

export const MarketplaceTrustBar: React.FC<{ variant?: 'hero' | 'surface' | 'cinema'; className?: string }> = ({
  variant = 'hero',
  className,
}) => {
  if (variant === 'cinema') {
    return (
      <div
        className={cn(
          'grid grid-cols-2 lg:flex lg:flex-nowrap lg:items-center lg:justify-between gap-x-6 gap-y-2.5 pt-5 mt-5 border-t border-white/15 text-[#FAF9F6]/90 text-xs sm:text-[13px] font-medium',
          className
        )}
      >
        {HERO_TRUST_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="inline-flex items-center gap-2 whitespace-nowrap">
              <Icon className="w-4 h-4 text-[#E4B169] shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>
    );
  }

  if (variant === 'surface') {
    return (
      <div className={cn('grid grid-cols-2 lg:grid-cols-4 gap-4 py-6', className)}>
        {HERO_TRUST_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex items-center gap-3 p-4 rounded-xl bg-[var(--dds-bg-surface)] border dds-hairline"
            >
              <span className="w-10 h-10 rounded-lg bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="text-xs sm:text-sm font-semibold text-[var(--dds-ink-primary)]">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-4 text-[var(--dds-ink-secondary)] text-xs sm:text-sm font-medium',
        className
      )}
    >
      {HERO_TRUST_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="inline-flex items-center gap-2">
            <Icon className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </div>
        );
      })}
    </div>
  );
};
