#!/usr/bin/env node
/**
 * Safe, repeatable Prisma migration runner for Render (free & starter tiers) and Neon PostgreSQL.
 *
 * Guarantees:
 * - Never executes `prisma migrate reset`, `prisma db push --accept-data-loss`, or destructive SQL.
 * - Never logs connection strings, passwords, usernames, hosts, or secret values.
 * - Prefers DATABASE_URL_UNPOOLED (direct connection) for advisory locks and DDL safety.
 * - Retries bounded transient Neon wake-up/connectivity errors ONLY (never SQL/schema faults).
 * - Verifies migration state with `prisma migrate status` before and after `prisma migrate deploy`.
 *
 * Usage:
 *   node scripts/migrate-deploy.mjs                # status -> deploy -> verify status
 *   node scripts/migrate-deploy.mjs --status-only  # validate env + check status only
 *   node scripts/migrate-deploy.mjs --generate     # also run prisma generate after deploy
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '..');

const args = new Set(process.argv.slice(2));
const statusOnly = args.has('--status-only');
const shouldGenerate = args.has('--generate');

const INVALID_HOSTS = new Set([
  'base',
  'host',
  'hostname',
  'db_host',
  'placeholder',
  'your-db-host',
  'undefined',
  'null',
]);

const RETRY_DELAYS_MS = [5000, 10000, 15000, 20000];

export function normalizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (/^psql\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  }
  cleaned = cleaned.replace(/^(['"])(.*)\1$/, '$2').trim();
  return cleaned;
}

export function validatePostgresUrl(label, raw) {
  const cleaned = normalizeUrl(raw);
  if (!cleaned) {
    return { ok: false, reason: 'not set', url: '' };
  }
  if (!/^postgres(ql)?:\/\//i.test(cleaned)) {
    return { ok: false, reason: 'must begin with postgresql:// or postgres://', url: '' };
  }
  try {
    const parsed = new URL(cleaned);
    const host = (parsed.hostname || '').trim().toLowerCase();
    if (!host || INVALID_HOSTS.has(host)) {
      return { ok: false, reason: 'contains placeholder or empty hostname', url: '' };
    }
    const isPooler = host.includes('-pooler') || parsed.searchParams.get('pgbouncer') === 'true';
    const port = Number(parsed.port || 5432);
    const isNeon = host.includes('neon.tech');
    const sslMode = parsed.searchParams.get('sslmode') || '';
    const hasChannelBinding = parsed.searchParams.has('channel_binding');
    const connectTimeout = Number(parsed.searchParams.get('connect_timeout') || 0);
    const flags = [
      isPooler ? 'pooled endpoint' : 'direct endpoint',
      sslMode ? `sslmode=${sslMode}` : isNeon ? 'sslmode=missing (will enforce require)' : 'sslmode=default',
      connectTimeout > 0 ? `connect_timeout=${connectTimeout}s` : 'connect_timeout=default (will raise to 60s)',
      hasChannelBinding ? `channel_binding=${parsed.searchParams.get('channel_binding') || 'set'}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      ok: true,
      reason: `valid (${flags})`,
      isPooler,
      isNeon,
      host,
      port,
      sslMode,
      hasChannelBinding,
      connectTimeout,
      url: cleaned,
    };
  } catch {
    return { ok: false, reason: 'malformed URL syntax', url: '' };
  }
}

/**
 * Ensures Prisma CLI migration commands receive adequate Neon wake-up timeouts,
 * strict TLS on Neon hosts, and safe PgBouncer parameters on pooled URLs.
 * When `stripChannelBinding` is true, omits `channel_binding` for Prisma CLI
 * compatibility while preserving `sslmode=require` (or stricter explicit mode).
 */
export function buildResilientMigrationUrl(raw, { stripChannelBinding = false, minConnectTimeoutSec = 60 } = {}) {
  const cleaned = normalizeUrl(raw);
  if (!cleaned || !/^postgres(ql)?:\/\//i.test(cleaned)) return cleaned;
  try {
    const parsed = new URL(cleaned);
    const host = (parsed.hostname || '').trim().toLowerCase();
    const isNeon = host.includes('neon.tech');
    const isPooler = host.includes('-pooler') || parsed.searchParams.get('pgbouncer') === 'true';

    const existingTimeout = Number(parsed.searchParams.get('connect_timeout') || 0);
    if (!Number.isFinite(existingTimeout) || existingTimeout < minConnectTimeoutSec) {
      parsed.searchParams.set('connect_timeout', String(minConnectTimeoutSec));
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '30');
    }
    if (isNeon && !parsed.searchParams.has('sslmode')) {
      parsed.searchParams.set('sslmode', 'require');
    }
    if (isPooler) {
      if (!parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', '5');
      }
    }
    if (stripChannelBinding && parsed.searchParams.has('channel_binding')) {
      parsed.searchParams.delete('channel_binding');
      if (isNeon && !parsed.searchParams.has('sslmode')) {
        parsed.searchParams.set('sslmode', 'require');
      }
    }
    return parsed.toString();
  } catch {
    return cleaned;
  }
}

