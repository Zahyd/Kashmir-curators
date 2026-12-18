import React from 'react';
import { ShieldCheck, CreditCard, CalendarCheck2, Headphones } from 'lucide-react';

const HERO_TRUST_ITEMS = [
  { icon: ShieldCheck, label: 'Verified Local Operators' },
  { icon: CreditCard, label: 'Razorpay & Stripe Checkout' },
  { icon: CalendarCheck2, label: 'Operator Cancellation Policies' },
  { icon: Headphones, label: 'Srinagar Ground Support' },
];

export const MarketplaceTrustBar: React.FC<{ variant?: 'hero' | 'surface' }> = ({
  variant = 'hero',
}) => {
  if (variant === 'surface') {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-6">
        {HERO_TRUST_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex items-center gap-3 p-4 rounded-xl bg-white border border-[#E7E2D8]"
            >
              <span className="w-10 h-10 rounded-full bg-[#14362B]/10 text-[#14362B] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </span>
              <span className="text-xs sm:text-sm font-semibold text-[#111827]">{item.label}</span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 pt-5 text-white/95 text-xs sm:text-sm font-medium">
      {HERO_TRUST_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="inline-flex items-center gap-2">
            <Icon className="w-4 h-4 text-[#D9822B] shrink-0" />
            <span>{item.label}</span>
          </div>
        );
      })}
    </div>
  );
};
