import type { CustomerBooking } from '@/modules/customer-profile/types';

export interface OfflinePassportSnapshot {
  userId: string;
  syncedAt: string;
  bookings: CustomerBooking[];
}

const DB_NAME = 'kashvoya_offline_passport';
const STORE_NAME = 'snapshots';
const SNAPSHOT_KEY = 'current_passport';
const FALLBACK_KEY = 'kashvoya_offline_passport_v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeFallback(snapshot: OfflinePassportSnapshot): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(snapshot));
  } catch {
    /* Storage quota full or unavailable */
  }
}

function readFallback(): OfflinePassportSnapshot | null {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflinePassportSnapshot;
    if (!parsed || typeof parsed.userId !== 'string' || !Array.isArray(parsed.bookings)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persists a sanitized per-user snapshot of the authenticated traveller's trips
 * for offline access in low-signal Kashmir valleys (Gurez, Lolab, Sonamarg, Zojila).
 * Always scoped by userId and cleared on sign-out.
 */
export async function saveOfflinePassport(
  userId: string,
  bookings: CustomerBooking[]
): Promise<OfflinePassportSnapshot | null> {
  if (!userId) return null;
  const snapshot: OfflinePassportSnapshot = {
    userId,
    syncedAt: new Date().toISOString(),
    bookings: bookings.slice(0, 50),
  };
  const db = await openDb();
  if (!db) {
    writeFallback(snapshot);
    return snapshot;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, SNAPSHOT_KEY);
      tx.oncomplete = () => {
        db.close();
        writeFallback(snapshot);
        resolve(snapshot);
      };
      tx.onerror = () => {
        db.close();
        writeFallback(snapshot);
        resolve(snapshot);
      };
    } catch {
      db.close();
      writeFallback(snapshot);
      resolve(snapshot);
    }
  });
}

/**
 * Loads the offline passport ONLY if it belongs to the exact authenticated userId.
 */
export async function loadOfflinePassport(userId: string): Promise<OfflinePassportSnapshot | null> {
  if (!userId) return null;
  const db = await openDb();
  let record: OfflinePassportSnapshot | null = null;
  if (db) {
    record = await new Promise<OfflinePassportSnapshot | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
        req.onsuccess = () => {
          db.close();
          resolve((req.result as OfflinePassportSnapshot) || null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
  }
  if (!record) record = readFallback();
  if (!record || record.userId !== userId) return null;
  return record;
}

/**
 * Removes cached passport data on logout or account switch so shared devices never leak vouchers.
 */
export async function clearOfflinePassport(): Promise<void> {
  try {
    localStorage.removeItem(FALLBACK_KEY);
  } catch {
    /* ignore */
  }
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function registerOfflineServiceWorker(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* Service worker registration is progressive; never block UI paint */
    });
  });
}
