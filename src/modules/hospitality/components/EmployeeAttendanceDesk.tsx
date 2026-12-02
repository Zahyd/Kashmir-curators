import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Clock,
  Coffee,
  LogIn,
  LogOut,
  RefreshCw,
  Download,
  AlertCircle,
  CheckCircle2,
  Calendar,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canViewTeamAttendanceReports, isHospitalityReadOnly } from '@/lib/rbac';
import type {
  AttendanceRecord,
  AttendanceStatusResponse,
  HospitalitySession,
  LivePresenceResponse,
} from '../types/hospitality';

interface EmployeeAttendanceDeskProps {
  activeRole?: string | null;
  session?: HospitalitySession | null;
  refreshSignal?: number;
}

export const EmployeeAttendanceDesk: React.FC<EmployeeAttendanceDeskProps> = ({
  activeRole,
  session,
  refreshSignal = 0,
}) => {
  const canViewReports = canViewTeamAttendanceReports(activeRole);
  const readOnly = isHospitalityReadOnly(activeRole);

  const [myStatus, setMyStatus] = useState<AttendanceStatusResponse | null>(null);
  const [livePresence, setLivePresence] = useState<LivePresenceResponse | null>(null);
  const [reports, setReports] = useState<AttendanceRecord[]>([]);
  const [assignedDesk, setAssignedDesk] = useState(
    session?.designation || 'Central Hospitality Desk'
  );
  const [reportFilterRole, setReportFilterRole] = useState('ALL');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clockOutDialogOpen, setClockOutDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAttendanceData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [myRes, presenceRes, reportRes] = await Promise.all([
        hospitalityApi.getMyAttendance(),
        hospitalityApi.getLivePresence(),
        canViewReports
          ? hospitalityApi.getAttendanceReports({
              startDate: reportStartDate || undefined,
              endDate: reportEndDate || undefined,
              role: reportFilterRole,
            })
          : Promise.resolve([]),
      ]);
      setMyStatus(myRes);
      setLivePresence(presenceRes);
      setReports(Array.isArray(reportRes) ? reportRes : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load staff attendance telemetry.');
    } finally {
      setIsLoading(false);
    }
  }, [canViewReports, reportFilterRole, reportStartDate, reportEndDate]);

  useEffect(() => {
    loadAttendanceData();
  }, [loadAttendanceData, refreshSignal]);

  // Periodic active shift pulse while clocked in
  useEffect(() => {
    if (!myStatus?.session?.isActive) return;
    const timer = window.setInterval(() => {
      hospitalityApi.recordAttendancePulse().catch(() => undefined);
    }, 60000);
    return () => window.clearInterval(timer);
  }, [myStatus?.session?.isActive]);

  const handleClockIn = async () => {
    setSubmitting(true);
    try {
      await hospitalityApi.clockIn(assignedDesk.trim() || 'Hospitality Desk');
      toast.success('Shift started & live presence active.');
      await loadAttendanceData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to clock in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBreak = async () => {
    setSubmitting(true);
    try {
      const res = await hospitalityApi.toggleAttendanceBreak();
      toast.success(res?.isOnBreak ? 'Break started.' : 'Resumed active duty.');
      await loadAttendanceData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to toggle break.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClockOut = async () => {
    setSubmitting(true);
    try {
      await hospitalityApi.clockOut();
      toast.success('Shift completed and work hours logged.');
      setClockOutDialogOpen(false);
      await loadAttendanceData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to clock out.');
    } finally {
      setSubmitting(false);
    }
  };

  const exportCsv = () => {
    const header = ['Date', 'Employee Code', 'Name', 'Role', 'Status', 'Work Minutes', 'Break Minutes'];
    const rows = reports.map((r) => [
      r.date,
      r.employeeCode,
      r.employeeName,
      r.role,
      r.status,
      String(r.totalWorkMinutes ?? 0),
      String(r.totalBreakMinutes ?? 0),
    ]);
    const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hospitality-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isClockedIn = Boolean(myStatus?.session?.isActive);
  const isOnBreak = Boolean(myStatus?.session?.isOnBreak);

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadAttendanceData}>
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-500" />
            Employee Operations, Working Hours &amp; Live Presence
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Real-time hospitality shift check-in, break tracking, live staff roster, and attendance logs.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadAttendanceData} className="gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh Presence
        </Button>
      </div>

      {/* Personal Shift Control Card */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">
              My Operational Shift ({myStatus?.attendance?.date || myStatus?.today || 'Today'})
            </p>
            <p className="text-xs text-muted-foreground">
              {session?.assignedName || 'Staff'} • Code: {session?.accessKey || 'STAFF'}
            </p>
          </div>
          <Badge variant={isClockedIn ? (isOnBreak ? 'secondary' : 'default') : 'outline'}>
            {isClockedIn
              ? isOnBreak
                ? 'ON BREAK'
                : 'CLOCKED IN • ONLINE'
              : myStatus?.attendance?.status || 'OFFLINE'}
          </Badge>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-muted/40 p-3.5">
            <p className="text-xs text-muted-foreground">Total Logged Work</p>
            <p className="text-xl font-bold mt-0.5">{myStatus?.attendance?.totalWorkMinutes ?? 0} mins</p>
          </div>
          <div className="rounded-xl bg-muted/40 p-3.5">
            <p className="text-xs text-muted-foreground">Break Duration</p>
            <p className="text-xl font-bold mt-0.5">{myStatus?.attendance?.totalBreakMinutes ?? 0} mins</p>
          </div>
          <div className="rounded-xl bg-muted/40 p-3.5">
            <p className="text-xs text-muted-foreground">Assigned Desk</p>
            <Input
              value={assignedDesk}
              onChange={(e) => setAssignedDesk(e.target.value)}
              disabled={isClockedIn || readOnly}
              className="mt-1 h-8 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isClockedIn ? (
            <Button onClick={handleClockIn} disabled={submitting} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
              <LogIn className="h-4 w-4" /> Clock In Shift
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={handleToggleBreak} disabled={submitting} className="gap-1.5">
                <Coffee className="h-4 w-4" /> {isOnBreak ? 'Resume Work' : 'Take Break'}
              </Button>
              <Button variant="destructive" onClick={() => setClockOutDialogOpen(true)} disabled={submitting} className="gap-1.5">
                <LogOut className="h-4 w-4" /> Clock Out
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Live Presence Radar */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Clock className="h-4 w-4 text-emerald-500" /> Live Staff Presence Radar
          </h3>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="outline">Active: {livePresence?.totalActive ?? 0}</Badge>
            <Badge variant="outline">Online: {livePresence?.totalOnline ?? 0}</Badge>
            <Badge variant="outline">On Break: {livePresence?.totalOnBreak ?? 0}</Badge>
          </div>
        </div>

        {(livePresence?.presenceList?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No teammates currently clocked in.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {livePresence?.presenceList.map((staff) => (
              <div key={staff.id} className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{staff.employeeName}</p>
                    <p className="text-xs font-mono text-muted-foreground">{staff.employeeCode}</p>
                  </div>
                  <Badge variant={staff.isOnBreak ? 'secondary' : 'default'} className="text-[10px]">
                    {staff.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {staff.assignedDesk} • <span className="uppercase">{staff.role}</span>
                </p>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border">
                  <span>Work: {staff.totalWorkMinutes}m</span>
                  <span>Break: {staff.breakMinutes}m</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Attendance Historical Reports (Authorized Managers/Ops/Finance/Hospitality) */}
      {canViewReports && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Calendar className="h-4 w-4 text-blue-500" /> Team Attendance Reports
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                aria-label="Start Date"
                value={reportStartDate}
                onChange={(e) => setReportStartDate(e.target.value)}
                className="h-8 w-auto text-xs"
              />
              <Input
                type="date"
                aria-label="End Date"
                value={reportEndDate}
                onChange={(e) => setReportEndDate(e.target.value)}
                className="h-8 w-auto text-xs"
              />
              <select
                aria-label="Filter role"
                value={reportFilterRole}
                onChange={(e) => setReportFilterRole(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="ALL">All Roles</option>
                <option value="hospitality">Hospitality</option>
                <option value="operations">Operations</option>
                <option value="finance">Finance</option>
                <option value="admin">Admin</option>
              </select>
              <Button size="sm" variant="outline" onClick={exportCsv} className="h-8 text-xs gap-1">
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/60 text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Staff</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Work / Break</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                      No historical attendance records found.
                    </td>
                  </tr>
                ) : (
                  reports.map((rec) => (
                    <tr key={rec.id} className="hover:bg-muted/30">
                      <td className="py-2.5 px-3 text-xs font-mono">{rec.date}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium">{rec.employeeName}</p>
                        <p className="text-xs font-mono text-muted-foreground">{rec.employeeCode}</p>
                      </td>
                      <td className="py-2.5 px-3 text-xs uppercase">{rec.role}</td>
                      <td className="py-2.5 px-3">
                        <Badge variant="outline" className="text-[10px] gap-1">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" /> {rec.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {rec.totalWorkMinutes}m / {rec.totalBreakMinutes}m break
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog open={clockOutDialogOpen} onOpenChange={setClockOutDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Confirm End of Shift</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Clock out now and finalize your worked minutes and break logs for today?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClockOutDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleClockOut} disabled={submitting}>
              End Shift &amp; Clock Out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default EmployeeAttendanceDesk;
