import React, { useState, useEffect, useCallback } from 'react';
import { Flame, Fuel, Zap, Trash2, RefreshCw, AlertCircle, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import type { HotelRecord, WinterOpsLogRecord } from '../types/hospitality';

interface WinterOpsCockpitProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onDataChange?: () => void;
}

export const WinterOpsCockpit: React.FC<WinterOpsCockpitProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  refreshSignal = 0,
  onDataChange,
}) => {
  const canMutate = canManageHospitalityOperations(activeRole);
  const [logs, setLogs] = useState<WinterOpsLogRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    hotelId: '',
    bukhariStatus: 'OPERATIONAL',
    firewoodStockDays: '7',
    generatorStatus: 'STANDBY',
    generatorFuelPct: '85',
    gridPowerStatus: 'LIVE',
    boilerHotWater: 'ACTIVE',
    snowRoadClearance: 'CLEAR',
    shikaraGhatStatus: 'OPEN',
    notes: '',
  });

  useEffect(() => {
    const fallbackHotel = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '';
    if (fallbackHotel && (!form.hotelId || selectedHotelId !== 'ALL')) {
      setForm((f) => ({ ...f, hotelId: fallbackHotel }));
    }
  }, [selectedHotelId, hotels]);

  const loadWinterLogs = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getWinterOpsLogs(selectedHotelId);
      setLogs(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load winter operations telemetry.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadWinterLogs();
  }, [loadWinterLogs, refreshSignal]);

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHotel = form.hotelId || (selectedHotelId !== 'ALL' ? selectedHotelId : '');
    if (!targetHotel) {
      toast.error('Please select a specific property to log winter heating telemetry.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.logWinterOpsStatus({
        hotelId: targetHotel,
        bukhariStatus: form.bukhariStatus,
        firewoodStockDays: Number(form.firewoodStockDays) || 0,
        generatorStatus: form.generatorStatus,
        generatorFuelPct: Number(form.generatorFuelPct) || 0,
        gridPowerStatus: form.gridPowerStatus,
        boilerHotWater: form.boilerHotWater,
        snowRoadClearance: form.snowRoadClearance,
        shikaraGhatStatus: form.shikaraGhatStatus,
        notes: form.notes.trim() || undefined,
      });
      toast.success('Winter & Heating readiness log recorded.');
      setForm((f) => ({ ...f, notes: '' }));
      await loadWinterLogs();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save winter telemetry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    try {
      await hospitalityApi.deleteWinterOpsLog(id);
      toast.success('Telemetry log removed.');
      await loadWinterLogs();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed.');
    }
  };

  const latest = logs[0] || null;

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadWinterLogs}>Retry</Button>
        </div>
      )}

      {latest && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-xs text-muted-foreground flex items-center gap-1"><Flame className="h-3.5 w-3.5 text-orange-500" /> Bukhari / Heating</p>
            <p className="font-bold text-base mt-1">{latest.bukhariStatus}</p>
            <p className="text-[11px] text-muted-foreground">{latest.firewoodStockDays} days stock</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-xs text-muted-foreground flex items-center gap-1"><Fuel className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" /> DG Fuel Reserve</p>
            <p className="font-bold text-base mt-1">{latest.generatorFuelPct}%</p>
            <p className="text-[11px] text-muted-foreground">{latest.generatorStatus}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-xs text-muted-foreground flex items-center gap-1"><Zap className="h-3.5 w-3.5 text-blue-500" /> Grid &amp; Boiler</p>
            <p className="font-bold text-base mt-1">{latest.gridPowerStatus}</p>
            <p className="text-[11px] text-muted-foreground">Hot Water: {latest.boilerHotWater}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-xs text-muted-foreground">Snow &amp; Ghat Access</p>
            <p className="font-bold text-base mt-1">{latest.snowRoadClearance}</p>
            <p className="text-[11px] text-muted-foreground">Shikara Ghat: {latest.shikaraGhatStatus}</p>
          </div>
        </div>
      )}

      {canMutate && (
        <form onSubmit={handleLogSubmit} className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Record Winter &amp; Heating Shift Telemetry</p>
            <Button size="sm" variant="outline" type="button" onClick={loadWinterLogs} className="h-8 text-xs gap-1">
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Property *</label>
              <select
                required
                value={form.hotelId}
                onChange={(e) => setForm((f) => ({ ...f, hotelId: e.target.value }))}
                className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="">Select Property</option>
                {hotels.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Bukhari Status</label>
              <select
                value={form.bukhariStatus}
                onChange={(e) => setForm((f) => ({ ...f, bukhariStatus: e.target.value }))}
                className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="OPERATIONAL">Operational</option>
                <option value="FUEL_LOW">Fuel Low</option>
                <option value="OFF">Off</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Firewood Stock (Days)</label>
              <Input
                type="number"
                min={0}
                value={form.firewoodStockDays}
                onChange={(e) => setForm((f) => ({ ...f, firewoodStockDays: e.target.value }))}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Generator Fuel (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.generatorFuelPct}
                onChange={(e) => setForm((f) => ({ ...f, generatorFuelPct: e.target.value }))}
                className="h-9"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Boiler Hot Water</label>
              <select
                value={form.boilerHotWater}
                onChange={(e) => setForm((f) => ({ ...f, boilerHotWater: e.target.value }))}
                className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="ACTIVE">Active</option>
                <option value="REHEATING">Reheating</option>
                <option value="FAULT">Fault</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Road Snow Clearance</label>
              <select
                value={form.snowRoadClearance}
                onChange={(e) => setForm((f) => ({ ...f, snowRoadClearance: e.target.value }))}
                className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="CLEAR">Clear</option>
                <option value="4X4_ONLY">4x4 Only</option>
                <option value="CHAINS_REQUIRED">Chains Required</option>
                <option value="BLOCKED">Blocked</option>
              </select>
            </div>
            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs font-medium">Notes &amp; Save</label>
              <div className="flex gap-2">
                <Input
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Shift briefing / heating remarks..."
                  className="h-9"
                />
                <Button type="submit" disabled={submitting} className="h-9 gap-1.5 shrink-0">
                  <Save className="h-4 w-4" /> Log Status
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Telemetry Log History */}
      <div className="space-y-2">
        {logs.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            No winter telemetry records found.
          </div>
        ) : (
          logs.map((log) => (
            <div key={log.id} className="rounded-xl border border-border bg-card p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{log.hotel?.name || 'Property'}</span>
                  <Badge variant="outline">Bukhari: {log.bukhariStatus}</Badge>
                  <Badge variant="outline">Fuel: {log.generatorFuelPct}%</Badge>
                  <Badge variant="outline">Roads: {log.snowRoadClearance}</Badge>
                </div>
                <p className="text-muted-foreground">
                  {log.notes || 'Standard shift report'} • Logged by {log.updatedBy || 'Duty Manager'} on{' '}
                  {new Date(log.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
              {canMutate && (
                <Button size="sm" variant="ghost" onClick={() => handleDeleteLog(log.id)} className="text-destructive h-8 px-2">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default WinterOpsCockpit;
