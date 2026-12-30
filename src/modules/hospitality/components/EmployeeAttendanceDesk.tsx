import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Clock,
  Coffee,
  LogIn,
  LogOut,
  RefreshCw,
  Download,
  CheckCircle2,
  Calendar,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { downloadCsvFile } from '@/lib/csvUtils';
import { canViewTeamAttendanceReports, isHospitalityReadOnly } from '@/lib/rbac';
import {
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { formatIstTime, getIstTodayIso } from '../utils/istDate';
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
  const [assignedDesk, setAssignedDesk] = useState(session?.designation || 'Central Hospitality Desk');
  const [reportFilterRole, setReportFilterRole] = useState('ALL');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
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
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load staff attendance telemetry.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to clock in.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to toggle break.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to clock out.');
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
    downloadCsvFile(`hospitality-attendance-${getIstTodayIso()}.csv`, header, rows);
  };

  const isClockedIn = Boolean(myStatus?.session?.isActive);
  const isOnBreak = Boolean(myStatus?.session?.isOnBreak);
  const workMins = myStatus?.attendance?.totalWorkMinutes ?? 0;
  const breakMins = myStatus?.attendance?.totalBreakMinutes ?? 0;
  const shiftTotalMins = Math.max(1, workMins + breakMins);
  const workPct = workMins > 0 ? Math.min(100, Math.round((workMins / shiftTotalMins) * 100)) : 0;
  const breakPct = breakMins > 0 ? Math.min(100 - workPct, Math.round((breakMins / shiftTotalMins) * 100)) : 0;

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadAttendanceData} preservedData={Boolean(myStatus || livePresence)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Users className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Employee Operations, Working Hours &amp; Live Presence
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Shift timeline, break duration tracking, authorized live presence, and CSV attendance exports.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={loadAttendanceData} className="gap-1.5 h-9 rounded-xl text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh Presence
        </Button>
      </div>

      {/* Personal Shift Control & Timeline Card */}
      <div className="hosp-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--ws-ink)]">
              My Operational Shift ({myStatus?.attendance?.date || myStatus?.today || getIstTodayIso()})
            </p>
            <p className="text-xs text-[var(--ws-ink-muted)] ws-num">
              {session?.assignedName || 'Staff'} • Code: {session?.accessKey || 'STAFF'}
              {myStatus?.attendance?.firstLoginAt ? ` • First Clock-In: ${formatIstTime(myStatus.attendance.firstLoginAt)} IST` : ''}
            </p>
          </div>
          <HospStatusPill
            label={
              isClockedIn
                ? isOnBreak
                  ? 'ON BREAK'
                  : 'CLOCKED IN • ONLINE'
                : myStatus?.attendance?.status || 'OFFLINE'
            }
            tone={isClockedIn ? (isOnBreak ? 'warning' : 'success') : 'neutral'}
          />
        </div>

        {/* Visual Shift Ratio Timeline */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full rounded-full bg-[var(--ws-surface-tint)] overflow-hidden flex">
            {workPct > 0 && <div className="h-full bg-[var(--ws-pine)] transition-[width]" style={{ width: `${workPct}%` }} />}
            {breakPct > 0 && <div className="h-full bg-[var(--ws-gold)] transition-[width]" style={{ width: `${breakPct}%` }} />}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)] ws-num">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--ws-pine)]" /> Active work: {workMins}m
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--ws-gold)]" /> Breaks: {breakMins}m
            </span>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3.5">
            <p className="text-xs text-[var(--ws-ink-muted)]">Total Logged Work</p>
            <p className="ws-display text-2xl font-semibold mt-0.5 ws-num">{workMins} mins</p>
          </div>
          <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3.5">
            <p className="text-xs text-[var(--ws-ink-muted)]">Break Duration</p>
            <p className="ws-display text-2xl font-semibold mt-0.5 ws-num">{breakMins} mins</p>
          </div>
          <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3.5">
            <p className="text-xs text-[var(--ws-ink-muted)]">Assigned Desk</p>
            <Input value={assignedDesk} onChange={(e) => setAssignedDesk(e.target.value)} disabled={isClockedIn || readOnly} className="mt-1 h-8 text-xs rounded-lg bg-[var(--ws-surface)]" />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isClockedIn ? (
            <Button onClick={handleClockIn} disabled={submitting} className="gap-1.5 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]">
              <LogIn className="h-4 w-4" /> Clock In Shift
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={handleToggleBreak} disabled={submitting} className="gap-1.5 rounded-xl">
                <Coffee className="h-4 w-4" /> {isOnBreak ? 'Resume Work' : 'Take Break'}
              </Button>
              <Button variant="destructive" onClick={() => setClockOutDialogOpen(true)} disabled={submitting} className="gap-1.5 rounded-xl">
                <LogOut className="h-4 w-4" /> Clock Out
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Live Presence Radar */}
      <div className="hosp-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold flex items-center gap-2 text-[var(--ws-ink)]">
            <Clock className="h-4 w-4 text-[var(--ws-accent-ink)]" aria-hidden="true" /> Live Staff Presence Radar
          </h3>
          <div className="flex items-center gap-2 text-xs ws-num">
            <Badge variant="outline">Active: {livePresence?.totalActive ?? 0}</Badge>
            <Badge variant="outline">Online: {livePresence?.totalOnline ?? 0}</Badge>
            <Badge variant="outline">On Break: {livePresence?.totalOnBreak ?? 0}</Badge>
          </div>
        </div>

        {(livePresence?.presenceList?.length ?? 0) === 0 ? (
          <p className="text-sm text-[var(--ws-ink-muted)] py-6 text-center">
            No teammates currently clocked in.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {livePresence?.presenceList.map((staff) => (
              <div key={staff.id} className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/40 p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[var(--ws-ink)] truncate">{staff.employeeName}</p>
                    <p className="text-xs font-mono text-[var(--ws-ink-muted)]">{staff.employeeCode}</p>
                  </div>
                  <HospStatusPill label={staff.status} tone={staff.isOnBreak ? 'warning' : 'success'} />
                </div>
                <p className="text-xs text-[var(--ws-ink-muted)] truncate">
                  {staff.assignedDesk} • <span className="uppercase">{staff.role}</span>
                </p>
                <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)] pt-1.5 border-t border-[var(--ws-border)] ws-num">
                  <span>Work: {staff.totalWorkMinutes}m · Break: {staff.breakMinutes}m</span>
                  <span>In: {formatIstTime(staff.loginAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical Reports */}
      {canViewReports && (
        <div className="hosp-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold flex items-center gap-2 text-[var(--ws-ink)]">
              <Calendar className="h-4 w-4 text-[var(--ws-info-ink)]" aria-hidden="true" /> Team Attendance Reports
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="date" aria-label="Start Date" value={reportStartDate} onChange={(e) => setReportStartDate(e.target.value)} className="h-8 w-auto text-xs rounded-lg" />
              <Input type="date" aria-label="End Date" value={reportEndDate} onChange={(e) => setReportEndDate(e.target.value)} className="h-8 w-auto text-xs rounded-lg" />
              <select aria-label="Filter role" value={reportFilterRole} onChange={(e) => setReportFilterRole(e.target.value)} className="h-8 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="ALL">All Roles</option>
                <option value="hospitality">Hospitality</option>
                <option value="operations">Operations</option>
                <option value="finance">Finance</option>
                <option value="admin">Admin</option>
              </select>
              <Button size="sm" variant="outline" onClick={exportCsv} className="h-8 text-xs gap-1 rounded-lg">
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto hosp-scroll-thin">
            <table className="w-full text-sm text-left hosp-table">
              <thead>
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Staff</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Work / Break</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-border)]">
                {reports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--ws-ink-muted)]">
                      No historical attendance records found.
                    </td>
                  </tr>
                ) : (
                  reports.map((rec) => (
                    <tr key={rec.id}>
                      <td className="py-2.5 px-3 text-xs font-mono ws-num">{rec.date}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-[var(--ws-ink)]">{rec.employeeName}</p>
                        <p className="text-xs font-mono text-[var(--ws-ink-muted)]">{rec.employeeCode}</p>
                      </td>
                      <td className="py-2.5 px-3 text-xs uppercase">{rec.role}</td>
                      <td className="py-2.5 px-3">
                        <Badge variant="outline" className="text-[10px] gap-1">
                          <CheckCircle2 className="h-3 w-3 text-[var(--ws-ok-ink)]" /> {rec.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-xs ws-num">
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
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Confirm End of Shift</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Clock out now and finalize your worked minutes and break logs for today?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClockOutDialogOpen(false)}>Cancel</Button>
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
