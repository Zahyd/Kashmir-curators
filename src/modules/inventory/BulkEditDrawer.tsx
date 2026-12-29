import React, { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DetailDrawer } from '@/components/dds/DetailDrawer';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { ErrorState } from '@/components/dds/ErrorState';
import {
  getIstTodayIso,
  parseInrNumber,
  type InventoryAllotmentRecord,
  type InventoryResourceRow,
  type SaveAllotmentPayload,
} from './types';

export interface BulkEditDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resources: InventoryResourceRow[];
  initialResource?: InventoryResourceRow | null;
  initialDate?: string | null;
  initialRecord?: InventoryAllotmentRecord | null;
  onSubmit: (payload: SaveAllotmentPayload) => Promise<unknown>;
}

export const BulkEditDrawer: React.FC<BulkEditDrawerProps> = ({
  open,
  onOpenChange,
  resources,
  initialResource,
  initialDate,
  initialRecord,
  onSubmit,
}) => {
  const [selectedRowKey, setSelectedRowKey] = useState('');
  const [startDate, setStartDate] = useState(getIstTodayIso());
  const [endDate, setEndDate] = useState(getIstTodayIso());
  const [totalUnits, setTotalUnits] = useState('1');
  const [netRate, setNetRate] = useState('');
  const [retailRate, setRetailRate] = useState('');
  const [minOccupancy, setMinOccupancy] = useState('');
  const [maxOccupancy, setMaxOccupancy] = useState('');
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [isBlocked, setIsBlocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; isConflict?: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    const chosen = initialResource || resources[0] || null;
    setSelectedRowKey(chosen?.rowKey || '');
    const day = initialDate || getIstTodayIso();
    setStartDate(day);
    setEndDate(day);
    setTotalUnits(String(initialRecord?.totalUnits ?? chosen?.defaultTotalUnits ?? 1));
    setNetRate(parseInrNumber(initialRecord?.netRate) !== null ? String(parseInrNumber(initialRecord?.netRate)) : '');
    setRetailRate(parseInrNumber(initialRecord?.retailRate) !== null ? String(parseInrNumber(initialRecord?.retailRate)) : '');
    setMinOccupancy(initialRecord?.minOccupancy != null ? String(initialRecord.minOccupancy) : '');
    setMaxOccupancy(initialRecord?.maxOccupancy != null ? String(initialRecord.maxOccupancy) : chosen?.maxOccupancy ? String(chosen.maxOccupancy) : '');
    setSlotStart(initialRecord?.slotStart || '');
    setSlotEnd(initialRecord?.slotEnd || '');
    setIsBlocked(Boolean(initialRecord?.isBlocked));
    setError(null);
  }, [open, initialResource, initialDate, initialRecord, resources]);

  const activeResource = resources.find((r) => r.rowKey === selectedRowKey) || null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeResource) {
      setError({ message: 'Select a room category or asset first.' });
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setError({ message: 'Choose a valid start and end date range.' });
      return;
    }
    const unitsNum = Number(totalUnits);
    if (!Number.isInteger(unitsNum) || unitsNum < 0) {
      setError({ message: 'Total units must be a whole number (0 or higher).' });
      return;
    }
    if ((slotStart && !slotEnd) || (!slotStart && slotEnd)) {
      setError({ message: 'Provide both slot start and slot end time (HH:mm), or leave both empty.' });
      return;
    }
    if (minOccupancy && maxOccupancy && Number(minOccupancy) > Number(maxOccupancy)) {
      setError({ message: 'Minimum occupancy cannot exceed maximum occupancy.' });
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        entityType: activeResource.entityType,
        itemId: activeResource.itemId,
        roomCategory: activeResource.roomCategory || undefined,
        startDate,
        endDate,
        totalUnits: unitsNum,
        netRate: netRate.trim() !== '' ? Number(netRate) : null,
        retailRate: retailRate.trim() !== '' ? Number(retailRate) : null,
        minOccupancy: minOccupancy.trim() !== '' ? Number(minOccupancy) : null,
        maxOccupancy: maxOccupancy.trim() !== '' ? Number(maxOccupancy) : null,
        slotStart: slotStart.trim() || null,
        slotEnd: slotEnd.trim() || null,
        isBlocked,
      });
      onOpenChange(false);
    } catch (err: unknown) {
      const e2 = err as { message?: string; status?: number; isConflict?: boolean };
      setError({
        message: e2?.message || 'Unable to save inventory range.',
        isConflict: e2?.status === 409 || Boolean(e2?.isConflict),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="Edit inventory & pricing range"
      subtitle="Apply capacity, blockouts, or rates across one date or a multi-day range."
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl dds-hairline">
            Cancel
          </Button>
          <Button
            type="submit"
            form="bulk-inventory-form"
            disabled={submitting || !activeResource}
            className="rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] gap-1.5"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
            <span>{submitting ? 'Saving…' : 'Save allotment'}</span>
          </Button>
        </div>
      }
    >
      <form id="bulk-inventory-form" onSubmit={handleSave} className="space-y-5">
        {error && (
          <ErrorState
            kind={error.isConflict ? 'conflict' : 'error'}
            compact
            message={error.message}
          />
        )}

        <div className="space-y-1.5">
          <Label htmlFor="bulk-resource">Room category or asset</Label>
          <Select value={selectedRowKey} onValueChange={setSelectedRowKey}>
            <SelectTrigger id="bulk-resource" className="rounded-xl">
              <SelectValue placeholder="Choose asset" />
            </SelectTrigger>
            <SelectContent>
              {resources.map((r) => (
                <SelectItem key={r.rowKey} value={r.rowKey}>
                  {r.title} {r.subtitle ? `· ${r.subtitle}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Date range (Asia/Kolkata)</Label>
          <DateRangePicker
            startDate={startDate}
            endDate={endDate}
            onChange={({ startDate: s, endDate: e }) => {
              setStartDate(s);
              setEndDate(e || s);
            }}
            className="w-full"
          />
        </div>

        <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] p-3.5 flex items-center justify-between gap-3">
          <div>
            <Label htmlFor="bulk-blocked" className="text-sm font-semibold">Block selected dates</Label>
            <p className="text-xs text-[var(--dds-ink-muted)]">
              Removes units from sale for snowfall, repairs, or private buyouts.
            </p>
          </div>
          <Switch id="bulk-blocked" checked={isBlocked} onCheckedChange={setIsBlocked} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-total-units">Total units</Label>
            <Input
              id="bulk-total-units"
              type="number"
              min={0}
              value={totalUnits}
              onChange={(e) => setTotalUnits(e.target.value)}
              className="rounded-xl font-mono dds-tabular"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-net-rate">B2B net rate (₹)</Label>
            <Input
              id="bulk-net-rate"
              type="number"
              min={0}
              placeholder="Optional"
              value={netRate}
              onChange={(e) => setNetRate(e.target.value)}
              className="rounded-xl font-mono dds-tabular"
            />
          </div>
        </div>

        <div className="border-t dds-hairline pt-4 space-y-3">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
            Extended Exchange Controls (persists once backend migration is deployed)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-retail-rate" className="text-xs">Retail rate (₹)</Label>
              <Input
                id="bulk-retail-rate"
                type="number"
                min={0}
                placeholder="Optional"
                value={retailRate}
                onChange={(e) => setRetailRate(e.target.value)}
                className="rounded-xl font-mono dds-tabular"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-min-occ" className="text-xs">Min occupancy</Label>
              <Input
                id="bulk-min-occ"
                type="number"
                min={1}
                placeholder="1"
                value={minOccupancy}
                onChange={(e) => setMinOccupancy(e.target.value)}
                className="rounded-xl font-mono dds-tabular"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-max-occ" className="text-xs">Max occupancy</Label>
              <Input
                id="bulk-max-occ"
                type="number"
                min={1}
                placeholder="Optional"
                value={maxOccupancy}
                onChange={(e) => setMaxOccupancy(e.target.value)}
                className="rounded-xl font-mono dds-tabular"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-slot-start" className="text-xs">Slot start (HH:mm)</Label>
              <Input
                id="bulk-slot-start"
                type="time"
                value={slotStart}
                onChange={(e) => setSlotStart(e.target.value)}
                className="rounded-xl font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-slot-end" className="text-xs">Slot end (HH:mm)</Label>
              <Input
                id="bulk-slot-end"
                type="time"
                value={slotEnd}
                onChange={(e) => setSlotEnd(e.target.value)}
                className="rounded-xl font-mono"
              />
            </div>
          </div>
        </div>
      </form>
    </DetailDrawer>
  );
};
