import React from 'react';
import { format } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';

interface AvailabilityCalendarProps {
  selectedDate: Date | undefined;
  onSelectDate: (date: Date | undefined) => void;
  unavailableDates?: Date[];
  minDate?: Date;
  note?: string;
  className?: string;
}

export const AvailabilityCalendar: React.FC<AvailabilityCalendarProps> = ({
  selectedDate,
  onSelectDate,
  unavailableDates = [],
  minDate,
  note = 'Inventory confirmation happens directly with the verified Kashmir partner upon booking request.',
  className,
}) => {
  const earliest = minDate || new Date(new Date().setHours(0, 0, 0, 0));

  return (
    <div
      className={cn(
        'rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 space-y-3',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b dds-hairline pb-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
          Departure / Check-in Date
        </span>
        <span className="text-xs font-mono font-semibold text-[var(--dds-brand-primary)]">
          {selectedDate ? format(selectedDate, 'dd MMM yyyy') : 'Select date'}
        </span>
      </div>

      <Calendar
        mode="single"
        selected={selectedDate}
        onSelect={onSelectDate}
        disabled={[
          { before: earliest },
          ...unavailableDates,
        ]}
        className="mx-auto"
      />

      {note && (
        <p className="text-[11px] text-[var(--dds-ink-muted)] leading-relaxed border-t dds-hairline pt-2.5">
          {note}
        </p>
      )}
    </div>
  );
};
