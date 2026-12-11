/**
 * Centralized frontend session & token management layer.
 * Consolidates storage keys across traveler, team/sales, hospitality, agent, and driver portals
 * and exchanges long-lived tokens for ephemeral 60s SSE tickets before opening EventSource streams.
 */

export const AUTH_STORAGE_KEYS = {
  primaryToken: 'auth_token',
  legacyToken: 'token',
  teamToken: 'teamToken',
  teamAuthToken: 'team_auth_token',
  teamUser: 'team_user',
  salesUser: 'sales_user',
  portalKey: 'kashmir_portal_key',
  hospitalityToken: 'hospitality_token',
  hospitalitySession: 'hospitality_session',
  hospitalityLegacyToken: 'hospitality_portal_token',
  hospitalityLegacyKey: 'hospitality_portal_key',
  driverToken: 'driver_portal_token',
  driverKey: 'driver_portal_key',
} as const;

export function isNonEmptyCredential(value?: string | null): value is string {
  return Boolean(value && value.trim() && value !== 'null' && value !== 'undefined');
}

function safeRead(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeWrite(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function safeRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getPrimaryAuthToken(): string | null {
  const candidates = [safeRead(AUTH_STORAGE_KEYS.primaryToken), safeRead(AUTH_STORAGE_KEYS.legacyToken)];
  for (const cand of candidates) {
    if (isNonEmptyCredential(cand)) return cand.trim();
  }
  return null;
}

export function setPrimaryAuthToken(token: string): void {
  if (!isNonEmptyCredential(token)) return;
  safeWrite(AUTH_STORAGE_KEYS.primaryToken, token.trim());
}

export function clearPrimaryAuthToken(): void {
  safeRemove(AUTH_STORAGE_KEYS.primaryToken);
  safeRemove(AUTH_STORAGE_KEYS.legacyToken);
}

export function getTeamAuthToken(): string | null {
  const candidates = [safeRead(AUTH_STORAGE_KEYS.teamToken), safeRead(AUTH_STORAGE_KEYS.teamAuthToken)];
  for (const cand of candidates) {
    if (isNonEmptyCredential(cand)) return cand.trim();
  }
  return null;
}

export function getStoredTeamUser<T = Record<string, unknown>>(): T | null {
  try {
    const raw = safeRead(AUTH_STORAGE_KEYS.teamUser);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setTeamAuthSession(user: unknown, token?: string | null): void {
  if (user !== undefined && user !== null) {
    safeWrite(AUTH_STORAGE_KEYS.teamUser, JSON.stringify(user));
  }
  if (isNonEmptyCredential(token)) {
    const clean = token.trim();
    safeWrite(AUTH_STORAGE_KEYS.teamToken, clean);
    safeWrite(AUTH_STORAGE_KEYS.teamAuthToken, clean);
  }
}

export function clearTeamAuthSession(): void {
  safeRemove(AUTH_STORAGE_KEYS.teamUser);
  safeRemove(AUTH_STORAGE_KEYS.salesUser);
  safeRemove(AUTH_STORAGE_KEYS.teamToken);
  safeRemove(AUTH_STORAGE_KEYS.teamAuthToken);
}

export function getDriverPortalToken(): string | null {
  const cand = safeRead(AUTH_STORAGE_KEYS.driverToken);
  return isNonEmptyCredential(cand) ? cand.trim() : null;
}

export function setDriverPortalToken(token: string): void {
  if (isNonEmptyCredential(token)) {
    safeWrite(AUTH_STORAGE_KEYS.driverToken, token.trim());
  }
}

export function getDriverPortalKey(): string | null {
  const cand = safeRead(AUTH_STORAGE_KEYS.driverKey);
  return isNonEmptyCredential(cand) ? cand.trim() : null;
}

export function setDriverPortalKey(key: string): void {
  if (isNonEmptyCredential(key)) {
    safeWrite(AUTH_STORAGE_KEYS.driverKey, key.trim());
  }
}

export function clearDriverPortalCredentials(): void {
  safeRemove(AUTH_STORAGE_KEYS.driverToken);
  safeRemove(AUTH_STORAGE_KEYS.driverKey);
}

export function getHospitalityStoredSession<T = Record<string, unknown>>(): T | null {
  try {
    const raw = safeRead(AUTH_STORAGE_KEYS.hospitalitySession);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function getHospitalityLegacyKey(): string {
  const cand = safeRead(AUTH_STORAGE_KEYS.hospitalityLegacyKey);
  return isNonEmptyCredential(cand) ? cand.trim() : '';
}

export function getPrimaryOrDriverToken(): string {
  return getPrimaryAuthToken() || getDriverPortalToken() || '';
}

export function getDriverOrPrimaryToken(): string {
  return getDriverPortalToken() || getPrimaryAuthToken() || '';
}

export function clearHospitalityStoredSession(): void {
  safeRemove(AUTH_STORAGE_KEYS.hospitalitySession);
  safeRemove(AUTH_STORAGE_KEYS.hospitalityToken);
  safeRemove(AUTH_STORAGE_KEYS.hospitalityLegacyToken);
  safeRemove(AUTH_STORAGE_KEYS.hospitalityLegacyKey);
}

export function getAgentToken(explicitToken?: string | null): string {
  const candidates = [
    explicitToken,
    getPrimaryAuthToken(),
    getTeamAuthToken(),
  ];
  for (const cand of candidates) {
    if (isNonEmptyCredential(cand)) return cand.trim();
  }
  return '';
}

export function buildSocketAuthPayload(): Record<string, string> {
  const token =
    getTeamAuthToken() ||
    getPrimaryAuthToken() ||
    safeRead(AUTH_STORAGE_KEYS.hospitalityToken) ||
    getDriverPortalToken() ||
    '';
  const portalKey =
    safeRead(AUTH_STORAGE_KEYS.portalKey) ||
    getDriverPortalKey() ||
    safeRead(AUTH_STORAGE_KEYS.hospitalityLegacyKey) ||
    '';

  const payload: Record<string, string> = {};
  if (isNonEmptyCredential(token)) payload.token = token.trim();
  if (isNonEmptyCredential(portalKey)) payload.portalKey = portalKey.trim();
  return payload;
}

/**
 * Exchanges a bearer token or x-portal-key header credential for an ephemeral 60s `?ticket=`
 * so long-lived credentials never appear in browser history or HTTP proxy access logs.
 */
export async function requestSseStreamUrl(
  apiBaseUrl: string,
  streamEndpointPath: string,
  creds: { token?: string | null; portalKey?: string | null }
): Promise<string | null> {
  const cleanToken = isNonEmptyCredential(creds.token) ? creds.token.trim() : '';
  const cleanKey = isNonEmptyCredential(creds.portalKey) ? creds.portalKey.trim() : '';
  if (!cleanToken && !cleanKey) return null;

  const base = apiBaseUrl.replace(/\/+$/, '');
  const normalizedBase = base.endsWith('/api') ? base : `${base}/api`;
  const normalizedStreamPath = streamEndpointPath.startsWith('/') ? streamEndpointPath : `/${streamEndpointPath}`;

  const headers: Record<string, string> = {};
  if (cleanToken) {
    if (cleanToken.toUpperCase().startsWith('KC-')) {
      headers['x-portal-key'] = cleanToken;
    } else {
      headers['Authorization'] = `Bearer ${cleanToken}`;
    }
  }
  if (cleanKey && !headers['x-portal-key']) {
    headers['x-portal-key'] = cleanKey;
  }

  try {
    const res = await fetch(`${normalizedBase}/auth/sse-ticket`, {
      method: 'POST',
      headers,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ticket?: string };
    if (!data?.ticket) return null;
    return `${normalizedBase}${normalizedStreamPath}?ticket=${encodeURIComponent(data.ticket)}`;
  } catch {
    return null;
  }
}
