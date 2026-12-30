import React, { useMemo, useState } from 'react';
import { Building2, Check, ChevronsUpDown, MapPin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { HotelRecord } from '../../types/hospitality';

export interface PropertySwitcherProps {
  hotels: HotelRecord[];
  value: string;
  onChange: (hotelId: string) => void;
  allowAll?: boolean;
  allLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  id?: string;
}

/**
 * Keyboard-accessible, searchable property combobox.
 * Supports both portfolio switching (allowAll=true) and explicit property
 * selection inside mutations (allowAll=false, blank value allowed).
 */
export const PropertySwitcher: React.FC<PropertySwitcherProps> = ({
  hotels,
  value,
  onChange,
  allowAll = false,
  allLabel = 'All Properties',
  placeholder = 'Select a property…',
  disabled = false,
  className,
  ariaLabel = 'Select property',
  id,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(() => hotels.find((h) => h.id === value) || null, [hotels, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return hotels;
    return hotels.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        (h.location || '').toLowerCase().includes(q) ||
        (h.category || '').toLowerCase().includes(q)
    );
  }, [hotels, query]);

  const displayLabel =
    allowAll && (!value || value === 'ALL')
      ? allLabel
      : selected
        ? selected.name
        : placeholder;

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'h-9 rounded-xl px-2.5 text-xs sm:text-sm font-medium justify-between gap-2 bg-[var(--ws-surface)] border-[var(--ws-border-strong)] text-[var(--ws-ink)] hover:bg-[var(--ws-surface-soft)]',
            !selected && !(allowAll && (!value || value === 'ALL')) && 'text-[var(--ws-ink-muted)]',
            className
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            <span className="truncate">{displayLabel}</span>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--ws-ink-muted)]" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(320px,calc(100vw-2rem))] p-0 rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-ink)] shadow-xl overflow-hidden"
      >
        <div className="p-2 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search hotel, houseboat, zone…"
              aria-label="Filter properties"
              className="h-8 pl-8 text-xs rounded-lg bg-[var(--ws-surface)] border-[var(--ws-border)]"
            />
          </div>
        </div>

        <div role="listbox" className="max-h-64 overflow-y-auto hosp-scroll-thin p-1.5 space-y-0.5">
          {allowAll && (
            <button
              type="button"
              role="option"
              aria-selected={value === 'ALL' || !value}
              onClick={() => choose('ALL')}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors',
                value === 'ALL' || !value
                  ? 'bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)] font-semibold'
                  : 'hover:bg-[var(--ws-surface-soft)] text-[var(--ws-ink)]'
              )}
            >
              <span className="min-w-0">
                <span className="block truncate">{allLabel}</span>
                <span className="block text-[10px] text-[var(--ws-ink-muted)] font-normal">
                  {hotels.length} authorized {hotels.length === 1 ? 'property' : 'properties'}
                </span>
              </span>
              {(value === 'ALL' || !value) && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            </button>
          )}

          {filtered.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--ws-ink-muted)]">No matching properties.</p>
          ) : (
            filtered.map((h) => {
              const isSelected = value === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => choose(h.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors',
                    isSelected
                      ? 'bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)] font-semibold'
                      : 'hover:bg-[var(--ws-surface-soft)] text-[var(--ws-ink)]'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{h.name}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ws-ink-muted)] font-normal truncate max-w-full">
                      <MapPin className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                      {h.location}
                      {h.isActive === false ? ' · Inactive' : ''}
                    </span>
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
