import React, { useState, useEffect, useCallback } from 'react';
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
  AlertCircle,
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
  const [savingId, setSavingId] = useState<string | null>(null);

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

  const hotelNameMap = new Map(hotels.map((h) => [h.id, h.name]));

  const loadTariffs = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const scope = selectedHotelId || 'ALL';
      const [tariffsData, catData] = await Promise.all([
        hospitalityApi.getSeasonalTariffs(scope),
        hospitalityApi.getCategories(scope),
      ]);
      const tList = Array.isArray(tariffsData) ? tariffsData : [];
      const cList = Array.isArray(catData) ? catData : [];
      setRates(tList);
      setCategories(cList);
      if (cList.length > 0 && !newForm.categoryId) {
        setNewForm((prev) => ({ ...prev, categoryId: cList[0].id }));
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load seasonal tariffs from database.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId, newForm.categoryId]);

  useEffect(() => {
    loadTariffs();
  }, [loadTariffs, refreshSignal]);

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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update tariff multiplier.');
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
    if (!Number.isFinite(mult) || mult <= 0) {
      toast.error('Multiplier must be greater than 0.');
      return;
    }

    const cat = categories.find((c) => c.id === newForm.categoryId);
    const computedFlat =
      newForm.flatRate.trim() !== ''
        ? Number(newForm.flatRate)
        : cat
        ? Math.round(cat.basePrice * mult)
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create seasonal tariff.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete seasonal tariff.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Error saving base category rate');
    } finally {
      setSavingId(null);
    }
  };

  const getSeasonIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.includes('tulip') || lower.includes('spring') || lower.includes('blossom')) return <Flower2 className="w-5 h-5 text-pink-500" />;
    if (lower.includes('summer') || lower.includes('peak') || lower.includes('autumn') || lower.includes('chinar') || lower.includes('saffron')) {
      return <Sun className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" />;
    }
    if (lower.includes('winter') || lower.includes('snow') || lower.includes('ski')) return <Snowflake className="w-5 h-5 text-cyan-500" />;
    return <Flame className="w-5 h-5 text-orange-500" />;
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadTariffs}>
            Retry
          </Button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-card p-5 rounded-3xl border border-border/80 shadow-sm">
        <div>
          <h2 className="font-bold text-lg sm:text-xl text-foreground flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" />
            <span>Seasonal Tariffs &amp; Contract Multipliers</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {canManageTariffs
              ? 'Manage seasonal yield multipliers, negotiated flat rates, and room contract pricing.'
              : 'Read-only seasonal tariff visibility. Finance or SuperAdmin authorization required for multiplier edits.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadTariffs} className="rounded-xl gap-1.5 text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync Rates</span>
          </Button>
          {canManageTariffs && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              disabled={categories.length === 0}
              className="rounded-xl gap-1.5 text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D]"
            >
              <Plus className="w-4 h-4" /> Add Seasonal Tariff
            </Button>
          )}
        </div>
      </div>

      {/* Category Contract Base Rates */}
      {categories.length > 0 && (
        <Card className="rounded-3xl border border-border/80 bg-card shadow-sm overflow-hidden">
          <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <BedDouble className="w-4 h-4 text-primary" />
              <span>Category Contract Base Rates (Before Multipliers)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {categories.map((cat) => (
                <div key={cat.id} className="p-4 rounded-2xl border border-border/80 bg-muted/20 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-foreground block truncate">{cat.name}</span>
                      <span className="text-[11px] text-muted-foreground truncate block">
                        {hotelNameMap.get(cat.hotelId) || cat.hotel?.name || ''}
                      </span>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono shrink-0">EP Plan</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground font-mono">₹</span>
                    <Input
                      type="number"
                      min={0}
                      disabled={!canEditBaseRates}
                      defaultValue={cat.basePrice}
                      id={`base-price-${cat.id}`}
                      className="h-9 rounded-xl font-mono text-sm font-bold"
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
                        className="h-9 rounded-xl text-xs"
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
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-500" />
            <span>Active Seasonal Yield Multipliers ({rates.length})</span>
          </h4>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <Card key={i} className="h-44 rounded-3xl bg-card border border-border/60 animate-pulse" />
            ))}
          </div>
        ) : rates.length === 0 ? (
          <Card className="rounded-3xl border border-dashed border-border p-10 text-center bg-card/50">
            <Sparkles className="w-10 h-10 mx-auto text-muted-foreground/40 mb-2" />
            <h5 className="font-bold text-sm text-foreground">No Seasonal Rate Rules Configured</h5>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
              Seasonal yield multipliers (Tulip Peak, Autumn Chinar, Winter Snow) will appear here once configured.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rates.map((rate) => {
              const baseRate = rate.category?.basePrice || 0;
              const projectedNightly = rate.flatRate || Math.round(baseRate * (rate.multiplier || 1));

              return (
                <Card key={rate.id} className="rounded-3xl border border-border/80 bg-card p-5 space-y-4 shadow-sm hover:border-[#C68B3C]/60 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-muted/60 flex items-center justify-center shrink-0">
                        {getSeasonIcon(rate.seasonName)}
                      </div>
                      <div className="min-w-0">
                        <h5 className="font-bold text-base text-foreground truncate">{rate.seasonName}</h5>
                        <span className="text-[11px] text-muted-foreground block truncate">
                          {rate.category?.name || 'Category'} •{' '}
                          {new Date(rate.startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} —{' '}
                          {new Date(rate.endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                      </div>
                    </div>

                    <Badge className="bg-[#C68B3C]/15 text-[var(--dds-accent-saffron-ink)] border-[#C68B3C]/30 font-mono font-bold text-xs shrink-0">
                      {rate.multiplier}x
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-muted/40">
                    <div>
                      <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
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
                        className="h-9 mt-1 font-mono text-sm font-bold rounded-xl"
                      />
                    </div>
                    <div className="text-right flex flex-col justify-center">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                        Effective Nightly Rate
                      </span>
                      <span className="font-mono text-lg font-bold text-[var(--dds-status-success)] mt-1">
                        ₹{Number(projectedNightly || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {canManageTariffs && (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(rate)}
                        disabled={savingId === rate.id}
                        className="text-destructive hover:bg-destructive/10 h-8 px-2.5 text-xs gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleSaveSingleTariff(rate)}
                        disabled={savingId === rate.id}
                        className="h-8 px-3 rounded-xl text-xs font-bold gap-1 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D]"
                      >
                        <Save className="w-3.5 h-3.5" /> Save Tariff
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Seasonal Tariff Modal */}
      {canManageTariffs && (
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent className="sm:max-w-md rounded-3xl">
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
                        {c.name} ({hotelNameMap.get(c.hotelId) || c.hotel?.name || 'Property'}) — ₹{c.basePrice.toLocaleString('en-IN')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Season Name *</Label>
                <Input
                  required
                  value={newForm.seasonName}
                  onChange={(e) => setNewForm((f) => ({ ...f, seasonName: e.target.value }))}
                  placeholder="e.g. Autumn Chinar Peak"
                  className="h-9 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Start Date *</Label>
                  <Input
                    required
                    type="date"
                    value={newForm.startDate}
                    onChange={(e) => setNewForm((f) => ({ ...f, startDate: e.target.value }))}
                    className="h-9 rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">End Date *</Label>
                  <Input
                    required
                    type="date"
                    value={newForm.endDate}
                    onChange={(e) => setNewForm((f) => ({ ...f, endDate: e.target.value }))}
                    className="h-9 rounded-xl"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Multiplier *</Label>
                  <Input
                    required
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={newForm.multiplier}
                    onChange={(e) => setNewForm((f) => ({ ...f, multiplier: e.target.value }))}
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Flat Rate Override (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={newForm.flatRate}
                    onChange={(e) => setNewForm((f) => ({ ...f, flatRate: e.target.value }))}
                    placeholder="Auto from base"
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
              </div>
              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={savingId === 'create'} className="bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold">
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
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete Seasonal Tariff?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Remove <span className="font-semibold text-foreground">{deleteTarget?.seasonName}</span> multiplier rule?
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={handleDeleteConfirm}>
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SeasonalTariffManager;
