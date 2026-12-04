import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubUrlQuery } from './lib/sentryScrub';

const HEALTH_AND_NOISE_PATHS = new Set([
  '/',
  '/health',
  '/health-check',
  '/db-check',
  '/api/health',
  '/api/health-check',
  '/api/db-check',
  '/favicon.ico',
]);

function parseSampleRate(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, parsed));
}

const isProduction = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test' || process.env.E2E_TEST === 'true';
const dsn = (process.env.SENTRY_DSN || '').trim();
const isSentryActive = Boolean(dsn && !isTest);

const defaultTraceRate = isProduction ? 0.2 : 0.5;
const configuredTraceRate = parseSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, defaultTraceRate);
const configuredProfileRate = parseSampleRate(process.env.SENTRY_PROFILES_SAMPLE_RATE, isProduction ? 0.1 : 0.25);

const release =
  process.env.SENTRY_RELEASE ||
  process.env.RENDER_GIT_COMMIT ||
  process.env.GITHUB_SHA ||
  `kashmir-curators-api@${process.env.npm_package_version || '1.0.0'}`;

if (isSentryActive) {
  Sentry.init({
    dsn,
    enabled: true,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release,
    sendDefaultPii: false,
    maxBreadcrumbs: 50,
    integrations: [
      Sentry.prismaIntegration(),
      Sentry.dedupeIntegration(),
      nodeProfilingIntegration(),
    ],
    tracesSampler: (samplingContext) => {
      const name = String(samplingContext.name || '');
      const method = String(samplingContext.attributes?.['http.request.method'] || '').toUpperCase();
      if (method === 'OPTIONS') return 0;
      const normalizedPath = name.replace(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i, '').split('?')[0];
      if (HEALTH_AND_NOISE_PATHS.has(normalizedPath)) return 0;
      return configuredTraceRate;
    },
    profilesSampleRate: configuredProfileRate,
    ignoreErrors: [
      'Origin not allowed by CORS',
      'Origin not allowed by Socket.IO CORS',
      'ECONNABORTED',
      'aborted',
    ],
    beforeSend: (event) => scrubSentryEvent(event),
    beforeSendTransaction: (transaction) => {
      const scrubbed = scrubSentryEvent(transaction);
      if (scrubbed.transaction) {
        scrubbed.transaction = scrubUrlQuery(scrubbed.transaction) || scrubbed.transaction;
      }
      return scrubbed;
    },
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
  });
}

export { isSentryActive, release as sentryRelease };
export default Sentry;
