import React from 'react';
import { cn } from '@/lib/utils';

export interface AppShellProps {
  children: React.ReactNode;
  skipHref?: string;
  skipLabel?: string;
  className?: string;
  variant?: 'default' | 'workspace';
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  skipHref = '#main-content',
  skipLabel = 'Skip to main content',
  className,
  variant = 'default',
}) => {
  return (
    <div
      className={cn(
        'min-h-[100dvh] w-full flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] overflow-x-clip',
        variant === 'workspace' && 'ws-shell',
        className
      )}
    >
      <a
        href={skipHref}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--dds-brand-primary)] focus:text-[var(--dds-brand-on-primary)] focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        {skipLabel}
      </a>
      {children}
    </div>
  );
};
