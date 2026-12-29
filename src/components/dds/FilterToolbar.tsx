import React from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface FilterToolbarProps {
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  activeFilterCount?: number;
  onReset?: () => void;
  resetLabel?: string;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search…',
  activeFilterCount = 0,
  onReset,
  resetLabel = 'Reset',
  filters,
  actions,
  className,
}) => {
  const showSearch = onSearchChange !== undefined;

  return (
    <div
      role="search"
      className={cn(
        'rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3',
        className
      )}
    >
      <div className="flex flex-1 flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 min-w-0">
        {showSearch && (
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search
              className="w-4 h-4 text-[var(--dds-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchValue ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="pl-9 pr-8 h-10 rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] text-sm"
            />
            {Boolean(searchValue) && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] dds-focus-ring rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {filters && (
          <div className="flex flex-wrap items-center gap-2">
            {filters}
          </div>
        )}

        {onReset && activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="h-9 px-2.5 text-xs text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] gap-1.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{resetLabel} ({activeFilterCount})</span>
          </Button>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};
