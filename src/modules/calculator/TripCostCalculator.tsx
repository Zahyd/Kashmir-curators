import React, { useState } from 'react';
import { Calculator, Loader2, CheckCircle2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { ErrorState } from '@/components/dds/ErrorState';
import {
  getIstTodayIso,
  getIstTomorrowIso,
  inventoryApi,
  type InventoryAvailabilityView,
  type InventoryEntityType,
} from '@/modules/inventory';
import { cn } from '@/lib/utils';

export interface CalculatorCatalogOption {
  entityType: InventoryEntityType;
  itemId: string;
  title: string;
  roomCategory?: string;
}

interface TripCostCalculatorProps {
  options: CalculatorCatalogOption[];
  token?: string | null;
  authContext?: 'hospitality' | 'vendor' | 'agent' | 'auto';
  className?: string;
}

/**
 * Backend-authoritative Trip Cost Calculator.
 * Calls POST /api/inventory/availability so every rate comes strictly from
 * server-side priceStay/SeasonalRate/buyerRates logic. Never hardcodes tariffs.
 */
export const TripCostCalculator: React.FC<TripCostCalculatorProps> = ({
  options,
  token,
  authContext = 'auto',
  className,
}) => {
  const [selectedKey, setSelectedKey] = useState(options[0] ? `${options[0].entityType}:${options[0].itemId}:${options[0].roomCategory || ''}` : '');
  const [startDate, setStartDate] = useState(() => getIstTodayIso());
  const [endDate, setEndDate] = useState(() => getIstTomorrowIso());
  const [quantity, setQuantity] = useState('1');
  const [partySize, setPartySize] = useState('2');
  const [optionalAddonInr, setOptionalAddonInr] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteView, setQuoteView] = useState<InventoryAvailabilityView | null>(null);

  const active = options.find((o) => `${o.entityType}:${o.itemId}:${o.roomCategory || ''}` === selectedKey) || options[0] || null;

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) {
      setError('Select an inventory item first.');
      return;
    }
    if (!startDate || !endDate || endDate <= startDate) {
      setError('Choose a valid check-in and check-out date range (at least 1 night).');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const view = await inventoryApi.checkAvailability(
        {
          entityType: active.entityType,
          itemId: active.itemId,
          roomCategory: active.roomCategory || undefined,
          startDate,
          endDate,
          quantityHeld: Math.max(1, Number(quantity) || 1),
          partySize: Math.max(1, Number(partySize) || 1),
        },
        authContext,
        token
      );
      setQuoteView(view);
    } catch (err: unknown) {
      setQuoteView(null);
      setError(err instanceof Error ? err.message : 'Unable to fetch server-calculated pricing.');
    } finally {
      setLoading(false);
    }
  };

  const serverTotalInr = quoteView ? quoteView.price.totalPaise / 100 : null;
  const pax = Math.max(1, Number(partySize) || 1);
  const addonVal = optionalAddonInr.trim() !== '' && Number(optionalAddonInr) >= 0 ? Number(optionalAddonInr) : 0;

  return (
    <section
      aria-label="Server-calculated trip cost calculator"
      className={cn('rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 space-y-5', className)}
    >
      <div className="space-y-1">
        <h2 className="dds-font-display text-lg sm:text-xl font-bold text-[var(--dds-ink-primary)] flex items-center gap-2">
          <Calculator className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
          <span>Dynamic Trip Cost Calculator</span>
        </h2>
        <p className="text-xs text-[var(--dds-ink-muted)]">
          Fetches authoritative per-night INR totals from the backend pricing engine. Optional estimates are shown separately and excluded from confirmed totals.
        </p>
      </div>

      <form onSubmit={handleCalculate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div className="lg:col-span-2 space-y-1.5">
          <Label htmlFor="calc-item">Service / Room Category</Label>
          <Select value={selectedKey} onValueChange={setSelectedKey}>
            <SelectTrigger id="calc-item" className="rounded-xl h-10">
              <SelectValue placeholder="Choose item" />
            </SelectTrigger>
            <SelectContent>
              {options.map((opt) => {
                const k = `${opt.entityType}:${opt.itemId}:${opt.roomCategory || ''}`;
                return (
                  <SelectItem key={k} value={k}>
                    {opt.title} ({opt.entityType})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Stay / Travel Dates</Label>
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

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="calc-qty">Units</Label>
            <Input id="calc-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-10 rounded-xl font-mono" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="calc-pax">Travellers</Label>
            <Input id="calc-pax" type="number" min={1} value={partySize} onChange={(e) => setPartySize(e.target.value)} className="h-10 rounded-xl font-mono" />
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading || !active}
          className="h-10 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold gap-1.5"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Calculator className="w-4 h-4" aria-hidden="true" />}
          <span>{loading ? 'Calculating…' : 'Calculate'}</span>
        </Button>
      </form>

      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="calc-addon" className="text-xs text-[var(--dds-ink-muted)]">
          Optional local add-on estimate (₹, excluded from confirmed rate)
        </Label>
        <Input
          id="calc-addon"
          type="number"
          min={0}
          placeholder="0"
          value={optionalAddonInr}
          onChange={(e) => setOptionalAddonInr(e.target.value)}
          className="h-9 rounded-xl font-mono text-xs"
        />
      </div>

      {error && <ErrorState compact message={error} />}

      {quoteView && serverTotalInr !== null && (
        <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-subtle)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--dds-status-success)]">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Server-calculated rate ({quoteView.price.currency})
              </span>
              <p className="dds-font-display dds-tabular text-2xl font-bold text-[var(--dds-ink-primary)]">
                ₹{serverTotalInr.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-[var(--dds-ink-muted)] dds-tabular">
                ₹{Math.round(serverTotalInr / pax).toLocaleString('en-IN')} per traveller · {quoteView.price.days.length}{' '}
                {quoteView.price.days.length === 1 ? 'night/day' : 'nights/days'}
              </p>
            </div>

            {addonVal > 0 && (
              <div className="text-right space-y-0.5 text-xs">
                <p className="text-[var(--dds-ink-muted)]">Estimated add-ons (unconfirmed)</p>
                <p className="font-mono font-semibold text-[var(--dds-ink-primary)] dds-tabular">
                  + ₹{addonVal.toLocaleString('en-IN')}
                </p>
                <p className="text-[var(--dds-ink-muted)] font-mono dds-tabular">
                  Combined estimate: ₹{(serverTotalInr + addonVal).toLocaleString('en-IN')}
                </p>
              </div>
            )}
          </div>

          <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {quoteView.price.days.map((d) => (
              <li key={d.date} className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] px-3 py-2 text-xs flex justify-between gap-2">
                <span className="font-mono text-[var(--dds-ink-muted)]">{d.date}</span>
                <span className="font-mono font-semibold dds-tabular text-[var(--dds-ink-primary)]">
                  ₹{(d.unitPaise / 100).toLocaleString('en-IN')}
                </span>
              </li>
            ))}
          </ul>

          <p className="text-[11px] text-[var(--dds-ink-muted)] flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Taxes, optional sightseeing tickets, and unquoted meals are excluded unless included in your accepted operator quotation.
              {quoteView.lastVerifiedAt ? ` Inventory last verified ${new Date(quoteView.lastVerifiedAt).toLocaleString('en-IN')}.` : ' Availability requires supplier confirmation.'}
            </span>
          </p>
        </div>
      )}
    </section>
  );
};
