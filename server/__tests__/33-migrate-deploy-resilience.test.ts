import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SCRIPT_URL = pathToFileURL(
  path.resolve(__dirname, '..', 'scripts', 'migrate-deploy.mjs')
).href;

interface MigrateSnapshot {
  tuned: string;
  pooled: string;
  higher: string;
  firstAttempt: string;
  fallback: string;
  meta: {
    ok: boolean;
    reason: string;
    isPooler?: boolean;
    isNeon?: boolean;
    hasChannelBinding?: boolean;
    connectTimeout?: number;
  };
  transientP1001: boolean;
  transientChannelBinding: boolean;
  nonTransientSyntax: boolean;
  redacted: string;
}

function runHelpersInEsm(): MigrateSnapshot {
  const code = `
    import {
      validatePostgresUrl,
      buildResilientMigrationUrl,
      isTransientConnectOutput,
      redactSecrets,
    } from ${JSON.stringify(SCRIPT_URL)};

    const payload = {
      tuned: buildResilientMigrationUrl('postgresql://user:pass@ep-demo.c-2.ap-southeast-1.aws.neon.tech/neondb'),
      pooled: buildResilientMigrationUrl('postgresql://user:pass@ep-demo-pooler.c-2.ap-southeast-1.aws.neon.tech/neondb?connect_timeout=5'),
      higher: buildResilientMigrationUrl('postgresql://user:pass@ep-demo.c-2.ap-southeast-1.aws.neon.tech/neondb?connect_timeout=90&sslmode=verify-full'),
      firstAttempt: buildResilientMigrationUrl('postgresql://user:pass@ep-demo.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require', { stripChannelBinding: false }),
      fallback: buildResilientMigrationUrl('postgresql://user:pass@ep-demo.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require', { stripChannelBinding: true }),
      meta: validatePostgresUrl('DATABASE_URL_UNPOOLED', 'postgresql://secretUser:superSecretPw@ep-demo.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'),
      transientP1001: isTransientConnectOutput("Error: P1001: Can't reach database server"),
      transientChannelBinding: isTransientConnectOutput('SCRAM channel binding negotiation failed'),
      nonTransientSyntax: isTransientConnectOutput('ERROR: syntax error at or near SELECT'),
      redacted: redactSecrets('failed postgresql://u:superSecretPw@host/db with superSecretPw', ['superSecretPw']),
    };
    console.log(JSON.stringify(payload));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8',
  });
  return JSON.parse(out.trim()) as MigrateSnapshot;
}

describe('migrate-deploy Neon resilience helpers', () => {
  const snap = runHelpersInEsm();

  it('enforces connect_timeout=60, pool_timeout=30, and sslmode=require on Neon URLs', () => {
    const tuned = new URL(snap.tuned);
    assert.equal(tuned.searchParams.get('connect_timeout'), '60');
    assert.equal(tuned.searchParams.get('pool_timeout'), '30');
    assert.equal(tuned.searchParams.get('sslmode'), 'require');
    assert.equal(tuned.searchParams.has('pgbouncer'), false);

    const pooled = new URL(snap.pooled);
    assert.equal(pooled.searchParams.get('connect_timeout'), '60');
    assert.equal(pooled.searchParams.get('pgbouncer'), 'true');
    assert.equal(pooled.searchParams.get('connection_limit'), '5');
    assert.equal(pooled.searchParams.get('sslmode'), 'require');

    const higher = new URL(snap.higher);
    assert.equal(higher.searchParams.get('connect_timeout'), '90');
    assert.equal(higher.searchParams.get('sslmode'), 'verify-full');
  });

  it('strips channel_binding on fallback while strictly keeping sslmode=require', () => {
    const firstAttempt = new URL(snap.firstAttempt);
    assert.equal(firstAttempt.searchParams.get('channel_binding'), 'require');
    assert.equal(firstAttempt.searchParams.get('sslmode'), 'require');
    assert.equal(firstAttempt.searchParams.get('connect_timeout'), '60');

    const fallback = new URL(snap.fallback);
    assert.equal(fallback.searchParams.has('channel_binding'), false);
    assert.equal(fallback.searchParams.get('sslmode'), 'require');
    assert.equal(fallback.searchParams.get('connect_timeout'), '60');
  });

  it('reports non-secret URL flags, classifies transient P1001 output, and redacts secrets', () => {
    assert.equal(snap.meta.ok, true);
    assert.equal(snap.meta.isNeon, true);
    assert.equal(snap.meta.isPooler, false);
    assert.equal(snap.meta.hasChannelBinding, true);
    assert.equal(snap.meta.reason.includes('superSecretPw'), false);
    assert.equal(snap.meta.reason.includes('secretUser'), false);
    assert.equal(snap.meta.reason.includes('channel_binding=require'), true);

    assert.equal(snap.transientP1001, true);
    assert.equal(snap.transientChannelBinding, true);
    assert.equal(snap.nonTransientSyntax, false);

    assert.equal(snap.redacted.includes('superSecretPw'), false);
    assert.equal(snap.redacted.includes('postgresql://[REDACTED]'), true);
  });
});
