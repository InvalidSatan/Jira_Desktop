import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWindows = process.platform === 'win32';
const DEV_URL = 'http://127.0.0.1:5173';

function runStep(cmd, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
      env,
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Timed out waiting for Vite server at ${url}`));
          return;
        }
        setTimeout(check, 250);
      });
    };
    check();
  });
}

async function main() {
  await runStep('node', [path.join('scripts', 'build-electron.mjs')]);

  const viteProc = spawn(
    isWindows ? 'npx.cmd' : 'npx',
    ['vite', '--host', '127.0.0.1', '--port', '5173'],
    {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
    }
  );

  let electronProc = null;
  const cleanup = () => {
    if (electronProc && !electronProc.killed) {
      electronProc.kill();
    }
    if (!viteProc.killed) {
      viteProc.kill();
    }
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  try {
    await waitForServer(DEV_URL);
  } catch (err) {
    cleanup();
    throw err;
  }

  electronProc = spawn(isWindows ? 'npx.cmd' : 'npx', ['electron', '.'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWindows,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: DEV_URL,
    },
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
