import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import { SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import { useSelectiveInventoryRefresh } from '@/modules/inventory';
import {
  agentApi,
  type AgentCreditLedgerData,
  type AgentStatsResponse,
  type AgentSupplyHold,
  getErrMsg,
} from '../lib/agentApi';
import type { LeadItem } from '../components/LeadKanbanBoard';

export type WorkspaceDataSource = 'leads' | 'stats' | 'credit' | 'holds';

export interface SourceSyncState {
  lastSyncedAt: string | null;
  error: string | null;
  isLoading: boolean;
  isRefreshing: boolean;
}

export type WorkspaceSyncMap = Record<WorkspaceDataSource, SourceSyncState>;

const INITIAL_SOURCE: SourceSyncState = {
  lastSyncedAt: null,
  error: null,
  isLoading: false,
  isRefreshing: false,
};

interface RealtimeLeadSocketPayload {
  customerName?: string;
  newStage?: string;
  destination?: string;
  type?: string;
  message?: string;
  section?: string;
}

interface UseAgentWorkspaceSyncOptions {
  enabled: boolean;
  /** True strictly for approved B2B agency users (`role === 'agent'` with active AGENCY org). */
  canFetchSupplyHolds?: boolean;
  token?: string | null;
  userId?: string;
  organizationId?: string | null;
  refreshUserProfile: () => Promise<void> | void;
  onStatsLoaded?: (stats: AgentStatsResponse) => void;
}

/**
 * Manages per-source authenticated sync for the B2B Travel Agent Workspace.
 * Key invariants:
 * - Only approved B2B agency accounts (`canFetchSupplyHolds === true`) poll `/agents/supply/holds`.
 * - HTTP 403 trips a per-source circuit breaker for the current identity (zero retry/refresh loops).
 * - HTTP 401 triggers at most one cooldown-gated `refreshUserProfile()` call.
 * - Promise.allSettled failures preserve last-known-good state and NEVER advance
 *   the failed source's lastSyncedAt timestamp.
 * - Socket.IO primary + ephemeral-ticket SSE fallback share one coalesced refresh
 *   scheduler (150ms) and clean up all listeners on unmount.
 */
export function useAgentWorkspaceSync({
  enabled,
  canFetchSupplyHolds = false,
  token,
  userId,
  organizationId,
  refreshUserProfile,
  onStatsLoaded,
}: UseAgentWorkspaceSyncOptions) {
  const scheduleInventoryRefresh = useSelectiveInventoryRefresh();

  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [agentStats, setAgentStats] = useState<AgentStatsResponse | null>(null);
  const [creditLedger, setCreditLedger] = useState<AgentCreditLedgerData | null>(null);
  const [activeHolds, setActiveHolds] = useState<AgentSupplyHold[]>([]);

  const [syncMap, setSyncMap] = useState<WorkspaceSyncMap>({
    leads: { ...INITIAL_SOURCE },
    stats: { ...INITIAL_SOURCE },
    credit: { ...INITIAL_SOURCE },
    holds: { ...INITIAL_SOURCE },
  });

  const [realtimeStatus, setRealtimeStatus] = useState<'connected' | 'reconnecting' | 'offline'>('offline');
  const [realtimeMode, setRealtimeMode] = useState<'websocket' | 'sse' | 'offline'>('offline');
  const [realtimeVersion, setRealtimeVersion] = useState(0);

  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orgIdRef = useRef<string | undefined>(organizationId || undefined);
  const onStatsLoadedRef = useRef(onStatsLoaded);
  onStatsLoadedRef.current = onStatsLoaded;
  const refreshUserProfileRef = useRef(refreshUserProfile);
  refreshUserProfileRef.current = refreshUserProfile;
  const scheduleInventoryRefreshRef = useRef(scheduleInventoryRefresh);
  scheduleInventoryRefreshRef.current = scheduleInventoryRefresh;
  const canFetchHoldsRef = useRef(canFetchSupplyHolds);
  canFetchHoldsRef.current = canFetchSupplyHolds;
  const deniedSourcesRef = useRef<Set<WorkspaceDataSource>>(new Set());
  const revokedRefreshTriggeredRef = useRef(false);
  const lastAuthRefreshRef = useRef(0);

  const identityKey = `${enabled ? '1' : '0'}|${userId || ''}|${organizationId || ''}|${canFetchSupplyHolds ? '1' : '0'}`;

  useEffect(() => {
    deniedSourcesRef.current.clear();
    revokedRefreshTriggeredRef.current = false;
    lastAuthRefreshRef.current = 0;

    if (!enabled) {
      setLeads([]);
      setAgentStats(null);
      setCreditLedger(null);
      setActiveHolds([]);
      setSyncMap({
        leads: { ...INITIAL_SOURCE },
        stats: { ...INITIAL_SOURCE },
        credit: { ...INITIAL_SOURCE },
        holds: { ...INITIAL_SOURCE },
      });
      return;
    }

    if (!canFetchSupplyHolds) {
      setActiveHolds([]);
      setSyncMap((prev) => ({
        ...prev,
        holds: { ...INITIAL_SOURCE },
      }));
    }
  }, [identityKey, enabled, canFetchSupplyHolds]);

  useEffect(() => {
    const resolvedOrgId = organizationId || agentStats?.organization?.id || undefined;
    orgIdRef.current = resolvedOrgId;
    if (resolvedOrgId && resolvedOrgId !== 'kc-primary-dmc' && socketRef.current?.connected) {
      socketRef.current.emit('join-tenant', resolvedOrgId);
    }
  }, [organizationId, agentStats?.organization?.id]);

  const markSourceStart = useCallback((sources: WorkspaceDataSource[]) => {
    setSyncMap((prev) => {
      const next = { ...prev };
      for (const s of sources) {
        const hasLoadedOnce = prev[s].lastSyncedAt !== null;
        next[s] = {
          ...prev[s],
          isLoading: !hasLoadedOnce,
          isRefreshing: hasLoadedOnce,
          error: null,
        };
      }
      return next;
    });
  }, []);

  const defaultSources = useCallback((): WorkspaceDataSource[] => {
    return canFetchHoldsRef.current ? ['leads', 'stats', 'credit', 'holds'] : ['leads', 'stats', 'credit'];
  }, []);

  const syncSources = useCallback(
    async (requested?: WorkspaceDataSource[], options?: { force?: boolean }) => {
      if (!enabled) return;
      const authToken = token || localStorage.getItem('auth_token') || '';
      if (!authToken) return;

      const force = Boolean(options?.force);
      const baseList = requested ?? defaultSources();
      const targets = Array.from(new Set(baseList)).filter((source) => {
        if (source === 'holds' && !canFetchHoldsRef.current) return false;
        if (!force && deniedSourcesRef.current.has(source)) return false;
        return true;
      });
      if (targets.length === 0) return;

      markSourceStart(targets);

      const runners: Record<WorkspaceDataSource, () => Promise<unknown>> = {
        leads: () => agentApi.getCRMLeads(authToken),
        stats: () => agentApi.getStats(authToken),
        credit: () => agentApi.getCreditLedger(authToken),
        holds: () => agentApi.getSupplyHolds(authToken),
      };

      const settled = await Promise.allSettled(targets.map((s) => runners[s]()));
      const completedAt = new Date().toISOString();
      let sawUnauthorized = false;
      let sawRevokedAgent = false;
      let anySuccess = false;

      const updates: Partial<WorkspaceSyncMap> = {};

      targets.forEach((source, idx) => {
        const result = settled[idx];
        if (result.status === 'fulfilled') {
          anySuccess = true;
          deniedSourcesRef.current.delete(source);
          updates[source] = {
            lastSyncedAt: completedAt,
            error: null,
            isLoading: false,
            isRefreshing: false,
          };
          if (source === 'leads' && Array.isArray(result.value)) {
            setLeads(result.value as LeadItem[]);
          } else if (source === 'stats' && result.value) {
            const st = result.value as AgentStatsResponse;
            setAgentStats(st);
            onStatsLoadedRef.current?.(st);
          } else if (source === 'credit' && result.value) {
            setCreditLedger(result.value as AgentCreditLedgerData);
          } else if (source === 'holds' && result.value) {
            const payload = result.value as { activeHolds?: AgentSupplyHold[] };
            setActiveHolds(Array.isArray(payload.activeHolds) ? payload.activeHolds : []);
          }
        } else {
          const reasonObj = result.reason as { status?: number; code?: string } | undefined;
          const status = Number(reasonObj?.status);
          if (status === 401) {
            sawUnauthorized = true;
          } else if (status === 403) {
            // Trip permanent authorization circuit breaker for this source until identity changes or manual force retry
            deniedSourcesRef.current.add(source);
            if (reasonObj?.code === 'AGENT_ACCESS_REVOKED') {
              sawRevokedAgent = true;
            }
          }
          // Preserve previous lastSyncedAt and last-known-good data on failure
          updates[source] = {
            lastSyncedAt: null, // Sentinel replaced inside functional updater below
            error: getErrMsg(result.reason, `Could not refresh ${source}`),
            isLoading: false,
            isRefreshing: false,
          };
        }
      });

      setSyncMap((prev) => {
        const next = { ...prev };
        for (const source of targets) {
          const patch = updates[source];
          if (!patch) continue;
          next[source] = {
            ...patch,
            lastSyncedAt: patch.error ? prev[source].lastSyncedAt : patch.lastSyncedAt,
          };
        }
        return next;
      });

      const now = Date.now();
      if (sawUnauthorized && now - lastAuthRefreshRef.current > 15_000) {
        lastAuthRefreshRef.current = now;
        void refreshUserProfileRef.current();
      } else if (sawRevokedAgent && !revokedRefreshTriggeredRef.current) {
        revokedRefreshTriggeredRef.current = true;
        void refreshUserProfileRef.current();
      }

      if (anySuccess) {
        setRealtimeVersion((v) => v + 1);
      }
    },
    [enabled, token, defaultSources, markSourceStart]
  );

  const fetchAll = useCallback(() => syncSources(undefined, { force: false }), [syncSources]);

  const scheduleRealtimeSync = useCallback(
    (sources?: WorkspaceDataSource[]) => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        void syncSources(sources);
      }, 150);
    },
    [syncSources]
  );

  useEffect(() => {
    if (!enabled) return;
    const authToken = token || localStorage.getItem('auth_token') || '';
    if (!authToken) return;

    void fetchAll();

    const socket = io(SOCKET_URL, {
      ...DEFAULT_SOCKET_OPTIONS,
      auth: (cb) => {
        cb({
          token: authToken,
          portalKey: localStorage.getItem('kashmir_portal_key') || '',
        });
      },
    });
    socketRef.current = socket;

    const joinAgentChannels = () => {
      if (userId) socket.emit('join-user', userId);
      socket.emit('join-agent', () => {});
      const orgId = orgIdRef.current;
      if (orgId && orgId !== 'kc-primary-dmc') {
        socket.emit('join-tenant', orgId);
      }
    };

    socket.on('connect', () => {
      setRealtimeStatus('connected');
      setRealtimeMode('websocket');
      joinAgentChannels();
      scheduleRealtimeSync();
    });

    socket.io.on('reconnect_attempt', () => {
      setRealtimeStatus('reconnecting');
    });

    socket.on('disconnect', () => {
      setRealtimeStatus('reconnecting');
    });

    socket.on('connect_error', () => {
      setRealtimeStatus('offline');
    });

    socket.on('NEW_INQUIRY', (lead: RealtimeLeadSocketPayload) => {
      toast.success('New Traveler Inquiry Received', {
        description: `${lead?.customerName || 'Traveler'} • ${lead?.destination || 'Kashmir'}`,
      });
      scheduleRealtimeSync(['leads', 'stats']);
    });

    socket.on('lead-updated', (data: RealtimeLeadSocketPayload) => {
      toast.info('Pipeline updated', {
        description: `${data?.customerName || 'Lead'} → ${String(data?.newStage || '').replace(/_/g, ' ')}`,
      });
      scheduleRealtimeSync(['leads', 'stats']);
    });

    const silentSyncEvents = [
      'STAGE_UPDATED',
      'LEAD_STAGE_UPDATED',
      'LEAD_CLAIMED',
      'lead-assigned',
      'lead-note-added',
      'reminder-scheduled',
      'reminder-updated',
      'PAYMENT_CONFIRMED',
      'BOOKING_STATUS_UPDATED',
      'booking-updated',
      'whatsapp-message-received',
      'whatsapp-message-sent',
      'agent-workspace-updated',
      'supply-hold',
      'supply-holds',
      'inventory-updated',
      'allotment-updated',
      'hotel-updated',
    ];

    silentSyncEvents.forEach((evt) => {
      socket.on(evt, (payload?: RealtimeLeadSocketPayload) => {
        if (evt === 'PAYMENT_CONFIRMED') {
          toast.success('Payment confirmation received');
        }
        if (
          evt === 'agent-workspace-updated' &&
          (payload?.section === 'verification' || payload?.section === 'subscription')
        ) {
          void refreshUserProfileRef.current();
        }
        if (
          evt === 'supply-hold' ||
          evt === 'supply-holds' ||
          evt === 'inventory-updated' ||
          evt === 'allotment-updated' ||
          evt === 'hotel-updated'
        ) {
          scheduleInventoryRefreshRef.current(evt);
          if (canFetchHoldsRef.current) {
            scheduleRealtimeSync(['holds']);
          }
          return;
        }
        scheduleRealtimeSync();
      });
    });

    const handlePermissionEvent = () => {
      void refreshUserProfileRef.current();
    };
    socket.on('permissions-updated', handlePermissionEvent);
    socket.on('partner-status-updated', handlePermissionEvent);

    socket.on('new-system-event', (data: RealtimeLeadSocketPayload) => {
      if (
        data?.type === 'CREATE' ||
        data?.type === 'INQUIRY_CREATED' ||
        data?.type === 'LEAD_CAPTURED'
      ) {
        toast.success('New Kashmir inquiry received', { description: data?.message });
      }
      scheduleRealtimeSync(['leads', 'stats']);
    });

    let eventSource: EventSource | null = null;
    let sseDisposed = false;

    void agentApi
      .getStreamUrl(authToken)
      .then((streamUrl) => {
        if (!streamUrl || sseDisposed || typeof EventSource === 'undefined') return;
        eventSource = new EventSource(streamUrl);
        eventSource.addEventListener('connected', () => {
          setRealtimeStatus((prev) => (prev === 'offline' ? 'connected' : prev));
          setRealtimeMode((prev) => (prev === 'offline' ? 'sse' : prev));
        });
        [
          'NEW_INQUIRY',
          'lead-updated',
          'STAGE_UPDATED',
          'LEAD_STAGE_UPDATED',
          'LEAD_CLAIMED',
          'lead-assigned',
          'lead-note-added',
          'reminder-scheduled',
          'reminder-updated',
          'PAYMENT_CONFIRMED',
          'BOOKING_STATUS_UPDATED',
          'booking-updated',
          'whatsapp-message-received',
          'whatsapp-message-sent',
          'agent-workspace-updated',
          'permissions-updated',
          'partner-status-updated',
          'supply-hold',
          'supply-holds',
          'inventory-updated',
          'allotment-updated',
          'new-system-event',
        ].forEach((evtName) => {
          eventSource?.addEventListener(evtName, () => {
            if (
              evtName === 'permissions-updated' ||
              evtName === 'partner-status-updated' ||
              evtName === 'agent-workspace-updated'
            ) {
              void refreshUserProfileRef.current();
            }
            if (
              evtName === 'supply-hold' ||
              evtName === 'supply-holds' ||
              evtName === 'inventory-updated' ||
              evtName === 'allotment-updated'
            ) {
              scheduleInventoryRefreshRef.current(evtName);
              if (canFetchHoldsRef.current) {
                scheduleRealtimeSync(['holds']);
              }
              return;
            }
            scheduleRealtimeSync();
          });
        });
      })
      .catch(() => {
        // SSE fallback optional
      });

    return () => {
      sseDisposed = true;
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      socketRef.current = null;
      socket.disconnect();
      if (eventSource) eventSource.close();
      setRealtimeStatus('offline');
      setRealtimeMode('offline');
    };
  }, [enabled, token, userId, organizationId, canFetchSupplyHolds, fetchAll, scheduleRealtimeSync]);

  const isAnyLoading =
    syncMap.leads.isLoading || syncMap.stats.isLoading || syncMap.credit.isLoading;
  const isAnyRefreshing =
    syncMap.leads.isRefreshing || syncMap.stats.isRefreshing || syncMap.credit.isRefreshing || syncMap.holds.isRefreshing;

  const latestSuccessfulSync =
    [syncMap.leads.lastSyncedAt, syncMap.stats.lastSyncedAt, syncMap.credit.lastSyncedAt, syncMap.holds.lastSyncedAt]
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() || null;

  return {
    leads,
    agentStats,
    creditLedger,
    activeHolds,
    setActiveHolds,
    syncMap,
    isAnyLoading,
    isAnyRefreshing,
    latestSuccessfulSync,
    realtimeStatus,
    realtimeMode,
    realtimeVersion,
    fetchAll,
    syncSources,
  };
}
