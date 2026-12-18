import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, ArrowLeft, Headphones } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { Logo } from '@/components/ui/Logo';
import { cn } from '@/lib/utils';

interface TransactionCheckoutShellProps {
  children: React.ReactNode;
  titleBadge?: string;
  backHref?: string;
  backLabel?: string;
  maxWidthClassName?: string;
  className?: string;
}

export const TransactionCheckoutShell: React.FC<TransactionCheckoutShellProps> = ({
  children,
  titleBadge = 'Verified Transaction',
  backHref = '/',
  backLabel = 'Back to Marketplace',
  maxWidthClassName = 'max-w-5xl',
  className,
}) => {
  return (
    <div className={cn('min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)]', className)}>
      <header className="sticky top-0 z-30 border-b dds-hairline bg-[var(--dds-bg-surface)]/95 backdrop-blur-md">
        <div className={cn('mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4', maxWidthClassName)}>
          <div className="flex items-center gap-4 min-w-0">
            <Link to="/" className="shrink-0 dds-focus-ring rounded">
              <Logo className="h-9 sm:h-10 w-auto" />
              <span className="sr-only">{BRAND_CONFIG.name} Home</span>
            </Link>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{titleBadge}</span>
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={`mailto:${BRAND_CONFIG.supportEmail}`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] dds-transition"
            >
              <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Desk Support</span>
            </a>
            <Link
              to={backHref}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-xs font-semibold dds-transition dds-focus-ring"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{backLabel}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className={cn('flex-1 w-full mx-auto px-4 sm:px-6 py-8 sm:py-10', maxWidthClassName)}>
        {children}
      </main>

      <footer className="border-t dds-hairline py-5 px-4 sm:px-6 text-center text-xs text-[var(--dds-ink-muted)]">
        {BRAND_CONFIG.legalName} · {BRAND_CONFIG.headquartersAddress}
      </footer>
    </div>
  );
};
