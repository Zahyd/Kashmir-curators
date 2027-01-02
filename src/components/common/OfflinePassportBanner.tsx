import { useEffect, useState } from 'react';
import { CloudOff, CheckCircle2, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  loadOfflinePassport,
  saveOfflinePassport,
  type OfflinePassportSnapshot,
} from '@/lib/offlinePassport';
import type { CustomerBooking } from '@/modules/customer-profile/types';

function formatIstSync(iso?: string | null): string {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'Not synced yet';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

interface OfflinePassportBannerProps {
  bookings: CustomerBooking[];
  isOffline: boolean;
  onRefresh: () => void;
}

/**
 * Displays honest offline sync freshness for the traveller's Digital Travel Passport.
 * Scoped strictly to the signed-in userId; automatically caches updates when online.
 */
export function OfflinePassportBanner({ bookings, isOffline, onRefresh }: OfflinePassportBannerProps) {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<OfflinePassportSnapshot | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.id) {
      setSnapshot(null);
      return;
    }
    let active = true;
    if (!isOffline && bookings.length > 0) {
      void saveOfflinePassport(user.id, bookings).then((saved) => {
        if (active && saved) setSnapshot(saved);
      });
    } else {
      void loadOfflinePassport(user.id).then((loaded) => {
        if (active) setSnapshot(loaded);
      });
    }
    return () => {
      active = false;
    };
  }, [user?.id, bookings, isOffline]);

  if (!user?.id) return null;

  const manualSync = async () => {
    setSaving(true);
    try {
      const saved = await saveOfflinePassport(user.id, bookings);
      if (saved) setSnapshot(saved);
      onRefresh();
    } finally {
      setSaving(false);
    }
  };

  if (isOffline) {
    return (
      <div
        role="status"
        className="rounded-xl border border-amber-500/35 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Offline mode —{' '}
            {snapshot
              ? `showing ${snapshot.bookings.length} saved trip(s), last synced ${formatIstSync(snapshot.syncedAt)} IST.`
              : 'no saved Travel Passport found on this device yet.'}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
      style={{ background: 'var(--tos-surface-soft)', borderColor: 'var(--tos-border)', color: 'var(--tos-ink-muted)' }}
    >
      <span className="inline-flex items-center gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
        <span>
          {snapshot
            ? `Available offline in valleys · Synced ${formatIstSync(snapshot.syncedAt)} IST`
            : 'Offline Travel Passport saves automatically once trips load.'}
        </span>
      </span>
      <button
        type="button"
        disabled={saving}
        onClick={() => void manualSync()}
        className="inline-flex items-center gap-1 font-semibold hover:opacity-80"
        style={{ color: 'var(--tos-ink)' }}
      >
        <RefreshCw className={`w-3 h-3 ${saving ? 'animate-spin' : ''}`} aria-hidden="true" />
        <span>{saving ? 'Saving…' : 'Save Offline'}</span>
      </button>
    </div>
  );
}
