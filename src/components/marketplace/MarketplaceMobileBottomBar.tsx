import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Compass, Package, Heart, Briefcase, Building2 } from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { cn } from '@/lib/utils';

export const MarketplaceMobileBottomBar: React.FC = () => {
  const { pathname } = useLocation();
  const { wishlist } = useMarketplace();

  const items = [
    { to: '/explore', label: 'Explore', icon: Compass },
    { to: '/packages', label: 'Packages', icon: Package },
    { to: '/wishlist', label: 'Saved', icon: Heart, badge: wishlist.length },
    { to: '/profile?tab=trips', label: 'My Trips', icon: Briefcase },
    { to: '/vendor', label: 'Partner', icon: Building2 },
  ];

  return (
    <nav
      aria-label="Mobile marketplace quick navigation"
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-[var(--dds-bg-surface)]/95 backdrop-blur-lg border-t dds-hairline safe-bottom"
    >
      <div className="grid grid-cols-5 h-16 px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.to.split('?')[0];
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                'min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium relative dds-transition rounded-lg',
                active ? 'text-[var(--dds-brand-primary)] font-semibold' : 'text-[var(--dds-ink-muted)]'
              )}
            >
              <span className="relative">
                <Icon
                  className={cn('w-4 h-4', active && 'text-[var(--dds-accent-saffron-ink)]')}
                  aria-hidden="true"
                />
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#163D32] text-[#FAF9F6] font-mono text-[9px] font-bold flex items-center justify-center">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                ) : null}
              </span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
