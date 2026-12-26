import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dirOnly = process.argv.includes('--dir');

const cleanEnv = {
  ...process.env,
  NODE_ENV: 'production',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
};
delete cleanEnv.ELECTRON_RUN_AS_NODE;

function runNodeScript(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: rootDir,
      stdio: 'inherit',
      env: cleanEnv,
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Node command "${args.join(' ')}" exited with code ${code}`));
      }
    });
  });
}

// Build Electron main/preload and Vite renderer cleanly without shell wrapping
await runNodeScript([path.resolve(rootDir, 'scripts', 'build-electron.mjs')]);

const viteCli = path.resolve(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
await runNodeScript([viteCli, 'build']);

const ebCli = path.resolve(rootDir, 'node_modules', 'electron-builder', 'cli.js');
const ebArgs = [ebCli, '--win'];
if (dirOnly) {
  ebArgs.push('--dir');
}

await runNodeScript(ebArgs);
