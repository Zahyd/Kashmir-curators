import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Trash2, RefreshCw, Save, Snowflake } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import {
  ExplicitPropertyNotice,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import { GuestArrivalReadinessPanel } from './winter/GuestArrivalReadinessPanel';
import { formatIstDateTime } from '../utils/istDate';
import type { HotelRecord, HotelRoomRecord, WinterOpsLogRecord } from '../types/hospitality';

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
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [form, setForm] = useState({
    hotelId: selectedHotelId !== 'ALL' ? selectedHotelId : '',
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
    if (selectedHotelId && selectedHotelId !== 'ALL') {
      setForm((f) => ({ ...f, hotelId: selectedHotelId }));
    } else {
      setForm((f) => (hotels.some((h) => h.id === f.hotelId) ? f : { ...f, hotelId: '' }));
    }
  }, [selectedHotelId, hotels]);

  const loadWinterLogs = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const [list, roomList] = await Promise.all([
        hospitalityApi.getWinterOpsLogs(selectedHotelId, controller.signal),
        hospitalityApi.getRooms(selectedHotelId, controller.signal).catch(() => []),
      ]);
      if (seq !== reqSeqRef.current) return;
      setLogs(Array.isArray(list) ? list : []);
      setRooms(Array.isArray(roomList) ? roomList : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load winter operations telemetry.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadWinterLogs();
    return () => abortRef.current?.abort();
  }, [loadWinterLogs, refreshSignal]);

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.hotelId) {
      toast.error('Please explicitly select a specific property to log winter heating telemetry.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.logWinterOpsStatus({
        hotelId: form.hotelId,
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save winter telemetry.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const latest = logs[0] || null;
  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) || null;

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadWinterLogs} preservedData={logs.length > 0} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Snowflake className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Winter Operations &amp; Arrival Readiness
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Verified property shift reports for Bukhari heating, power backup, hot water, snow roads &amp; Shikara Ghats.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={loadWinterLogs} className="h-9 rounded-xl text-xs gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {/* Full Kashmir Guest Arrival Readiness Panel */}
      <GuestArrivalReadinessPanel
        latestLog={latest}
        rooms={rooms}
        propertyName={selectedHotel?.name || latest?.hotel?.name}
      />

      {canMutate && (
        <form onSubmit={handleLogSubmit} className="hosp-panel p-5 space-y-3">
          <p className="text-sm font-semibold text-[var(--ws-ink)]">Record Winter &amp; Heating Shift Telemetry</p>
          {!form.hotelId && (
            <ExplicitPropertyNotice context="before recording shift telemetry" />
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Property *</label>
              <PropertySwitcher
                hotels={hotels}
                value={form.hotelId}
                onChange={(id) => setForm((f) => ({ ...f, hotelId: id }))}
                allowAll={false}
                placeholder="Select Property"
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Bukhari Status</label>
              <select value={form.bukhariStatus} onChange={(e) => setForm((f) => ({ ...f, bukhariStatus: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="OPERATIONAL">Operational</option>
                <option value="FUEL_LOW">Fuel Low</option>
                <option value="OFF">Off</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Firewood Stock (Days)</label>
              <Input type="number" min={0} value={form.firewoodStockDays} onChange={(e) => setForm((f) => ({ ...f, firewoodStockDays: e.target.value }))} className="h-9 rounded-xl font-mono" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Generator Fuel (%)</label>
              <Input type="number" min={0} max={100} value={form.generatorFuelPct} onChange={(e) => setForm((f) => ({ ...f, generatorFuelPct: e.target.value }))} className="h-9 rounded-xl font-mono" />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Generator Status</label>
              <select value={form.generatorStatus} onChange={(e) => setForm((f) => ({ ...f, generatorStatus: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="STANDBY">Standby</option>
                <option value="RUNNING">Running</option>
                <option value="FAULT">Fault</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Grid Power</label>
              <select value={form.gridPowerStatus} onChange={(e) => setForm((f) => ({ ...f, gridPowerStatus: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="LIVE">Live</option>
                <option value="INTERMITTENT">Intermittent</option>
                <option value="OUTAGE">Outage</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Boiler Hot Water</label>
              <select value={form.boilerHotWater} onChange={(e) => setForm((f) => ({ ...f, boilerHotWater: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="ACTIVE">Active</option>
                <option value="REHEATING">Reheating</option>
                <option value="FAULT">Fault</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Road Snow Clearance</label>
              <select value={form.snowRoadClearance} onChange={(e) => setForm((f) => ({ ...f, snowRoadClearance: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="CLEAR">Clear</option>
                <option value="4X4_ONLY">4x4 Only</option>
                <option value="CHAINS_REQUIRED">Chains Required</option>
                <option value="BLOCKED">Blocked</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Shikara Ghat</label>
              <select value={form.shikaraGhatStatus} onChange={(e) => setForm((f) => ({ ...f, shikaraGhatStatus: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="OPEN">Open</option>
                <option value="RESTRICTED">Restricted</option>
                <option value="CLOSED">Closed</option>
                <option value="N/A">N/A (Land)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Input
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Shift briefing / heating & road remarks…"
              className="flex-1 min-w-[220px] h-9 rounded-xl"
            />
            <Button type="submit" disabled={submitting || !form.hotelId} className="h-9 rounded-xl gap-1.5 shrink-0 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
              <Save className="h-4 w-4" /> Log Status
            </Button>
          </div>
        </form>
      )}

      {/* Telemetry Log History */}
      <div className="space-y-2">
        {logs.length === 0 ? (
          <div className="hosp-panel p-8 text-center text-sm text-[var(--ws-ink-muted)]">
            No winter telemetry records found.
          </div>
        ) : (
          logs.map((log) => (
            <div key={log.id} className="hosp-panel p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-[var(--ws-ink)]">{log.hotel?.name || 'Property'}</span>
                  <Badge variant="outline">Bukhari: {log.bukhariStatus || '—'}</Badge>
                  <Badge variant="outline">Fuel: {log.generatorFuelPct}%</Badge>
                  <Badge variant="outline">Roads: {log.snowRoadClearance}</Badge>
                  <Badge variant="outline">Ghat: {log.shikaraGhatStatus || 'Not reported'}</Badge>
                </div>
                <p className="text-[var(--ws-ink-muted)] ws-num">
                  {log.notes || 'Standard shift report'} • Logged by {log.updatedBy || 'Duty Manager'} · {formatIstDateTime(log.createdAt)} IST
                </p>
              </div>
              {canMutate && (
                <Button size="sm" variant="ghost" onClick={() => handleDeleteLog(log.id)} className="text-destructive h-8 px-2 rounded-lg">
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
