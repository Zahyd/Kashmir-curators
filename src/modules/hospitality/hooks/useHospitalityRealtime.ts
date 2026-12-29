import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { API_BASE_URL, DEFAULT_SOCKET_OPTIONS, SOCKET_URL, isSearchBot } from '@/lib/api';
import { requestSseStreamUrl } from '@/lib/authSession';
import { getHospitalityPortalKey, getHospitalityToken } from '../utils/hospitalityAuth';

export type HospitalityRealtimeEventName =
  | 'new-system-event'
  | 'reservation-updated'
  | 'hotel-crs-inquiry'
  | 'booking-updated'
  | 'hotel-reply-processed'
  | 'hotel-updated'
  | 'category-updated'
  | 'room-updated'
  | 'tariff-updated'
  | 'housekeeping-updated'
  | 'maintenance-updated'
  | 'winter-ops-updated'
  | 'settlement-updated'
  | 'employee-attendance-updated'
  | 'employee-presence-refresh'
  | 'EMPLOYEE_STATUS_CHANGED'
  | 'portal-key-status-updated'
  | 'permissions-updated'
  | 'employee-pulse'
  | 'notification:acked'
  | 'inventory-updated'
  | 'allotment-updated';

const LISTEN_EVENTS: HospitalityRealtimeEventName[] = [
  'new-system-event',
  'reservation-updated',
  'hotel-crs-inquiry',
  'booking-updated',
  'hotel-reply-processed',
  'hotel-updated',
  'category-updated',
  'room-updated',
  'tariff-updated',
  'housekeeping-updated',
  'maintenance-updated',
  'winter-ops-updated',
  'settlement-updated',
  'employee-attendance-updated',
  'employee-presence-refresh',
  'EMPLOYEE_STATUS_CHANGED',
  'portal-key-status-updated',
  'permissions-updated',
  'employee-pulse',
  'notification:acked',
  'inventory-updated',
  'allotment-updated',
];

export interface UseHospitalityRealtimeOptions {
  enabled: boolean;
  hotelId?: string;
  onEvent?: (eventName: HospitalityRealtimeEventName, payload: Record<string, unknown>) => void;
}

