import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { commerceApi, type CartSummary } from '@/lib/commerceApi';

export type CartItemTypeInput = 'HOTEL' | 'CAB' | 'PACKAGE' | 'ACTIVITY' | 'LISTING';
export type CartItemType = 'HOTEL' | 'CAB' | 'PACKAGE' | 'ACTIVITY';

export interface CartAddPayload {
  itemType: CartItemTypeInput;
  itemId: string;
  quantity?: number;
  guests?: number;
  checkIn?: string;
  checkOut?: string;
  /** Display-only snapshot used for unauthenticated guest cart preview (never trusted for checkout). */
  preview?: {
    title: string;
    location?: string | null;
    imageUrl?: string | null;
    unitPriceInr?: number;
  };
}

export interface GuestCartItem {
  localId: string;
  itemType: CartItemType;
  itemId: string;
  quantity: number;
  guests: number;
  checkIn?: string;
  checkOut?: string;
  title: string;
  location?: string | null;
  imageUrl?: string | null;
  unitPriceInr?: number;
}

const GUEST_CART_STORAGE_KEY = 'kc_guest_cart';

export function normalizeCartItemType(raw: CartItemTypeInput): CartItemType {
  return raw === 'LISTING' ? 'ACTIVITY' : raw;
}

function readGuestCart(): GuestCartItem[] {
  try {
    const raw = localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.itemId === 'string' && typeof x.itemType === 'string');
  } catch {
    return [];
  }
}

function writeGuestCart(items: GuestCartItem[]) {
  try {
    if (items.length === 0) localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    else localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export const cartQueryKey = (userId?: string | null) => ['commerce', 'cart', userId || 'guest'] as const;

interface CartContextValue {
  cart: CartSummary | null;
  guestItems: GuestCartItem[];
  itemCount: number;
  isLoading: boolean;
  isSyncing: boolean;
  addItem: (payload: CartAddPayload, options?: { silent?: boolean }) => Promise<boolean>;
  removeGuestItem: (localId: string) => void;
  updateGuestQty: (localId: string, nextQty: number) => void;
  setCartSummary: (summary: CartSummary | null) => void;
  refreshCart: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, token, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [guestItems, setGuestItems] = useState<GuestCartItem[]>(() => readGuestCart());
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);

  const key = useMemo(() => cartQueryKey(user?.id), [user?.id]);

  const cartQuery = useQuery({
    queryKey: key,
    queryFn: () => commerceApi.getCart(),
    enabled: Boolean(isAuthenticated && token && user?.id),
    staleTime: 30_000,
    retry: 1,
  });

  // Auto-sync locally shortlisted guest cart items into the DB once signed in
  useEffect(() => {
    if (!isAuthenticated || !token || !user?.id || guestItems.length === 0 || syncingRef.current) {
      return;
    }
    syncingRef.current = true;
    setIsSyncing(true);
    const pending = [...guestItems];
    (async () => {
      let synced = 0;
      const failed: GuestCartItem[] = [];
      for (const item of pending) {
        try {
          const updated = await commerceApi.addCartItem({
            itemType: item.itemType,
            itemId: item.itemId,
            quantity: item.quantity,
            guests: item.guests,
            checkIn: item.checkIn,
            checkOut: item.checkOut,
          });
          queryClient.setQueryData(key, updated);
          synced += 1;
        } catch {
          failed.push(item);
        }
      }
      setGuestItems(failed);
      writeGuestCart(failed);
      if (synced > 0) {
        toast.success(`Synced ${synced} item${synced === 1 ? '' : 's'} to your trip cart.`);
      }
    })().finally(() => {
      syncingRef.current = false;
      setIsSyncing(false);
    });
  }, [guestItems, isAuthenticated, key, queryClient, token, user?.id]);

  const setCartSummary = useCallback(
    (summary: CartSummary | null) => {
      if (isAuthenticated && user?.id) {
        queryClient.setQueryData(key, summary);
      }
    },
    [isAuthenticated, key, queryClient, user?.id]
  );

  const refreshCart = useCallback(async () => {
    if (!isAuthenticated || !token || !user?.id) return;
    await queryClient.invalidateQueries({ queryKey: key });
  }, [isAuthenticated, key, queryClient, token, user?.id]);

  const addItem = useCallback(
    async (payload: CartAddPayload, options?: { silent?: boolean }) => {
      const itemType = normalizeCartItemType(payload.itemType);
      const quantity = Math.max(1, Math.min(50, Math.round(payload.quantity || 1)));
      const guests = Math.max(1, Math.min(200, Math.round(payload.guests || 2)));

      if (!isAuthenticated || !token || !user?.id) {
        const localId = `${itemType}:${payload.itemId}:${payload.checkIn || ''}:${payload.checkOut || ''}`;
        setGuestItems((prev) => {
          const existing = prev.find((x) => x.localId === localId);
          const next = existing
            ? prev.map((x) => (x.localId === localId ? { ...x, quantity: Math.min(50, x.quantity + quantity) } : x))
            : [
                ...prev,
                {
                  localId,
                  itemType,
                  itemId: payload.itemId,
                  quantity,
                  guests,
                  checkIn: payload.checkIn,
                  checkOut: payload.checkOut,
                  title: payload.preview?.title || `${itemType} selection`,
                  location: payload.preview?.location || null,
                  imageUrl: payload.preview?.imageUrl || null,
                  unitPriceInr: payload.preview?.unitPriceInr,
                },
              ];
          writeGuestCart(next);
          return next;
        });
        if (!options?.silent) {
          toast.success('Added to trip cart. Sign in on checkout to verify GST & live pricing.', {
            action: { label: 'View cart', onClick: () => navigate('/cart') },
          });
        }
        return true;
      }

      try {
        const updated = await commerceApi.addCartItem({
          itemType,
          itemId: payload.itemId,
          quantity,
          guests,
          checkIn: payload.checkIn,
          checkOut: payload.checkOut,
        });
        queryClient.setQueryData(key, updated);
        if (!options?.silent) {
          toast.success('Added to your trip cart.', {
            action: { label: 'View cart', onClick: () => navigate('/cart') },
          });
        }
        return true;
      } catch (err) {
        if (!options?.silent) {
          toast.error(err instanceof Error ? err.message : 'Could not add item to trip cart.');
        }
        return false;
      }
    },
    [isAuthenticated, key, navigate, queryClient, token, user?.id]
  );

  const removeGuestItem = useCallback((localId: string) => {
    setGuestItems((prev) => {
      const next = prev.filter((item) => item.localId !== localId);
      writeGuestCart(next);
      return next;
    });
  }, []);

  const updateGuestQty = useCallback((localId: string, nextQty: number) => {
    if (nextQty < 1 || nextQty > 50) return;
    setGuestItems((prev) => {
      const next = prev.map((item) => (item.localId === localId ? { ...item, quantity: nextQty } : item));
      writeGuestCart(next);
      return next;
    });
  }, []);

  const cart = isAuthenticated ? cartQuery.data ?? null : null;
  const itemCount = isAuthenticated ? (cart?.items.length ?? 0) : guestItems.length;

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      guestItems,
      itemCount,
      isLoading: isAuthenticated ? cartQuery.isLoading : false,
      isSyncing,
      addItem,
      removeGuestItem,
      updateGuestQty,
      setCartSummary,
      refreshCart,
    }),
    [
      addItem,
      cart,
      cartQuery.isLoading,
      guestItems,
      isAuthenticated,
      isSyncing,
      itemCount,
      refreshCart,
      removeGuestItem,
      setCartSummary,
      updateGuestQty,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