function resolvePrismaBin() {
  const binName = process.platform === 'win32' ? 'prisma.cmd' : 'prisma';
  const localBin = path.join(serverDir, 'node_modules', '.bin', binName);
  if (fs.existsSync(localBin)) {
    return { cmd: localBin, prefixArgs: [], shell: process.platform === 'win32' };
  }
  return { cmd: process.platform === 'win32' ? 'npx.cmd' : 'npx', prefixArgs: ['--no-install', 'prisma'], shell: process.platform === 'win32' };
}

export function isTransientConnectOutput(output) {
  const lower = String(output || '').toLowerCase();
  return (
    lower.includes('p1001') ||
    lower.includes('p1002') ||
    lower.includes('p1008') ||
    lower.includes('p1017') ||
    lower.includes("can't reach database server") ||
    lower.includes('timed out') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('eai_again') ||
    lower.includes('enetunreach') ||
    lower.includes('channel binding') ||
    lower.includes('connection closed') ||
    lower.includes('connection terminated') ||
    lower.includes('server closed the connection')
  );
}

export function redactSecrets(text, secretValues) {
  let out = String(text || '');
  for (const val of secretValues) {
    if (val && val.length >= 6) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  return out.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
}

function extractPasswordSecrets(urls) {
  const out = [];
  for (const raw of urls) {
    if (!raw) continue;
    out.push(raw);
    try {
      const parsed = new URL(normalizeUrl(raw));
      if (parsed.password) {
        out.push(parsed.password);
        try {
          out.push(decodeURIComponent(parsed.password));
        } catch {
          // ignore malformed percent encoding
        }
      }
    } catch {
      // ignore invalid URL
    }
  }
  return out;
}

function probeTcpPort(host, port, family = 0, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ...result, latencyMs: Date.now() - started });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish({ ok: true, code: 'OK' }));
    socket.once('timeout', () => finish({ ok: false, code: 'ETIMEDOUT' }));
    socket.once('error', (err) => finish({ ok: false, code: err?.code || 'ERROR' }));
    try {
      socket.connect(family ? { host, port, family } : { host, port });
    } catch (err) {
      finish({ ok: false, code: err?.code || 'ERROR' });
    }
  });
}

function sleepMs(ms) {
  const end = Date.now() + ms;
  const buf = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() < end) {
    Atomics.wait(buf, 0, 0, Math.min(250, end - Date.now()));
  }
}

function runPrisma(prismaArgs, env, secrets) {
  const bin = resolvePrismaBin();
  const res = spawnSync(bin.cmd, [...bin.prefixArgs, ...prismaArgs], {
    cwd: serverDir,
    env,
    encoding: 'utf8',
    shell: bin.shell,
    maxBuffer: 10 * 1024 * 1024,
  });
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  return {
    status: res.status ?? (res.error ? 1 : 0),
    output: redactSecrets(combined, secrets),
    error: res.error ? redactSecrets(res.error.message, secrets) : '',
  };
}

function buildMigrationEnv(appRawUrl, migrationRawUrl, stripChannelBinding) {
  const appUrl = buildResilientMigrationUrl(appRawUrl, { stripChannelBinding });
  const migrationUrl = buildResilientMigrationUrl(migrationRawUrl, { stripChannelBinding });
  return {
    ...process.env,
    DATABASE_URL: appUrl,
    DATABASE_URL_UNPOOLED: migrationUrl,
  };
}

