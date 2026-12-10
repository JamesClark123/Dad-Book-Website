# Ops Contract: seeding, recovery, and the no-admins runbook

The deployment-level one-shot actions FR-018a/FR-018b require, plus the
operator runbook FR-018e requires the plan to deliver. Both commands are
built into the web app image (research R13) and run deliberately as
one-shot containers; **the server process never runs them** and never reads
their environment variables, so leftover values are inert (FR-018a).

`dist/cli/seed.js` and `dist/cli/recover.js` are produced by the
package's `build` script (an esbuild step after `react-router build`,
which emits only `dist/client/` and `dist/server/`), with the `@tms/*`
workspace packages bundled in so they resolve in the pruned runtime image
(research R13). CI runs `node dist/cli/seed.js` in the built image with no
seed variables and asserts exit code 2.

Invocation (local/compose shown; any Docker host has an equivalent):

```bash
docker compose run --rm \
  -e SEED_ADMIN_EMAIL=owner@example.com \
  -e SEED_ADMIN_PASSWORD='<12+ chars, not a common password>' \
  web node dist/cli/seed.js

docker compose run --rm \
  -e RECOVER_ADMIN_EMAIL=owner@example.com \
  -e RECOVER_TEMP_PASSWORD='<12+ chars, not a common password>' \
  web node dist/cli/recover.js
```

## `seed` (FR-018a)

Creates the **first** admin of a genuinely new site. In one transaction:

1. Read storage. Any failure (unreachable, timeout, partial read) →
   **refuse**, exit 1, message says why; nothing written.
2. Verify the store is empty: no admin accounts **and** no content rows.
   Anything present → refuse, exit 1 ("store already holds data; seeding is
   only for a new, empty store"); nothing written.
3. Validate `SEED_ADMIN_PASSWORD` against the FR-018d policy (≥ 12 chars,
   not common/breached) and `SEED_ADMIN_EMAIL` as a valid email. Invalid →
   refuse, exit 1, visible message (FR-018a).
4. Create the admin with `must_change_password = true`,
   `temp_password_set_at = NULL`, `password_self_set = false`; create the
   singleton content rows (`book`, `author_profile`, `site_settings` with
   `launched = false`). The seeded password does **not** expire: FR-018d's
   72-hour expiry covers passwords set by another admin, by recovery, or in
   storage, and deliberately leaves seeding out, so an owner who first
   signs in a week after setup isn't forced back to a developer
   (SC-006). It must still be replaced at first sign-in
   (`must_change_password`).
5. Exit 0 with a success message telling the operator to sign in, choose
   their own password when prompted, and remove the seed variables.

Idempotence: a second run refuses at step 2. Seeding never overwrites,
resets, or recreates anything (FR-018a).

## `recover` (FR-018b)

Sets a temporary password on a **named, existing** account. In one
transaction:

1. Read storage; any failure → refuse, exit 1, nothing written.
2. The store must hold the site's data and an account with
   `RECOVER_ADMIN_EMAIL`. No such account → refuse, exit 1 ("recovery only
   resets an existing account"); it **never creates** one.
3. Validate the temporary password against FR-018d. Invalid → refuse.
4. Set the password hash, `must_change_password = true`,
   `temp_password_set_at = now()`, `password_self_set = false`; delete the
   account's sessions (FR-018c). The last-admin rule is not violated: if
   this account was the only `password_self_set` admin, recovery is exactly
   the sanctioned path (deployment-level, deliberate), and the owner must
   complete the change-password step within 72 h.
5. Exit 0 with a success message telling the operator to sign in and
   replace the temporary password within 72 h (the recovered password
   expires, FR-018d).

## Server behavior these commands rely on (FR-018f)

A server that cannot load the site's data — storage unreachable, read
failed/timed out, or a readable store with **zero admin accounts** — serves
only the 503 temporary-error page, writes nothing, never seeds, and logs:
the specific reason, the store's location (credentials redacted), and
whether it holds the site's content. `/healthz` stays 200 in the
zero-admins case (the server is healthy and serving its intended 503
pages; the degraded reason appears only in the logs, never in the public
health body), and is non-200 only when the server, its DB connection, or
the migration state is broken — so a fresh stack whose migrate one-shot
has run is compose-healthy before seeding (Rule VII).

## Runbook: "the store has content but no admin accounts" (FR-018e)

Delivered as `docs/runbooks/no-admin-accounts.md` in the implement phase.
Required content:

1. Confirm it's the right store: compare the logged store identity and
   content flag (FR-018f) against the expected location; a wrong or
   freshly restored store is reconfigured instead.
2. Preferred fix: restore the last good backup (`pg_restore`), then restart
   or redeploy the servers.
3. Manual fix: a developer inserts an account directly in storage —
   the runbook gives the exact SQL, how to produce an Argon2id hash in the
   system's own format (a documented one-liner using the app image), and
   the FR-018d markers to set (`must_change_password = true`,
   `temp_password_set_at = now()`, `password_self_set = false`). The
   password must meet the FR-018d policy; nothing in the product checks it
   at that point.
4. Restart or redeploy the servers so they load the store again; verify
   `/healthz`, sign in, complete the forced password change.
5. Backup schedule and retention (how long a removed photo can persist in
   backups — spec Assumptions).

## Exit codes (both commands)

- `0` success · `1` precondition or validation refused (message says which:
  store state, FR-018d policy, malformed email) · `2` configuration missing
  (a required environment variable is absent or empty).
Messages never print passwords.
