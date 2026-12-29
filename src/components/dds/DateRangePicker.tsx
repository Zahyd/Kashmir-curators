import React, { useState } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';

export interface DateRangePickerProps {
  startDate?: string; // yyyy-MM-dd
  endDate?: string; // yyyy-MM-dd
  onChange: (next: { startDate: string; endDate: string }) => void;
  minDate?: Date;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

function safeParse(iso?: string): Date | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return undefined;
  const parsed = parseISO(iso.slice(0, 10));
  return isValid(parsed) ? parsed : undefined;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  startDate,
  endDate,
  onChange,
  minDate,
  placeholder = 'Select date range',
  disabled = false,
  className,
  ariaLabel = 'Select date range',
}) => {
  const [open, setOpen] = useState(false);

  const selected: DateRange | undefined = (() => {
    const from = safeParse(startDate);
    const to = safeParse(endDate);
    if (!from && !to) return undefined;
    return { from, to };
  })();

  const handleSelect = (range: DateRange | undefined) => {
    const from = range?.from ? format(range.from, 'yyyy-MM-dd') : '';
    const to = range?.to ? format(range.to, 'yyyy-MM-dd') : '';
    onChange({ startDate: from, endDate: to });
    if (from && to) setOpen(false);
  };

  const label = selected?.from
    ? selected.to
      ? `${format(selected.from, 'dd MMM')} – ${format(selected.to, 'dd MMM yyyy')}`
      : `${format(selected.from, 'dd MMM yyyy')} – End date`
    : placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            'h-10 px-3 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] justify-start text-left text-xs font-medium gap-2 min-w-[200px]',
            !selected?.from && 'text-[var(--dds-ink-muted)]',
            className
          )}
        >
          <CalendarIcon className="w-4 h-4 shrink-0 text-[var(--dds-ink-muted)]" aria-hidden="true" />
          <span className="truncate dds-tabular">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto p-2 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] shadow-[var(--dds-shadow-floating)]"
      >
        <Calendar
          mode="range"
          selected={selected}
          onSelect={handleSelect}
          numberOfMonths={2}
          disabled={minDate ? { before: minDate } : undefined}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
};
