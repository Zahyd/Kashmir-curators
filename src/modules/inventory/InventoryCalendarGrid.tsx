import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Ban,
  Lock,
  Calendar as CalendarIcon,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { ErrorState } from '@/components/dds/ErrorState';
import { EmptyState } from '@/components/dds/EmptyState';
import { cn } from '@/lib/utils';
import {
  addDaysIso,
  buildDateWindow,
  computeFreeUnits,
  computeOccupancyPct,
  deriveCellStatus,
  formatShortDay,
  getIstTodayIso,
  normalizeCategoryKey,
  normalizeDateKey,
  parseInrNumber,
  type InventoryAllotmentRecord,
  type InventoryCellStatus,
  type InventoryResourceRow,
} from './types';

export interface InventoryCalendarGridProps {
  resources: InventoryResourceRow[];
  allotments: InventoryAllotmentRecord[];
  startDate: string;
  dayCount: 7 | 14 | 30;
  onStartDateChange: (nextIso: string) => void;
  onDayCountChange: (days: 7 | 14 | 30) => void;
  onEditCell?: (resource: InventoryResourceRow, isoDate: string, record: InventoryAllotmentRecord | null) => void;
  onOpenBulkEdit?: (resource?: InventoryResourceRow) => void;
  onRefresh?: () => void;
  isLoading?: boolean;
  isRefreshing?: boolean;
  error?: string | null;
  conflictMessage?: string | null;
  lastSyncedAt?: string | null;
  readOnly?: boolean;
  className?: string;
}

const CELL_STYLES: Record<InventoryCellStatus, string> = {
  AVAILABLE: 'bg-[var(--dds-status-success-bg)] border-[var(--dds-status-success)]/25 text-[var(--dds-status-success)]',
  LIMITED: 'bg-[var(--dds-status-warning-bg)] border-[var(--dds-status-warning)]/30 text-[var(--dds-status-warning)]',
  HELD: 'bg-[var(--dds-status-warning-bg)] border-[var(--dds-status-warning)]/40 text-[var(--dds-status-warning)]',
  RESERVED: 'bg-[var(--dds-status-info-bg)] border-[var(--dds-status-info)]/25 text-[var(--dds-status-info)]',
  BLOCKED: 'bg-[var(--dds-status-neutral-bg)] border-[var(--dds-border-strong)] text-[var(--dds-ink-muted)]',
  SOLD_OUT: 'bg-[var(--dds-status-danger-bg)] border-[var(--dds-status-danger)]/30 text-[var(--dds-status-danger)]',
  UNKNOWN: 'bg-[var(--dds-bg-canvas)] border-dashed border-[var(--dds-border-strong)] text-[var(--dds-ink-muted)]',
};

const BAR_TONES: Record<InventoryCellStatus, string> = {
  AVAILABLE: 'bg-[var(--dds-status-success)]',
  LIMITED: 'bg-[var(--dds-status-warning)]',
  HELD: 'bg-[var(--dds-status-warning)]',
  RESERVED: 'bg-[var(--dds-brand-primary)]',
  BLOCKED: 'bg-[var(--dds-ink-stone)]',
  SOLD_OUT: 'bg-[var(--dds-status-danger)]',
  UNKNOWN: 'bg-transparent',
};

function matchAllotment(
  allotmentMap: Map<string, InventoryAllotmentRecord>,
  resource: InventoryResourceRow,
  isoDate: string
): InventoryAllotmentRecord | null {
  const typeKey = resource.entityType === 'HOUSEBOAT' ? 'HOTEL' : resource.entityType;
  const catKey = resource.roomCategory ? normalizeCategoryKey(resource.roomCategory) : '';
  const specificKey = catKey ? `${typeKey}:${resource.itemId}:${catKey}|${isoDate}` : `${typeKey}:${resource.itemId}|${isoDate}`;
  const fallbackKey = `${typeKey}:${resource.itemId}|${isoDate}`;
  return allotmentMap.get(specificKey) || allotmentMap.get(fallbackKey) || null;
}

