'use strict';

const fs = require('node:fs');

const uiPort = process.env.E2E_UI_PORT || '5174';
const baseUrl = `http://127.0.0.1:${uiPort}`;
const profile = (process.env.LHCI_PROFILE || 'desktop').toLowerCase();
const numberOfRuns = Math.max(1, Number(process.env.LHCI_RUNS || 1));

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const resolvedChromePath = chromeCandidates.find((p) => fs.existsSync(p));

const urls = [
  `${baseUrl}/`,
  `${baseUrl}/vendor`,
  `${baseUrl}/agent/landing`,
  `${baseUrl}/hospitality/landing`,
  `${baseUrl}/driver/landing`,
  `${baseUrl}/profile`,
  `${baseUrl}/agent`,
  `${baseUrl}/hospitality`,
  `${baseUrl}/driver`,
  `${baseUrl}/sales/portal`,
  `${baseUrl}/admin`,
];

const sharedSettings = {
  onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  ...(profile === 'desktop'
    ? {
        preset: 'desktop',
        formFactor: 'desktop',
      }
    : {
        formFactor: 'mobile',
        screenEmulation: {
          mobile: true,
          width: 390,
          height: 844,
          deviceScaleFactor: 2,
          disabled: false,
        },
        throttlingMethod: 'simulate',
      }),
};

module.exports = {
  ci: {
    collect: {
      url: urls,
      numberOfRuns,
      puppeteerScript: './scripts/lhci-auth-hook.cjs',
      puppeteerLaunchOptions: {
        args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-proxy-server'],
      },
      ...(resolvedChromePath ? { chromePath: resolvedChromePath } : {}),
      settings: sharedSettings,
    },
    assert: {
      assertMatrix: [
        {
          // Public landing pages: enforce SEO + Accessibility + Best Practices + CLS
          matchingUrlPattern: '^http://127\\.0\\.0\\.1:\\d+/(vendor|(agent|hospitality|driver)/landing)?$',
          assertions: {
            'categories:accessibility': ['error', { minScore: 0.9 }],
            'categories:best-practices': ['error', { minScore: 0.9 }],
            'categories:seo': ['error', { minScore: 0.9 }],
            'categories:performance': ['warn', { minScore: profile === 'desktop' ? 0.85 : 0.75 }],
            'largest-contentful-paint': ['warn', { maxNumericValue: 2500 }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
            'total-blocking-time': ['warn', { maxNumericValue: profile === 'desktop' ? 250 : 350 }],
          },
        },
        {
          // Authenticated portals (robots.txt intentionally blocks crawler indexing on private routes)
          matchingUrlPattern: '^http://127\\.0\\.0\\.1:\\d+/(profile|agent|hospitality|driver|sales/portal|admin)$',
          assertions: {
            'categories:accessibility': ['error', { minScore: 0.9 }],
            'categories:best-practices': ['error', { minScore: 0.9 }],
            'categories:performance': ['warn', { minScore: profile === 'desktop' ? 0.8 : 0.65 }],
            'largest-contentful-paint': ['warn', { maxNumericValue: 2500 }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
            'total-blocking-time': ['warn', { maxNumericValue: profile === 'desktop' ? 300 : 450 }],
          },
        },
      ],
    },
    upload: {
      target: 'filesystem',
      outputDir: `.lighthouseci/${profile}`,
    },
  },
};
