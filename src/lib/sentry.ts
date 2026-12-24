import { API_BASE_URL, isSearchBot } from '@/lib/api';
import { isPrivateBookingPage } from '@/lib/analytics';

type SentryModule = typeof import('@sentry/react');

const REDACTED = '[Filtered]';
const SENSITIVE_KEY_PATTERN =
  /(pass(word|wd)?|secret|token|jwt|auth(orization)?|cookie|session|portal[_-]?key|api[_-]?key|razorpay|stripe|signature|aadhaar|pan|passport|otp|pin|email|phone|mobile|address|credential)/i;

const PRIVATE_BOOKING_PATH = /(\/(?:hospitality\/(?:reservations\/)?public|(?:hotel|reception)\/confirm|inquiries\/public|itinerary|payment-request)\/)[^/?#\s"'<>]+/gi;
const JWT_TOKEN_REGEX = /\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g;
const BEARER_REGEX = /\bBearer\s+[a-zA-Z0-9._~+/=-]{8,}/gi;
const PORTAL_KEY_REGEX = /\bKC-[A-Z0-9-]{4,}\b/gi;
const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

let sentryModulePromise: Promise<SentryModule> | null = null;
let initialized = false;

export function scrubClientString(value: string): string {
  return value
    .replace(PRIVATE_BOOKING_PATH, '$1[Filtered]')
    .replace(/([?&](?:amp;)?(?:token|ticket|portalKey)=)[^\s&"'<>]+/gi, '$1[Filtered]')
    .replace(BEARER_REGEX, 'Bearer [Filtered]')
    .replace(JWT_TOKEN_REGEX, '[Filtered-JWT]')
    .replace(PORTAL_KEY_REGEX, 'KC-[Filtered]')
    .replace(EMAIL_REGEX, '[Filtered-Email]');
}

export function scrubClientUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://kashmircurators.local');
    parsed.pathname = parsed.pathname.replace(PRIVATE_BOOKING_PATH, '$1[Filtered]');
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_KEY_PATTERN.test(key) || key === 'ticket') {
        parsed.searchParams.set(key, REDACTED);
      }
    }
    return /^https?:\/\//i.test(rawUrl) ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return scrubClientString(rawUrl);
  }
}

export function scrubClientRecord(
  obj: Record<string, unknown>,
  depth = 0
): Record<string, unknown> {
  if (depth >= 4) return {};
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      next[k] = REDACTED;
    } else if (typeof v === 'string') {
      next[k] = scrubClientString(v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      next[k] = scrubClientRecord(v as Record<string, unknown>, depth + 1);
    } else {
      next[k] = v;
    }
  }
  return next;
}

