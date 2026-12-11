import type { HospitalitySession } from '../types/hospitality';
import {
  AUTH_STORAGE_KEYS,
  clearHospitalityStoredSession,
  getPrimaryAuthToken,
  getTeamAuthToken,
  isNonEmptyCredential,
} from '@/lib/authSession';

let verifiedStaffFallbackToken: string | null = null;

const isValidTokenString = isNonEmptyCredential;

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
  clearHospitalityStoredSession();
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
  let storedTeamAuthToken: string | null = null;

  try {
    storedHospitalityToken = localStorage.getItem(AUTH_STORAGE_KEYS.hospitalityToken);
    storedTeamAuthToken = getTeamAuthToken();
  } catch {
    // Ignore storage errors
  }

  const storedTouristToken = getPrimaryAuthToken();
  const portalKey = getHospitalityPortalKey();

  const safeExplicitFallback =
    isValidTokenString(fallbackToken) &&
    (!isValidTokenString(storedTouristToken) || fallbackToken.trim() !== storedTouristToken.trim())
      ? fallbackToken.trim()
      : null;

  const candidates = [
    storedHospitalityToken,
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
