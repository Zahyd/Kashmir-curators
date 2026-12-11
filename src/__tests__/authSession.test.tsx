import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import {
  AUTH_STORAGE_KEYS,
  buildSocketAuthPayload,
  clearDriverPortalCredentials,
  clearHospitalityStoredSession,
  clearPrimaryAuthToken,
  clearTeamAuthSession,
  getAgentToken,
  getDriverOrPrimaryToken,
  getDriverPortalKey,
  getDriverPortalToken,
  getHospitalityLegacyKey,
  getHospitalityStoredSession,
  getPrimaryAuthToken,
  getPrimaryOrDriverToken,
  getStoredTeamUser,
  getTeamAuthToken,
  isNonEmptyCredential,
  requestSseStreamUrl,
  setDriverPortalKey,
  setDriverPortalToken,
  setPrimaryAuthToken,
  setTeamAuthSession,
} from '@/lib/authSession';
import { TeamAuthProvider, useTeamAuth } from '@/contexts/TeamAuthContext';

describe('authSession centralized credential & SSE ticket layer', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it('rejects null, undefined, and stringified placeholder tokens', () => {
    expect(isNonEmptyCredential(null)).toBe(false);
    expect(isNonEmptyCredential(undefined)).toBe(false);
    expect(isNonEmptyCredential('   ')).toBe(false);
    expect(isNonEmptyCredential('null')).toBe(false);
    expect(isNonEmptyCredential('undefined')).toBe(false);
    expect(isNonEmptyCredential(' jwt-abc ')).toBe(true);
  });

  it('resolves primary, team, driver, agent, and hospitality storage keys consistently', () => {
    localStorage.setItem(AUTH_STORAGE_KEYS.legacyToken, 'legacy-jwt');
    expect(getPrimaryAuthToken()).toBe('legacy-jwt');

    setPrimaryAuthToken('  primary-jwt  ');
    expect(getPrimaryAuthToken()).toBe('primary-jwt');
    expect(getAgentToken()).toBe('primary-jwt');
    expect(getAgentToken('explicit-agent-jwt')).toBe('explicit-agent-jwt');

    setTeamAuthSession({ id: 'u1', code: 'KC-01', role: 'sales', name: 'Sales Rep' }, 'team-jwt');
    expect(getTeamAuthToken()).toBe('team-jwt');
    expect(getStoredTeamUser<{ code: string }>()?.code).toBe('KC-01');

    setDriverPortalToken('drv-jwt');
    setDriverPortalKey('KC-DRV-111');
    expect(getDriverPortalToken()).toBe('drv-jwt');
    expect(getDriverPortalKey()).toBe('KC-DRV-111');
    expect(getPrimaryOrDriverToken()).toBe('primary-jwt');
    expect(getDriverOrPrimaryToken()).toBe('drv-jwt');

    localStorage.setItem(AUTH_STORAGE_KEYS.hospitalityLegacyKey, ' kc-hosp-alpha1 ');
    localStorage.setItem(
      AUTH_STORAGE_KEYS.hospitalitySession,
      JSON.stringify({ accessKey: 'KC-HOSP-ALPHA1', role: 'hospitality' })
    );
    expect(getHospitalityLegacyKey()).toBe('kc-hosp-alpha1');
    expect(getHospitalityStoredSession<{ accessKey: string }>()?.accessKey).toBe('KC-HOSP-ALPHA1');

    expect(buildSocketAuthPayload()).toEqual({
      token: 'team-jwt',
      portalKey: 'KC-DRV-111',
    });

    clearPrimaryAuthToken();
    clearTeamAuthSession();
    clearDriverPortalCredentials();
    clearHospitalityStoredSession();

    expect(getPrimaryAuthToken()).toBeNull();
    expect(getTeamAuthToken()).toBeNull();
    expect(getDriverPortalToken()).toBeNull();
    expect(getDriverPortalKey()).toBeNull();
    expect(getHospitalityStoredSession()).toBeNull();
  });

  it('exchanges Bearer JWTs and Portal Access Keys for ephemeral ?ticket= URLs without leaking secrets into query strings', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ ticket: 'ephemeral-sse-ticket-123', expiresInSeconds: 60 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const jwtStreamUrl = await requestSseStreamUrl('https://api.example.com/api', '/driver/stream', {
      token: 'secret-driver-jwt',
      portalKey: 'KC-DRV-SECRET',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).toBe('https://api.example.com/api/auth/sse-ticket');
    expect(calledInit?.method).toBe('POST');
    expect(calledInit?.headers).toEqual({
      Authorization: 'Bearer secret-driver-jwt',
      'x-portal-key': 'KC-DRV-SECRET',
    });
    expect(jwtStreamUrl).toBe('https://api.example.com/api/driver/stream?ticket=ephemeral-sse-ticket-123');
    expect(jwtStreamUrl).not.toContain('secret-driver-jwt');
    expect(jwtStreamUrl).not.toContain('KC-DRV-SECRET');

    fetchMock.mockClear();
    const keyStreamUrl = await requestSseStreamUrl('https://api.example.com', 'hospitality/stream', {
      token: 'KC-HOSP-KEY99',
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      'x-portal-key': 'KC-HOSP-KEY99',
    });
    expect(keyStreamUrl).toBe('https://api.example.com/api/hospitality/stream?ticket=ephemeral-sse-ticket-123');
    expect(keyStreamUrl).not.toContain('KC-HOSP-KEY99');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }));
    const failedUrl = await requestSseStreamUrl('https://api.example.com/api', '/sales/stream', {
      token: 'expired-jwt',
    });
    expect(failedUrl).toBeNull();
  });

  it('revalidates cached TeamAuthContext session against /auth/me on mount and clears revoked storage', async () => {
    setTeamAuthSession(
      { id: 'spoof-1', code: 'KC-FAKE', name: 'Spoofed Admin', role: 'admin' },
      'stale-team-jwt'
    );

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let observedRole: string | null | undefined = 'pending';
    const Probe = () => {
      const { teamUser, isTeamLoading } = useTeamAuth();
      observedRole = isTeamLoading ? 'loading' : teamUser?.role ?? null;
      return <div data-testid="team-probe">{String(observedRole)}</div>;
    };

    render(
      <TeamAuthProvider>
        <Probe />
      </TeamAuthProvider>
    );

    await waitFor(() => {
      expect(observedRole).toBeNull();
    });
    expect(getTeamAuthToken()).toBeNull();
    expect(getStoredTeamUser()).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });
});
