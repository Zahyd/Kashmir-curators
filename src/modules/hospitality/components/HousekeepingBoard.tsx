import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Sparkles, Plus, CheckCircle2, Trash2, RefreshCw, Play, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import {
  ExplicitPropertyNotice,
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import { formatIstDateTime } from '../utils/istDate';
import type { HotelRecord, HousekeepingTaskRecord } from '../types/hospitality';

interface HousekeepingBoardProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onDataChange?: () => void;
}

const STATUS_COLUMNS = ['DIRTY', 'IN_PROGRESS', 'CLEAN', 'INSPECTED'] as const;

export const HousekeepingBoard: React.FC<HousekeepingBoardProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  refreshSignal = 0,
  onDataChange,
}) => {
  const canMutate = canManageHospitalityOperations(activeRole);
  const [tasks, setTasks] = useState<HousekeepingTaskRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [assigneeDrafts, setAssigneeDrafts] = useState<Record<string, string>>({});
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [form, setForm] = useState({
    // Strictly require explicit property selection when "All Properties" is active
    hotelId: selectedHotelId !== 'ALL' ? selectedHotelId : '',
    roomNumber: '',
    taskType: 'TURNOVER',
    priority: 'NORMAL',
    assignedTo: '',
    notes: '',
  });

  useEffect(() => {
    if (selectedHotelId && selectedHotelId !== 'ALL') {
      setForm((f) => ({ ...f, hotelId: selectedHotelId }));
    } else {
      setForm((f) => (hotels.some((h) => h.id === f.hotelId) ? f : { ...f, hotelId: '' }));
    }
  }, [selectedHotelId, hotels]);

  const loadTasks = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getHousekeepingTasks(selectedHotelId, {}, controller.signal);
      if (seq !== reqSeqRef.current) return;
      setTasks(Array.isArray(list) ? list : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load housekeeping queue.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadTasks();
    return () => abortRef.current?.abort();
  }, [loadTasks, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.hotelId) {
      toast.error('Please explicitly select a property first.');
      return;
    }
    if (!form.roomNumber.trim()) {
      toast.error('Enter a room number.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.createHousekeepingTask({
        hotelId: form.hotelId,
        roomNumber: form.roomNumber.trim(),
        taskType: form.taskType,
        priority: form.priority,
        assignedTo: form.assignedTo.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      toast.success(`Housekeeping task logged for Room ${form.roomNumber}.`);
      setForm((f) => ({ ...f, roomNumber: '', assignedTo: '', notes: '' }));
      await loadTasks();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to log task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async (task: HousekeepingTaskRecord, patch: Record<string, unknown>, successMsg: string) => {
    try {
      await hospitalityApi.updateHousekeepingTask(task.id, patch);
      toast.success(successMsg);
      await loadTasks();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDelete = async (taskId: string) => {
    try {
      await hospitalityApi.deleteHousekeepingTask(taskId);
      toast.success('Housekeeping task removed.');
      await loadTasks();
      onDataChange?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove task.');
    }
  };

  const visibleTasks = useMemo(
    () => tasks.filter((t) => priorityFilter === 'ALL' || t.priority === priorityFilter),
    [tasks, priorityFilter]
  );

  const grouped = useMemo(() => {
    const map: Record<string, HousekeepingTaskRecord[]> = {
      DIRTY: [],
      IN_PROGRESS: [],
      CLEAN: [],
      INSPECTED: [],
    };
    for (const task of visibleTasks) {
      const key = STATUS_COLUMNS.includes(task.status as (typeof STATUS_COLUMNS)[number])
        ? task.status
        : 'DIRTY';
      map[key].push(task);
    }
    return map;
  }, [visibleTasks]);

  return (
    <div className="space-y-4">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadTasks} preservedData={tasks.length > 0} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Sparkles className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Housekeeping Board
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Checked-out rooms return to Dirty automatically via server turnover rules.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter housekeeping priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 text-xs"
          >
            <option value="ALL">All Priorities</option>
            <option value="URGENT">Urgent</option>
            <option value="HIGH">High</option>
            <option value="NORMAL">Normal</option>
            <option value="LOW">Low</option>
          </select>
          <Button size="sm" variant="outline" onClick={loadTasks} className="gap-1.5 h-9 rounded-xl text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {canMutate && (
        <form onSubmit={handleCreate} className="hosp-panel p-4 space-y-3">
          {!form.hotelId && <ExplicitPropertyNotice context="before logging a housekeeping task" />}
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
              <Input required value={form.roomNumber} onChange={(e) => setForm((f) => ({ ...f, roomNumber: e.target.value }))} placeholder="e.g. 101" className="h-9 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Task Type</label>
              <select value={form.taskType} onChange={(e) => setForm((f) => ({ ...f, taskType: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="TURNOVER">Turnover Clean</option>
                <option value="DAILY_CLEAN">Daily Clean</option>
                <option value="DEEP_CLEAN">Deep Clean</option>
                <option value="INSPECTION">Inspection</option>
                <option value="LINEN_CHANGE">Linen Change</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Priority</label>
              <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs">
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
                <option value="LOW">Low</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Housekeeper</label>
              <Input value={form.assignedTo} onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))} placeholder="Assignee name" className="h-9 rounded-xl" />
            </div>
            <Button type="submit" disabled={submitting || !form.hotelId} className="h-9 rounded-xl gap-1.5 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
              <Plus className="h-4 w-4" /> Log Cleaning
            </Button>
          </div>
        </form>
      )}

      {/* Status Board Columns */}
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {STATUS_COLUMNS.map((statusKey) => {
          const columnTasks = grouped[statusKey];
          const tone =
            statusKey === 'INSPECTED'
              ? 'success'
              : statusKey === 'CLEAN'
                ? 'info'
                : statusKey === 'IN_PROGRESS'
                  ? 'warning'
                  : 'danger';

          return (
            <section key={statusKey} className="hosp-panel flex flex-col min-h-[220px]">
              <div className="px-3.5 py-2.5 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/55 flex items-center justify-between gap-2">
                <HospStatusPill label={statusKey.replace('_', ' ')} tone={tone} />
                <span className="text-xs font-semibold ws-num text-[var(--ws-ink-muted)]">
                  {columnTasks.length}
                </span>
              </div>

              <div className="p-2.5 space-y-2.5 flex-1">
                {columnTasks.length === 0 ? (
                  <p className="text-xs text-[var(--ws-ink-muted)] text-center py-8">No rooms</p>
                ) : (
                  columnTasks.map((task) => {
                    const draftStaff = assigneeDrafts[task.id] ?? task.assignedTo ?? '';
                    return (
                      <div key={task.id} className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-bg)] p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono font-bold text-sm text-[var(--ws-ink)]">
                              Room #{task.roomNumber}
                            </p>
                            <p className="text-[11px] text-[var(--ws-ink-muted)]">
                              {task.hotel?.name || ''} · {task.taskType}
                            </p>
                          </div>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[9px]',
                              ['URGENT', 'HIGH'].includes(task.priority) && 'border-[var(--ws-err-ink)]/35 text-[var(--ws-err-ink)]'
                            )}
                          >
                            {task.priority}
                          </Badge>
                        </div>

                        {task.notes && <p className="text-[11px] text-[var(--ws-ink-soft)]">{task.notes}</p>}
                        {task.completedAt && (
                          <p className="text-[10px] text-[var(--ws-ink-muted)] ws-num">
                            Updated {formatIstDateTime(task.completedAt)}
                          </p>
                        )}

                        {canMutate && (
                          <>
                            <div className="flex gap-1.5">
                              <Input
                                value={draftStaff}
                                onChange={(e) => setAssigneeDrafts((d) => ({ ...d, [task.id]: e.target.value }))}
                                placeholder="Assign staff…"
                                className="h-7 text-[11px] rounded-lg bg-[var(--ws-surface)]"
                              />
                              {draftStaff !== (task.assignedTo || '') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleUpdate(task, { assignedTo: draftStaff.trim() || null }, `Assigned ${draftStaff || 'unassigned'} to Room ${task.roomNumber}.`)}
                                  className="h-7 px-2 text-[10px] rounded-lg shrink-0"
                                >
                                  Save
                                </Button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-[var(--ws-border)]">
                              {task.status === 'DIRTY' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleUpdate(task, { status: 'IN_PROGRESS' }, `Started cleaning Room ${task.roomNumber}.`)}
                                  className="h-7 px-2 text-[10px] gap-1 rounded-lg"
                                >
                                  <Play className="h-2.5 w-2.5" /> Start
                                </Button>
                              )}
                              {task.status !== 'CLEAN' && task.status !== 'INSPECTED' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleUpdate(task, { status: 'CLEAN' }, `Room ${task.roomNumber} marked CLEAN.`)}
                                  className="h-7 px-2 text-[10px] gap-1 rounded-lg text-[var(--ws-ok-ink)]"
                                >
                                  <CheckCircle2 className="h-2.5 w-2.5" /> Clean
                                </Button>
                              )}
                              {task.status !== 'INSPECTED' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleUpdate(task, { status: 'INSPECTED' }, `Room ${task.roomNumber} inspected & ready.`)}
                                  className="h-7 px-2 text-[10px] gap-1 rounded-lg"
                                >
                                  <ClipboardCheck className="h-2.5 w-2.5" /> Inspect
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDelete(task.id)}
                                className="h-7 px-1.5 text-destructive ml-auto rounded-lg"
                                aria-label={`Remove task for room ${task.roomNumber}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default HousekeepingBoard;
