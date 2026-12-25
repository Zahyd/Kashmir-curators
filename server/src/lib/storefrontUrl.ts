import { Request } from 'express';

// Private links must never derive their destination from request headers.
export function storefrontUrl(path: string) {
  const configured = process.env.FRONTEND_URL?.trim();
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('Set FRONTEND_URL to the HTTPS storefront origin before sending booking links.');
  }
  const origin = new URL(configured || 'https://kashmir-curators.vercel.app');
  const url = new URL(path, origin);
  const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== origin.origin || url.username || url.password || (url.protocol !== 'https:' && !local)) {
    throw new Error('Booking links require an HTTPS storefront URL.');
  }
  return url;
}

const DEFAULT_FALLBACK_PUBLIC_URL =
  process.env.PUBLIC_APP_URL ||
  process.env.FRONTEND_URL ||
  'https://kashmir-curators.vercel.app';

export const PLATFORM_CANONICAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'kashmircurators.com',
  'www.kashmircurators.com',
  'thekashmircurators.com',
  'www.thekashmircurators.com',
  'kashmir-curators.vercel.app',
  'kashmir-curators-api.onrender.com',
]);

export function normalizeHostname(rawHost?: string | null): string {
  if (!rawHost) return '';
  return String(rawHost)
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');
}

export function isPlatformCanonicalHost(rawHost?: string | null): boolean {
  const host = normalizeHostname(rawHost);
  if (!host) return true;
  if (PLATFORM_CANONICAL_HOSTS.has(host)) return true;
  if (/^kashmir-(curators|connect)(-[a-z0-9-]+)?\.vercel\.app$/i.test(host)) return true;
  if (/\.onrender\.com$/i.test(host)) return true;
  return false;
}

export interface StorefrontOrgUrlTarget {
  domain?: string | null;
  domainVerifiedAt?: Date | string | null;
  slug?: string | null;
}

/**
 * Resolves the authoritative public web origin for shareable itinerary & payment links
 * without hardcoding a single platform origin across custom-domain tenants.
 */
export function resolvePublicAppBaseUrl(
  req?: Request | null,
  org?: StorefrontOrgUrlTarget | null
): string {
  if (org?.domain && org?.domainVerifiedAt) {
    const cleanDomain = normalizeHostname(org.domain);
    if (cleanDomain) {
      return `https://${cleanDomain}`;
    }
  }

  if (process.env.PUBLIC_APP_URL) {
    return String(process.env.PUBLIC_APP_URL).replace(/\/+$/, '');
  }

  const reqOrigin = req?.headers?.origin ? String(req.headers.origin).trim() : '';
  if (reqOrigin && /^https?:\/\//i.test(reqOrigin)) {
    return reqOrigin.replace(/\/+$/, '');
  }

  const forwardedHost = normalizeHostname(
    (req?.headers?.['x-storefront-host'] as string) ||
      (req?.headers?.['x-forwarded-host'] as string) ||
      req?.get?.('host')
  );
  if (forwardedHost && !/\.onrender\.com$/i.test(forwardedHost)) {
    const proto = req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const rawHostWithPort =
      (req?.headers?.['x-storefront-host'] as string) ||
      (req?.headers?.['x-forwarded-host'] as string) ||
      req?.get?.('host') ||
      forwardedHost;
    return `${proto}://${rawHostWithPort.replace(/\/+$/, '')}`;
  }

  return DEFAULT_FALLBACK_PUBLIC_URL.replace(/\/+$/, '');
}
