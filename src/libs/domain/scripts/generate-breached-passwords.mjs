/**
 * Regenerates `src/generated/breached-passwords.ts` from the SecLists
 * top-100k common-password list (research R6; FR-018d):
 *
 *   https://raw.githubusercontent.com/danielmiessler/SecLists/master/
 *     Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt
 *
 * (the current name of the "10-million-password-list-top-100000" corpus).
 * Usage: node scripts/generate-breached-passwords.mjs <downloaded-list.txt>
 *
 * The output is a committed, generated module so the list bundles cleanly
 * through both Vite (the web app) and esbuild (the seed/recover CLIs)
 * without filesystem reads at runtime.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.argv[2];
if (!source) {
  console.error('usage: node scripts/generate-breached-passwords.mjs <list.txt>');
  process.exit(2);
}

const lines = readFileSync(source, 'utf8')
  .split('\n')
  .map((line) => line.replace(/\r$/, ''))
  .filter((line) => line.length > 0);

const header = `// GENERATED FILE — do not edit by hand.
// Source: SecLists xato-net-10-million-passwords-100000.txt (top 100k of the
// xato.net 10-million-password corpus); regenerate with
// scripts/generate-breached-passwords.mjs. ${lines.length} entries.

const breachedPasswordList: string = JSON.parse(
`;

const payload = JSON.stringify(JSON.stringify(lines.join('\n')));
const footer = `,
);

export default breachedPasswordList;
`;

const target = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'generated',
  'breached-passwords.ts',
);
writeFileSync(target, header + payload + footer);
console.log(`wrote ${target} (${lines.length} entries)`);
