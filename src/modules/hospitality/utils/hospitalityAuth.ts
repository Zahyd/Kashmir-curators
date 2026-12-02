import type { HospitalitySession } from '../types/hospitality';

let verifiedStaffFallbackToken: string | null = null;

const isValidTokenString = (value?: string | null): value is string =>
  Boolean(value && value.trim() && value !== 'null' && value !== 'undefined');

/**
 * Registers an in-memory fallback token from AuthContext ONLY when the logged-in
 * user holds an authorized hospitality/staff role (never a tourist JWT).
 */
export const setHospitalityStaffFallbackToken = (token: string | null): void => {
  verifiedStaffFallbackToken = isValidTokenString(token) ? token.trim() : null;
};

export const getHospitalitySession = (): HospitalitySession | null => {
  try {
    const raw = localStorage.getItem('hospitality_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HospitalitySession;
    return parsed && parsed.accessKey ? parsed : null;
  } catch {
    return null;
  }
};

export const setHospitalitySession = (session: HospitalitySession, token?: string | null): void => {
  try {
    localStorage.setItem('hospitality_session', JSON.stringify(session));
    if (isValidTokenString(token)) {
      localStorage.setItem('hospitality_token', token.trim());
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
};

export const clearHospitalitySession = (): void => {
  try {
    localStorage.removeItem('hospitality_session');
    localStorage.removeItem('hospitality_token');
  } catch {
    // Ignore storage errors
  }
};

export const getHospitalityPortalKey = (): string => {
  const session = getHospitalitySession();
  if (isValidTokenString(session?.accessKey)) {
    return session!.accessKey.trim();
  }
  try {
    const k = localStorage.getItem('kashmir_portal_key');
    if (isValidTokenString(k)) return k.trim();
  } catch {
    // Ignore storage errors
  }
  return '';
};

/**
 * Resolves the active credential for /api/hospitality, /api/hotels/operations, and /api/attendance.
 * Strict precedence:
 *   1. hospitality_token
 *   2. teamToken
 *   3. team_auth_token
 *   4. verified staff fallback token (in-memory, role-checked)
 *   5. explicit fallbackToken (only if it is not an unverified tourist auth_token)
 *   6. hospitality_session.accessKey
 */
export const getHospitalityToken = (fallbackToken?: string | null): string => {
  let storedHospitalityToken: string | null = null;
  let storedTeamToken: string | null = null;
  let storedTeamAuthToken: string | null = null;
  let storedTouristToken: string | null = null;

  try {
    storedHospitalityToken = localStorage.getItem('hospitality_token');
    storedTeamToken = localStorage.getItem('teamToken');
    storedTeamAuthToken = localStorage.getItem('team_auth_token');
    storedTouristToken = localStorage.getItem('auth_token');
  } catch {
    // Ignore storage errors
  }

  const portalKey = getHospitalityPortalKey();

  const safeExplicitFallback =
    isValidTokenString(fallbackToken) &&
    (!isValidTokenString(storedTouristToken) || fallbackToken.trim() !== storedTouristToken.trim())
      ? fallbackToken.trim()
      : null;

  const candidates = [
    storedHospitalityToken,
    storedTeamToken,
    storedTeamAuthToken,
    verifiedStaffFallbackToken,
    safeExplicitFallback,
    portalKey,
  ];

  for (const cand of candidates) {
    if (isValidTokenString(cand)) {
      return cand.trim();
    }
  }

  return '';
};

export const getHospitalityHeaders = (fallbackToken?: string | null): Record<string, string> => {
  const portalKey = getHospitalityPortalKey();
  const token = getHospitalityToken(fallbackToken);
  const headers: Record<string, string> = {};

  if (isValidTokenString(portalKey)) {
    headers['x-portal-key'] = portalKey;
  }

  if (isValidTokenString(token)) {
    headers['Authorization'] = `Bearer ${token}`;
  } else if (isValidTokenString(portalKey)) {
    headers['Authorization'] = `Bearer ${portalKey}`;
  }

  return headers;
};
