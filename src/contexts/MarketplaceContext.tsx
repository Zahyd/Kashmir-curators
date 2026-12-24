import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { setAnalyticsEnabled } from '@/lib/analytics';
import {
  fetchWishlistApi,
  addWishlistApi,
  mergeWishlistApi,
  removeWishlistApi,
  postMarketplaceAnalyticsEvent,
  type MarketplaceProduct,
  type MarketplaceItemType,
  type WishlistRecord,
} from '@/lib/marketplaceApi';

const GUEST_WISHLIST_KEY = 'kc_guest_wishlist_v1';
const COMPARE_KEY = 'kc_compare_queue_v1';
const CONSENT_KEY = 'kc_analytics_consent_v1';
const SESSION_KEY = 'kc_marketplace_session_v1';
const MAX_COMPARE_ITEMS = 4;

interface MarketplaceContextValue {
  wishlist: WishlistRecord[];
  isInWishlist: (itemType: MarketplaceItemType, itemId: string) => boolean;
  toggleWishlist: (product: Pick<MarketplaceProduct, 'itemType' | 'id' | 'title' | 'priceInr' | 'image' | 'organization'>) => Promise<void>;
  compareItems: MarketplaceProduct[];
  isInCompare: (itemType: MarketplaceItemType, itemId: string) => boolean;
  toggleCompare: (product: MarketplaceProduct) => void;
  removeFromCompare: (itemType: MarketplaceItemType, itemId: string) => void;
  clearCompare: () => void;
  isCompareDrawerOpen: boolean;
  setCompareDrawerOpen: (open: boolean) => void;
  analyticsConsent: boolean | null;
  setAnalyticsConsent: (granted: boolean) => void;
  trackEvent: (
    eventType: string,
    extra?: {
      organizationId?: string | null;
      itemType?: string | null;
      itemId?: string | null;
      metadata?: Record<string, unknown>;
    }
  ) => void;
}

