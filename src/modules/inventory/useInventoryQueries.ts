import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agentApi, type AgentSupplyHold } from '@/modules/agents/lib/agentApi';
import { shouldRetryQuery } from '@/lib/queryRetry';
import { inventoryApi, type InventoryAuthContext } from './inventoryApi';
import type { InventoryAllotmentRecord, InventoryEntityType, SaveAllotmentPayload } from './types';

export const inventoryKeys = {
  all: ['inventory'] as const,
  allotments: (scope?: { entityType?: string; itemId?: string; startDate?: string; endDate?: string }) =>
    [
      'inventory',
      'allotments',
      scope?.entityType || 'ALL',
      scope?.itemId || 'ALL',
      scope?.startDate || 'ANY',
      scope?.endDate || 'ANY',
    ] as const,
  agentSupply: (filters: { category?: string; search?: string; startDate?: string; endDate?: string; quantityHeld?: number }) =>
    [
      'inventory',
      'agent-supply',
      filters.category || 'ALL',
      filters.search || '',
      filters.startDate || 'ANY',
      filters.endDate || 'ANY',
      filters.quantityHeld || 1,
    ] as const,
  agentHolds: () => ['inventory', 'agent-holds'] as const,
};

export function useSupplyAllotmentsQuery(
  params: { entityType?: InventoryEntityType | string; itemId?: string; startDate?: string; endDate?: string },
  options: { authContext?: InventoryAuthContext; token?: string | null; enabled?: boolean } = {}
) {
  const { authContext = 'auto', token, enabled = true } = options;
  return useQuery({
    queryKey: inventoryKeys.allotments(params),
    queryFn: () => inventoryApi.getAllotments(params, authContext, token),
    enabled,
    staleTime: 30_000,
    retry: (failureCount, error) => shouldRetryQuery(failureCount, error, 1),
    placeholderData: (prev) => prev,
  });
}

export function useSaveAllotmentMutation(
  options: {
    authContext?: InventoryAuthContext;
    token?: string | null;
    scope?: { entityType?: string; itemId?: string; startDate?: string; endDate?: string };
    onConflict?: (err: Error) => void;
  } = {}
) {
  const queryClient = useQueryClient();
  const { authContext = 'auto', token, scope, onConflict } = options;

  return useMutation({
    mutationFn: (payload: SaveAllotmentPayload) =>
      inventoryApi.saveAllotments(payload, authContext, token),
    onSuccess: (data) => {
      const targetKey = inventoryKeys.allotments(scope);
      const updated = Array.isArray(data?.allotments) ? data.allotments : [];

      if (updated.length > 0) {
        queryClient.setQueryData<InventoryAllotmentRecord[]>(targetKey, (existing = []) => {
          const map = new Map(existing.map((row) => [`${row.resourceKey}|${row.allotmentDate.slice(0, 10)}`, row]));
          for (const row of updated) {
            map.set(`${row.resourceKey}|${row.allotmentDate.slice(0, 10)}`, row);
          }
          return Array.from(map.values()).sort((a, b) => a.allotmentDate.localeCompare(b.allotmentDate));
        });
      }

      // Selectively refresh allotment & public catalog queries without resetting unrelated UI state
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'agent-supply'] });
      void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err: Error & { status?: number; isConflict?: boolean }) => {
      if (err?.status === 409 || err?.isConflict) {
        onConflict?.(err);
        void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
      }
    },
  });
}

export function useAgentSupplyQuery(
  filters: { category: string; search: string; startDate?: string; endDate?: string; quantityHeld?: number },
  token?: string | null,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.agentSupply(filters),
    queryFn: () => agentApi.getSupply(filters, token),
    enabled,
    staleTime: 20_000,
    retry: (failureCount, error) => shouldRetryQuery(failureCount, error, 1),
    placeholderData: (prev) => prev,
  });
}

export function useHoldRateMutation(token?: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: {
      itemId: string;
      category: string;
      title: string;
      netRate: number;
      startDate?: string;
      endDate?: string;
      quantityHeld?: number;
      roomCategory?: string;
      ttlMinutes?: number;
      requestKey?: string;
    }) => agentApi.holdSupplyRate(payload, token),
    onSuccess: (res) => {
      if (Array.isArray(res?.activeHolds)) {
        queryClient.setQueriesData<{ activeHolds?: AgentSupplyHold[]; [k: string]: unknown }>(
          { queryKey: ['inventory', 'agent-supply'] },
          (prev) => (prev ? { ...prev, activeHolds: res.activeHolds } : prev)
        );
        queryClient.setQueryData(inventoryKeys.agentHolds(), res.activeHolds);
      }
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
      void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
    },
    onError: (err: Error & { status?: number }) => {
      if (err?.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['inventory', 'agent-supply'] });
        void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
      }
    },
  });
}

export function useReleaseHoldMutation(token?: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (holdId: string) => agentApi.releaseSupplyHold(holdId, token),
    onSuccess: (res) => {
      if (Array.isArray(res?.activeHolds)) {
        queryClient.setQueriesData<{ activeHolds?: AgentSupplyHold[]; [k: string]: unknown }>(
          { queryKey: ['inventory', 'agent-supply'] },
          (prev) => (prev ? { ...prev, activeHolds: res.activeHolds } : prev)
        );
        queryClient.setQueryData(inventoryKeys.agentHolds(), res.activeHolds);
      }
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
    },
  });
}

/**
 * Coalesces bursts of Socket.IO / SSE events so affected inventory queries refresh
 * selectively without full-page reloads or duplicate API storms.
 */
export function useSelectiveInventoryRefresh() {
  const queryClient = useQueryClient();
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<Set<string>>(new Set());

  const scheduleRefresh = useCallback(
    (eventName: string) => {
      pendingRef.current.add(eventName);
      if (timerRef.current !== null) return;
      timerRef.current = window.setTimeout(() => {
        const events = new Set(pendingRef.current);
        pendingRef.current.clear();
        timerRef.current = null;

        const touchesAllotments =
          events.has('reservation-updated') ||
          events.has('room-updated') ||
          events.has('category-updated') ||
          events.has('tariff-updated') ||
          events.has('hotel-updated') ||
          events.has('supply-hold') ||
          events.has('supply-holds') ||
          events.has('inventory-updated') ||
          events.has('allotment-updated') ||
          events.has('inventory.changed') ||
          events.has('inventory.reset');

        if (touchesAllotments) {
          void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
          void queryClient.invalidateQueries({ queryKey: ['inventory', 'agent-supply'] });
          void queryClient.invalidateQueries({ queryKey: ['inventory', 'agent-holds'] });
        }
        if (
          events.has('hotel-updated') ||
          events.has('inventory-updated') ||
          events.has('allotment-updated') ||
          events.has('inventory.changed') ||
          events.has('inventory.reset')
        ) {
          void queryClient.invalidateQueries({ queryKey: ['marketplace-catalog'] });
        }
      }, 150);
    },
    [queryClient]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return scheduleRefresh;
}
