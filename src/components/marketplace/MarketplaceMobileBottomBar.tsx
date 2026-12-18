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
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-[#FAF7F2]/95 backdrop-blur-md border-t border-[#E7E2D8] safe-bottom"
    >
      <div className="grid grid-cols-5 h-14">
        {items.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.to.split('?')[0];
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold relative transition-colors',
                active ? 'text-[#14362B]' : 'text-[#4B5563]'
              )}
            >
              <span className="relative">
                <Icon className={cn('w-4 h-4', active && 'text-[#9A4D06]')} />
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#B45309] text-white text-[9px] font-bold flex items-center justify-center">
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
