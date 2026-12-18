import React from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

interface DetailDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const DetailDrawer: React.FC<DetailDrawerProps> = ({
  open,
  onOpenChange,
  title,
  subtitle,
  children,
  footer,
}) => {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] border-l dds-hairline flex flex-col p-0"
      >
        <SheetHeader className="px-6 py-5 border-b dds-hairline text-left">
          <SheetTitle className="text-lg font-semibold text-[var(--dds-ink-primary)]">{title}</SheetTitle>
          {subtitle && (
            <SheetDescription className="text-xs text-[var(--dds-ink-muted)] mt-1">
              {subtitle}
            </SheetDescription>
          )}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="px-6 py-4 border-t dds-hairline bg-[var(--dds-bg-subtle)]/50">
            {footer}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};
