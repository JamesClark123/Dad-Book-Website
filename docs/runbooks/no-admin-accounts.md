# Runbook: the store has content but no admin accounts (FR-018e)

The server refuses to serve anything but the 503 temporary-error page while
its store is unreadable **or holds zero admin accounts** (FR-018f). This
runbook restores access when the store has the site's content but every
admin account is gone. `/healthz` stays 200 in this state — the server is
healthy and serving its intended 503s; the reason appears only in the logs.

## 1. Confirm it's the right store

Every FR-018f refusal logs one line:

```
store unavailable (FR-018f): <reason>; store: postgres://redacted:redacted@<host>:<port>/<db>; holds site content: <yes|no|unknown>
```

- Compare the logged store identity against the deployment's expected
  `DATABASE_URL`. A wrong or freshly restored store is **reconfigured**, not
  repaired: fix `DATABASE_URL` (or the restore) and redeploy.
- `holds site content: yes` with zero accounts is the state this runbook
  covers. `no` means an empty store — use the seed CLI instead
  (contracts/ops-cli.md).

## 2. Preferred fix: restore the last good backup

```bash
pg_restore --clean --if-exists -d "$DATABASE_URL" <latest-backup>.dump
```

Then restart or redeploy the servers and continue at step 4.

## 3. Manual fix: insert an account directly

Only when no usable backup exists. Produce an Argon2id hash in the system's
own format using the app image itself:

```bash
docker compose run --rm web node -e \
  "import('@node-rs/argon2').then(async (m) => console.log(await m.hash(process.env.P)))" \
  -- 2>/dev/null
# or, passing the password via the environment:
docker compose run --rm -e P='<12+ chars, not a common password>' web \
  node -e "import('@node-rs/argon2').then(async (m)=>console.log(await m.hash(process.env.P)))"
```

Insert the account with the FR-018d markers — the password was set in
storage, so it MUST be temporary and expiring:

```sql
INSERT INTO admin_account
  (email, password_hash, password_self_set, must_change_password, temp_password_set_at)
VALUES
  ('owner@example.com', '<argon2id hash from above>', false, true, now());
```

The password must meet the FR-018d policy (at least 12 characters, not a
common/breached password); nothing in the product checks it at this point.

## 4. Restart and verify

1. Restart or redeploy the servers so they load the store again.
2. `curl -fsS https://<host>/healthz` → `ok`.
3. Sign in with the account and complete the forced password change within
   72 hours (the storage-set password expires, FR-018d).

## 5. Backups and retention

- Schedule: a daily `pg_dump` of the whole database (photo bytes included —
  they live in `photo_blob`), retained for 30 days.
- Privacy consequence (spec Assumptions): a **removed photo can persist in
  backups until they rotate out** — up to the full retention window. The
  private original with its location data is deleted from the live store in
  the removal transaction (FR-016), but backup copies live until expiry;
  shorten retention if that window is ever unacceptable.
