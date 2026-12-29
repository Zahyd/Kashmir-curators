import React, { useState } from 'react';
import { Minus, Plus, Check, Ban, Loader2, Calendar } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/dds/ErrorState';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { EmptyState } from '@/components/dds/EmptyState';
import { cn } from '@/lib/utils';
import {
  getIstTodayIso,
  getIstTomorrowIso,
  normalizeCategoryKey,
  normalizeDateKey,
  parseInrNumber,
  type InventoryAllotmentRecord,
  type InventoryResourceRow,
  type SaveAllotmentPayload,
} from './types';

interface DayDraft {
  totalUnits: number;
  netRate: string;
  isBlocked: boolean;
}

export interface QuickUpdatePanelProps {
  resources: InventoryResourceRow[];
  allotments: InventoryAllotmentRecord[];
  onSave: (payload: SaveAllotmentPayload) => Promise<unknown>;
  isLoading?: boolean;
  onRefresh?: () => void;
  className?: string;
}

function findRecord(
  allotments: InventoryAllotmentRecord[],
  resource: InventoryResourceRow,
  isoDate: string
): InventoryAllotmentRecord | null {
  const typeKey = resource.entityType === 'HOUSEBOAT' ? 'HOTEL' : resource.entityType;
  const catKey = resource.roomCategory ? normalizeCategoryKey(resource.roomCategory) : '';
  return (
    allotments.find((row) => {
      if (normalizeDateKey(row.allotmentDate) !== isoDate) return false;
      const itemId = row.hotelId || row.cabId || row.packageId || row.vendorListingId || '';
      const rowType = String(row.entityType || '').toUpperCase() === 'HOUSEBOAT' ? 'HOTEL' : String(row.entityType || '').toUpperCase();
      if (itemId !== resource.itemId || rowType !== typeKey) return false;
      if (!catKey) return true;
      return normalizeCategoryKey(row.roomCategoryName) === catKey;
    }) || null
  );
}

/**
 * Simplified mobile-first quick update interface allowing suppliers to update
 * today's and tomorrow's inventory in just a couple of taps.
 */
