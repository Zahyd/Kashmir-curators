'use strict';

/**
 * Puppeteer pre-collection authentication hook for Lighthouse CI.
 * Injects isolated, role-scoped test credentials into localStorage on the local E2E origin
 * immediately before Lighthouse navigates to authenticated portal routes.
 */

const fs = require('node:fs');
const path = require('node:path');

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_API_PORT || '5099'}`;
const TOKENS_FILE = path.join(process.cwd(), 'node_modules', '.cache', 'lhci-auth-tokens.json');

let cachedTokens = null;

async function fetchJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`LHCI auth call failed (${res.status}) at ${url}: ${text}`);
  }
  return res.json();
}

async function resolveRoleTokens() {
  if (cachedTokens) return cachedTokens;

  if (fs.existsSync(TOKENS_FILE)) {
    try {
      cachedTokens = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8'));
      return cachedTokens;
    } catch {
      // Regenerate below if cache corrupt
    }
  }

  const [tourist, agent, driver, sales, admin] = await Promise.all([
    fetchJson(`${API_ORIGIN}/api/auth/login`, {
      email: 'tourist001@kashmircabs.test',
      password: 'TouristPass123!',
    }),
    fetchJson(`${API_ORIGIN}/api/auth/login`, {
      email: 'agent001@zahidtravels.test',
      password: 'AgentPass123!',
    }),
    fetchJson(`${API_ORIGIN}/api/auth/login`, {
      email: 'driver001@kashmircabs.test',
      password: 'DriverPass123!',
    }),
    fetchJson(`${API_ORIGIN}/api/auth/team-login`, {
      code: 'SALES001',
    }),
    fetchJson(`${API_ORIGIN}/api/auth/team-login`, {
      code: 'ADMIN001',
    }),
  ]);

  cachedTokens = {
    touristToken: tourist.token,
    agentToken: agent.token,
    driverToken: driver.token,
    salesToken: sales.token,
    salesUser: sales.user,
    adminToken: admin.token,
    adminUser: admin.user,
  };
  return cachedTokens;
}

function getStorageForPath(pathname, tokens) {
  const base = {
    has_seen_lead_curation_invite: 'true',
  };

  if (pathname.startsWith('/profile')) {
    return { ...base, auth_token: tokens.touristToken };
  }
  if (pathname === '/agent' || pathname.startsWith('/agent/dashboard')) {
    return { ...base, auth_token: tokens.agentToken };
  }
  if (pathname.startsWith('/driver') && !pathname.startsWith('/driver/landing')) {
    return { ...base, auth_token: tokens.driverToken, driver_portal_token: tokens.driverToken };
  }
  if (pathname.startsWith('/hospitality') && !pathname.startsWith('/hospitality/landing')) {
    return {
      ...base,
      teamToken: tokens.adminToken,
      team_user: JSON.stringify(tokens.adminUser),
      hospitality_session: JSON.stringify({
        role: 'admin',
        name: tokens.adminUser?.name || 'Director 001',
        assignedName: tokens.adminUser?.name || 'Director 001',
        accessKey: 'ADMIN001',
      }),
    };
  }
  if (pathname.startsWith('/sales/portal')) {
    return {
      ...base,
      teamToken: tokens.salesToken,
      team_user: JSON.stringify(tokens.salesUser),
    };
  }
  if (pathname.startsWith('/admin')) {
    return {
      ...base,
      teamToken: tokens.adminToken,
      team_user: JSON.stringify(tokens.adminUser),
    };
  }
  return base;
}

module.exports = async function lhciAuthHook(browser, context) {
  const parsedUrl = new URL(context.url);
  const tokens = await resolveRoleTokens();
  const desiredStorage = getStorageForPath(parsedUrl.pathname, tokens);

  const page = await browser.newPage();
  try {
    await page.goto(`${parsedUrl.origin}/robots.txt`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.evaluate((entries) => {
      localStorage.clear();
      sessionStorage.clear();
      for (const [key, value] of Object.entries(entries)) {
        localStorage.setItem(key, String(value));
      }
    }, desiredStorage);
  } finally {
    await page.close();
  }
};
