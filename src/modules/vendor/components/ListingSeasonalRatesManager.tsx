import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, CalendarRange, Loader2, Save, Edit3 } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/dds/StatusBadge';
import { ErrorState } from '@/components/dds/ErrorState';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { getIstTodayIso, getIstTomorrowIso } from '@/modules/inventory';

export interface ListingSeasonalRateRule {
  id: string;
  listingId: string;
  seasonName: string;
  startDate: string;
  endDate: string;
  flatRate: number | null;
  multiplier: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ListingOption {
  id: string;
  title: string;
  category: string;
}

interface ListingSeasonalRatesManagerProps {
  listings: ListingOption[];
  token?: string | null;
}

async function seasonalReq<T>(path: string, token?: string | null, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...opts,
    cache: 'no-store',
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((opts.headers as Record<string, string>) || {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const body = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const err = new Error(
      (typeof body.error === 'string' && body.error) || `Seasonal rate request failed (${res.status})`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const ListingSeasonalRatesManager: React.FC<ListingSeasonalRatesManagerProps> = ({
  listings,
  token,
}) => {
  const queryClient = useQueryClient();
  const [selectedListingId, setSelectedListingId] = useState(listings[0]?.id || '');
  const [editingRule, setEditingRule] = useState<ListingSeasonalRateRule | null>(null);
  const [seasonName, setSeasonName] = useState('');
  const [startDate, setStartDate] = useState(() => getIstTodayIso());
  const [endDate, setEndDate] = useState(() => getIstTomorrowIso());
  const [mode, setMode] = useState<'multiplier' | 'flatRate'>('multiplier');
  const [priceValue, setPriceValue] = useState('1.15');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<{ message: string; isConflict?: boolean } | null>(null);

  const activeListingId = listings.some((l) => l.id === selectedListingId) ? selectedListingId : listings[0]?.id || '';
  const queryKey = ['vendor', 'listing-seasonal-rates', activeListingId] as const;

  const ratesQuery = useQuery({
    queryKey,
    queryFn: () =>
      seasonalReq<ListingSeasonalRateRule[]>(
        `/vendors/listings/${encodeURIComponent(activeListingId)}/seasonal-rates`,
        token
      ),
    enabled: Boolean(token && activeListingId),
    staleTime: 30_000,
    retry: 1,
  });

  const resetForm = () => {
    setEditingRule(null);
    setSeasonName('');
    setStartDate(getIstTodayIso());
    setEndDate(getIstTomorrowIso());
    setMode('multiplier');
    setPriceValue('1.15');
    setIsActive(true);
    setFormError(null);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmed = seasonName.trim();
      const num = Number(priceValue);
      if (!trimmed) throw new Error('Season name is required.');
      if (!startDate || !endDate || endDate < startDate) {
        throw new Error('Choose a valid inclusive start and end date.');
      }
      if (!Number.isFinite(num) || num <= 0) {
        throw new Error(mode === 'flatRate' ? 'Enter a valid INR flat rate.' : 'Multiplier must be greater than 0.');
      }
      if (mode === 'multiplier' && num > 10) {
        throw new Error('Multiplier cannot exceed 10.');
      }

      const payload: Record<string, unknown> = {
        seasonName: trimmed,
        startDate,
        endDate,
        isActive,
        ...(mode === 'flatRate' ? { flatRate: num } : { multiplier: num }),
      };

      if (editingRule) {
        payload.expectedUpdatedAt = editingRule.updatedAt;
        return seasonalReq<ListingSeasonalRateRule>(
          `/vendors/listings/${encodeURIComponent(activeListingId)}/seasonal-rates/${encodeURIComponent(editingRule.id)}`,
          token,
          { method: 'PATCH', body: JSON.stringify(payload) }
        );
      }

      return seasonalReq<ListingSeasonalRateRule>(
        `/vendors/listings/${encodeURIComponent(activeListingId)}/seasonal-rates`,
        token,
        { method: 'POST', body: JSON.stringify(payload) }
      );
    },
    onSuccess: () => {
      toast.success(editingRule ? 'Seasonal rule updated.' : 'Seasonal rule added.');
      resetForm();
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err: Error & { status?: number }) => {
      setFormError({
        message: err.message || 'Unable to save seasonal rule.',
        isConflict: err.status === 409,
      });
      if (err.status === 409) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (rule: ListingSeasonalRateRule) => {
      const qs = new URLSearchParams({ expectedUpdatedAt: rule.updatedAt }).toString();
      return seasonalReq<{ success: boolean }>(
        `/vendors/listings/${encodeURIComponent(activeListingId)}/seasonal-rates/${encodeURIComponent(rule.id)}?${qs}`,
        token,
        { method: 'DELETE' }
      );
    },
    onSuccess: () => {
      toast.success('Seasonal rule removed.');
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err: Error & { status?: number }) => {
      setFormError({
        message: err.message || 'Could not remove rule.',
        isConflict: err.status === 409,
      });
      if (err.status === 409) void queryClient.invalidateQueries({ queryKey });
    },
  });

  if (listings.length === 0) return null;

  const rules = ratesQuery.data || [];

  return (
    <section
      aria-label="Listing seasonal pricing rules"
      className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-semibold text-[var(--dds-ink-primary)] flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            <span>Seasonal Pricing Rules</span>
          </h4>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5">
            Inclusive IST date rules for your listing. Active rules never overlap; no default surge multipliers are applied unless you add one.
          </p>
        </div>

        <div className="w-full sm:w-64">
          <Select
            value={activeListingId}
            onValueChange={(v) => {
              setSelectedListingId(v);
              resetForm();
            }}
          >
            <SelectTrigger aria-label="Select listing for seasonal rules" className="rounded-xl h-10">
              <SelectValue placeholder="Choose listing" />
            </SelectTrigger>
            <SelectContent>
              {listings.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.title} ({l.category})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {formError && (
        <ErrorState
          kind={formError.isConflict ? 'conflict' : 'error'}
          compact
          message={formError.message}
          onRetry={
            formError.isConflict
              ? () => {
                  setFormError(null);
                  void ratesQuery.refetch();
                }
              : undefined
          }
          retryLabel="Reload rules"
        />
      )}

      {/* Existing rules list */}
      {ratesQuery.isLoading ? (
        <LoadingSkeleton variant="table" rows={2} label="Loading seasonal tariff rules…" />
      ) : ratesQuery.isError ? (
        <ErrorState
          compact
          message={ratesQuery.error instanceof Error ? ratesQuery.error.message : 'Unable to fetch seasonal rules.'}
          onRetry={() => void ratesQuery.refetch()}
        />
      ) : rules.length === 0 ? (
        <p className="text-xs text-[var(--dds-ink-muted)] rounded-xl border border-dashed dds-hairline p-4 text-center">
          No seasonal rules configured for this listing. Base rate applies unless overridden per date in the calendar above.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--dds-border-subtle)] rounded-xl border dds-hairline overflow-hidden">
          {rules.map((rule) => (
            <li key={rule.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--dds-bg-canvas)] text-xs">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--dds-ink-primary)]">{rule.seasonName}</span>
                  <StatusBadge
                    status={rule.isActive ? 'CONFIRMED' : 'CANCELLED'}
                    label={rule.isActive ? 'Active' : 'Inactive draft'}
                    tone={rule.isActive ? 'success' : 'neutral'}
                  />
                </div>
                <p className="font-mono text-[var(--dds-ink-muted)] dds-tabular">
                  {rule.startDate} to {rule.endDate} (inclusive) ·{' '}
                  {rule.flatRate !== null ? `₹${rule.flatRate.toLocaleString('en-IN')} flat` : `${rule.multiplier ?? 1}× base`}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg dds-hairline gap-1"
                  onClick={() => {
                    setEditingRule(rule);
                    setSeasonName(rule.seasonName);
                    setStartDate(rule.startDate);
                    setEndDate(rule.endDate);
                    setIsActive(rule.isActive);
                    if (rule.flatRate !== null) {
                      setMode('flatRate');
                      setPriceValue(String(rule.flatRate));
                    } else {
                      setMode('multiplier');
                      setPriceValue(String(rule.multiplier ?? 1));
                    }
                    setFormError(null);
                  }}
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={deleteMutation.isPending}
                  aria-label={`Delete seasonal rule ${rule.seasonName}`}
                  onClick={() => deleteMutation.mutate(rule)}
                  className="h-8 w-8 rounded-lg text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)]"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Add / Edit Rule Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[var(--dds-ink-primary)]">
            {editingRule ? `Editing "${editingRule.seasonName}"` : 'Add seasonal rate rule'}
          </p>
          {editingRule && (
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-[var(--dds-brand-primary)] hover:underline">
              Cancel edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <Label htmlFor="lsr-name" className="text-xs">Season name</Label>
            <Input
              id="lsr-name"
              placeholder="e.g. Tulip Season"
              value={seasonName}
              onChange={(e) => setSeasonName(e.target.value)}
              className="h-9 rounded-xl bg-[var(--dds-bg-surface)] text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Inclusive dates (IST)</Label>
            <DateRangePicker
              startDate={startDate}
              endDate={endDate}
              onChange={({ startDate: s, endDate: e }) => {
                setStartDate(s);
                setEndDate(e || s);
              }}
              className="w-full min-w-0 h-9"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="lsr-mode" className="text-xs">Pricing mode</Label>
            <Select value={mode} onValueChange={(v) => setMode(v as 'multiplier' | 'flatRate')}>
              <SelectTrigger id="lsr-mode" className="h-9 rounded-xl bg-[var(--dds-bg-surface)] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="multiplier">Multiplier (× base)</SelectItem>
                <SelectItem value="flatRate">Flat rate (₹)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="lsr-value" className="text-xs">
              {mode === 'multiplier' ? 'Multiplier (0.0001–10)' : 'Flat rate (₹ INR)'}
            </Label>
            <Input
              id="lsr-value"
              type="number"
              step={mode === 'multiplier' ? '0.0001' : '0.01'}
              min={mode === 'multiplier' ? '0.0001' : '0'}
              value={priceValue}
              onChange={(e) => setPriceValue(e.target.value)}
              className="h-9 rounded-xl bg-[var(--dds-bg-surface)] text-xs font-mono dds-tabular"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <Switch id="lsr-active" checked={isActive} onCheckedChange={setIsActive} />
            <Label htmlFor="lsr-active" className="text-xs">Active rule</Label>
          </div>

          <Button
            type="submit"
            disabled={saveMutation.isPending}
            size="sm"
            className="h-9 px-4 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-1.5"
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : editingRule ? (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{editingRule ? 'Save rule' : 'Add rule'}</span>
          </Button>
        </div>
      </form>
    </section>
  );
};
