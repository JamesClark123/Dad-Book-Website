/**
 * Shared implementation of the per-package `env:check` script (Rule V gate
 * item 7; Rule VIII). Each package that owns an `env.ts` calls
 * `checkEnvContract` with its directory and the key set introspected from
 * its Zod schema; the check asserts (a) the schema's keys equal the keys in
 * `.env.example`, (b) `.env.example` exists and is tracked by git, and
 * (c) `.env` is NOT tracked by git. Any drift exits non-zero.
 *
 * Lives at the workspace root beside `vitest.base.ts`, which packages
 * already extend the same way.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EnvContract {
  readonly packageDir: string;
  readonly schemaKeys: readonly string[];
}

const exampleKeys = (packageDir: string): readonly string[] => {
  const example = readFileSync(join(packageDir, '.env.example'), 'utf8');
  return example
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split('=', 1)[0] ?? '')
    .filter((key) => key !== '');
};

const gitTracks = (packageDir: string, file: string): boolean => {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', file], {
      cwd: packageDir,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
};

export const checkEnvContract = ({ packageDir, schemaKeys }: EnvContract): void => {
  const problems: string[] = [];

  if (!existsSync(join(packageDir, '.env.example'))) {
    problems.push('.env.example is missing');
  } else {
    const example = [...exampleKeys(packageDir)].sort();
    const schema = [...schemaKeys].sort();
    const missing = schema.filter((key) => !example.includes(key));
    const extra = example.filter((key) => !schema.includes(key));
    if (missing.length > 0) {
      problems.push(`.env.example is missing: ${missing.join(', ')}`);
    }
    if (extra.length > 0) {
      problems.push(
        `.env.example has keys the schema doesn't parse: ${extra.join(', ')}`,
      );
    }
    if (!gitTracks(packageDir, '.env.example')) {
      problems.push('.env.example is not tracked by git');
    }
  }
  if (gitTracks(packageDir, '.env')) {
    problems.push('.env must NOT be tracked by git');
  }

  if (problems.length > 0) {
    console.error(`env:check failed in ${packageDir}:`);
    for (const problem of problems) {
      console.error(`  - ${problem}`);
    }
    process.exit(1);
  }
  console.log(`env:check ok (${schemaKeys.join(', ')})`);
};
