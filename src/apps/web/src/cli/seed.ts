/**
 * `dist/cli/seed.js` — the deliberate, one-shot first-admin action
 * (FR-018a; contracts/ops-cli.md §seed). Transactional empty-store
 * precondition, FR-018d policy check, creates the admin
 * (`must_change_password = true`, `temp_password_set_at = NULL` — the
 * seeded password doesn't expire) and the singleton content rows.
 * The server process never runs this.
 */

import { seedStore } from '@tms/main-postgres';
import {
  connect,
  defaultIo,
  EXIT_REFUSED,
  requireVariable,
  validateCredentials,
} from './support.js';

const io = defaultIo;
const rawEmail = requireVariable('SEED_ADMIN_EMAIL', io);
const rawPassword = requireVariable('SEED_ADMIN_PASSWORD', io);
const { email, passwordHash } = await validateCredentials(rawEmail, rawPassword, io);
const client = connect(io);

try {
  const result = await seedStore(client.db, { email, passwordHash });
  if (!result.ok) {
    io.error(result.message);
    io.exit(EXIT_REFUSED);
  }
  io.log(
    `Seeded ${email}. Sign in at /admin/sign-in, choose your own password when ` +
      'prompted, and remove the SEED_ADMIN_* variables from wherever you set them.',
  );
} catch (error) {
  io.error(
    `seeding refused — the store could not be read or written: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  io.exit(EXIT_REFUSED);
} finally {
  await client.sql.end({ timeout: 5 });
}
