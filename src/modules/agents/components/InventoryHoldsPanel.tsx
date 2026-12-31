import React, { useState } from 'react';
import { Clock, Lock, RefreshCw, ArrowRight, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/dds/EmptyState';
import { ErrorState } from '@/components/dds/ErrorState';
import { HoldCountdown } from '@/components/inventory/AvailabilityBadge';
import { useReleaseHoldMutation } from '@/modules/inventory';
import { type AgentSupplyHold, getErrMsg } from '../lib/agentApi';
import { formatInr, formatIstTime } from '../lib/crmStages';

interface InventoryHoldsPanelProps {
  holds: AgentSupplyHold[];
  token?: string | null;
  canManageHolds?: boolean;
  lastSyncedAt?: string | null;
  error?: string | null;
  isRefreshing?: boolean;
  onRefresh: () => void;
  onOpenSupply: () => void;
  onHoldsChanged?: (next: AgentSupplyHold[]) => void;
}

export const InventoryHoldsPanel: React.FC<InventoryHoldsPanelProps> = ({
  holds,
  token,
  canManageHolds = true,
  lastSyncedAt,
  error,
  isRefreshing = false,
  onRefresh,
  onOpenSupply,
  onHoldsChanged,
}) => {
  const releaseMutation = useReleaseHoldMutation(token);
  const [releasingId, setReleasingId] = useState<string | null>(null);

  const handleRelease = async (hold: AgentSupplyHold) => {
    setReleasingId(hold.id);
    try {
      const res = await releaseMutation.mutateAsync(hold.id);
      toast.success(`Hold ${hold.id} released`);
      if (Array.isArray(res?.activeHolds)) {
        onHoldsChanged?.(res.activeHolds);
      } else {
        onRefresh();
      }
    } catch (err: unknown) {
      toast.error(getErrMsg(err, 'Failed to release hold'));
    } finally {
      setReleasingId(null);
    }
  };

  if (!canManageHolds) {
    return (
      <div className="ws-card p-6">
        <EmptyState
          icon={<Lock className="w-5 h-5" aria-hidden="true" />}
          title="Agency-scoped inventory holds"
          description="Temporary rate holds belong to approved B2B agency organizations. Sign in with an approved agency account to create, view, or release holds."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="ws-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display font-semibold text-base sm:text-lg text-[var(--ws-ink)]">
            Active Inventory Holds
          </h2>
          <p className="text-xs text-[var(--ws-ink-muted)] mt-0.5">
            Temporary room, houseboat, and cab allocations locked for your agency.
            {lastSyncedAt ? ` Last verified ${formatIstTime(lastSyncedAt)}.` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="rounded-lg text-xs h-9 gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onOpenSupply}
            className="rounded-lg text-xs h-9 font-semibold gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
          >
            <span>Browse Supply</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {error && (
        <ErrorState
          compact
          title="Could not refresh active holds"
          message={`${error}${lastSyncedAt ? ` Showing last successful sync from ${formatIstTime(lastSyncedAt)}.` : ''}`}
          onRetry={onRefresh}
        />
      )}

      {holds.length === 0 ? (
        <div className="ws-card p-6">
          <EmptyState
            icon={<Clock className="w-5 h-5" aria-hidden="true" />}
            title="No active inventory holds"
            description="Lock rooms, houseboats, or vehicles from the B2B Marketplace to protect rates while travellers review a quote."
            actionLabel="Open B2B Marketplace"
            onAction={onOpenSupply}
          />
        </div>
      ) : (
        <div className="ws-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[640px]">
              <thead className="border-b text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ws-ink-muted)] bg-[var(--ws-surface-soft)]/55" style={{ borderColor: 'var(--ws-border)' }}>
                <tr>
                  <th className="py-2.5 px-4">Hold Ref / Service</th>
                  <th className="py-2.5 px-3">Dates</th>
                  <th className="py-2.5 px-3">Locked Net Rate</th>
                  <th className="py-2.5 px-3">Expires (IST)</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ws-border)' }}>
                {holds.map((hold) => {
                  const expired = new Date(hold.expiresAt).getTime() <= Date.now();
                  return (
                    <tr key={hold.id} className="hover:bg-[var(--ws-surface-soft)]/50 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[var(--ws-ink)] flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-[var(--ws-gold-ink)] shrink-0" aria-hidden="true" />
                          <span>{hold.title}</span>
                        </p>
                        <p className="font-mono text-[11px] text-[var(--ws-ink-muted)] mt-0.5">
                          {hold.id}
                          {hold.roomCategory ? ` · ${hold.roomCategory}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-[var(--ws-ink-soft)] whitespace-nowrap ws-num">
                        {hold.startDate
                          ? `${hold.startDate.slice(0, 10)}${hold.endDate ? ` → ${hold.endDate.slice(0, 10)}` : ''}`
                          : 'Flexible'}
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-[var(--ws-ink)] ws-num whitespace-nowrap">
                        {formatInr(hold.netRate)}
                        <span className="text-[11px] text-[var(--ws-ink-muted)] font-sans font-normal block">
                          Agent internal only
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[11px] font-mono text-[var(--ws-ink-soft)]">
                            {formatIstTime(hold.expiresAt)}
                          </span>
                          {expired ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAE8E8] text-[#8A1C1C]">
                              Expired — recheck
                            </span>
                          ) : (
                            <HoldCountdown expiresAt={hold.expiresAt} prefix="Left:" onExpire={onRefresh} />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={releasingId === hold.id}
                          onClick={() => void handleRelease(hold)}
                          className="h-8 rounded-lg text-xs font-semibold gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{releasingId === hold.id ? 'Releasing…' : 'Release'}</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