function runWithTransientRetry(
  label,
  prismaArgs,
  context,
  allowNonZeroPattern
) {
  const maxAttempts = RETRY_DELAYS_MS.length + 1;
  let stripChannelBinding = context.stripChannelBinding;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const migrationEnv = buildMigrationEnv(context.appRawUrl, context.migrationRawUrl, stripChannelBinding);
    const result = runPrisma(prismaArgs, migrationEnv, context.secrets);
    if (result.output) {
      console.log(`[Migrate] ${label} (attempt ${attempt}/${maxAttempts}):\n${result.output}`);
    }
    if (result.status === 0) {
      context.stripChannelBinding = stripChannelBinding;
      return { ok: true, output: result.output };
    }
    if (allowNonZeroPattern && allowNonZeroPattern.test(result.output)) {
      context.stripChannelBinding = stripChannelBinding;
      return { ok: true, output: result.output, pendingDetected: true };
    }
    const transient = isTransientConnectOutput(`${result.output}\n${result.error}`);
    if (attempt < maxAttempts && transient) {
      if (!stripChannelBinding && context.hasChannelBinding) {
        stripChannelBinding = true;
        console.warn(
          '[Migrate] Retrying without channel_binding parameter for Prisma CLI compatibility (TLS sslmode=require preserved).'
        );
      }
      const waitMs = RETRY_DELAYS_MS[attempt - 1];
      console.warn(
        `[Migrate] Transient database connection error during ${label}. Retrying in ${waitMs / 1000}s...`
      );
      sleepMs(waitMs);
      continue;
    }
    context.stripChannelBinding = stripChannelBinding;
    return { ok: false, output: result.output || result.error, exitCode: result.status, transient };
  }
  return { ok: false, output: 'Exhausted retry attempts', exitCode: 1, transient: true };
}

function logConnectivityGuidance(directProbeDefault, directProbeV4, pooledProbeDefault, hasChannelBinding) {
  console.error('[Migrate] Troubleshooting P1001 connectivity failure:');
  if (!directProbeDefault.ok && !directProbeV4.ok) {
    console.error(
      '  - Direct DB port 5432 was unreachable over both default and IPv4 probes. Check Neon project/branch status, quota suspension, or outbound firewall.'
    );
  } else if (!directProbeDefault.ok && directProbeV4.ok) {
    console.error(
      '  - IPv4 TCP 5432 succeeded while default/IPv6 probe failed. Configure your environment/host to prefer IPv4 or verify IPv6 egress.'
    );
  } else {
    console.error(
      '  - Direct TCP port 5432 IS reachable, yet Prisma still failed with P1001. Verify Neon branch compute is active (not quota-suspended), IP Allow List permits Render egress, and DATABASE_URL_UNPOOLED credentials match the active branch.'
    );
  }
  if (pooledProbeDefault && !directProbeDefault.ok && pooledProbeDefault.ok) {
    console.error(
      '  - Pooled DB host IS reachable while direct host failed. Confirm DATABASE_URL_UNPOOLED points to the active direct Neon endpoint for this branch.'
    );
  }
  if (hasChannelBinding) {
    console.error(
      '  - Note: DATABASE_URL_UNPOOLED includes channel_binding. Prefer sslmode=require&connect_timeout=60 without channel_binding for Prisma CLI.'
    );
  }
}

