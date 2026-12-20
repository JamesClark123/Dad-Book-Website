/**
 * Test-support: bundles `src/worker-main.ts` with esbuild the way the production
 * build does (T021: `@tms/*` inlined, native/WASM packages external), so the
 * budget and perf measurements run the worker as it ships — without tsx's
 * loader inflating the child's RSS. Memoized per run; output lands in the
 * package's gitignored `dist/`.
 */

import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

let bundled: Promise<string> | undefined;

export const bundledWorkerPath = (): Promise<string> => {
  bundled ??= (async () => {
    const outfile = join(PACKAGE_ROOT, 'dist', 'test-images-worker.mjs');
    await mkdir(dirname(outfile), { recursive: true });
    await build({
      entryPoints: [join(PACKAGE_ROOT, 'src', 'worker-main.ts')],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      packages: 'external',
      sourcemap: false,
      logLevel: 'silent',
      banner: {
        // packages: 'external' keeps require()-style imports for CJS deps.
        js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      },
    });
    return outfile;
  })();
  return bundled;
};
