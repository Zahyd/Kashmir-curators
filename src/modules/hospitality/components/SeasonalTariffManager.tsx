import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  SlidersHorizontal,
  Calendar,
  Sparkles,
  Save,
  Flame,
  Sun,
  Snowflake,
  Flower2,
  RefreshCw,
  BedDouble,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityFinance, canManageHospitalityOperations } from '@/lib/rbac';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import {
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import {
  computeEffectiveTariffRate,
  findTariffOverlaps,
  formatInr,
} from '../utils/hospitalityFormatters';
import { formatIstDate, getIstTodayIso, toIstDateKey } from '../utils/istDate';
import type { HotelRecord, RoomCategoryRecord, SeasonalTariffRecord } from '../types/hospitality';

interface SeasonalTariffManagerProps {
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
}

export const SeasonalTariffManager: React.FC<SeasonalTariffManagerProps> = ({
  selectedHotelId = 'ALL',
  hotels = [],
  activeRole,
  refreshSignal = 0,
}) => {
  const canManageTariffs = canManageHospitalityFinance(activeRole);
  const canEditBaseRates = canManageHospitalityOperations(activeRole);

  const [rates, setRates] = useState<SeasonalTariffRecord[]>([]);
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SeasonalTariffRecord | null>(null);
  const [newForm, setNewForm] = useState({
    categoryId: '',
    seasonName: '',
    startDate: '',
    endDate: '',
    multiplier: '1.25',
    flatRate: '',
  });

  const hotelNameMap = useMemo(() => new Map(hotels.map((h) => [h.id, h.name])), [hotels]);

  const loadTariffs = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const scope = selectedHotelId || 'ALL';
      const [tariffsData, catData] = await Promise.all([
        hospitalityApi.getSeasonalTariffs(scope, undefined, controller.signal),
        hospitalityApi.getCategories(scope, controller.signal),
      ]);
      if (seq !== reqSeqRef.current) return;
      const tList = Array.isArray(tariffsData) ? tariffsData : [];
      const cList = Array.isArray(catData) ? catData : [];
      setRates(tList);
      setCategories(cList);
      setSyncedAt(new Date().toISOString());
      setNewForm((prev) =>
        prev.categoryId && cList.some((c) => c.id === prev.categoryId)
          ? prev
          : { ...prev, categoryId: cList[0]?.id || '' }
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load seasonal tariffs from database.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadTariffs();
    return () => abortRef.current?.abort();
  }, [loadTariffs, refreshSignal]);

  const todayIso = getIstTodayIso();
  const getSeasonStatus = (r: SeasonalTariffRecord): { label: string; tone: 'success' | 'info' | 'neutral' } => {
    const start = toIstDateKey(r.startDate);
    const end = toIstDateKey(r.endDate);
    if (start && end && start <= todayIso && end >= todayIso) return { label: 'Active Now', tone: 'success' };
    if (start && start > todayIso) return { label: 'Upcoming', tone: 'info' };
    return { label: 'Past', tone: 'neutral' };
  };

  // Detect any existing overlapping tariffs in the same category
  const overlapsByRuleId = useMemo(() => {
    const map = new Map<string, SeasonalTariffRecord[]>();
    for (const r of rates) {
      const overlaps = findTariffOverlaps(
        { id: r.id, categoryId: r.categoryId, startDate: r.startDate, endDate: r.endDate },
        rates
      );
      if (overlaps.length > 0) map.set(r.id, overlaps);
    }
    return map;
  }, [rates]);

  const newFormOverlaps = useMemo(
    () =>
      findTariffOverlaps(
        {
          categoryId: newForm.categoryId,
          startDate: newForm.startDate,
          endDate: newForm.endDate,
        },
        rates
      ),
    [newForm.categoryId, newForm.startDate, newForm.endDate, rates]
  );

  const selectedCreateCat = useMemo(
    () => categories.find((c) => c.id === newForm.categoryId) || null,
    [categories, newForm.categoryId]
  );

  const createPreviewRate = computeEffectiveTariffRate(
    selectedCreateCat?.basePrice || 0,
    Number(newForm.multiplier),
    newForm.flatRate.trim() !== '' ? Number(newForm.flatRate) : null
  );

  const handleMultiplierDraft = (id: string, val: string) => {
    const mult = parseFloat(val);
    setRates((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const nextMult = Number.isFinite(mult) ? mult : 0;
        const base = r.category?.basePrice || 0;
        return {
          ...r,
          multiplier: nextMult,
          flatRate: base > 0 ? Math.round(base * nextMult) : r.flatRate,
        };
      })
    );
  };

  const handleSaveSingleTariff = async (rate: SeasonalTariffRecord) => {
    if (!canManageTariffs) return;
    if (!rate.multiplier || rate.multiplier <= 0) {
      toast.error('Multiplier must be greater than 0.');
      return;
    }
    setSavingId(rate.id);
    try {
      await hospitalityApi.updateSeasonalTariff(rate.id, {
        seasonName: rate.seasonName,
        multiplier: Number(rate.multiplier),
        flatRate: rate.flatRate != null ? Number(rate.flatRate) : null,
      });
      toast.success(`Saved tariff multiplier for ${rate.seasonName}`);
      await loadTariffs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update tariff multiplier.');
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTariffs) return;
    const mult = Number(newForm.multiplier);
    if (!newForm.categoryId || !newForm.seasonName.trim() || !newForm.startDate || !newForm.endDate) {
      toast.error('Category, season name, start date, and end date are required.');
      return;
    }
    if (newForm.endDate < newForm.startDate) {
      toast.error('End date must be on or after start date.');
      return;
    }
    if (!Number.isFinite(mult) || mult <= 0) {
      toast.error('Multiplier must be greater than 0.');
      return;
    }
    if (newFormOverlaps.length > 0) {
      toast.error(`Overlaps with existing season "${newFormOverlaps[0].seasonName}". Adjust date range first.`);
      return;
    }

    const computedFlat =
      newForm.flatRate.trim() !== ''
        ? Number(newForm.flatRate)
        : selectedCreateCat
          ? Math.round(selectedCreateCat.basePrice * mult)
          : undefined;

    setSavingId('create');
    try {
      await hospitalityApi.createSeasonalTariff({
        categoryId: newForm.categoryId,
        seasonName: newForm.seasonName.trim(),
        startDate: newForm.startDate,
        endDate: newForm.endDate,
        multiplier: mult,
        flatRate: computedFlat,
      });
      toast.success(`Created seasonal tariff "${newForm.seasonName.trim()}"`);
      setCreateOpen(false);
      setNewForm((prev) => ({ ...prev, seasonName: '', startDate: '', endDate: '', multiplier: '1.25', flatRate: '' }));
      await loadTariffs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create seasonal tariff.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !canManageTariffs) return;
    setSavingId(deleteTarget.id);
    try {
      await hospitalityApi.deleteSeasonalTariff(deleteTarget.id);
      toast.success(`Removed "${deleteTarget.seasonName}" tariff.`);
      setDeleteTarget(null);
      await loadTariffs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete seasonal tariff.');
    } finally {
      setSavingId(null);
    }
  };

  const handleUpdateCategoryBaseRate = async (cat: RoomCategoryRecord, newRate: number) => {
    if (!canEditBaseRates) return;
    setSavingId(cat.id);
    try {
      await hospitalityApi.updateCategory(cat.id, { basePrice: newRate });
      toast.success(`Base contract rate updated for ${cat.name}`);
      await loadTariffs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error saving base category rate');
    } finally {
      setSavingId(null);
    }
  };

  const getSeasonIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.includes('tulip') || lower.includes('spring') || lower.includes('blossom')) return <Flower2 className="w-5 h-5 text-pink-500" />;
    if (lower.includes('summer') || lower.includes('peak') || lower.includes('autumn') || lower.includes('chinar') || lower.includes('saffron')) {
      return <Sun className="w-5 h-5 text-[var(--ws-gold-ink)]" />;
    }
    if (lower.includes('winter') || lower.includes('snow') || lower.includes('ski')) return <Snowflake className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />;
    return <Flame className="w-5 h-5 text-orange-500" />;
  };

  const activeCount = rates.filter((r) => getSeasonStatus(r).tone === 'success').length;
  const upcomingCount = rates.filter((r) => getSeasonStatus(r).tone === 'info').length;
  const overlapCount = overlapsByRuleId.size;

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadTariffs} preservedData={rates.length > 0 || categories.length > 0} />
      )}

      {/* Header */}
      <div className="hosp-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="ws-display font-semibold text-lg sm:text-xl text-[var(--ws-ink)] flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
            <span>Seasonal Tariffs &amp; Contract Multipliers</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs text-[var(--ws-ink-muted)]">
              {canManageTariffs
                ? 'Manage seasonal yield multipliers, overlap validation, and flat-rate overrides.'
                : 'Read-only seasonal tariff visibility. Finance or SuperAdmin authorization required for multiplier edits.'}
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadTariffs} className="rounded-xl gap-1.5 text-xs h-9">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync Rates</span>
          </Button>
          {canManageTariffs && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              disabled={categories.length === 0}
              className="rounded-xl gap-1.5 text-xs h-9 font-semibold bg-[var(--ws-gold)] hover:opacity-90 text-[#0B4137]"
            >
              <Plus className="w-4 h-4" /> Add Seasonal Tariff
            </Button>
          )}
        </div>
      </div>

      {/* Comparison Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Total Rules</span>
          <p className="ws-display text-2xl font-semibold ws-num mt-0.5">{rates.length}</p>
        </div>
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Active Today (IST)</span>
          <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ok-ink)] mt-0.5">{activeCount}</p>
        </div>
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Upcoming</span>
          <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-info-ink)] mt-0.5">{upcomingCount}</p>
        </div>
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Overlapping Windows</span>
          <p className={`ws-display text-2xl font-semibold ws-num mt-0.5 ${overlapCount > 0 ? 'text-[var(--ws-err-ink)]' : 'text-[var(--ws-ink)]'}`}>
            {overlapCount}
          </p>
        </div>
      </div>

      {/* Category Contract Base Rates */}
      {categories.length > 0 && (
        <Card className="hosp-panel overflow-hidden">
          <CardHeader className="p-4 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/50">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-[var(--ws-ink)]">
              <BedDouble className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
              <span>Category Contract Base Rates (Before Multipliers)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {categories.map((cat) => (
                <div key={cat.id} className="p-3.5 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-bg)] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[var(--ws-ink)] block truncate">{cat.name}</span>
                      <span className="text-[11px] text-[var(--ws-ink-muted)] truncate block">
                        {hotelNameMap.get(cat.hotelId) || cat.hotel?.name || ''}
                      </span>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono shrink-0">EP</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--ws-ink-muted)] font-mono">₹</span>
                    <Input
                      type="number"
                      min={0}
                      disabled={!canEditBaseRates}
                      defaultValue={cat.basePrice}
                      id={`base-price-${cat.id}`}
                      className="h-9 rounded-lg font-mono text-sm font-semibold"
                    />
                    {canEditBaseRates && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={savingId === cat.id}
                        onClick={() => {
                          const input = document.getElementById(`base-price-${cat.id}`) as HTMLInputElement | null;
                          if (input) handleUpdateCategoryBaseRate(cat, Number(input.value) || 0);
                        }}
                        className="h-9 rounded-lg text-xs"
                      >
                        Update Base
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Active Seasonal Multipliers */}
      <div className="space-y-3">
        <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
          <span>Seasonal Yield Multipliers &amp; Rate Previews ({rates.length})</span>
        </h3>

        {isLoading && rates.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div key={i} className="ws-skeleton h-44 rounded-2xl" />
            ))}
          </div>
        ) : rates.length === 0 ? (
          <Card className="rounded-2xl border border-dashed border-[var(--ws-border-strong)] p-10 text-center bg-[var(--ws-surface)]">
            <Sparkles className="w-9 h-9 mx-auto text-[var(--ws-ink-muted)]/40 mb-2" />
            <h4 className="font-semibold text-sm text-[var(--ws-ink)]">No Seasonal Rate Rules Configured</h4>
            <p className="text-xs text-[var(--ws-ink-muted)] max-w-sm mx-auto mt-1">
              Seasonal yield multipliers (Tulip Peak, Autumn Chinar, Winter Snow) will appear here once configured.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rates.map((rate) => {
              const baseRate = rate.category?.basePrice || 0;
              const projectedNightly = computeEffectiveTariffRate(baseRate, rate.multiplier, rate.flatRate);
              const state = getSeasonStatus(rate);
              const overlaps = overlapsByRuleId.get(rate.id) || [];

              return (
                <div key={rate.id} className="hosp-panel hosp-panel-interactive p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[var(--ws-surface-soft)] flex items-center justify-center shrink-0">
                        {getSeasonIcon(rate.seasonName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-semibold text-sm sm:text-base text-[var(--ws-ink)] truncate">
                            {rate.seasonName}
                          </h4>
                          <HospStatusPill label={state.label} tone={state.tone} />
                        </div>
                        <span className="text-[11px] text-[var(--ws-ink-muted)] block truncate ws-num">
                          {rate.category?.name || 'Category'} • {formatIstDate(rate.startDate, { day: '2-digit', month: 'short' })} — {formatIstDate(rate.endDate)}
                        </span>
                      </div>
                    </div>

                    <Badge className="bg-[var(--ws-gold-soft)] text-[var(--ws-gold-ink)] border border-[var(--ws-gold)]/35 font-mono font-bold text-xs shrink-0">
                      {rate.multiplier}x
                    </Badge>
                  </div>

                  {overlaps.length > 0 && (
                    <div className="rounded-lg bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] px-3 py-1.5 text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Overlaps with: {overlaps.map((o) => o.seasonName).join(', ')}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[var(--ws-surface-soft)]/70">
                    <div>
                      <Label className="text-[10px] font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block">
                        Yield Multiplier
                      </Label>
                      <Input
                        type="number"
                        step="0.05"
                        min="0.1"
                        max="5.0"
                        disabled={!canManageTariffs}
                        value={rate.multiplier}
                        onChange={(e) => handleMultiplierDraft(rate.id, e.target.value)}
                        className="h-9 mt-1 font-mono text-sm font-bold rounded-lg bg-[var(--ws-surface)]"
                      />
                    </div>
                    <div className="text-right flex flex-col justify-center">
                      <span className="text-[10px] font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider">
                        Effective Rate (Base {formatInr(baseRate)})
                      </span>
                      <span className="font-mono text-lg font-bold text-[var(--ws-ok-ink)] mt-0.5 ws-num">
                        {formatInr(projectedNightly)}
                      </span>
                    </div>
                  </div>

                  {canManageTariffs && (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ws-border)]">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(rate)}
                        disabled={savingId === rate.id}
                        className="text-destructive hover:bg-destructive/10 h-8 px-2.5 text-xs gap-1 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleSaveSingleTariff(rate)}
                        disabled={savingId === rate.id}
                        className="h-8 px-3 rounded-lg text-xs font-semibold gap-1 bg-[var(--ws-gold)] hover:opacity-90 text-[#0B4137]"
                      >
                        <Save className="w-3.5 h-3.5" /> Save Tariff
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Seasonal Tariff Modal */}
      {canManageTariffs && (
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent className="sm:max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Add Seasonal Tariff Rule</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreateTariff} className="space-y-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Room Category *</Label>
                <Select value={newForm.categoryId} onValueChange={(v) => setNewForm((f) => ({ ...f, categoryId: v }))}>
                  <SelectTrigger className="h-9 rounded-xl text-xs">
                    <SelectValue placeholder="Select Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name} ({hotelNameMap.get(c.hotelId) || c.hotel?.name || 'Property'}) — {formatInr(c.basePrice)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Season Name *</Label>
                <Input required value={newForm.seasonName} onChange={(e) => setNewForm((f) => ({ ...f, seasonName: e.target.value }))} placeholder="e.g. Autumn Chinar Peak" className="h-9 rounded-xl" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Date Range (Inclusive, IST) *</Label>
                <DateRangePicker
                  startDate={newForm.startDate}
                  endDate={newForm.endDate}
                  onChange={({ startDate, endDate }) =>
                    setNewForm((f) => ({ ...f, startDate, endDate: endDate || startDate }))
                  }
                  className="w-full"
                />
              </div>

              {newFormOverlaps.length > 0 && (
                <div role="alert" className="rounded-lg bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] px-3 py-2 text-[11px] flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>Conflicts with existing season: <strong>{newFormOverlaps.map((o) => o.seasonName).join(', ')}</strong></span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Multiplier *</Label>
                  <Input required type="number" step="0.05" min="0.1" value={newForm.multiplier} onChange={(e) => setNewForm((f) => ({ ...f, multiplier: e.target.value }))} className="h-9 rounded-xl font-mono" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Flat Rate Override (₹)</Label>
                  <Input type="number" min="0" value={newForm.flatRate} onChange={(e) => setNewForm((f) => ({ ...f, flatRate: e.target.value }))} placeholder="Auto from base" className="h-9 rounded-xl font-mono" />
                </div>
              </div>

              {selectedCreateCat && (
                <div className="rounded-xl bg-[var(--ws-surface-soft)] px-3 py-2 flex items-center justify-between ws-num">
                  <span className="text-[var(--ws-ink-muted)]">Effective Nightly Preview:</span>
                  <span className="font-mono font-bold text-sm text-[var(--ws-ok-ink)]">{formatInr(createPreviewRate)}</span>
                </div>
              )}

              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={savingId === 'create' || newFormOverlaps.length > 0} className="bg-[var(--ws-gold)] text-[#0B4137] font-semibold">
                  Save Tariff
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Confirm Dialog */}
      {canManageTariffs && (
        <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <DialogContent className="sm:max-w-sm rounded-2xl">
            <DialogHeader>
              <DialogTitle>Delete Seasonal Tariff?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Remove <span className="font-semibold text-foreground">{deleteTarget?.seasonName}</span> multiplier rule?
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button type="button" variant="destructive" onClick={handleDeleteConfirm}>Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SeasonalTariffManager;
