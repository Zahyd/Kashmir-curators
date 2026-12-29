import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldPlus, Loader2, Info } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { ErrorState } from '@/components/dds/ErrorState';
import { getIstTodayIso, getIstTomorrowIso, type InventoryEntityType } from '@/modules/inventory';

interface AdvisoryOption {
  id: string;
  location: string;
  status: string;
  isVerified?: boolean;
}

interface ListingOption {
  id: string;
  title: string;
  category: string;
  location: string;
}

interface VendorEmergencyReleasePanelProps {
  listings: ListingOption[];
  token?: string | null;
}

function entityFor(category: string): InventoryEntityType {
  const c = category.toUpperCase();
  if (c === 'CAB') return 'CAB';
  if (c === 'PACKAGE') return 'PACKAGE';
  return 'LISTING';
}

export const VendorEmergencyReleasePanel: React.FC<VendorEmergencyReleasePanelProps> = ({
  listings,
  token,
}) => {
  const queryClient = useQueryClient();
  const [advisoryId, setAdvisoryId] = useState('');
  const [listingId, setListingId] = useState(listings[0]?.id || '');
  const [startDate, setStartDate] = useState(() => getIstTodayIso());
  const [endDate, setEndDate] = useState(() => getIstTomorrowIso());
  const [totalUnits, setTotalUnits] = useState('2');
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [error, setError] = useState<{ message: string; isConflict?: boolean } | null>(null);

  const advisoriesQuery = useQuery({
    queryKey: ['continuity', 'advisories', 'emergency'],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/advisories`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to load active advisories.');
      const data = await res.json();
      const rows = (Array.isArray(data) ? data : data?.advisories || []) as AdvisoryOption[];
      return rows.filter(
        (a) => a.isVerified !== false && ['Caution', 'Restricted', 'Closed'].includes(String(a.status))
      );
    },
    staleTime: 60_000,
    retry: 1,
  });

  const activeAdvisories = advisoriesQuery.data || [];
  const selectedListing = listings.find((l) => l.id === listingId) || listings[0] || null;

  const releaseMutation = useMutation({
    mutationFn: async () => {
      if (!advisoryId) throw new Error('Select a verified active advisory.');
      if (!selectedListing) throw new Error('Select one of your verified listings.');
      const units = Number(totalUnits);
      if (!Number.isInteger(units) || units < 1 || units > 10000) {
        throw new Error('New total capacity must be an integer between 1 and 10,000.');
      }
      if ((slotStart && !slotEnd) || (!slotStart && slotEnd)) {
        throw new Error('Provide both slot start and slot end times (HH:mm), or leave both blank.');
      }

      const res = await fetch(`${API_BASE_URL}/vendors/emergency-allotments`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          advisoryId,
          entityType: entityFor(selectedListing.category),
          itemId: selectedListing.id,
          startDate,
          endDate,
          totalUnits: units,
          ...(slotStart && slotEnd ? { slotStart, slotEnd } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(body?.error || `Emergency release failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return body as { actionId: string; allotments: Array<{ id: string }> };
    },
    onSuccess: (data) => {
      setError(null);
      toast.success(`Emergency capacity released (${data.allotments?.length || 0} day(s), ref ${data.actionId.slice(0, 8)}).`);
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
      void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err: Error & { status?: number }) => {
      setError({
        message: err.message,
        isConflict: err.status === 409,
      });
    },
  });

  if (listings.length === 0) return null;

  return (
    <section
      aria-label="Emergency capacity release"
      className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 space-y-4"
    >
      <div className="space-y-1">
        <h4 className="text-sm font-semibold text-[var(--dds-ink-primary)] flex items-center gap-2">
          <ShieldPlus className="w-4 h-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
          <span>Emergency Capacity Release</span>
        </h4>
        <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
          During an active verified advisory (Caution, Restricted, or Closed), explicitly raise your absolute daily unit ceiling. Existing bookings and rates stay untouched, and units do not auto-withdraw when the advisory ends.
        </p>
      </div>

      {activeAdvisories.length === 0 ? (
        <p className="text-xs text-[var(--dds-ink-muted)] rounded-xl border border-dashed dds-hairline p-4 flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {advisoriesQuery.isLoading
              ? 'Checking verified active advisories…'
              : 'No active Caution, Restricted, or Closed advisories are currently published.'}
          </span>
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            releaseMutation.mutate();
          }}
          className="space-y-4"
        >
          {error && <ErrorState kind={error.isConflict ? 'conflict' : 'error'} compact message={error.message} />}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="emg-advisory" className="text-xs">Active verified advisory</Label>
              <Select value={advisoryId} onValueChange={setAdvisoryId}>
                <SelectTrigger id="emg-advisory" className="rounded-xl h-10 text-xs">
                  <SelectValue placeholder="Choose advisory" />
                </SelectTrigger>
                <SelectContent>
                  {activeAdvisories.map((adv) => (
                    <SelectItem key={adv.id} value={adv.id}>
                      {adv.location} · {adv.status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emg-listing" className="text-xs">Eligible asset</Label>
              <Select value={selectedListing?.id || ''} onValueChange={setListingId}>
                <SelectTrigger id="emg-listing" className="rounded-xl h-10 text-xs">
                  <SelectValue placeholder="Choose listing" />
                </SelectTrigger>
                <SelectContent>
                  {listings.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.title} ({l.location})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Dates (exclusive checkout, IST)</Label>
              <DateRangePicker
                startDate={startDate}
                endDate={endDate}
                onChange={({ startDate: s, endDate: e }) => {
                  setStartDate(s);
                  setEndDate(e);
                }}
                className="w-full min-w-0"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emg-units" className="text-xs">New absolute daily total units (must increase)</Label>
              <Input
                id="emg-units"
                type="number"
                min={1}
                max={10000}
                value={totalUnits}
                onChange={(e) => setTotalUnits(e.target.value)}
                className="h-10 rounded-xl font-mono dds-tabular"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 max-w-sm">
            <div className="space-y-1">
              <Label htmlFor="emg-slot-start" className="text-xs">Slot start (optional)</Label>
              <Input id="emg-slot-start" type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="h-9 rounded-xl font-mono text-xs" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="emg-slot-end" className="text-xs">Slot end (optional)</Label>
              <Input id="emg-slot-end" type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="h-9 rounded-xl font-mono text-xs" />
            </div>
          </div>

          <Button
            type="submit"
            disabled={releaseMutation.isPending}
            className="h-10 px-4 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-1.5"
          >
            {releaseMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Publish emergency capacity</span>
          </Button>
        </form>
      )}
    </section>
  );
};