export function getAllowedTracePropagationTargets(): Array<string | RegExp> {
  const targets: Array<string | RegExp> = [
    /^\/api/,
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api/,
    /^https:\/\/kashmir-curators-api\.onrender\.com\/api/,
  ];

  try {
    const apiUrl = new URL(API_BASE_URL);
    const originPattern = new RegExp(`^${apiUrl.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    targets.push(originPattern);
  } catch {
    // Keep default targets
  }

  return targets;
}

function loadSentryModule(): Promise<SentryModule> {
  if (!sentryModulePromise) {
    sentryModulePromise = import('@sentry/react');
  }
  return sentryModulePromise;
}

function parseSampleRate(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, parsed));
}

export async function initSentry(): Promise<void> {
  if (initialized || isSearchBot || isPrivateBookingPage()) return;

  const env = (import.meta as { env?: Record<string, string | undefined> }).env || {};
  const dsn = (env.VITE_SENTRY_DSN || '').trim();
  if (!dsn) return;

  initialized = true;
  const Sentry = await loadSentryModule();
  const isProd = env.MODE === 'production';

  Sentry.init({
    dsn,
    environment: env.VITE_SENTRY_ENVIRONMENT || env.MODE || 'production',
    release: env.VITE_SENTRY_RELEASE || env.VITE_APP_VERSION || 'kashmir-curators-web@1.0.0',
    sendDefaultPii: false,
    maxBreadcrumbs: 40,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.dedupeIntegration(),
    ],
    tracesSampleRate: parseSampleRate(env.VITE_SENTRY_TRACES_SAMPLE_RATE, isProd ? 0.15 : 1.0),
    tracePropagationTargets: getAllowedTracePropagationTargets(),
    replaysSessionSampleRate: parseSampleRate(env.VITE_SENTRY_REPLAYS_SESSION_RATE, 0.05),
    replaysOnErrorSampleRate: parseSampleRate(env.VITE_SENTRY_REPLAYS_ERROR_RATE, 1.0),
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications.',
      'AbortError',
      'Non-Error promise rejection captured',
      'Failed to fetch dynamically imported module',
    ],
    denyUrls: [
      /extensions\//i,
      /^chrome:\/\//i,
      /^chrome-extension:\/\//i,
      /^moz-extension:\/\//i,
    ],
    beforeSend(event) {
      if (isPrivateBookingPage()) return null;
      const next = { ...event };
      if (next.user) {
        next.user = {
          ...(next.user.id ? { id: String(next.user.id) } : {}),
          ...(next.user.segment ? { segment: String(next.user.segment) } : {}),
        };
      }
      if (next.request?.url) {
        next.request = {
          ...next.request,
          url: scrubClientUrl(next.request.url),
        };
        delete next.request.cookies;
        delete next.request.headers;
      }
      if (next.extra) {
        next.extra = scrubClientRecord(next.extra as Record<string, unknown>);
      }
      if (Array.isArray(next.breadcrumbs)) {
        next.breadcrumbs = next.breadcrumbs.map((b) => ({
          ...b,
          message: typeof b.message === 'string' ? scrubClientString(b.message) : b.message,
          data: b.data ? scrubClientRecord(b.data as Record<string, unknown>) : b.data,
        }));
      }
      return next;
    },
    beforeSendTransaction(transaction) {
      if (isPrivateBookingPage()) return null;
      if (transaction.transaction) transaction.transaction = scrubClientString(transaction.transaction);
      if (transaction.request?.url) transaction.request.url = scrubClientUrl(transaction.request.url);
      for (const span of transaction.spans ?? []) {
        if (span.description) span.description = scrubClientString(span.description);
        if (span.data) {
          for (const [key, value] of Object.entries(span.data)) {
            if (SENSITIVE_KEY_PATTERN.test(key)) span.data[key] = REDACTED;
            else if (typeof value === 'string') span.data[key] = scrubClientString(value);
            else if (Array.isArray(value)) {
              span.data[key] = value.map(item => typeof item === 'string' ? scrubClientString(item) : item);
            }
          }
        }
      }
      return transaction;
    },
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.category === 'ui.input') {
        return null;
      }
      const next = { ...breadcrumb };
      if (typeof next.message === 'string') {
        next.message = scrubClientString(next.message);
      }
      if (next.data) {
        const cleaned = scrubClientRecord(next.data as Record<string, unknown>);
        if (typeof cleaned.url === 'string') {
          cleaned.url = scrubClientUrl(cleaned.url);
        }
        next.data = cleaned;
      }
      return next;
    },
  });

  // Defer Session Replay recorder loading until after initial paint & main-thread idle
  const attachDeferredReplay = () => {
    void loadSentryModule().then((S) => {
      if (typeof S.addIntegration === 'function' && typeof S.replayIntegration === 'function') {
        S.addIntegration(
          S.replayIntegration({
            maskAllText: true,
            blockAllMedia: true,
            maskAllInputs: true,
          })
        );
      }
    });
  };

  if (typeof window !== 'undefined') {
    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof winWithIdle.requestIdleCallback === 'function') {
      winWithIdle.requestIdleCallback(attachDeferredReplay, { timeout: 4000 });
    } else {
      window.setTimeout(attachDeferredReplay, 2500);
    }
  }
}

export function setSentryUserContext(identity: { id?: string | null; role?: string | null } | null): void {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env || {};
  if (!(env.VITE_SENTRY_DSN || '').trim() || isSearchBot) return;

  void loadSentryModule().then((Sentry) => {
    if (!identity?.id) {
      Sentry.setUser(null);
      return;
    }
    Sentry.setUser({
      id: String(identity.id),
      segment: String(identity.role || 'user'),
    });
  });
}

export function captureFrontendException(
  error: Error,
  context?: { componentStack?: string | null; area?: string }
): void {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env || {};
  if (!(env.VITE_SENTRY_DSN || '').trim() || isSearchBot) return;

  void loadSentryModule().then((Sentry) => {
    Sentry.captureException(error, {
      tags: context?.area ? { area: context.area } : undefined,
      extra: context?.componentStack
        ? { componentStack: scrubClientString(context.componentStack) }
        : undefined,
    });
  });
}
