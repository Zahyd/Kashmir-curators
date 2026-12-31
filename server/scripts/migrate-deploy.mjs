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

function normalizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (/^psql\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  }
  cleaned = cleaned.replace(/^(['"])(.*)\1$/, '$2').trim();
  return cleaned;
}

function validatePostgresUrl(label, raw) {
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
    return { ok: true, reason: isPooler ? 'valid (pooled endpoint)' : 'valid (direct endpoint)', isPooler, url: cleaned };
  } catch {
    return { ok: false, reason: 'malformed URL syntax', url: '' };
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

function isTransientConnectOutput(output) {
  const lower = String(output || '').toLowerCase();
  return (
    lower.includes('p1001') ||
    lower.includes('p1002') ||
    lower.includes('p1008') ||
    lower.includes('p1017') ||
    lower.includes("can't reach database server") ||
    lower.includes('timed out') ||
    lower.includes('econnreset') ||
    lower.includes('connection closed') ||
    lower.includes('connection terminated') ||
    lower.includes('server closed the connection')
  );
}

function redactSecrets(text, secretValues) {
  let out = String(text || '');
  for (const val of secretValues) {
    if (val && val.length >= 8) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  return out.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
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

function runWithTransientRetry(label, prismaArgs, env, secrets, allowNonZeroPattern) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = runPrisma(prismaArgs, env, secrets);
    if (result.output) {
      console.log(`[Migrate] ${label} (attempt ${attempt}/${maxAttempts}):\n${result.output}`);
    }
    if (result.status === 0) return { ok: true, output: result.output };
    if (allowNonZeroPattern && allowNonZeroPattern.test(result.output)) {
      return { ok: true, output: result.output, pendingDetected: true };
    }
    if (attempt < maxAttempts && isTransientConnectOutput(`${result.output}\n${result.error}`)) {
      const waitMs = attempt * 5000;
      console.warn(`[Migrate] Transient database connection error during ${label}. Retrying in ${waitMs / 1000}s...`);
      sleepMs(waitMs);
      continue;
    }
    return { ok: false, output: result.output || result.error, exitCode: result.status };
  }
  return { ok: false, output: 'Exhausted retry attempts', exitCode: 1 };
}

function main() {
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
  const migrationUrl = direct.ok ? direct.url : pooled.url;
  const appUrl = pooled.ok ? pooled.url : direct.url;
  if (!direct.ok && pooled.isPooler) {
    console.warn(
      '[Migrate] WARNING: DATABASE_URL_UNPOOLED is not set and DATABASE_URL appears pooled. Configure DATABASE_URL_UNPOOLED (Neon direct endpoint) for reliable migration advisory locks.'
    );
  }

  const migrationEnv = {
    ...process.env,
    DATABASE_URL: appUrl,
    DATABASE_URL_UNPOOLED: migrationUrl,
  };
  const secrets = [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED, migrationUrl, appUrl].filter(Boolean);

  // 1. Pre-flight migration status check
  // Note: `prisma migrate status` exits non-zero when pending migrations exist ("have not yet been applied").
  // Failed migrations ("failed") or unreachable DB must abort clearly.
  const preStatus = runWithTransientRetry(
    'status (pre-deploy)',
    ['migrate', 'status'],
    migrationEnv,
    secrets,
    /following migration.*have not yet been applied|not yet been applied/i
  );

  if (/following migration.*failed|failed to apply|p3009/i.test(preStatus.output)) {
    console.error(
      '[Migrate] ABORT: A previous Prisma migration is marked failed (P3009). Inspect `_prisma_migrations` and resolve manually before deploying. Never run `migrate reset` on production.'
    );
    process.exit(1);
  }

  if (!preStatus.ok) {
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
  const deploy = runWithTransientRetry('migrate deploy', ['migrate', 'deploy'], migrationEnv, secrets);
  if (!deploy.ok) {
    console.error(
      '[Migrate] ABORT: `prisma migrate deploy` failed. Refusing to start server against an inconsistent schema.'
    );
    process.exit(deploy.exitCode || 1);
  }

  // 3. Post-deploy status verification (must exit 0 with zero pending migrations)
  const postStatus = runWithTransientRetry('status (post-deploy)', ['migrate', 'status'], migrationEnv, secrets);
  if (!postStatus.ok) {
    console.error('[Migrate] ABORT: Post-deploy migration verification failed.');
    process.exit(postStatus.exitCode || 1);
  }

  if (shouldGenerate) {
    const gen = runPrisma(['generate'], migrationEnv, secrets);
    if (gen.output) console.log(`[Migrate] prisma generate:\n${gen.output}`);
    if (gen.status !== 0) {
      console.error('[Migrate] ABORT: Prisma Client generation failed.');
      process.exit(gen.status || 1);
    }
  }

  console.log('[Migrate] Migration verification complete. Database schema is up to date.');
}

main();
