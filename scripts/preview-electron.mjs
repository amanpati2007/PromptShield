import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const electronBin = path.resolve(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
);

const childEnv = {
  ...process.env,
  NODE_ENV: 'production',
};
delete childEnv.ELECTRON_RUN_AS_NODE;

const proc = spawn(electronBin, ['.'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: childEnv,
});

proc.on('close', (code) => {
  process.exit(code ?? 0);
});
