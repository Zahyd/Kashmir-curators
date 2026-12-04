const frontendUrl = (process.env.FRONTEND_URL || 'https://kashmir-curators.vercel.app').replace(/\/$/, '');
const backendUrl = (process.env.BACKEND_URL || 'https://kashmir-curators-api.onrender.com').replace(/\/$/, '');

async function assertFetch(name, url, expectedStatuses = [200]) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'KashmirCurators-PostDeploySmoke/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  const ok = expectedStatuses.includes(res.status);
  console.log(`[Smoke] ${name}: HTTP ${res.status} (${ok ? 'PASS' : 'FAIL'})`);
  if (!ok) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`${name} returned unexpected HTTP ${res.status}: ${snippet.slice(0, 200)}`);
  }
  return res;
}

async function main() {
  console.log(`[Smoke] Verifying Frontend (${frontendUrl}) and Backend (${backendUrl})...`);

  const healthRes = await assertFetch('Backend Health Check', `${backendUrl}/health-check`, [200]);
  const healthJson = await healthRes.json();
  if (healthJson.status !== 'ok') {
    throw new Error(`Unexpected health-check payload: ${JSON.stringify(healthJson)}`);
  }

  const dbRes = await assertFetch('Backend Neon DB Readiness', `${backendUrl}/db-check`, [200]);
  const dbJson = await dbRes.json();
  if (!dbJson.ok && dbJson.status !== 'ok') {
    throw new Error(`Database readiness check failed: ${JSON.stringify(dbJson)}`);
  }

  await assertFetch('Public Packages Catalog', `${backendUrl}/api/packages`, [200]);
  await assertFetch('Public Site Content API', `${backendUrl}/api/site-content`, [200]);
  await assertFetch('RBAC Deny-by-Default Guard (/api/bookings/my)', `${backendUrl}/api/bookings/my`, [401]);
  await assertFetch('RBAC Admin Endpoint Guard (/api/audit-logs)', `${backendUrl}/api/audit-logs`, [401]);
  await assertFetch('RBAC WhatsApp Team Inbox Guard', `${backendUrl}/api/whatsapp/conversations`, [401]);

  const frontRes = await assertFetch('Frontend Root HTML', `${frontendUrl}/`, [200]);
  const html = await frontRes.text();
  if (!html.includes('<div id="root">')) {
    throw new Error('Frontend HTML missing root mount container');
  }

  await assertFetch('Frontend Robots.txt', `${frontendUrl}/robots.txt`, [200]);
  console.log('[Smoke] All post-deployment readiness and RBAC sanity checks passed.');
}

main().catch((err) => {
  console.error('[Smoke] Verification failed:', err);
  process.exit(1);
});
