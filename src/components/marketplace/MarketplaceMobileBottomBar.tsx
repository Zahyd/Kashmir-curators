import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Compass, Package, Heart, Briefcase, ShoppingBag } from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { cn } from '@/lib/utils';
import { useLocale } from '@/lib/storefront';

export const MarketplaceMobileBottomBar: React.FC = () => {
  const { pathname, search } = useLocation();
  const { wishlist } = useMarketplace();
  const { itemCount: cartCount } = useCart();
  const { t } = useLocale();

  const items = [
    { to: '/explore', label: t('Explore','खोजें'), icon: Compass },
    { to: '/explore?tab=packages', label: t('Packages','पैकेज'), icon: Package },
    { to: '/wishlist', label: t('Saved','पसंदीदा'), icon: Heart, badge: wishlist.length },
    { to: '/cart', label: t('Cart','कार्ट'), icon: ShoppingBag, badge: cartCount },
    { to: '/profile?tab=trips', label: t('My Trips','मेरी यात्राएं'), icon: Briefcase },
  ];

  return (
    <nav
      aria-label="Mobile marketplace quick navigation"
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-[var(--dds-bg-surface)] border-t dds-hairline safe-bottom"
    >
      <div className="grid grid-cols-5 h-16 px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = pathname === '/explore'
            ? item.to === (new URLSearchParams(search).get('tab') === 'packages' ? '/explore?tab=packages' : '/explore')
            : pathname === item.to.split('?')[0];
          return (
            <Link
              key={item.to}
              aria-current={active ? 'page' : undefined}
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
