/**
 * The build's esbuild step (T021; research R13), run after `react-router
 * build`: bundles five Node entries with the `@tms/*` workspace packages
 * inlined and the native/heavy runtime deps external, fails the build when
 * `public/` holds `favicon.ico` or `robots.txt` (both are routes, research
 * R17), and emits `dist/runtime-package.json` pinning the external deps at
 * their installed versions for the runtime image (Rule VII).
 */

import { build } from 'esbuild';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const reserved of ['favicon.ico', 'robots.txt']) {
  if (existsSync(join(packageDir, 'public', reserved))) {
    console.error(
      `build check failed: public/${reserved} exists, but /${reserved} is a ` +
        'resource route — express.static would answer first (research R17)',
    );
    process.exit(1);
  }
}

const EXTERNAL_PACKAGES = ['sharp', '@node-rs/argon2', 'libheif-js', 'postgres'];

const shared = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  logLevel: 'error',
  // CJS deps (express and friends) reach node builtins through require().
  banner: {
    js: "import { createRequire as __tmsCreateRequire } from 'node:module';\nconst require = __tmsCreateRequire(import.meta.url);",
  },
};

await build({
  ...shared,
  entryPoints: [join(packageDir, 'src/server/main.ts')],
  outfile: join(packageDir, 'dist/main.js'),
  // The framework's server build is imported at runtime, next to main.js.
  // (The worker entry is worker-main.ts — the TMS_IMAGE_WORKER child guard
  // lives there; worker.ts alone exports and exits.)
  external: [...EXTERNAL_PACKAGES, './server/index.js'],
});

await build({
  ...shared,
  entryPoints: [join(packageDir, '../../libs/images/src/worker-main.ts')],
  outfile: join(packageDir, 'dist/images-worker.js'),
  external: EXTERNAL_PACKAGES,
});

for (const cli of ['seed', 'recover', 'images-selftest']) {
  await build({
    ...shared,
    entryPoints: [join(packageDir, `src/cli/${cli}.ts`)],
    outfile: join(packageDir, `dist/cli/${cli}.js`),
    external: EXTERNAL_PACKAGES,
  });
}

// Each external is resolved through the workspace package that depends on
// it (pnpm keeps node_modules strict), pinning the runtime image to the
// exact installed version.
const EXTERNAL_OWNERS = {
  sharp: '.',
  'libheif-js': '.',
  postgres: '.',
  '@node-rs/argon2': '.',
};

const installedVersion = (name) =>
  JSON.parse(
    readFileSync(
      join(packageDir, EXTERNAL_OWNERS[name], 'node_modules', name, 'package.json'),
      'utf8',
    ),
  ).version;

writeFileSync(
  join(packageDir, 'dist/runtime-package.json'),
  `${JSON.stringify(
    {
      name: '@tms/web-runtime',
      private: true,
      type: 'module',
      dependencies: Object.fromEntries(
        EXTERNAL_PACKAGES.map((name) => [name, installedVersion(name)]),
      ),
    },
    null,
    2,
  )}\n`,
);

console.log(
  'bundle: dist/main.js, dist/images-worker.js, dist/cli/*, runtime-package.json',
);
