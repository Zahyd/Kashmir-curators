import React from 'react';
import { AppShell } from './AppShell';
import { cn } from '@/lib/utils';

export interface DashboardShellProps {
  sidebar?: React.ReactNode;
  header?: React.ReactNode;
  banner?: React.ReactNode;
  bottomNav?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  mainClassName?: string;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  sidebar,
  header,
  banner,
  bottomNav,
  children,
  className,
  mainClassName,
}) => {
  return (
    <AppShell variant="workspace" className={className}>
      <div className="flex flex-1 min-h-0 w-full">
        {sidebar}
        <div className="flex-1 min-w-0 flex flex-col">
          {header}
          {banner}
          <main
            id="main-content"
            className={cn(
              'flex-1 min-w-0 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6',
              bottomNav && 'pb-24 lg:pb-8',
              mainClassName
            )}
          >
            {children}
          </main>
        </div>
      </div>
      {bottomNav}
    </AppShell>
  );
};
