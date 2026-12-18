import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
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
  const [wishlist, setWishlist] = useState<WishlistRecord[]>(() =>
    readStoredJson<WishlistRecord[]>(GUEST_WISHLIST_KEY, [])
  );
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
  const syncedUserRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(compareItems));
    } catch {
      // Ignore quota
    }
  }, [compareItems]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      syncedUserRef.current = null;
      return;
    }
    if (syncedUserRef.current === user.id) return;
    syncedUserRef.current = user.id;

    const guestItems = readStoredJson<WishlistRecord[]>(GUEST_WISHLIST_KEY, []);
    const sync = async () => {
      const merged =
        guestItems.length > 0 ? await mergeWishlistApi(guestItems) : await fetchWishlistApi();
      setWishlist(merged);
      try {
        localStorage.removeItem(GUEST_WISHLIST_KEY);
      } catch {
        // ignore
      }
    };
    void sync();
  }, [isAuthenticated, user?.id]);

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
      const exists = wishlist.some((w) => w.itemType === product.itemType && w.itemId === product.id);
      if (exists) {
        const next = wishlist.filter(
          (w) => !(w.itemType === product.itemType && w.itemId === product.id)
        );
        setWishlist(next);
        if (isAuthenticated) {
          await removeWishlistApi(product.itemType, product.id);
        } else {
          try {
            localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
        }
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
      setWishlist(next);
      if (isAuthenticated) {
        await addWishlistApi(record);
      } else {
        try {
          localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      trackEvent('WISHLIST_ADD', {
        itemType: product.itemType,
        itemId: product.id,
        organizationId: product.organization?.id || null,
      });
      toast.success('Saved to Wishlist', { position: 'top-center', duration: 2000 });
    },
    [wishlist, isAuthenticated, trackEvent]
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
