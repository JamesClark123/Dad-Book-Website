/**
 * `dist/cli/recover.js` — the deliberate, one-shot recovery action
 * (FR-018b; contracts/ops-cli.md §recover). Sets a temporary password on a
 * named, EXISTING account (never creates one), marks it
 * `must_change_password` with `temp_password_set_at = now()` (expires in
 * 72 h), and ends the account's sessions (FR-018c).
 */

import { recoverAccount } from '@tms/main-postgres';
import {
  connect,
  defaultIo,
  EXIT_REFUSED,
  requireVariable,
  validateCredentials,
} from './support.js';

const io = defaultIo;
const rawEmail = requireVariable('RECOVER_ADMIN_EMAIL', io);
const rawPassword = requireVariable('RECOVER_TEMP_PASSWORD', io);
const { email, passwordHash } = await validateCredentials(rawEmail, rawPassword, io);
const client = connect(io);

try {
  const result = await recoverAccount(client.db, { email, passwordHash });
  if (!result.ok) {
    io.error(result.message);
    io.exit(EXIT_REFUSED);
  }
  io.log(
    `Recovery set a temporary password on ${email}. Sign in and replace it ` +
      'within 72 hours — the temporary password expires (FR-018d).',
  );
} catch (error) {
  io.error(
    `recovery refused — the store could not be read or written: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  io.exit(EXIT_REFUSED);
} finally {
  await client.sql.end({ timeout: 5 });
}