const MarketplaceContext = createContext<MarketplaceContextValue | null>(null);

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const generated = `kc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(SESSION_KEY, generated);
    return generated;
  } catch {
    return `kc_ephem_${Date.now().toString(36)}`;
  }
}

export const MarketplaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const owner = isAuthenticated && user?.id ? user.id : null;
  const [saved, setSaved] = useState(() => ({
    owner: null as string | null,
    items: readStoredJson<WishlistRecord[]>(GUEST_WISHLIST_KEY, []),
  }));
  // Hide the previous account's items during the render before effects run.
  const wishlist = saved.owner === owner ? saved.items : [];
  const [compareItems, setCompareItems] = useState<MarketplaceProduct[]>(() =>
    readStoredJson<MarketplaceProduct[]>(COMPARE_KEY, []).slice(0, MAX_COMPARE_ITEMS)
  );
  const [isCompareDrawerOpen, setCompareDrawerOpen] = useState(false);
  const [analyticsConsent, setConsentState] = useState<boolean | null>(() => {
    try {
      const val = localStorage.getItem(CONSENT_KEY);
      if (val === 'true') return true;
      if (val === 'false') return false;
      return null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    setAnalyticsEnabled(analyticsConsent === true);
    if (!analyticsConsent) {
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Storage disabled. */ }
    }
  }, [analyticsConsent]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CONSENT_KEY || event.key === null) {
        setConsentState(event.newValue === null ? null : event.newValue === 'true');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(compareItems));
    } catch {
      // Ignore quota
    }
  }, [compareItems]);

  useEffect(() => {
    const guestItems = readStoredJson<WishlistRecord[]>(GUEST_WISHLIST_KEY, []);
    if (!owner) {
      setSaved({ owner, items: guestItems });
      return;
    }
    let cancelled = false;
    const sync = async () => {
      const merged =
        guestItems.length > 0 ? await mergeWishlistApi(guestItems) : await fetchWishlistApi();
      if (cancelled) return;
      setSaved({ owner, items: merged });
      if (!guestItems.length) return;
      try {
        localStorage.removeItem(GUEST_WISHLIST_KEY);
      } catch {
        // ignore
      }
    };
    void sync().catch(() => {
      if (!cancelled) {
        setSaved({ owner, items: [] });
        toast.error('Could not load saved trips. Refresh to try again.');
      }
    });
    return () => { cancelled = true; };
  }, [owner]);

  const setAnalyticsConsent = useCallback((granted: boolean) => {
    setConsentState(granted);
    try {
      localStorage.setItem(CONSENT_KEY, granted ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, []);

  const trackEvent = useCallback(
    (
      eventType: string,
      extra?: {
        organizationId?: string | null;
        itemType?: string | null;
        itemId?: string | null;
        metadata?: Record<string, unknown>;
      }
    ) => {
      if (analyticsConsent !== true) return;
      void postMarketplaceAnalyticsEvent({
        eventType,
        sessionId: getOrCreateSessionId(),
        organizationId: extra?.organizationId || null,
        itemType: extra?.itemType || null,
        itemId: extra?.itemId || null,
        metadata: extra?.metadata,
        consentGranted: true,
      });
    },
    [analyticsConsent]
  );

  const isInWishlist = useCallback(
    (itemType: MarketplaceItemType, itemId: string) =>
      wishlist.some((w) => w.itemType === itemType && w.itemId === itemId),
    [wishlist]
  );

  const toggleWishlist = useCallback(
    async (
      product: Pick<MarketplaceProduct, 'itemType' | 'id' | 'title' | 'priceInr' | 'image' | 'organization'>
    ) => {
      if (saved.owner !== owner || (isAuthenticated && !owner)) {
        toast.info('Saved trips are syncing. Please try again in a moment.');
        return;
      }
      const exists = wishlist.some((w) => w.itemType === product.itemType && w.itemId === product.id);
      if (exists) {
        const next = wishlist.filter(
          (w) => !(w.itemType === product.itemType && w.itemId === product.id)
        );
        if (isAuthenticated) {
          if (!await removeWishlistApi(product.itemType, product.id).catch(() => false)) {
            toast.error('Could not remove this trip. Please try again.');
            return;
          }
        } else {
          try {
            localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
        }
        setSaved(prev => prev.owner === owner ? { owner, items: prev.items.filter(
          w => w.itemType !== product.itemType || w.itemId !== product.id
        ) } : prev);
        trackEvent('WISHLIST_REMOVE', {
          itemType: product.itemType,
          itemId: product.id,
          organizationId: product.organization?.id || null,
        });
        toast.info('Removed from Wishlist', { position: 'top-center', duration: 2000 });
        return;
      }

      const record: WishlistRecord = {
        itemType: product.itemType,
        itemId: product.id,
        organizationId: product.organization?.id || null,
        titleSnapshot: product.title,
        priceSnapshot: product.priceInr,
        imageSnapshot: product.image,
      };
      const next = [record, ...wishlist];
      if (isAuthenticated) {
        if (!await addWishlistApi(record).catch(() => null)) {
          toast.error('Could not save this trip. Please try again.');
          return;
        }
      } else {
        try {
          localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      setSaved(prev => prev.owner === owner && !prev.items.some(
        w => w.itemType === product.itemType && w.itemId === product.id
      ) ? { owner, items: [record, ...prev.items] } : prev);
      trackEvent('WISHLIST_ADD', {
        itemType: product.itemType,
        itemId: product.id,
        organizationId: product.organization?.id || null,
      });
      toast.success('Saved to Wishlist', { position: 'top-center', duration: 2000 });
    },
    [wishlist, saved.owner, owner, isAuthenticated, trackEvent]
  );

  const isInCompare = useCallback(
    (itemType: MarketplaceItemType, itemId: string) =>
      compareItems.some((c) => c.itemType === itemType && c.id === itemId),
    [compareItems]
  );

  const toggleCompare = useCallback(
    (product: MarketplaceProduct) => {
      const exists = compareItems.some(
        (c) => c.itemType === product.itemType && c.id === product.id
      );
      if (exists) {
        setCompareItems((prev) =>
          prev.filter((c) => !(c.itemType === product.itemType && c.id === product.id))
        );
        return;
      }
      if (compareItems.length >= MAX_COMPARE_ITEMS) {
        toast.warning(`You can compare up to ${MAX_COMPARE_ITEMS} items side-by-side.`, {
          position: 'top-center',
          duration: 2200,
        });
        return;
      }
      setCompareItems((prev) => [...prev, product]);
      trackEvent('COMPARE_ADD', {
        itemType: product.itemType,
        itemId: product.id,
        organizationId: product.organization?.id || null,
      });
    },
    [compareItems, trackEvent]
  );

  const removeFromCompare = useCallback((itemType: MarketplaceItemType, itemId: string) => {
    setCompareItems((prev) => prev.filter((c) => !(c.itemType === itemType && c.id === itemId)));
  }, []);

  const clearCompare = useCallback(() => {
    setCompareItems([]);
    setCompareDrawerOpen(false);
  }, []);

  return (
    <MarketplaceContext.Provider
      value={{
        wishlist,
        isInWishlist,
        toggleWishlist,
        compareItems,
        isInCompare,
        toggleCompare,
        removeFromCompare,
        clearCompare,
        isCompareDrawerOpen,
        setCompareDrawerOpen,
        analyticsConsent,
        setAnalyticsConsent,
        trackEvent,
      }}
    >
      {children}
    </MarketplaceContext.Provider>
  );
};

export function useMarketplace(): MarketplaceContextValue {
  const ctx = useContext(MarketplaceContext);
  if (!ctx) {
    // Graceful no-op fallback if rendered standalone in isolated unit specs
    return {
      wishlist: [],
      isInWishlist: () => false,
      toggleWishlist: async () => {},
      compareItems: [],
      isInCompare: () => false,
      toggleCompare: () => {},
      removeFromCompare: () => {},
      clearCompare: () => {},
      isCompareDrawerOpen: false,
      setCompareDrawerOpen: () => {},
      analyticsConsent: null,
      setAnalyticsConsent: () => {},
      trackEvent: () => {},
    };
  }
  return ctx;
}
