import React, { useState, useEffect, useCallback } from 'react';
import { Wrench, Plus, CheckCircle2, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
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
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    hotelId: '',
    roomNumber: '',
    task: '',
    priority: 'MEDIUM',
    cost: '0',
  });

  useEffect(() => {
    const fallbackHotel = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '';
    if (fallbackHotel && (!form.hotelId || selectedHotelId !== 'ALL')) {
      setForm((f) => ({ ...f, hotelId: fallbackHotel }));
    }
  }, [selectedHotelId, hotels]);

  const loadMaintenance = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getMaintenanceRequests(selectedHotelId);
      setRequests(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load maintenance tickets.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadMaintenance();
  }, [loadMaintenance, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHotel = form.hotelId || (selectedHotelId !== 'ALL' ? selectedHotelId : '');
    if (!targetHotel || !form.roomNumber.trim() || !form.task.trim()) {
      toast.error('Property, room number, and issue description are required.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.createMaintenanceRequest({
        hotelId: targetHotel,
        roomNumber: form.roomNumber.trim(),
        task: form.task.trim(),
        priority: form.priority,
        cost: Number(form.cost) || 0,
        status: 'PENDING',
      });
      toast.success(`Maintenance logged for Room ${form.roomNumber}.`);
      setForm((f) => ({ ...f, roomNumber: '', task: '', cost: '0' }));
      await loadMaintenance();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to log maintenance ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolve = async (req: MaintenanceRequestRecord) => {
    try {
      await hospitalityApi.updateMaintenanceRequest(req.id, { status: 'RESOLVED' });
      toast.success(`Resolved ticket for Room ${req.roomNumber} & restored room availability.`);
      await loadMaintenance();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to resolve ticket.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await hospitalityApi.deleteMaintenanceRequest(id);
      toast.success('Maintenance ticket deleted.');
      await loadMaintenance();
      onDataChange?.();
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed.');
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadMaintenance}>Retry</Button>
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
              placeholder="e.g. 202"
              className="h-9"
            />
          </div>
          <div className="space-y-1 lg:col-span-2">
            <label className="text-xs font-medium">Issue / Repair Description *</label>
            <Input
              required
              value={form.task}
              onChange={(e) => setForm((f) => ({ ...f, task: e.target.value }))}
              placeholder="Heating valve replacement, plumbing..."
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Priority / Est. Cost (₹)</label>
            <div className="flex gap-1.5">
              <select
                value={form.priority}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Med</option>
                <option value="HIGH">High</option>
              </select>
              <Input
                type="number"
                min={0}
                value={form.cost}
                onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))}
                className="h-9 w-24"
              />
            </div>
          </div>
          <Button type="submit" disabled={submitting} className="h-9 gap-1.5">
            <Plus className="h-4 w-4" /> Log Ticket
          </Button>
        </form>
      )}

      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={loadMaintenance} className="gap-1.5 h-8 text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh Tickets
        </Button>
      </div>

      <div className="space-y-2.5">
        {requests.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Zero open engineering or maintenance tickets.
          </div>
        ) : (
          requests.map((req) => (
            <div key={req.id} className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Wrench className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" />
                  <span className="font-semibold text-sm">Room {req.roomNumber}: {req.task}</span>
                  <Badge variant={req.status === 'RESOLVED' ? 'default' : 'destructive'} className="text-[10px]">
                    {req.status}
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">{req.priority}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {req.hotel?.name || ''} • Cost: ₹{Number(req.cost || 0).toLocaleString('en-IN')} • Logged by {req.loggedBy || 'Staff'}
                </p>
              </div>
              {canMutate && (
                <div className="flex items-center gap-1.5">
                  {req.status !== 'RESOLVED' && (
                    <Button size="sm" variant="outline" onClick={() => handleResolve(req)} className="h-8 text-xs gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> Mark Resolved
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => handleDelete(req.id)} className="h-8 px-2 text-destructive">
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
