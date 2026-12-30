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

const SECURITY_EVENTS = new Set<HospitalityRealtimeEventName>([
  'portal-key-status-updated',
  'permissions-updated',
]);

export interface UseHospitalityRealtimeOptions {
  enabled: boolean;
  hotelId?: string;
  onEvent?: (eventName: HospitalityRealtimeEventName, payload: Record<string, unknown>) => void;
  onReconnect?: () => void;
}

export function useHospitalityRealtime({
  enabled,
  hotelId,
  onEvent,
  onReconnect,
}: UseHospitalityRealtimeOptions) {
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [transport, setTransport] = useState<'websocket' | 'sse' | 'none'>('none');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  const hotelIdRef = useRef(hotelId);
  const lastJoinedHotelRef = useRef<string | undefined>(undefined);
  const hadConnectedOnceRef = useRef(false);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    hotelIdRef.current = hotelId;
  }, [hotelId]);

  const token = getHospitalityToken();
  const portalKey = getHospitalityPortalKey();

  useEffect(() => {
    if (!enabled || isSearchBot || (!token && !portalKey)) {
      setConnectionStatus('disconnected');
      setTransport('none');
      setLatencyMs(null);
      hadConnectedOnceRef.current = false;
      return;
    }

    setConnectionStatus('reconnecting');

    const dispatchScopedEvent = (ev: HospitalityRealtimeEventName, rawPayload: Record<string, unknown>) => {
      const activeHotelId = hotelIdRef.current;
      // Always deliver security/permission/revocation events and portfolio-wide events
      if (!SECURITY_EVENTS.has(ev) && activeHotelId && activeHotelId !== 'ALL') {
        const eventHotelId =
          (typeof rawPayload?.hotelId === 'string' && rawPayload.hotelId) ||
          (typeof (rawPayload?.booking as { hotelId?: unknown } | undefined)?.hotelId === 'string'
            ? String((rawPayload.booking as { hotelId: string }).hotelId)
            : '') ||
          (typeof (rawPayload?.task as { hotelId?: unknown } | undefined)?.hotelId === 'string'
            ? String((rawPayload.task as { hotelId: string }).hotelId)
            : '') ||
          (typeof (rawPayload?.room as { hotelId?: unknown } | undefined)?.hotelId === 'string'
            ? String((rawPayload.room as { hotelId: string }).hotelId)
            : '');
        if (eventHotelId && eventHotelId !== activeHotelId) {
          return;
        }
      }
      setLastEventAt(new Date().toISOString());
      onEventRef.current?.(ev, rawPayload);
    };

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
        const latestToken = getHospitalityToken();
        const latestKey = getHospitalityPortalKey();
        const streamUrl = await requestSseStreamUrl(API_BASE_URL, '/hospitality/stream', {
          token: latestToken,
          portalKey: latestKey,
        });
        if (!streamUrl || isDisposed || sse || socket.connected) return;
        sse = new EventSource(streamUrl);
        sse.onopen = () => {
          if (!socket.connected) {
            setConnectionStatus('connected');
            setTransport('sse');
            if (hadConnectedOnceRef.current) {
              setReconnectCount((c) => c + 1);
              onReconnectRef.current?.();
            }
            hadConnectedOnceRef.current = true;
          }
        };
        sse.onerror = () => {
          if (!socket.connected) {
            setConnectionStatus('reconnecting');
          }
        };
        for (const ev of LISTEN_EVENTS) {
          sse.addEventListener(ev, (msg: MessageEvent) => {
            if (socket.connected) return;
            try {
              const parsed = msg.data ? JSON.parse(msg.data) : {};
              dispatchScopedEvent(ev, parsed);
            } catch {
              dispatchScopedEvent(ev, {});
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
          setTransport('websocket');
          if (hadConnectedOnceRef.current) {
            setReconnectCount((c) => c + 1);
            onReconnectRef.current?.();
          }
          hadConnectedOnceRef.current = true;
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

    const onDisconnect = () => {
      setConnectionStatus('disconnected');
      setTransport('none');
      if (sseFallbackTimer === null && !sse) {
        sseFallbackTimer = window.setTimeout(startSseFallback, 2500);
      }
    };

    const onConnectError = () => {
      setConnectionStatus('reconnecting');
      if (sseFallbackTimer === null && !sse) {
        sseFallbackTimer = window.setTimeout(startSseFallback, 2500);
      }
    };

    const onReconnectAttempt = () => setConnectionStatus('reconnecting');
    const onPong = (res?: { clientTs?: number }) => {
      if (res && typeof res.clientTs === 'number') {
        setLatencyMs(Math.max(1, Date.now() - res.clientTs));
      }
    };

    socket.on('connect', joinRooms);
    socket.io.on('reconnect_attempt', onReconnectAttempt);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('heartbeat:pong', onPong);

    const handlers = new Map<string, (payload: Record<string, unknown>) => void>();
    for (const ev of LISTEN_EVENTS) {
      const fn = (payload: Record<string, unknown>) => {
        dispatchScopedEvent(ev, payload || {});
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
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('heartbeat:pong', onPong);
      socket.io.off('reconnect_attempt', onReconnectAttempt);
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
    transport,
    latencyMs,
    lastEventAt,
    reconnectCount,
  };
}
