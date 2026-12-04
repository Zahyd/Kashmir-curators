import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const rootDir = process.cwd();
const apiPort = Number(process.env.E2E_API_PORT || 5099);
const uiPort = Number(process.env.E2E_UI_PORT || 5174);
const profileArg = process.argv.find((a) => a.startsWith('--profile='));
const profile = (profileArg ? profileArg.split('=')[1] : process.env.LHCI_PROFILE || 'desktop').toLowerCase();
const runsArg = process.argv.find((a) => a.startsWith('--runs='));
const runs = runsArg ? runsArg.split('=')[1] : process.env.LHCI_RUNS || '1';

function killTree(pid) {
  if (!pid || pid <= 0) return;
  if (process.platform === 'win32') {
    try {
      const taskkillExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      execFileSync(taskkillExe, ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // Already exited
    }
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already exited
    }
  }
}

function clearListeningPorts(ports) {
  for (const port of ports) {
    if (process.platform === 'win32') {
      try {
        const out = execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`,
          ],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
        ).trim();
        for (const line of out.split(/\r?\n/)) {
          const pid = Number(line.trim());
          if (pid > 0 && pid !== process.pid) killTree(pid);
        }
      } catch {
        // Port free
      }
    } else {
      try {
        const out = execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        for (const line of out.split(/\r?\n/)) {
          const pid = Number(line.trim());
          if (pid > 0 && pid !== process.pid) killTree(pid);
        }
      } catch {
        // Port free
      }
    }
  }
}

function probeUrl(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 2000 }, (res) => {
      res.resume();
      resolve((res.statusCode || 500) < 400);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUrl(url, label, timeoutMs, proc) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`${label} exited prematurely with code ${proc.exitCode}`);
    }
    if (await probeUrl(url)) return;
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

async function main() {
  clearListeningPorts([apiPort, uiPort]);

  const apiProc = spawn(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', '__tests__/helpers/e2eServer.ts'],
    {
      cwd: path.join(rootDir, 'server'),
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_API_PORT: String(apiPort),
        TS_NODE_PROJECT: './tsconfig.json',
      },
    }
  );
  apiProc.stderr.on('data', (chunk) => process.stderr.write(`[lhci-api] ${chunk}`));

  const uiProc = spawn(process.execPath, [path.join(rootDir, 'scripts', 'e2e-ui-server.mjs')], {
    cwd: rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      E2E_UI_PORT: String(uiPort),
      VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}/api`,
      VITE_SOCKET_URL: `http://127.0.0.1:${apiPort}`,
    },
  });
  uiProc.stdout.on('data', (chunk) => process.stdout.write(`[lhci-ui] ${chunk}`));
  uiProc.stderr.on('data', (chunk) => process.stderr.write(`[lhci-ui] ${chunk}`));

  const cleanup = () => {
    killTree(apiProc.pid);
    killTree(uiProc.pid);
    clearListeningPorts([apiPort, uiPort]);
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });

  try {
    await Promise.all([
      waitForUrl(`http://127.0.0.1:${apiPort}/health-check`, 'LHCI API Server', 60_000, apiProc),
      waitForUrl(`http://127.0.0.1:${uiPort}/`, 'LHCI UI Server', 120_000, uiProc),
    ]);

    const outputDir = path.join(rootDir, '.lighthouseci', profile);
    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.mkdirSync(outputDir, { recursive: true });
    const lhciCli = path.join(rootDir, 'node_modules', '@lhci', 'cli', 'src', 'cli.js');
    const winSystem32 = process.platform === 'win32'
      ? `${path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')};`
      : '';

    const exitCode = await new Promise((resolve) => {
      const child = spawn(process.execPath, [lhciCli, 'autorun', '--config=./lighthouserc.cjs'], {
        cwd: rootDir,
        stdio: 'inherit',
        env: {
          ...process.env,
          PATH: `${winSystem32}${process.env.PATH || ''}`,
          E2E_API_PORT: String(apiPort),
          E2E_UI_PORT: String(uiPort),
          LHCI_PROFILE: profile,
          LHCI_RUNS: String(runs),
        },
      });
      child.on('exit', (code) => resolve(code ?? 1));
    });

    cleanup();
    process.exit(exitCode);
  } catch (err) {
    console.error('[run-lighthouse] Error:', err);
    cleanup();
    process.exit(1);
  }
}

main();
