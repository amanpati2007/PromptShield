import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export async function buildElectron() {
  const sharedConfig = {
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: true,
    external: ['electron'],
    alias: {
      '@shared': path.resolve(rootDir, 'shared'),
    },
    logLevel: 'info',
  };

  await Promise.all([
    esbuild.build({
      ...sharedConfig,
      entryPoints: [path.resolve(rootDir, 'electron/main.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/main.cjs'),
    }),
    esbuild.build({
      ...sharedConfig,
      entryPoints: [path.resolve(rootDir, 'electron/preload.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/preload.cjs'),
    }),
  ]);
}

const isCliRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCliRun) {
  await buildElectron();
}
