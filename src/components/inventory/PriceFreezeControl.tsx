import { useEffect, useMemo, useState } from 'react';
import { Clock, Loader2, Lock, Unlock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { API_BASE_URL } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

export interface PriceFreezeRecord {
  id: string;
  holdCode: string;
  entityType: string;
  itemId: string;
  title: string;
  quantityHeld: number;
  startDate: string;
  endDate: string;
  status: string;
  expiresAt: string;
  frozenPricePaise?: number | null;
  state: string;
}

function formatRemaining(expiresAt: string, nowMs: number): string {
  const diff = new Date(expiresAt).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return 'Expired';
  const totalMin = Math.floor(diff / 60_000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h left`;
  }
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

function formatInrPaise(paise?: number | null): string {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) return 'Rate locked';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

interface PriceFreezeButtonProps {
  entityType: 'HOTEL' | 'CAB' | 'PACKAGE' | 'LISTING';
  itemId: string;
  startDate: string;
  endDate?: string;
  quantityHeld?: number;
  partySize?: number;
  className?: string;
}

/**
 * Real 48-hour Price-Freeze backed by atomic RateHold inventory locking.
 * Never fabricates scarcity or client-side countdowns.
 */
export function PriceFreezeButton({
  entityType,
  itemId,
  startDate,
  endDate,
  quantityHeld = 1,
  partySize = 2,
  className,
}: PriceFreezeButtonProps) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [freeze, setFreeze] = useState<PriceFreezeRecord | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!freeze || freeze.status !== 'ACTIVE') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [freeze]);

  const handleFreeze = async () => {
    if (!token) {
      navigate(`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (!startDate) {
      toast.error('Select your travel date first to freeze this rate.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/inventory/price-freeze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entityType,
          itemId,
          startDate,
          ...(endDate ? { endDate } : {}),
          quantityHeld,
          partySize,
          ttlMinutes: 2880,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        toast.error(data.error || 'Real inventory is unavailable to freeze for these dates.');
        return;
      }
      if (!res.ok || !data.freeze) {
        toast.error(data.error || 'Could not freeze rate right now.');
        return;
      }
      setFreeze(data.freeze as PriceFreezeRecord);
      toast.success('Rate frozen for 48 hours using live inventory!');
    } catch {
      toast.error('Network error. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const handleRelease = async () => {
    if (!token || !freeze) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/inventory/price-freeze/${encodeURIComponent(freeze.holdCode)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not release price freeze.');
        return;
      }
      setFreeze(null);
      toast.success('Price freeze released back to live pool.');
    } catch {
      toast.error('Network error. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const active = useMemo(
    () => freeze && freeze.status === 'ACTIVE' && new Date(freeze.expiresAt).getTime() > nowMs,
    [freeze, nowMs]
  );

  if (active && freeze) {
    return (
      <div
        className={`rounded-xl border border-emerald-600/30 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2 ${className || ''}`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Frozen: {formatInrPaise(freeze.frozenPricePaise)}</span>
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
            <Clock className="w-3 h-3" aria-hidden="true" />
            <span>{formatRemaining(freeze.expiresAt, nowMs)}</span>
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px] text-emerald-900/75 dark:text-emerald-200/75">
          <span className="font-mono">{freeze.holdCode}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRelease()}
            className="inline-flex items-center gap-1 underline font-semibold hover:opacity-80"
          >
            <Unlock className="w-3 h-3" aria-hidden="true" />
            <span>Release</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      disabled={busy}
      onClick={() => void handleFreeze()}
      className={`w-full h-11 rounded-xl dds-hairline font-semibold text-xs sm:text-sm gap-2 ${className || ''}`}
    >
      {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
      <span>Freeze Rate for 48 Hours</span>
    </Button>
  );
}

/**
 * Traveller /profile panel displaying real server-confirmed active Price-Freeze holds.
 */
export function ActivePriceFreezesPanel() {
  const { token } = useAuth();
  const [freezes, setFreezes] = useState<PriceFreezeRecord[]>([]);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/inventory/price-freeze/mine`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      setFreezes(Array.isArray(data.freezes) ? data.freezes : []);
    } catch {
      /* Ignore transient errors cleanly */
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const activeFreezes = freezes.filter(
    (f) => f.status === 'ACTIVE' && new Date(f.expiresAt).getTime() > nowMs
  );

  if (!token || activeFreezes.length === 0) return null;

  const release = async (holdCode: string) => {
    setBusyCode(holdCode);
    try {
      const res = await fetch(`${API_BASE_URL}/inventory/price-freeze/${encodeURIComponent(holdCode)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error('Could not release price freeze.');
        return;
      }
      toast.success('Price freeze released.');
      await load();
    } catch {
      toast.error('Network error while releasing hold.');
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <section className="tos-card p-5 space-y-3" aria-label="Active price freezes">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#0B332B]" aria-hidden="true" />
          <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Active 48-Hour Price Freezes ({activeFreezes.length}/2)
          </h3>
        </div>
        <span className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
          Real held inventory
        </span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {activeFreezes.map((f) => (
          <div
            key={f.holdCode}
            className="rounded-xl border p-3.5 flex flex-col gap-2"
            style={{ background: 'var(--tos-surface-soft)', borderColor: 'var(--tos-border)' }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--tos-ink)' }}>
                  {f.title}
                </p>
                <p className="text-[11px] font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                  {f.holdCode} · {new Date(f.startDate).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                </p>
              </div>
              <span className="text-sm font-mono font-bold text-[#0B332B] shrink-0">
                {formatInrPaise(f.frozenPricePaise)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t" style={{ borderColor: 'var(--tos-border)' }}>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                <Clock className="w-3 h-3" aria-hidden="true" />
                <span>{formatRemaining(f.expiresAt, nowMs)}</span>
              </span>
              <button
                type="button"
                disabled={busyCode === f.holdCode}
                onClick={() => void release(f.holdCode)}
                className="text-xs font-semibold underline hover:opacity-80"
                style={{ color: 'var(--tos-ink-muted)' }}
              >
                {busyCode === f.holdCode ? 'Releasing…' : 'Release Hold'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