export const QuickUpdatePanel: React.FC<QuickUpdatePanelProps> = ({
  resources,
  allotments,
  onSave,
  isLoading = false,
  onRefresh,
  className,
}) => {
  const todayIso = getIstTodayIso();
  const tomorrowIso = getIstTomorrowIso();
  const [drafts, setDrafts] = useState<Record<string, DayDraft>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, { message: string; isConflict?: boolean }>>({});

  if (isLoading) {
    return <LoadingSkeleton variant="mobile-quick" rows={3} label="Loading today and tomorrow availability…" />;
  }

  if (resources.length === 0) {
    return (
      <EmptyState
        icon={<Calendar className="w-5 h-5" aria-hidden="true" />}
        title="No assets ready for quick update"
        description="Add a property, room type, cab, or listing first. Once listed, update today and tomorrow availability here in one tap."
      />
    );
  }

  const getDraft = (resource: InventoryResourceRow, isoDate: string): DayDraft => {
    const key = `${resource.rowKey}|${isoDate}`;
    if (drafts[key]) return drafts[key];
    const existing = findRecord(allotments, resource, isoDate);
    return {
      totalUnits: existing?.totalUnits ?? resource.defaultTotalUnits ?? 0,
      netRate:
        parseInrNumber(existing?.netRate) !== null
          ? String(parseInrNumber(existing?.netRate))
          : resource.defaultRate != null
            ? String(resource.defaultRate)
            : '',
      isBlocked: Boolean(existing?.isBlocked),
    };
  };

  const patchDraft = (resource: InventoryResourceRow, isoDate: string, patch: Partial<DayDraft>) => {
    const key = `${resource.rowKey}|${isoDate}`;
    const current = getDraft(resource, isoDate);
    setDrafts((prev) => ({ ...prev, [key]: { ...current, ...patch } }));
    setSavedKey((prev) => (prev === key ? null : prev));
    setRowErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const saveDay = async (resource: InventoryResourceRow, isoDate: string) => {
    const key = `${resource.rowKey}|${isoDate}`;
    const draft = getDraft(resource, isoDate);
    const rate = draft.netRate.trim() !== '' ? Number(draft.netRate) : null;
    if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
      setRowErrors((prev) => ({ ...prev, [key]: { message: 'Enter a valid non-negative rate.' } }));
      return;
    }

    setSavingKey(key);
    try {
      await onSave({
        entityType: resource.entityType,
        itemId: resource.itemId,
        roomCategory: resource.roomCategory || undefined,
        startDate: isoDate,
        endDate: isoDate,
        totalUnits: Math.max(0, Math.floor(draft.totalUnits)),
        netRate: rate,
        isBlocked: draft.isBlocked,
      });
      setSavedKey(key);
      setRowErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch (err: unknown) {
      const e = err as { message?: string; status?: number; isConflict?: boolean };
      setRowErrors((prev) => ({
        ...prev,
        [key]: {
          message: e?.message || 'Could not save update. Please try again.',
          isConflict: e?.status === 409 || Boolean(e?.isConflict),
        },
      }));
    } finally {
      setSavingKey(null);
    }
  };

  const days = [
    { label: 'Today', iso: todayIso },
    { label: 'Tomorrow', iso: tomorrowIso },
  ];

  return (
    <div className={cn('space-y-4', className)}>
      {resources.map((resource) => (
        <section
          key={resource.rowKey}
          aria-label={`Quick update for ${resource.title}`}
          className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] truncate">
                {resource.title}
              </h3>
              {resource.subtitle && (
                <p className="text-xs text-[var(--dds-ink-muted)] truncate">{resource.subtitle}</p>
              )}
            </div>
            <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-muted)] border dds-hairline">
              {resource.entityType}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {days.map(({ label, iso }) => {
              const key = `${resource.rowKey}|${iso}`;
              const existing = findRecord(allotments, resource, iso);
              const draft = getDraft(resource, iso);
              const booked = existing?.bookedUnits ?? 0;
              const held = existing?.heldUnits ?? 0;
              const freeAfterSave = draft.isBlocked ? 0 : Math.max(0, draft.totalUnits - booked - held);
              const rowErr = rowErrors[key];
              const isSaving = savingKey === key;
              const isSaved = savedKey === key;

              return (
                <div
                  key={iso}
                  className={cn(
                    'rounded-2xl border p-3.5 space-y-3',
                    draft.isBlocked
                      ? 'border-[var(--dds-border-strong)] bg-[var(--dds-status-neutral-bg)]'
                      : 'dds-hairline bg-[var(--dds-bg-canvas)]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--dds-ink-primary)]">{label}</p>
                      <p className="text-[11px] font-mono text-[var(--dds-ink-muted)]">{iso}</p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={draft.isBlocked}
                      onClick={() => patchDraft(resource, iso, { isBlocked: !draft.isBlocked })}
                      className={cn(
                        'min-h-[36px] px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1 dds-transition-fast dds-focus-ring',
                        draft.isBlocked
                          ? 'bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-[var(--dds-status-danger)]/30'
                          : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                      )}
                    >
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{draft.isBlocked ? 'Blocked' : 'Block day'}</span>
                    </button>
                  </div>

                  {/* Large Touch Stepper */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={draft.isBlocked || draft.totalUnits <= 0}
                      aria-label={`Decrease total units for ${resource.title} on ${label}`}
                      onClick={() => patchDraft(resource, iso, { totalUnits: Math.max(0, draft.totalUnits - 1) })}
                      className="h-11 w-11 rounded-xl shrink-0"
                    >
                      <Minus className="w-5 h-5" />
                    </Button>

                    <div className="text-center min-w-0">
                      <span className="block dds-font-display dds-tabular text-xl font-bold text-[var(--dds-ink-primary)] leading-none">
                        {draft.isBlocked ? '0' : draft.totalUnits}
                      </span>
                      <span className="block text-[11px] text-[var(--dds-ink-muted)] mt-0.5 dds-tabular">
                        {existing ? `${freeAfterSave} free · ${booked} booked${held ? ` · ${held} held` : ''}` : 'Total units'}
                      </span>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={draft.isBlocked}
                      aria-label={`Increase total units for ${resource.title} on ${label}`}
                      onClick={() => patchDraft(resource, iso, { totalUnits: draft.totalUnits + 1 })}
                      className="h-11 w-11 rounded-xl shrink-0"
                    >
                      <Plus className="w-5 h-5" />
                    </Button>
                  </div>

                  {/* Optional Quick Rate */}
                  <div className="flex items-center gap-2">
                    <label htmlFor={`rate-${key}`} className="text-[11px] text-[var(--dds-ink-muted)] shrink-0">
                      Rate (₹)
                    </label>
                    <Input
                      id={`rate-${key}`}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      placeholder="Keep current"
                      value={draft.netRate}
                      onChange={(e) => patchDraft(resource, iso, { netRate: e.target.value })}
                      className="h-10 rounded-xl bg-[var(--dds-bg-surface)] text-sm font-mono dds-tabular"
                    />
                  </div>

                  {rowErr && (
                    <ErrorState
                      kind={rowErr.isConflict ? 'conflict' : 'error'}
                      compact
                      message={rowErr.message}
                      onRetry={rowErr.isConflict ? onRefresh : undefined}
                      retryLabel="Reload"
                    />
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-[var(--dds-ink-muted)] truncate">
                      {existing?.updatedAt
                        ? `Updated ${new Date(existing.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                        : 'Not set yet'}
                    </span>

                    <Button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void saveDay(resource, iso)}
                      className="min-h-[44px] px-4 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-1.5 shrink-0"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>Saving…</span>
                        </>
                      ) : isSaved ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Saved</span>
                        </>
                      ) : (
                        <span>Save {label}</span>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};
