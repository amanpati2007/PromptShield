import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { buildElectron } from './build-electron.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
          return;
        }
        setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

await buildElectron();

const viteServer = await createServer({
  configFile: path.resolve(rootDir, 'vite.config.ts'),
});
await viteServer.listen();

const devUrl = 'http://127.0.0.1:5173';
await waitForServer(devUrl);

const electronBin = path.resolve(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
);

const childEnv = {
  ...process.env,
  NODE_ENV: 'development',
  ELECTRON_RENDERER_URL: devUrl,
};
delete childEnv.ELECTRON_RUN_AS_NODE;

const electronProc = spawn(electronBin, ['.'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: childEnv,
});

const shutdown = async () => {
  if (!electronProc.killed) {
    electronProc.kill();
  }
  await viteServer.close();
  process.exit(0);
};

electronProc.on('close', async (code) => {
  await viteServer.close();
  process.exit(code ?? 0);
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
