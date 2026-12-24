import type { Breadcrumb, ErrorEvent, Event } from '@sentry/node';

export const REDACTED = '[Filtered]';

const SENSITIVE_KEY_PATTERN =
  /(pass(word|wd)?|secret|token|jwt|auth(orization)?|cookie|session|portal[_-]?key|api[_-]?key|private[_-]?key|credit[_-]?card|card[_-]?number|cvv|cvc|otp|pin|signature|aadhaar|pan|passport|ssn|license|dsn|database_url|gmail_app_password|razorpay|stripe)/i;

const PII_CONTACT_KEY_PATTERN =
  /(^|_|\.)(email|phone|mobile|contact|telephone|customerPhone|customerEmail|assignedContact|userEmail|ip_address|ipAddress)$/i;

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'ticket',
  'access_token',
  'refresh_token',
  'id_token',
  'credentialtoken',
  'portalkey',
  'key',
  'apikey',
  'api_key',
  'secret',
  'password',
  'sig',
  'signature',
  'code',
]);

const JWT_TOKEN_REGEX = /\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g;
const BEARER_REGEX = /\bBearer\s+[a-zA-Z0-9._~+/=-]{8,}/gi;
const PORTAL_KEY_REGEX = /\bKC-[A-Z0-9-]{4,}\b/gi;
const DB_URL_REGEX = /\bpostgres(ql)?:\/\/[^\s"'`]+/gi;
const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

export function redactBookingLinks(input: string) {
  return input
    .replace(/(\/(?:hospitality\/(?:reservations\/)?public|(?:hotel|reception)\/confirm|inquiries\/public|itinerary|payment-request)\/)[^/?#\s"'<>]+/gi, '$1[Filtered]')
    .replace(/([?&](?:amp;)?(?:token|ticket|portalKey)=)[^\s&"'<>]+/gi, '$1[Filtered]');
}

export function scrubStringSecrets(input: string): string {
  return redactBookingLinks(input)
    .replace(DB_URL_REGEX, 'postgresql://[Filtered]')
    .replace(BEARER_REGEX, 'Bearer [Filtered]')
    .replace(JWT_TOKEN_REGEX, '[Filtered-JWT]')
    .replace(PORTAL_KEY_REGEX, 'KC-[Filtered]')
    .replace(EMAIL_REGEX, '[Filtered-Email]');
}

export function scrubUrlQuery(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  try {
    const isAbsolute = /^https?:\/\//i.test(rawUrl);
    const base = isAbsolute ? undefined : 'https://scrub.local';
    const parsed = new URL(rawUrl, base);
    parsed.pathname = redactBookingLinks(parsed.pathname);

    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || SENSITIVE_KEY_PATTERN.test(key)) {
        parsed.searchParams.set(key, REDACTED);
      }
    }

    if (isAbsolute) {
      return parsed.toString();
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return scrubStringSecrets(rawUrl);
  }
}

export function scrubSentryValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubStringSecrets(value);
  if (typeof value !== 'object') return value;
  if (depth >= 6) return '[Truncated]';

  if (seen.has(value as object)) return '[Circular]';
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => scrubSentryValue(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key) || PII_CONTACT_KEY_PATTERN.test(key)) {
      out[key] = REDACTED;
      continue;
    }
    out[key] = scrubSentryValue(val, depth + 1, seen);
  }
  return out;
}

export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const next: Breadcrumb = { ...breadcrumb };
  if (typeof next.message === 'string') {
    next.message = scrubStringSecrets(next.message);
  }
  if (next.data && typeof next.data === 'object') {
    const scrubbedData = scrubSentryValue(next.data) as Record<string, unknown>;
    if (typeof scrubbedData.url === 'string') {
      scrubbedData.url = scrubUrlQuery(scrubbedData.url);
    }
    if (typeof scrubbedData.from === 'string') {
      scrubbedData.from = scrubUrlQuery(scrubbedData.from);
    }
    if (typeof scrubbedData.to === 'string') {
      scrubbedData.to = scrubUrlQuery(scrubbedData.to);
    }
    next.data = scrubbedData;
  }
  return next;
}

export function scrubSentryEvent<T extends Event>(event: T): T {
  const cloned = { ...event };
  if (cloned.message) cloned.message = scrubStringSecrets(cloned.message);
  if (cloned.transaction) cloned.transaction = scrubStringSecrets(cloned.transaction);
  if (cloned.spans) {
    cloned.spans = cloned.spans.map(span => ({
      ...span,
      description: span.description && scrubStringSecrets(span.description),
      data: span.data && scrubSentryValue(span.data) as typeof span.data,
    }));
  }

  if (cloned.user) {
    cloned.user = {
      ...(cloned.user.id ? { id: String(cloned.user.id) } : {}),
      ...(cloned.user.segment ? { segment: String(cloned.user.segment) } : {}),
    };
  }

  if (cloned.request) {
    const nextReq = { ...cloned.request };
    if (nextReq.url) nextReq.url = scrubUrlQuery(nextReq.url);
    if (nextReq.query_string && typeof nextReq.query_string === 'string') {
      nextReq.query_string = scrubUrlQuery(`?${nextReq.query_string.replace(/^\?/, '')}`)?.slice(1) || '';
    }
    if (nextReq.headers) {
      const headersOut: Record<string, string> = {};
      for (const [k, v] of Object.entries(nextReq.headers)) {
        if (SENSITIVE_KEY_PATTERN.test(k)) {
          headersOut[k] = REDACTED;
        } else if (typeof v === 'string') {
          headersOut[k] = scrubStringSecrets(v);
        }
      }
      nextReq.headers = headersOut;
    }
    delete nextReq.cookies;
    if (nextReq.data !== undefined) {
      nextReq.data = scrubSentryValue(nextReq.data);
    }
    cloned.request = nextReq;
  }

  if (cloned.extra) {
    cloned.extra = scrubSentryValue(cloned.extra) as Record<string, unknown>;
  }

  if (cloned.contexts) {
    const safeContexts: Record<string, Record<string, unknown> | undefined> = {};
    for (const [k, v] of Object.entries(cloned.contexts)) {
      safeContexts[k] = v ? (scrubSentryValue(v) as Record<string, unknown>) : undefined;
    }
    cloned.contexts = safeContexts as ErrorEvent['contexts'];
  }

  if (Array.isArray(cloned.breadcrumbs)) {
    cloned.breadcrumbs = cloned.breadcrumbs.map((b) => scrubSentryBreadcrumb(b));
  }

  return cloned;
}
