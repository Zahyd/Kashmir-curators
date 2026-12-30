import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Wrench, Plus, CheckCircle2, Trash2, RefreshCw, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import {
  ExplicitPropertyNotice,
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import { formatInr } from '../utils/hospitalityFormatters';
import { formatIstDateTime } from '../utils/istDate';
import type { HotelRecord, MaintenanceRequestRecord } from '../types/hospitality';

interface MaintenanceDeskProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onDataChange?: () => void;
}

export const MaintenanceDesk: React.FC<MaintenanceDeskProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  refreshSignal = 0,
  onDataChange,
}) => {
  const canMutate = canManageHospitalityOperations(activeRole);
  const [requests, setRequests] = useState<MaintenanceRequestRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [form, setForm] = useState({
    hotelId: selectedHotelId !== 'ALL' ? selectedHotelId : '',
    roomNumber: '',
    task: '',
    priority: 'MEDIUM',
    cost: '0',
  });

  useEffect(() => {
    if (selectedHotelId && selectedHotelId !== 'ALL') {
      setForm((f) => ({ ...f, hotelId: selectedHotelId }));
    } else {
      setForm((f) => (hotels.some((h) => h.id === f.hotelId) ? f : { ...f, hotelId: '' }));
    }
  }, [selectedHotelId, hotels]);

  const loadMaintenance = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getMaintenanceRequests(selectedHotelId, controller.signal);
      if (seq !== reqSeqRef.current) return;
      setRequests(Array.isArray(list) ? list : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load maintenance tickets.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadMaintenance();
    return () => abortRef.current?.abort();
  }, [loadMaintenance, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.hotelId) {
      toast.error('Please explicitly select a property first.');
      return;
    }
    if (!form.roomNumber.trim() || !form.task.trim()) {
      toast.error('Room number and issue description are required.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.createMaintenanceRequest({
        hotelId: form.hotelId,
        roomNumber: form.roomNumber.trim(),
        task: form.task.trim(),
        priority: form.priority,
        cost: Number(form.cost) || 0,
        status: 'PENDING',
      });
      toast.success(`Maintenance logged for Room ${form.roomNumber} — room automatically placed under maintenance.`);
      setForm((f) => ({ ...f, roomNumber: '', task: '', cost: '0' }));
      await loadMaintenance();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to log maintenance ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (req: MaintenanceRequestRecord, nextStatus: string) => {
    try {
      await hospitalityApi.updateMaintenanceRequest(req.id, { status: nextStatus });
      toast.success(
        nextStatus === 'RESOLVED'
          ? `Resolved ticket for Room ${req.roomNumber} & synced room availability.`
          : `Ticket for Room ${req.roomNumber} marked ${nextStatus}.`
      );
      await loadMaintenance();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update ticket.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await hospitalityApi.deleteMaintenanceRequest(id);
      toast.success('Maintenance ticket deleted.');
      await loadMaintenance();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const summary = useMemo(() => {
    const open = requests.filter((r) => r.status !== 'RESOLVED');
    return {
      openCount: open.length,
      highCount: open.filter((r) => r.priority === 'HIGH').length,
      totalCost: requests.reduce((acc, r) => acc + (Number(r.cost) || 0), 0),
    };
  }, [requests]);

  const filtered = useMemo(
    () =>
      requests.filter((r) => {
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        if (priorityFilter !== 'ALL' && r.priority !== priorityFilter) return false;
        return true;
      }),
    [requests, statusFilter, priorityFilter]
  );

  return (
    <div className="space-y-4">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadMaintenance} preservedData={requests.length > 0} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Wrench className="h-5 w-5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
            Maintenance &amp; Engineering Desk
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Open tickets block affected rooms from check-in until resolved and inspected.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={loadMaintenance} className="gap-1.5 h-9 rounded-xl text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {/* Compact Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Open Tickets</span>
          <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)] mt-0.5">{summary.openCount}</p>
        </div>
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">High Severity</span>
          <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-err-ink)] mt-0.5">{summary.highCount}</p>
        </div>
        <div className="hosp-kpi p-3.5">
          <span className="text-[11px] text-[var(--ws-ink-muted)]">Logged Est. Cost</span>
          <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)] mt-0.5">{formatInr(summary.totalCost)}</p>
        </div>
      </div>

      {canMutate && (
        <form onSubmit={handleCreate} className="hosp-panel p-4 space-y-3">
          {!form.hotelId && <ExplicitPropertyNotice context="before logging a maintenance ticket" />}
          <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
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
              <label className="text-xs font-medium">Room # *</label>
              <Input required value={form.roomNumber} onChange={(e) => setForm((f) => ({ ...f, roomNumber: e.target.value }))} placeholder="e.g. 202" className="h-9 rounded-xl font-mono" />
            </div>
            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs font-medium">Issue / Repair Description *</label>
              <Input required value={form.task} onChange={(e) => setForm((f) => ({ ...f, task: e.target.value }))} placeholder="Heating valve replacement, plumbing…" className="h-9 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Severity / Cost (₹)</label>
              <div className="flex gap-1.5">
                <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} className="h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Med</option>
                  <option value="HIGH">High</option>
                </select>
                <Input type="number" min={0} value={form.cost} onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))} className="h-9 w-24 rounded-xl font-mono" />
              </div>
            </div>
            <Button type="submit" disabled={submitting || !form.hotelId} className="h-9 rounded-xl gap-1.5 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
              <Plus className="h-4 w-4" /> Log Ticket
            </Button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <select aria-label="Filter ticket status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 text-xs">
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="RESOLVED">Resolved</option>
        </select>
        <select aria-label="Filter ticket severity" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-8 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 text-xs">
          <option value="ALL">All Severities</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
      </div>

      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="hosp-panel p-8 text-center text-sm text-[var(--ws-ink-muted)]">
            Zero engineering or maintenance tickets match the current filter.
          </div>
        ) : (
          filtered.map((req) => (
            <div key={req.id} className="hosp-panel p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Wrench className="h-4 w-4 text-[var(--ws-gold-ink)] shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-sm text-[var(--ws-ink)]">
                    Room {req.roomNumber}: {req.task}
                  </span>
                  <HospStatusPill
                    label={req.status}
                    tone={req.status === 'RESOLVED' ? 'success' : req.status === 'IN_PROGRESS' ? 'warning' : 'danger'}
                  />
                  <Badge variant="outline" className="text-[10px]">{req.priority}</Badge>
                </div>
                <p className="text-xs text-[var(--ws-ink-muted)] ws-num">
                  {req.hotel?.name || 'Property'} • Cost: {formatInr(req.cost)} • Logged by {req.loggedBy || 'Staff'}
                  {req.createdAt ? ` · ${formatIstDateTime(req.createdAt)}` : ''}
                </p>
              </div>
              {canMutate && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {req.status === 'PENDING' && (
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(req, 'IN_PROGRESS')} className="h-8 text-xs gap-1 rounded-lg">
                      <Play className="h-3 w-3" /> Start Repair
                    </Button>
                  )}
                  {req.status !== 'RESOLVED' ? (
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(req, 'RESOLVED')} className="h-8 text-xs gap-1 rounded-lg text-[var(--ws-ok-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Mark Resolved
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(req, 'PENDING')} className="h-8 text-xs gap-1 rounded-lg">
                      <RotateCcw className="h-3 w-3" /> Reopen
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => handleDelete(req.id)} className="h-8 px-2 text-destructive rounded-lg">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default MaintenanceDesk;
