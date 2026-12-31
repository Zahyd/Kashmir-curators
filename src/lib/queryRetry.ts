/**
 * Extracts an HTTP status code from Error objects returned by API helpers.
 */
export function extractHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = (error as { status?: unknown; statusCode?: unknown }).status ??
    (error as { statusCode?: unknown }).statusCode;
  const num = Number(candidate);
  return Number.isFinite(num) && num >= 100 && num <= 599 ? num : null;
}

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

/**
 * Shared TanStack Query retry policy:
 * - Never retries deterministic client/auth/conflict denials (400/401/403/404/409/422).
 * - Limits retries for transient network or 5xx errors.
 */
export function shouldRetryQuery(
  failureCount: number,
  error: unknown,
  maxRetries = 1
): boolean {
  const status = extractHttpStatus(error);
  if (status !== null && NON_RETRYABLE_STATUSES.has(status)) {
    return false;
  }
  return failureCount < maxRetries;
}
