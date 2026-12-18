import React from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { cn } from '@/lib/utils';

interface PublicMarketplaceShellProps {
  children: React.ReactNode;
  hideFooter?: boolean;
  bottomBar?: React.ReactNode;
  className?: string;
}

export const PublicMarketplaceShell: React.FC<PublicMarketplaceShellProps> = ({
  children,
  hideFooter = false,
  bottomBar,
  className,
}) => {
  return (
    <div
      className={cn(
        'min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition',
        bottomBar && 'pb-20 lg:pb-0',
        className
      )}
    >
      <Navbar />
      <main className="flex-1">{children}</main>
      {!hideFooter && <Footer />}
      {bottomBar}
    </div>
  );
};
