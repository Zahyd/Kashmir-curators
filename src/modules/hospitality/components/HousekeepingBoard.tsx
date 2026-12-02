import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Plus, CheckCircle2, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import type { HotelRecord, HousekeepingTaskRecord } from '../types/hospitality';

interface HousekeepingBoardProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onDataChange?: () => void;
}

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
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    hotelId: '',
    roomNumber: '',
    taskType: 'TURNOVER',
    priority: 'NORMAL',
    assignedTo: '',
    notes: '',
  });

  useEffect(() => {
    const fallbackHotel = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '';
    if (fallbackHotel && (!form.hotelId || selectedHotelId !== 'ALL')) {
      setForm((f) => ({ ...f, hotelId: fallbackHotel }));
    }
  }, [selectedHotelId, hotels]);

  const loadTasks = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getHousekeepingTasks(selectedHotelId);
      setTasks(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load housekeeping queue.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHotel = form.hotelId || (selectedHotelId !== 'ALL' ? selectedHotelId : '');
    if (!targetHotel || !form.roomNumber.trim()) {
      toast.error('Please select a property and enter room number.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.createHousekeepingTask({
        hotelId: targetHotel,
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to log task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (task: HousekeepingTaskRecord, status: string) => {
    try {
      await hospitalityApi.updateHousekeepingTask(task.id, { status });
      toast.success(`Room ${task.roomNumber} marked ${status}.`);
      await loadTasks();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Status update failed.');
    }
  };

  const handleDelete = async (taskId: string) => {
    try {
      await hospitalityApi.deleteHousekeepingTask(taskId);
      toast.success('Housekeeping task removed.');
      await loadTasks();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove task.');
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadTasks}>Retry</Button>
        </div>
      )}

      {canMutate && (
        <form onSubmit={handleCreate} className="rounded-xl border border-border bg-card p-4 grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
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
            <label className="text-xs font-medium">Room # *</label>
            <Input
              required
              value={form.roomNumber}
              onChange={(e) => setForm((f) => ({ ...f, roomNumber: e.target.value }))}
              placeholder="e.g. 101"
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Task Type</label>
            <select
              value={form.taskType}
              onChange={(e) => setForm((f) => ({ ...f, taskType: e.target.value }))}
              className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="TURNOVER">Turnover Clean</option>
              <option value="DAILY_CLEAN">Daily Clean</option>
              <option value="DEEP_CLEAN">Deep Clean</option>
              <option value="INSPECTION">Inspection</option>
              <option value="LINEN_CHANGE">Linen Change</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Priority</label>
            <select
              value={form.priority}
              onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
              className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
              <option value="LOW">Low</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Housekeeper</label>
            <Input
              value={form.assignedTo}
              onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))}
              placeholder="Assignee name"
              className="h-9"
            />
          </div>
          <Button type="submit" disabled={submitting} className="h-9 gap-1.5">
            <Plus className="h-4 w-4" /> Log Cleaning
          </Button>
        </form>
      )}

      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={loadTasks} className="gap-1.5 h-8 text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh Housekeeping
        </Button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {tasks.length === 0 ? (
          <div className="col-span-full rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            All rooms clear — zero active housekeeping tasks.
          </div>
        ) : (
          tasks.map((task) => (
            <div key={task.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-sm flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-500" /> Room {task.roomNumber}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {task.hotel?.name || ''} • {task.taskType}
                  </p>
                </div>
                <Badge variant={task.status === 'INSPECTED' || task.status === 'CLEAN' ? 'default' : 'secondary'} className="text-[10px]">
                  {task.status}
                </Badge>
              </div>
              {task.assignedTo && <p className="text-xs text-muted-foreground">Staff: {task.assignedTo}</p>}
              {task.notes && <p className="text-xs text-muted-foreground">{task.notes}</p>}

              {canMutate && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border">
                  {task.status !== 'CLEAN' && task.status !== 'INSPECTED' && (
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(task, 'CLEAN')} className="h-7 px-2 text-xs gap-1">
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" /> Clean
                    </Button>
                  )}
                  {task.status !== 'INSPECTED' && (
                    <Button size="sm" variant="outline" onClick={() => handleStatusChange(task, 'INSPECTED')} className="h-7 px-2 text-xs">
                      Inspect
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(task.id)}
                    className="h-7 px-2 text-xs text-destructive ml-auto"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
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

export default HousekeepingBoard;
