#!/usr/bin/env node
/**
 * Centralized Content Security Policy & Security Headers source of truth
 * shared across Vercel (`vercel.json`) and future Cloudflare Pages (`public/_headers`).
 *
 * Guarantees:
 * - Zero unrestricted wildcards (`*`, `https:`, `http:`) in CSP directives.
 * - Explicit HTTPS origin allowlists derived from audited application and live catalog media.
 * - Drift detection via `--check` (CI/local verification).
 *
 * Usage:
 *   node scripts/csp-policy.mjs --write
 *   node scripts/csp-policy.mjs --check
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const CSP_DIRECTIVES = {
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    'https://accounts.google.com',
    'https://checkout.razorpay.com',
    'https://js.stripe.com',
    'https://browser.sentry-cdn.com',
    'https://unpkg.com',
  ],
  'style-src': [
    "'self'",
    "'unsafe-inline'",
    'https://fonts.googleapis.com',
    'https://unpkg.com',
  ],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
  'img-src': [
    "'self'",
    'data:',
    'blob:',
    // Primary media & avatar CDNs
    'https://res.cloudinary.com',
    'https://images.unsplash.com',
    'https://images.pexels.com',
    'https://lh3.googleusercontent.com',
    // Payments & API-proxied media / QR assets
    'https://*.razorpay.com',
    'https://kashmir-curators-api.onrender.com',
    // Interactive map tiles on /cabs (CartoDB / Leaflet)
    'https://*.basemaps.cartocdn.com',
    // Airline logos referenced by flightService.ts
    'https://pics.avs.io',
    // Verified live catalog partner image origins (migrate to Cloudinary long-term)
    'https://dynamic-media-cdn.tripadvisor.com',
    'https://www.thelalit.com',
    'https://content.skyscnr.com',
    'https://static.vecteezy.com',
    'https://www.vibrantfootsteps.com',
    // Temporary: 4 existing curated packages use Google thumbnail cache URLs.
    // Remove once migrated to Cloudinary (tracked in PRODUCTION_FIX_REPORT.md).
    'https://encrypted-tbn0.gstatic.com',
  ],
  'connect-src': [
    "'self'",
    'https://kashmir-curators-api.onrender.com',
    'wss://kashmir-curators-api.onrender.com',
    'https://*.ingest.sentry.io',
    'https://*.sentry.io',
    'https://accounts.google.com',
    'https://api.razorpay.com',
    'https://lumberjack.razorpay.com',
    'https://api.stripe.com',
    // Geocoding autocomplete & reverse lookup on /cabs
    'https://nominatim.openstreetmap.org',
  ],
  'frame-src': [
    "'self'",
    'https://accounts.google.com',
    'https://api.razorpay.com',
    'https://checkout.razorpay.com',
    'https://js.stripe.com',
  ],
  'form-action': [
    "'self'",
    'https://api.razorpay.com',
    'https://checkout.razorpay.com',
    'https://checkout.stripe.com',
  ],
  'frame-ancestors': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'upgrade-insecure-requests': [],
};

export function buildCspHeader(directives = CSP_DIRECTIVES) {
  return (
    Object.entries(directives)
      .map(([name, sources]) => (sources.length ? `${name} ${sources.join(' ')}` : name))
      .join('; ') + ';'
  );
}

export const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  { key: 'Content-Security-Policy', value: buildCspHeader() },
];

export function validateCspHeader(csp) {
  const issues = [];
  const parts = csp.split(';').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const directive = tokens[0];
    const sources = tokens.slice(1);
    for (const src of sources) {
      if (src === '*' || src === 'https:' || src === 'http:' || src === 'wss:') {
        issues.push(`Disallowed unrestricted wildcard source "${src}" in ${directive}`);
      }
      if (src.startsWith('http://')) {
        issues.push(`Insecure http:// source "${src}" in ${directive}`);
      }
    }
  }
  return issues;
}

export function buildCloudflareHeadersFile() {
  const lines = [
    '# Generated from scripts/csp-policy.mjs — do not edit manually.',
    '# Run `npm run csp:sync` after updating centralized CSP directives.',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
    '/images/*',
    '  Cache-Control: public, max-age=604800, stale-while-revalidate=86400',
    '',
    '/sw.js',
    '  Cache-Control: no-cache, no-store, must-revalidate',
    '  Service-Worker-Allowed: /',
    '',
    '/manifest.webmanifest',
    '  Content-Type: application/manifest+json; charset=utf-8',
    '  Cache-Control: public, max-age=3600',
    '',
    '/*',
    ...SECURITY_HEADERS.map((h) => `  ${h.key}: ${h.value}`),
    '',
  ];
  return lines.join('\n');
}

export function buildVercelConfig() {
  return {
    installCommand: 'npm install --legacy-peer-deps',
    buildCommand: 'npm run build',
    headers: [
      {
        source: '/assets/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/images/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/(.*)',
        headers: SECURITY_HEADERS,
      },
    ],
    rewrites: [
      { source: '/sitemap.xml', destination: 'https://kashmir-curators-api.onrender.com/sitemap.xml' },
      { source: '/robots.txt', destination: 'https://kashmir-curators-api.onrender.com/robots.txt' },
      { source: '/(.*)', destination: '/index.html' },
    ],
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  const mode = process.argv.includes('--write') ? 'write' : 'check';
  const csp = buildCspHeader();
  const issues = validateCspHeader(csp);
  if (issues.length > 0) {
    console.error('[CSP] Policy validation failed:');
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }

  const vercelPath = path.join(rootDir, 'vercel.json');
  const cfHeadersPath = path.join(rootDir, 'public', '_headers');
  const expectedVercel = JSON.stringify(buildVercelConfig(), null, 2) + '\n';
  const expectedCf = buildCloudflareHeadersFile();

  if (mode === 'write') {
    fs.writeFileSync(vercelPath, expectedVercel, 'utf8');
    fs.mkdirSync(path.dirname(cfHeadersPath), { recursive: true });
    fs.writeFileSync(cfHeadersPath, expectedCf, 'utf8');
    console.log('[CSP] Synced vercel.json and public/_headers from scripts/csp-policy.mjs.');
    process.exit(0);
  }

  const currentVercel = fs.existsSync(vercelPath) ? fs.readFileSync(vercelPath, 'utf8').replace(/\r\n/g, '\n') : '';
  const currentCf = fs.existsSync(cfHeadersPath) ? fs.readFileSync(cfHeadersPath, 'utf8').replace(/\r\n/g, '\n') : '';
  const drift = [];
  if (currentVercel.trim() !== expectedVercel.trim()) drift.push('vercel.json');
  if (currentCf.trim() !== expectedCf.trim()) drift.push('public/_headers');
  if (drift.length > 0) {
    console.error(`[CSP] Drift detected in: ${drift.join(', ')}. Run \`npm run csp:sync\`.`);
    process.exit(1);
  }
  console.log('[CSP] vercel.json and public/_headers are in sync and free of unrestricted wildcards.');
}
