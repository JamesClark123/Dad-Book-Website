// Rule V gate item 7 for @tms/web (see /env-check.ts).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkEnvContract } from '../../../../env-check.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
// The schema requires the variables, so provide inert values for key
// introspection: env:check inspects the contract, not a live environment.
process.env.DATABASE_URL ??= 'postgres://introspection:only@localhost/ignored';
process.env.TRUST_PROXY ??= '0';
process.env.PUBLIC_ORIGIN ??= 'http://localhost:3000';
const { ENV_KEYS } = await import('../src/env.js');

checkEnvContract({ packageDir, schemaKeys: ENV_KEYS });
