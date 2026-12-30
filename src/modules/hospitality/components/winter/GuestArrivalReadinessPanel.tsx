import React from 'react';
import {
  AlertTriangle,
  BedDouble,
  CheckCircle2,
  Droplets,
  Flame,
  Fuel,
  HelpCircle,
  Sailboat,
  Snowflake,
  ThermometerSnowflake,
  TreePine,
  Zap,
  ShieldAlert,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatIstDateTime } from '../../utils/istDate';
import type { HotelRoomRecord, WinterOpsLogRecord } from '../../types/hospitality';

export interface GuestArrivalReadinessPanelProps {
  latestLog: WinterOpsLogRecord | null;
  rooms?: HotelRoomRecord[];
  propertyName?: string;
  compact?: boolean;
  onOpenWinterOps?: () => void;
  className?: string;
}

type CheckState = 'ready' | 'warning' | 'risk' | 'missing';

interface ReadinessCheckItem {
  key: string;
  label: string;
  value: string;
  detail: string;
  state: CheckState;
  Icon: React.ComponentType<{ className?: string }>;
}

const STATE_CLASSES: Record<CheckState, string> = {
  ready: 'border-[var(--ws-ok-ink)]/20 bg-[var(--ws-ok-bg)]/55 text-[var(--ws-ok-ink)]',
  warning: 'border-[var(--ws-gold)]/40 bg-[var(--ws-gold-soft)]/70 text-[var(--ws-gold-ink)]',
  risk: 'border-[var(--ws-err-ink)]/30 bg-[var(--ws-err-bg)]/70 text-[var(--ws-err-ink)]',
  missing: 'border-dashed border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)]/55 text-[var(--ws-ink-muted)]',
};

const STATE_TAG: Record<CheckState, string> = {
  ready: 'Verified OK',
  warning: 'Monitor',
  risk: 'Action Needed',
  missing: 'Not reported',
};

/**
 * Distinctive Kashmir-specific Guest Arrival Readiness evaluation built strictly
 * from verified WinterOpsCockpit logs and live physical room status.
 * Missing telemetry is explicitly marked "Not reported" — never invented as safe.
 */
