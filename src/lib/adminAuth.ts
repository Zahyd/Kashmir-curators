import { getPrimaryAuthToken, getTeamAuthToken } from './authSession';

/**
 * Returns the active administrator/staff bearer token from either TeamAuth
 * (`teamToken` / `team_auth_token`) or unified AuthContext (`auth_token` / `token`).
 */
export function getAdminAuthToken(): string | null {
  return getTeamAuthToken() || getPrimaryAuthToken();
}

export function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getAdminAuthToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}