export function useHospitalityRealtime({
  enabled,
  hotelId,
  onEvent,
}: UseHospitalityRealtimeOptions) {
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const onEventRef = useRef(onEvent);
  const hotelIdRef = useRef(hotelId);
  const lastJoinedHotelRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    hotelIdRef.current = hotelId;
  }, [hotelId]);

  const token = getHospitalityToken();
  const portalKey = getHospitalityPortalKey();

  useEffect(() => {
    if (!enabled || isSearchBot || (!token && !portalKey)) {
      setConnectionStatus('disconnected');
      setLatencyMs(null);
      return;
    }

    setConnectionStatus('reconnecting');

    const socket = io(SOCKET_URL, {
      ...DEFAULT_SOCKET_OPTIONS,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000,
      auth: (cb) => {
        const latestToken = getHospitalityToken();
        const latestKey = getHospitalityPortalKey();
        cb({
          ...(latestToken ? { token: latestToken } : {}),
          ...(latestKey ? { portalKey: latestKey } : {}),
        });
      },
    });
    socketRef.current = socket;

    const sendHeartbeat = () => {
      if (!socket.connected) return;
      const sentAt = Date.now();
      socket.emit('heartbeat:ping', sentAt, (res?: { clientTs?: number }) => {
        if (res && typeof res.clientTs === 'number') {
          setLatencyMs(Math.max(1, Date.now() - res.clientTs));
        }
      });
    };

    let sse: EventSource | null = null;
    let sseFallbackTimer: number | null = null;
    let isDisposed = false;

    const closeSse = () => {
      if (sseFallbackTimer !== null) {
        window.clearTimeout(sseFallbackTimer);
        sseFallbackTimer = null;
      }
      if (sse) {
        sse.close();
        sse = null;
      }
    };

    const startSseFallback = async () => {
      if (isDisposed || sse || socket.connected || typeof EventSource === 'undefined') return;
      try {
        const streamUrl = await requestSseStreamUrl(API_BASE_URL, '/hospitality/stream', {
          token,
          portalKey,
        });
        if (!streamUrl || isDisposed || sse || socket.connected) return;
        sse = new EventSource(streamUrl);
        sse.onopen = () => {
          if (!socket.connected) setConnectionStatus('connected');
        };
        for (const ev of LISTEN_EVENTS) {
          sse.addEventListener(ev, (msg: MessageEvent) => {
            if (socket.connected) return;
            try {
              const parsed = msg.data ? JSON.parse(msg.data) : {};
              setLastEventAt(new Date().toISOString());
              onEventRef.current?.(ev, parsed);
            } catch {
              setLastEventAt(new Date().toISOString());
              onEventRef.current?.(ev, {});
            }
          });
        }
      } catch {
        // Optional SSE fallback
      }
    };

    const joinRooms = () => {
      closeSse();
      // Mark "connected" only after the server ACKs join-hospitality so live room subscriptions are active.
      socket.emit('join-hospitality', (res?: { ok?: boolean }) => {
        if (res?.ok) {
          setConnectionStatus('connected');
          sendHeartbeat();
        }
      });
      socket.emit('join-admin');
      const activeHotelId = hotelIdRef.current;
      if (activeHotelId && activeHotelId !== 'ALL') {
        socket.emit('join-hotel', activeHotelId);
        lastJoinedHotelRef.current = activeHotelId;
      }
    };

    socket.on('connect', joinRooms);
    socket.io.on('reconnect_attempt', () => setConnectionStatus('reconnecting'));
    socket.on('disconnect', () => {
      setConnectionStatus('disconnected');
      sseFallbackTimer = window.setTimeout(startSseFallback, 2500);
    });
    socket.on('connect_error', () => {
      setConnectionStatus('reconnecting');
      if (sseFallbackTimer === null && !sse) {
        sseFallbackTimer = window.setTimeout(startSseFallback, 2500);
      }
    });
    socket.on('heartbeat:pong', (res?: { clientTs?: number }) => {
      if (res && typeof res.clientTs === 'number') {
        setLatencyMs(Math.max(1, Date.now() - res.clientTs));
      }
    });

    const handlers = new Map<string, (payload: Record<string, unknown>) => void>();
    for (const ev of LISTEN_EVENTS) {
      const fn = (payload: Record<string, unknown>) => {
        setLastEventAt(new Date().toISOString());
        onEventRef.current?.(ev, payload);
      };
      handlers.set(ev, fn);
      socket.on(ev, fn);
    }

    const heartbeatTimer = window.setInterval(sendHeartbeat, 15000);
    sseFallbackTimer = window.setTimeout(startSseFallback, 3500);

    const teardown = () => {
      isDisposed = true;
      window.clearInterval(heartbeatTimer);
      closeSse();
      for (const [ev, fn] of handlers.entries()) {
        socket.off(ev, fn);
      }
      socket.off('connect', joinRooms);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };

    window.addEventListener('beforeunload', teardown);
    window.addEventListener('pagehide', teardown);

    return () => {
      window.removeEventListener('beforeunload', teardown);
      window.removeEventListener('pagehide', teardown);
      teardown();
    };
  }, [enabled, token, portalKey]);

  // Dynamically switch hotel room membership when hotel switcher changes
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    if (lastJoinedHotelRef.current && lastJoinedHotelRef.current !== hotelId) {
      socket.emit('leave-hotel', lastJoinedHotelRef.current);
      lastJoinedHotelRef.current = undefined;
    }
    if (hotelId && hotelId !== 'ALL') {
      socket.emit('join-hotel', hotelId);
      lastJoinedHotelRef.current = hotelId;
    }
  }, [hotelId, connectionStatus]);

  return {
    connectionStatus,
    latencyMs,
    lastEventAt,
  };
}