export const GuestArrivalReadinessPanel: React.FC<GuestArrivalReadinessPanelProps> = ({
  latestLog,
  rooms = [],
  propertyName,
  compact = false,
  onOpenWinterOps,
  className,
}) => {
  const dirtyCount = rooms.filter((r) => r.housekeeping === 'DIRTY').length;
  const readyCount = rooms.filter(
    (r) => r.status === 'AVAILABLE' && ['CLEAN', 'INSPECTED'].includes(r.housekeeping)
  ).length;
  const maintCount = rooms.filter((r) => r.status === 'MAINTENANCE').length;

  const checks: ReadinessCheckItem[] = [
    {
      key: 'rooms',
      label: 'Room Preparation',
      value: rooms.length > 0 ? `${readyCount} clean / ${dirtyCount} dirty` : 'No room matrix',
      detail:
        rooms.length === 0
          ? 'No physical rooms loaded for this scope.'
          : maintCount > 0
            ? `${maintCount} blocked for maintenance`
            : `${rooms.length} physical rooms tracked`,
      state:
        rooms.length === 0
          ? 'missing'
          : maintCount > 0 || dirtyCount >= 3
            ? 'warning'
            : dirtyCount > 0
              ? 'warning'
              : 'ready',
      Icon: BedDouble,
    },
    {
      key: 'bukhari',
      label: 'Bukhari Heating',
      value: latestLog?.bukhariStatus || 'Not reported',
      detail: latestLog?.bukhariStatus
        ? 'Latest duty log entry'
        : 'Log Bukhari operational status in Winter Ops',
      state: !latestLog?.bukhariStatus
        ? 'missing'
        : latestLog.bukhariStatus === 'OPERATIONAL'
          ? 'ready'
          : latestLog.bukhariStatus === 'FUEL_LOW'
            ? 'warning'
            : 'risk',
      Icon: Flame,
    },
    {
      key: 'heatingFuel',
      label: 'Heating Fuel Level',
      value: latestLog?.heatingFuelLevel || 'Not reported',
      detail: latestLog?.heatingFuelLevel
        ? 'Reported by property team'
        : 'Field not recorded by current telemetry log',
      state: !latestLog?.heatingFuelLevel
        ? 'missing'
        : ['LOW', 'EMPTY', 'CRITICAL'].some((s) => latestLog.heatingFuelLevel!.toUpperCase().includes(s))
          ? 'risk'
          : 'ready',
      Icon: Flame,
    },
    {
      key: 'firewood',
      label: 'Firewood Stock',
      value:
        latestLog && typeof latestLog.firewoodStockDays === 'number'
          ? `${latestLog.firewoodStockDays} days`
          : 'Not reported',
      detail:
        latestLog && typeof latestLog.firewoodStockDays === 'number'
          ? latestLog.firewoodStockDays < 3
            ? 'Low reserve — schedule restock'
            : 'Stock recorded in shift log'
          : 'Awaiting firewood inventory log',
      state:
        !latestLog || typeof latestLog.firewoodStockDays !== 'number'
          ? 'missing'
          : latestLog.firewoodStockDays < 2
            ? 'risk'
            : latestLog.firewoodStockDays < 5
              ? 'warning'
              : 'ready',
      Icon: TreePine,
    },
    {
      key: 'generator',
      label: 'Generator Backup',
      value: latestLog
        ? `${latestLog.generatorStatus || 'Unknown'} · ${typeof latestLog.generatorFuelPct === 'number' ? `${latestLog.generatorFuelPct}%` : '—'}`
        : 'Not reported',
      detail: latestLog
        ? typeof latestLog.generatorFuelPct === 'number' && latestLog.generatorFuelPct < 30
          ? 'DG diesel below 30% threshold'
          : 'Backup generator readiness'
        : 'Awaiting DG status log',
      state: !latestLog
        ? 'missing'
        : typeof latestLog.generatorFuelPct === 'number' && latestLog.generatorFuelPct < 25
          ? 'risk'
          : (typeof latestLog.generatorFuelPct === 'number' && latestLog.generatorFuelPct < 50) ||
              latestLog.generatorStatus === 'FAULT'
            ? 'warning'
            : 'ready',
      Icon: Fuel,
    },
    {
      key: 'grid',
      label: 'Grid Power Supply',
      value: latestLog?.gridPowerStatus || 'Not reported',
      detail: latestLog?.gridPowerStatus ? 'Mains feeder status' : 'Not logged yet',
      state: !latestLog?.gridPowerStatus
        ? 'missing'
        : latestLog.gridPowerStatus === 'LIVE'
          ? 'ready'
          : 'warning',
      Icon: Zap,
    },
    {
      key: 'boiler',
      label: 'Boiler Hot Water',
      value: latestLog?.boilerHotWater || 'Not reported',
      detail: latestLog?.boilerHotWater ? 'Guest bathroom supply' : 'Not logged yet',
      state: !latestLog?.boilerHotWater
        ? 'missing'
        : latestLog.boilerHotWater === 'ACTIVE'
          ? 'ready'
          : latestLog.boilerHotWater === 'REHEATING'
            ? 'warning'
            : 'risk',
      Icon: Droplets,
    },
    {
      key: 'freeze',
      label: 'Frozen-Pipe Alerts',
      value:
        latestLog && typeof latestLog.pipeFreezeAlert === 'boolean'
          ? latestLog.pipeFreezeAlert
            ? 'Alert Active'
            : 'None reported'
          : 'Not reported',
      detail:
        latestLog && typeof latestLog.pipeFreezeAlert === 'boolean'
          ? 'Reported in latest inspection'
          : 'Freeze sensor / manual check not persisted in log',
      state:
        !latestLog || typeof latestLog.pipeFreezeAlert !== 'boolean'
          ? 'missing'
          : latestLog.pipeFreezeAlert
            ? 'risk'
            : 'ready',
      Icon: ThermometerSnowflake,
    },
    {
      key: 'snow',
      label: 'Snow & Road Clearance',
      value: latestLog?.snowRoadClearance || 'Not reported',
      detail: latestLog?.snowRoadClearance ? 'Property approach road' : 'Not logged yet',
      state: !latestLog?.snowRoadClearance
        ? 'missing'
        : latestLog.snowRoadClearance === 'CLEAR'
          ? 'ready'
          : latestLog.snowRoadClearance === 'BLOCKED'
            ? 'risk'
            : 'warning',
      Icon: Snowflake,
    },
    {
      key: 'ghat',
      label: 'Shikara Ghat Access',
      value: latestLog?.shikaraGhatStatus || 'Not reported',
      detail: latestLog?.shikaraGhatStatus ? 'Houseboat boarding ghat' : 'Applicable to lake properties',
      state: !latestLog?.shikaraGhatStatus
        ? 'missing'
        : latestLog.shikaraGhatStatus === 'OPEN'
          ? 'ready'
          : latestLog.shikaraGhatStatus === 'CLOSED'
            ? 'risk'
            : 'warning',
      Icon: Sailboat,
    },
  ];

  const riskCount = checks.filter((c) => c.state === 'risk').length;
  const warningCount = checks.filter((c) => c.state === 'warning').length;
  const missingCount = checks.filter((c) => c.state === 'missing').length;
  const displayChecks = compact ? checks.slice(0, 6) : checks;

  return (
    <section
      aria-label="Kashmir Guest Arrival Readiness"
      className={cn('hosp-panel overflow-hidden', className)}
    >
      <div className="hosp-hero-band px-4 sm:px-5 py-3.5 relative flex flex-wrap items-center justify-between gap-3">
        <div className="hosp-gold-rule h-[2px] absolute inset-x-0 bottom-0" aria-hidden="true" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Snowflake className="h-4 w-4 text-[#F0CF8F] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#F8F9F6] tracking-tight">
              Guest Arrival Readiness
            </h3>
            {propertyName && (
              <span className="text-[11px] text-[#F8F9F6]/70 truncate">· {propertyName}</span>
            )}
          </div>
          <p className="text-[11px] text-[#F8F9F6]/70 mt-0.5 ws-num">
            {latestLog?.createdAt
              ? `Verified log: ${formatIstDateTime(latestLog.verifiedAt || latestLog.createdAt)} IST · By ${latestLog.updatedBy || latestLog.loggedBy || 'Duty Manager'}${latestLog.expiresAt ? ` · Valid until ${formatIstDateTime(latestLog.expiresAt)} IST` : ''}`
              : 'No winter operations shift log recorded for this scope yet.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {latestLog?.isStale && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/30 text-amber-100 border border-amber-300/40">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Stale — re-verify
            </span>
          )}
          {riskCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-500/25 text-red-100 border border-red-300/30 ws-num">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {riskCount} risk
            </span>
          )}
          {warningCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#D4A052]/25 text-[#FDE68A] border border-[#D4A052]/40 ws-num">
              {warningCount} warning
            </span>
          )}
          {missingCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/10 text-[#F8F9F6]/85 border border-white/20 ws-num">
              {missingCount} missing
            </span>
          )}
          {onOpenWinterOps && (
            <button
              type="button"
              onClick={onOpenWinterOps}
              className="text-[11px] font-semibold text-[#F0CF8F] hover:underline ml-1"
            >
              Open Winter Ops →
            </button>
          )}
        </div>
      </div>

      <div className={cn('p-4 grid gap-2.5', compact ? 'grid-cols-2 md:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5')}>
        {displayChecks.map((check) => {
          const Icon = check.Icon;
          const StateIcon =
            check.state === 'ready'
              ? CheckCircle2
              : check.state === 'missing'
                ? HelpCircle
                : AlertTriangle;
          return (
            <div
              key={check.key}
              className={cn('rounded-xl border p-3 space-y-1.5', STATE_CLASSES[check.state])}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ws-ink-soft)] truncate">
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{check.label}</span>
                </span>
                <StateIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-xs sm:text-sm font-semibold ws-num truncate">{check.value}</p>
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="opacity-80 truncate">{STATE_TAG[check.state]}</span>
              </div>
              {!compact && (
                <p className="text-[10px] opacity-80 leading-snug">{check.detail}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-4 py-2.5 border-t border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/45 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ws-ink-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--ws-gold-ink)]" aria-hidden="true" />
          Advisory telemetry only — operational checks do not guarantee weather, road, or structural safety.
        </span>
        {latestLog?.notes && (
          <span className="truncate max-w-md italic">“{latestLog.notes}”</span>
        )}
      </div>
    </section>
  );
};