async function main() {
  console.log('[Migrate] Starting serialized Prisma migration check...');

  const pooled = validatePostgresUrl('DATABASE_URL', process.env.DATABASE_URL);
  const direct = validatePostgresUrl('DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED);

  console.log(`[Migrate] Env DATABASE_URL: ${pooled.reason}`);
  console.log(`[Migrate] Env DATABASE_URL_UNPOOLED: ${direct.reason}`);

  if (!pooled.ok && !direct.ok) {
    console.error('[Migrate] ABORT: Neither DATABASE_URL nor DATABASE_URL_UNPOOLED is a valid PostgreSQL URL.');
    process.exit(1);
  }

  // Always prefer direct/unpooled URL for Prisma advisory locks and transactional DDL.
  const migrationTarget = direct.ok ? direct : pooled;
  const appTarget = pooled.ok ? pooled : direct;
  if (!direct.ok && pooled.isPooler) {
    console.warn(
      '[Migrate] WARNING: DATABASE_URL_UNPOOLED is not set and DATABASE_URL appears pooled. Configure DATABASE_URL_UNPOOLED (Neon direct endpoint) for reliable migration advisory locks.'
    );
  }

  const directProbeDefault = await probeTcpPort(migrationTarget.host, migrationTarget.port, 0, 5000);
  const directProbeV4 = await probeTcpPort(migrationTarget.host, migrationTarget.port, 4, 5000);
  console.log(
    `[Migrate] Pre-flight TCP probe (migration target, default): ${directProbeDefault.ok ? 'reachable' : 'unreachable'} (${directProbeDefault.code}, ${directProbeDefault.latencyMs}ms)`
  );
  console.log(
    `[Migrate] Pre-flight TCP probe (migration target, IPv4): ${directProbeV4.ok ? 'reachable' : 'unreachable'} (${directProbeV4.code}, ${directProbeV4.latencyMs}ms)`
  );

  let pooledProbeDefault = null;
  if (pooled.ok && direct.ok && pooled.host !== direct.host) {
    pooledProbeDefault = await probeTcpPort(pooled.host, pooled.port, 0, 5000);
    console.log(
      `[Migrate] Pre-flight TCP probe (app pooled target, default): ${pooledProbeDefault.ok ? 'reachable' : 'unreachable'} (${pooledProbeDefault.code}, ${pooledProbeDefault.latencyMs}ms)`
    );
  }

  const context = {
    appRawUrl: appTarget.url,
    migrationRawUrl: migrationTarget.url,
    hasChannelBinding: Boolean(migrationTarget.hasChannelBinding || appTarget.hasChannelBinding),
    stripChannelBinding: false,
    secrets: extractPasswordSecrets([
      process.env.DATABASE_URL,
      process.env.DATABASE_URL_UNPOOLED,
      migrationTarget.url,
      appTarget.url,
    ]),
  };

  // 1. Pre-flight migration status check
  // Note: `prisma migrate status` exits non-zero when pending migrations exist ("have not yet been applied").
  // Failed migrations ("failed") or unreachable DB must abort clearly.
  const preStatus = runWithTransientRetry(
    'status (pre-deploy)',
    ['migrate', 'status'],
    context,
    /following migration.*have not yet been applied|not yet been applied/i
  );

  if (/following migration.*failed|failed to apply|p3009/i.test(preStatus.output)) {
    console.error(
      '[Migrate] ABORT: A previous Prisma migration is marked failed (P3009). Inspect `_prisma_migrations` and resolve manually before deploying. Never run `migrate reset` on production.'
    );
    process.exit(1);
  }

  if (!preStatus.ok) {
    if (preStatus.transient || /p1001/i.test(preStatus.output)) {
      logConnectivityGuidance(directProbeDefault, directProbeV4, pooledProbeDefault, context.hasChannelBinding);
    }
    console.error('[Migrate] ABORT: Could not verify migration status.');
    process.exit(preStatus.exitCode || 1);
  }

  if (statusOnly) {
    if (preStatus.pendingDetected) {
      console.log('[Migrate] Pending migrations detected (--status-only; no changes applied).');
      process.exit(2);
    }
    console.log('[Migrate] Database schema is up to date (--status-only).');
    process.exit(0);
  }

  // 2. Apply pending migrations (Prisma acquires PG advisory lock 72707369 to serialize concurrent runners)
  const deploy = runWithTransientRetry('migrate deploy', ['migrate', 'deploy'], context);
  if (!deploy.ok) {
    if (deploy.transient || /p1001/i.test(deploy.output)) {
      logConnectivityGuidance(directProbeDefault, directProbeV4, pooledProbeDefault, context.hasChannelBinding);
    }
    console.error(
      '[Migrate] ABORT: `prisma migrate deploy` failed. Refusing to start server against an inconsistent schema.'
    );
    process.exit(deploy.exitCode || 1);
  }

  // 3. Post-deploy status verification (must exit 0 with zero pending migrations)
  const postStatus = runWithTransientRetry('status (post-deploy)', ['migrate', 'status'], context);
  if (!postStatus.ok) {
    if (postStatus.transient || /p1001/i.test(postStatus.output)) {
      logConnectivityGuidance(directProbeDefault, directProbeV4, pooledProbeDefault, context.hasChannelBinding);
    }
    console.error('[Migrate] ABORT: Post-deploy migration verification failed.');
    process.exit(postStatus.exitCode || 1);
  }

  if (shouldGenerate) {
    const migrationEnv = buildMigrationEnv(context.appRawUrl, context.migrationRawUrl, context.stripChannelBinding);
    const gen = runPrisma(['generate'], migrationEnv, context.secrets);
    if (gen.output) console.log(`[Migrate] prisma generate:\n${gen.output}`);
    if (gen.status !== 0) {
      console.error('[Migrate] ABORT: Prisma Client generation failed.');
      process.exit(gen.status || 1);
    }
  }

  console.log('[Migrate] Migration verification complete. Database schema is up to date.');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('[Migrate] ABORT: Unexpected migration runner failure:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
