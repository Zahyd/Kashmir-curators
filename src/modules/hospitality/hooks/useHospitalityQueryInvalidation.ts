import { useCallback, useRef, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { HospitalityRealtimeEventName } from './useHospitalityRealtime';

/**
 * Purges all cached hospitality and inventory query entries so sensitive
 * property data can never survive logout, portal key revocation, or
 * permission/scope changes.
 */
export function clearHospitalityQueryCache(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: ['hospitality'] });
  queryClient.removeQueries({ queryKey: ['inventory'] });
}

export type HospitalitySectionKey =
  | 'header'
  | 'overview'
  | 'reservations'
  | 'reception'
  | 'dispatch'
  | 'attendance'
  | 'hotels'
  | 'accommodations'
  | 'inventory'
  | 'housekeeping'
  | 'maintenance'
  | 'winter-ops'
  | 'tariffs'
  | 'revenue'
  | 'settlement';

const EVENT_TO_SECTIONS: Partial<Record<HospitalityRealtimeEventName, HospitalitySectionKey[]>> = {
  'reservation-updated': ['header', 'overview', 'reservations', 'reception', 'dispatch', 'revenue', 'settlement'],
  'hotel-crs-inquiry': ['header', 'overview', 'reservations', 'reception', 'dispatch'],
  'booking-updated': ['header', 'overview', 'reservations', 'reception', 'dispatch'],
  'hotel-reply-processed': ['header', 'overview', 'reservations', 'reception', 'dispatch'],
  'hotel-updated': ['header', 'hotels', 'accommodations', 'inventory', 'revenue'],
  'category-updated': ['accommodations', 'inventory', 'tariffs', 'reservations'],
  'room-updated': ['overview', 'reservations', 'accommodations', 'housekeeping', 'maintenance', 'reception'],
  'tariff-updated': ['tariffs', 'reservations'],
  'housekeeping-updated': ['overview', 'accommodations', 'housekeeping'],
  'maintenance-updated': ['overview', 'accommodations', 'maintenance'],
  'winter-ops-updated': ['overview', 'accommodations', 'winter-ops'],
  'settlement-updated': ['overview', 'revenue', 'settlement'],
  'employee-attendance-updated': ['header', 'attendance'],
  'employee-presence-refresh': ['header', 'attendance'],
  'EMPLOYEE_STATUS_CHANGED': ['header', 'attendance'],
  'inventory-updated': ['inventory', 'overview', 'reservations'],
  'allotment-updated': ['inventory', 'overview', 'reservations'],
};

/**
 * Tracks independent section-level freshness timestamps and coalesces
 * bursts of realtime events so only affected sections increment their signal.
 */
export function useSectionRefreshBus() {
  const [sectionTicks, setSectionTicks] = useState<Partial<Record<HospitalitySectionKey, number>>>({});
  const [sectionSyncedAt, setSectionSyncedAt] = useState<Partial<Record<HospitalitySectionKey, string>>>({});
  const pendingRef = useRef<Set<HospitalitySectionKey>>(new Set());
  const timerRef = useRef<number | null>(null);

  const flush = useCallback(() => {
    timerRef.current = null;
    if (pendingRef.current.size === 0) return;
    const batch = Array.from(pendingRef.current);
    pendingRef.current.clear();
    setSectionTicks((prev) => {
      const next = { ...prev };
      for (const sec of batch) {
        next[sec] = (next[sec] || 0) + 1;
      }
      return next;
    });
  }, []);

  const triggerSections = useCallback(
    (sections: HospitalitySectionKey[]) => {
      for (const s of sections) pendingRef.current.add(s);
      if (timerRef.current === null) {
        timerRef.current = window.setTimeout(flush, 180);
      }
    },
    [flush]
  );

  const triggerForEvent = useCallback(
    (eventName: HospitalityRealtimeEventName) => {
      const mapped = EVENT_TO_SECTIONS[eventName];
      if (!mapped || mapped.length === 0) return;
      triggerSections(mapped);
    },
    [triggerSections]
  );

  const triggerAll = useCallback(() => {
    triggerSections([
      'header',
      'overview',
      'reservations',
      'reception',
      'dispatch',
      'attendance',
      'hotels',
      'accommodations',
      'inventory',
      'housekeeping',
      'maintenance',
      'winter-ops',
      'tariffs',
      'revenue',
      'settlement',
    ]);
  }, [triggerSections]);

  const markSynced = useCallback((section: HospitalitySectionKey, iso: string = new Date().toISOString()) => {
    setSectionSyncedAt((prev) => ({ ...prev, [section]: iso }));
  }, []);

  const getTick = useCallback((section: HospitalitySectionKey) => sectionTicks[section] || 0, [sectionTicks]);

  return {
    sectionTicks,
    sectionSyncedAt,
    triggerSections,
    triggerForEvent,
    triggerAll,
    markSynced,
    getTick,
  };
}