export const InventoryCalendarGrid: React.FC<InventoryCalendarGridProps> = ({
  resources,
  allotments,
  startDate,
  dayCount,
  onStartDateChange,
  onDayCountChange,
  onEditCell,
  onOpenBulkEdit,
  onRefresh,
  isLoading = false,
  isRefreshing = false,
  error = null,
  conflictMessage = null,
  lastSyncedAt = null,
  readOnly = false,
  className,
}) => {
  const todayIso = getIstTodayIso();
  const dates = useMemo(() => buildDateWindow(startDate, dayCount), [startDate, dayCount]);
  const [focusCoord, setFocusCoord] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const cellRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const allotmentMap = useMemo(() => {
    const map = new Map<string, InventoryAllotmentRecord>();
    for (const row of allotments) {
      const dateKey = normalizeDateKey(row.allotmentDate);
      const itemId = row.hotelId || row.cabId || row.packageId || row.vendorListingId || '';
      const rawType = String(row.entityType || 'HOTEL').toUpperCase();
      const typeKey = rawType === 'HOUSEBOAT' ? 'HOTEL' : rawType;
      if (row.resourceKey) {
        map.set(`${row.resourceKey}|${dateKey}`, row);
      }
      if (itemId) {
        const cat = row.roomCategoryName ? `:${normalizeCategoryKey(row.roomCategoryName)}` : '';
        map.set(`${typeKey}:${itemId}${cat}|${dateKey}`, row);
      }
    }
    return map;
  }, [allotments]);

  const moveFocus = (nextRow: number, nextCol: number) => {
    const clampedRow = Math.max(0, Math.min(resources.length - 1, nextRow));
    const clampedCol = Math.max(0, Math.min(dates.length - 1, nextCol));
    setFocusCoord({ row: clampedRow, col: clampedCol });
    const btn = cellRefs.current.get(`${clampedRow}:${clampedCol}`);
    btn?.focus();
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    rowIdx: number,
    colIdx: number,
    resource: InventoryResourceRow,
    isoDate: string,
    record: InventoryAllotmentRecord | null
  ) => {
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        moveFocus(rowIdx, colIdx + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        moveFocus(rowIdx, colIdx - 1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        moveFocus(rowIdx + 1, colIdx);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveFocus(rowIdx - 1, colIdx);
        break;
      case 'Home':
        e.preventDefault();
        moveFocus(rowIdx, 0);
        break;
      case 'End':
        e.preventDefault();
        moveFocus(rowIdx, dates.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (!readOnly && onEditCell) {
          e.preventDefault();
          onEditCell(resource, isoDate, record);
        }
        break;
      default:
        break;
    }
  };

  if (isLoading) {
    return <LoadingSkeleton variant="calendar" rows={Math.max(3, Math.min(resources.length || 4, 6))} columns={Math.min(dayCount, 7)} label="Loading availability calendar…" />;
  }

  return (
    <div className={cn('space-y-3', className)}>
      {error && (
        <ErrorState
          title="Could not load inventory allotments"
          message={error}
          onRetry={onRefresh}
          retrying={isRefreshing}
          compact
        />
      )}

      {conflictMessage && (
        <ErrorState
          kind="conflict"
          title="Inventory updated elsewhere"
          message={conflictMessage}
          onRetry={onRefresh}
          retrying={isRefreshing}
          retryLabel="Reload latest"
          compact
        />
      )}

      <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden">
        {/* Calendar Toolbar */}
        <div className="p-3.5 sm:p-4 border-b dds-hairline bg-[var(--dds-bg-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous date window"
                onClick={() => onStartDateChange(addDaysIso(startDate, -dayCount))}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onStartDateChange(todayIso)}
                className="h-8 px-2.5 text-xs font-semibold rounded-lg"
              >
                Today
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next date window"
                onClick={() => onStartDateChange(addDaysIso(startDate, dayCount))}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[var(--dds-ink-primary)] px-2">
              <CalendarIcon className="w-3.5 h-3.5 text-[var(--dds-ink-muted)]" aria-hidden="true" />
              <span>
                {formatShortDay(dates[0]).day} {formatShortDay(dates[0]).month} –{' '}
                {formatShortDay(dates[dates.length - 1]).day} {formatShortDay(dates[dates.length - 1]).month}
              </span>
            </div>

            <div role="group" aria-label="Calendar window length" className="inline-flex rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-0.5">
              {([7, 14, 30] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={dayCount === n}
                  onClick={() => onDayCountChange(n)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-semibold dds-transition-fast dds-focus-ring',
                    dayCount === n
                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                      : 'text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
                  )}
                >
                  {n}d
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastSyncedAt && (
              <span className="text-[11px] font-mono text-[var(--dds-ink-muted)]">
                Synced {new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
            {onRefresh && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="h-9 rounded-xl dds-hairline bg-[var(--dds-bg-surface)] text-xs gap-1.5"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
                <span>Refresh</span>
              </Button>
            )}
            {!readOnly && onOpenBulkEdit && (
              <Button
                type="button"
                size="sm"
                onClick={() => onOpenBulkEdit(undefined)}
                className="h-9 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bulk edit</span>
              </Button>
            )}
          </div>
        </div>

        {/* Legend (strictly semantic, zero fake live dots) */}
        <div className="px-4 py-2 border-b dds-hairline flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--dds-ink-muted)] bg-[var(--dds-bg-surface)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--dds-status-success-bg)] border border-[var(--dds-status-success)]/40" aria-hidden="true" />
            Available
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--dds-status-warning-bg)] border border-[var(--dds-status-warning)]/40" aria-hidden="true" />
            Limited / Held
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--dds-status-danger-bg)] border border-[var(--dds-status-danger)]/40" aria-hidden="true" />
            Sold out
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--dds-status-neutral-bg)] border border-[var(--dds-border-strong)]" aria-hidden="true" />
            Blocked
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm border border-dashed border-[var(--dds-border-strong)]" aria-hidden="true" />
            No allotment set (on request)
          </span>
        </div>

        {resources.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No room categories or assets to display"
              description="Add a property, room category, vehicle, or listing first to publish date-based inventory allotments."
            />
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Keyboard-Navigable Matrix */}
            <div className="hidden md:block overflow-x-auto">
              <div role="grid" aria-label="Availability and capacity matrix" className="min-w-[780px]">
                <div
                  role="row"
                  className="grid border-b dds-hairline bg-[var(--dds-bg-subtle)]"
                  style={{ gridTemplateColumns: `220px repeat(${dates.length}, minmax(88px, 1fr))` }}
                >
                  <div
                    role="columnheader"
                    className="sticky left-0 z-10 bg-[var(--dds-bg-subtle)] border-r dds-hairline px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]"
                  >
                    Category / Asset
                  </div>
                  {dates.map((iso) => {
                    const { weekday, day, month } = formatShortDay(iso);
                    const isToday = iso === todayIso;
                    return (
                      <div
                        key={iso}
                        role="columnheader"
                        className={cn(
                          'px-2 py-2 text-center border-r dds-hairline last:border-r-0',
                          isToday && 'bg-[var(--dds-brand-primary-soft)]'
                        )}
                      >
                        <span className="block text-[10px] font-semibold uppercase text-[var(--dds-ink-muted)]">
                          {weekday}
                        </span>
                        <span className={cn('block text-xs font-mono font-bold dds-tabular', isToday ? 'text-[var(--dds-brand-primary)]' : 'text-[var(--dds-ink-primary)]')}>
                          {day} {month}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {resources.map((resource, rowIdx) => {
                  const rowRecords = dates.map((d) => matchAllotment(allotmentMap, resource, d));
                  const configuredCount = rowRecords.filter(Boolean).length;
                  const blockedCount = rowRecords.filter((r) => r?.isBlocked).length;
                  const avgOcc = (() => {
                    const pcts = rowRecords.map((r) => computeOccupancyPct(r)).filter((p): p is number => p !== null);
                    if (!pcts.length) return null;
                    return Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
                  })();

                  return (
                    <div
                      key={resource.rowKey}
                      role="row"
                      className="grid border-b dds-hairline last:border-b-0 hover:bg-[var(--dds-bg-subtle)]/40 dds-transition-fast"
                      style={{ gridTemplateColumns: `220px repeat(${dates.length}, minmax(88px, 1fr))` }}
                    >
                      <div
                        role="rowheader"
                        className="sticky left-0 z-10 bg-[var(--dds-bg-surface)] border-r dds-hairline px-4 py-3 flex flex-col justify-between gap-1.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate" title={resource.title}>
                            {resource.title}
                          </p>
                          {resource.subtitle && (
                            <p className="text-[11px] text-[var(--dds-ink-muted)] truncate">
                              {resource.subtitle}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-[var(--dds-ink-muted)]">
                          <span>{configuredCount}/{dates.length}d set</span>
                          {avgOcc !== null && <span>· {avgOcc}% occ</span>}
                          {blockedCount > 0 && <span className="text-[var(--dds-status-danger)]">· {blockedCount} blk</span>}
                        </div>
                        {!readOnly && onOpenBulkEdit && (
                          <button
                            type="button"
                            onClick={() => onOpenBulkEdit(resource)}
                            className="text-left text-[11px] font-semibold text-[var(--dds-brand-primary)] hover:underline dds-focus-ring rounded w-fit"
                          >
                            Edit range
                          </button>
                        )}
                      </div>

                      {dates.map((iso, colIdx) => {
                        const record = rowRecords[colIdx];
                        const status = deriveCellStatus(record);
                        const free = computeFreeUnits(record);
                        const occPct = computeOccupancyPct(record);
                        const rate = parseInrNumber(record?.netRate ?? record?.retailRate);
                        const isFocused = focusCoord.row === rowIdx && focusCoord.col === colIdx;
                        const ariaLabel = record
                          ? `${resource.title}, ${iso}, ${record.isBlocked ? 'blocked' : `${free} of ${record.totalUnits} free`}${record.heldUnits ? `, ${record.heldUnits} held` : ''}${rate !== null ? `, ₹${rate}` : ''}`
                          : `${resource.title}, ${iso}, no allotment configured`;

                        return (
                          <div key={iso} role="gridcell" className="p-1.5 border-r dds-hairline last:border-r-0">
                            <button
                              ref={(el) => {
                                cellRefs.current.set(`${rowIdx}:${colIdx}`, el);
                              }}
                              type="button"
                              tabIndex={isFocused ? 0 : -1}
                              aria-label={ariaLabel}
                              disabled={readOnly}
                              onFocus={() => setFocusCoord({ row: rowIdx, col: colIdx })}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx, resource, iso, record)}
                              onClick={() => onEditCell?.(resource, iso, record)}
                              className={cn(
                                'w-full h-full min-h-[72px] rounded-xl border p-2 text-left flex flex-col justify-between gap-1 dds-transition-fast dds-focus-ring',
                                CELL_STYLES[status],
                                !readOnly && 'hover:brightness-[0.97] cursor-pointer',
                                readOnly && 'cursor-default'
                              )}
                            >
                              {!record ? (
                                <div className="my-auto text-center">
                                  <span className="block text-[10px] font-medium">—</span>
                                  <span className="block text-[10px] opacity-80">On req.</span>
                                </div>
                              ) : record.isBlocked ? (
                                <div className="my-auto text-center space-y-0.5">
                                  <Ban className="w-3.5 h-3.5 mx-auto opacity-80" aria-hidden="true" />
                                  <span className="block text-[10px] font-semibold">Blocked</span>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-mono font-bold dds-tabular">
                                      {free}/{record.totalUnits}
                                    </span>
                                    {record.heldUnits > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-mono" title={`${record.heldUnits} held`}>
                                        <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                        {record.heldUnits}
                                      </span>
                                    )}
                                  </div>

                                  {rate !== null && (
                                    <span className="text-[10px] font-mono dds-tabular opacity-90 truncate">
                                      ₹{rate.toLocaleString('en-IN')}
                                    </span>
                                  )}

                                  {occPct !== null && (
                                    <div className="h-1 w-full rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                                      <div
                                        className={cn('h-full rounded-full transition-[width] duration-200', BAR_TONES[status])}
                                        style={{ width: `${occPct}%` }}
                                      />
                                    </div>
                                  )}
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mobile Card View (< md) */}
            <div className="md:hidden divide-y divide-[var(--dds-border-subtle)]">
              {resources.map((resource) => (
                <div key={resource.rowKey} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--dds-ink-primary)] truncate">
                        {resource.title}
                      </p>
                      {resource.subtitle && (
                        <p className="text-xs text-[var(--dds-ink-muted)] truncate">{resource.subtitle}</p>
                      )}
                    </div>
                    {!readOnly && onOpenBulkEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenBulkEdit(resource)}
                        className="h-8 px-2.5 text-xs rounded-lg dds-hairline shrink-0"
                      >
                        Bulk edit
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {dates.slice(0, 8).map((iso) => {
                      const record = matchAllotment(allotmentMap, resource, iso);
                      const status = deriveCellStatus(record);
                      const free = computeFreeUnits(record);
                      const { weekday, day, month } = formatShortDay(iso);
                      return (
                        <button
                          key={iso}
                          type="button"
                          disabled={readOnly}
                          onClick={() => onEditCell?.(resource, iso, record)}
                          className={cn(
                            'rounded-xl border p-2.5 text-left space-y-1 dds-focus-ring min-h-[60px]',
                            CELL_STYLES[status]
                          )}
                        >
                          <span className="block text-[10px] font-mono font-semibold opacity-80">
                            {weekday} {day} {month}
                          </span>
                          <span className="block text-xs font-mono font-bold dds-tabular">
                            {!record
                              ? 'Not set'
                              : record.isBlocked
                                ? 'Blocked'
                                : `${free}/${record.totalUnits} free`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
