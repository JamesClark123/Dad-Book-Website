import type { DbClient } from '@tms/main-postgres';
import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminSession,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import { adminContext } from '../../server/app-context.js';
import { hashSessionToken } from '../../server/session.js';
import {
  NO_SUCH_ADMIN_MESSAGE,
  SELF_TEMPORARY_PASSWORD_MESSAGE,
} from '../../server/account-actions.js';
import {
  action as accountsAction,
  clientAction as accountsClientAction,
  loader as accountsLoader,
} from '../admin.accounts.js';

let client: DbClient;

beforeAll(() => {
  client = testClient();
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

const argsWith = async (form: FormData | null) => {
  const session = await adminSession(client); // a self-set admin
  const context = contextFor(client);
  context.set(adminContext, {
    accountId: session.accountId,
    email: 'admin@example.com',
    mustChangePassword: false,
  });
  const request =
    form === null
      ? new Request('http://x/admin/accounts')
      : new Request('http://x/admin/accounts', { method: 'POST', body: form });
  return {
    args: {
      request,
      context,
      params: {},
      url: new URL('http://x/admin/accounts'),
      pattern: '/admin/accounts',
    } as unknown as Parameters<typeof accountsAction>[0],
    session,
  };
};

const post = (fields: Record<string, string>): FormData => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.set(key, value);
  }
  return form;
};

describe('/admin/accounts (T057, T060; FR-018c/d, FR-019)', () => {
  it('lists admins with their password state and self marker', async () => {
    const { args, session } = await argsWith(null);
    const data = await accountsLoader(
      args as unknown as Parameters<typeof accountsLoader>[0],
    );
    const self = data.admins.find((row) => row.id === session.accountId);
    expect(self).toMatchObject({ isSelf: true, passwordSelfSet: true });
    expect(data.admins.length).toBeGreaterThanOrEqual(2); // + the seeded owner
  });

  it('adds an admin with the FR-018d markers, refusing weak passwords and bad emails', async () => {
    const weak = await accountsAction(
      (
        await argsWith(
          post({ intent: 'add', email: 'new@example.com', password: 'short' }),
        )
      ).args,
    );
    expect(weak.ok).toBe(false);
    const badEmail = await accountsAction(
      (
        await argsWith(
          post({ intent: 'add', email: 'nope', password: 'a-long-enough-password-42' }),
        )
      ).args,
    );
    expect(badEmail.ok).toBe(false);
    const added = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'add',
            email: 'New@Example.com',
            password: 'a-long-enough-password-42',
          }),
        )
      ).args,
    );
    expect(added.ok).toBe(true);
    const [row] = await client.sql`SELECT must_change_password, password_self_set,
      temp_password_set_at FROM admin_account WHERE email = 'new@example.com'`;
    expect(row).toMatchObject({ must_change_password: true, password_self_set: false });
    expect((row as { temp_password_set_at: Date }).temp_password_set_at).not.toBeNull();
    const duplicate = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'add',
            email: 'new@example.com',
            password: 'a-long-enough-password-42',
          }),
        )
      ).args,
    );
    expect(duplicate).toMatchObject({ ok: false });
  });

  it('setting another admin’s password marks it temporary and ends their sessions (FR-018c)', async () => {
    const target = await adminSession(client); // self-set, with a live session
    const outcome = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'set-password',
            accountId: target.accountId,
            password: 'a-long-enough-password-42',
          }),
        )
      ).args,
    );
    expect(outcome.ok).toBe(true);
    const sessions = await client.sql`SELECT count(*)::int AS n FROM session
      WHERE admin_account_id = ${target.accountId}`;
    expect((sessions[0] as { n: number }).n).toBe(0);
    const [row] = await client.sql`SELECT must_change_password, password_self_set
      FROM admin_account WHERE id = ${target.accountId}`;
    expect(row).toMatchObject({ must_change_password: true, password_self_set: false });
  });

  it('refuses removing or resetting the last self-set admin (FR-019)', async () => {
    const { args, session } = await argsWith(post({ intent: 'remove', accountId: '' }));
    // The only self-set admin is the session's own account (the seeded owner
    // has must_change_password = true and counts as not self-set).
    const removeSelf = await accountsAction(
      (await argsWith(post({ intent: 'remove', accountId: session.accountId }))).args,
    );
    // A SECOND self-set admin exists now (argsWith created one per call), so
    // recount against a store holding exactly one.
    void removeSelf;
    await truncateAll(client);
    await seedContent(client);
    const only = await adminSession(client);
    const context = contextFor(client);
    context.set(adminContext, {
      accountId: only.accountId,
      email: 'only@example.com',
      mustChangePassword: false,
    });
    const refuse = await accountsAction({
      request: new Request('http://x/admin/accounts', {
        method: 'POST',
        body: post({ intent: 'remove', accountId: only.accountId }),
      }),
      context,
      params: {},
      url: new URL('http://x/admin/accounts'),
      pattern: '/admin/accounts',
    } as unknown as Parameters<typeof accountsAction>[0]);
    expect(refuse.ok).toBe(false);
    expect(refuse.message).toContain('no admin who has set their own password');
    const still = await client.sql`SELECT count(*)::int AS n FROM admin_account
      WHERE id = ${only.accountId}`;
    expect((still[0] as { n: number }).n).toBe(1);
    void args;
  });

  it('removal ends the removed admin’s sessions via the cascade', async () => {
    const remover = await argsWith(null);
    const target = await adminSession(client);
    const outcome = await accountsAction(
      (await argsWith(post({ intent: 'remove', accountId: target.accountId }))).args,
    );
    expect(outcome.ok).toBe(true);
    const [sessions] = await client.sql`SELECT count(*)::int AS n FROM session
      WHERE token_hash = ${hashSessionToken(target.token)}`;
    expect((sessions as { n: number }).n).toBe(0);
    void remover;
  });

  it('an unknown intent is refused', async () => {
    const outcome = await accountsAction(
      (await argsWith(post({ intent: 'explode' }))).args,
    );
    expect(outcome).toMatchObject({ ok: false });
  });
});

describe('remaining refusal branches', () => {
  it('set-password refuses weak passwords and missing accounts', async () => {
    const weak = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'set-password',
            accountId: '00000000-0000-4000-8000-000000000000',
            password: 'short',
          }),
        )
      ).args,
    );
    expect(weak.ok).toBe(false);
    const missing = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'set-password',
            accountId: '00000000-0000-4000-8000-000000000000',
            password: 'a-long-enough-password-42',
          }),
        )
      ).args,
    );
    expect(missing).toMatchObject({ ok: false });
  });

  it('a malformed accountId is "no longer exists", not a 500 (both intents)', async () => {
    for (const intent of ['set-password', 'remove']) {
      for (const accountId of ['', 'not-a-uuid', "1' OR '1'='1"]) {
        const outcome = await accountsAction(
          (
            await argsWith(
              post({ intent, accountId, password: 'a-long-enough-password-42' }),
            )
          ).args,
        );
        expect(outcome).toEqual({ ok: false, message: NO_SUCH_ADMIN_MESSAGE });
      }
    }
  });

  it('refuses setting a temporary password on your own account', async () => {
    const { args, session } = await argsWith(null);
    const form = post({
      intent: 'set-password',
      accountId: session.accountId,
      password: 'a-long-enough-password-42',
    });
    const outcome = await accountsAction({
      ...args,
      request: new Request('http://x/admin/accounts', { method: 'POST', body: form }),
    });
    expect(outcome).toEqual({ ok: false, message: SELF_TEMPORARY_PASSWORD_MESSAGE });
    // Nothing changed: still self-set, session alive.
    const [row] = await client.sql`SELECT password_self_set, must_change_password
      FROM admin_account WHERE id = ${session.accountId}`;
    expect(row).toMatchObject({ password_self_set: true, must_change_password: false });
    const [sessions] = await client.sql`SELECT count(*)::int AS n FROM session
      WHERE token_hash = ${hashSessionToken(session.token)}`;
    expect((sessions as { n: number }).n).toBe(1);
  });

  it('your own id in upper case is still your own account: refused, nothing changed', async () => {
    const { args, session } = await argsWith(null);
    const form = post({
      intent: 'set-password',
      accountId: session.accountId.toUpperCase(),
      password: 'a-long-enough-password-42',
    });
    const outcome = await accountsAction({
      ...args,
      request: new Request('http://x/admin/accounts', { method: 'POST', body: form }),
    });
    expect(outcome).toEqual({ ok: false, message: SELF_TEMPORARY_PASSWORD_MESSAGE });
    const [row] = await client.sql`SELECT password_self_set, must_change_password
      FROM admin_account WHERE id = ${session.accountId}`;
    expect(row).toMatchObject({ password_self_set: true, must_change_password: false });
    const [sessions] = await client.sql`SELECT count(*)::int AS n FROM session
      WHERE token_hash = ${hashSessionToken(session.token)}`;
    expect((sessions as { n: number }).n).toBe(1);
  });

  it("another admin's id in upper case still acts on that admin (both intents)", async () => {
    const reset = await adminSession(client);
    const resetOutcome = await accountsAction(
      (
        await argsWith(
          post({
            intent: 'set-password',
            accountId: reset.accountId.toUpperCase(),
            password: 'a-long-enough-password-42',
          }),
        )
      ).args,
    );
    expect(resetOutcome.ok).toBe(true);
    const [resetRow] = await client.sql`SELECT must_change_password
      FROM admin_account WHERE id = ${reset.accountId}`;
    expect(resetRow).toMatchObject({ must_change_password: true });
    const removed = await adminSession(client);
    const removeOutcome = await accountsAction(
      (
        await argsWith(
          post({ intent: 'remove', accountId: removed.accountId.toUpperCase() }),
        )
      ).args,
    );
    expect(removeOutcome.ok).toBe(true);
    const [gone] = await client.sql`SELECT count(*)::int AS n FROM admin_account
      WHERE id = ${removed.accountId}`;
    expect((gone as { n: number }).n).toBe(0);
  });

  it('missing fields are refused, never thrown', async () => {
    const empty = await accountsAction((await argsWith(post({}))).args);
    expect(empty).toEqual({ ok: false, message: 'Unknown account action.' });
    const noEmail = await accountsAction((await argsWith(post({ intent: 'add' }))).args);
    expect(noEmail.ok).toBe(false);
    const noId = await accountsAction((await argsWith(post({ intent: 'remove' }))).args);
    expect(noId).toEqual({ ok: false, message: NO_SUCH_ADMIN_MESSAGE });
  });
});

describe('clientAction: the guard’s session-ended refusal becomes inline data', () => {
  it('turns the 401 JSON into { sessionEnded } with status 401, passes data through', async () => {
    const refusal = new ErrorResponseImpl(401, 'Unauthorized', '{"sessionEnded":true}');
    const ended = await accountsClientAction({
      serverAction: () => Promise.reject(refusal),
    } as unknown as Parameters<typeof accountsClientAction>[0]);
    expect(ended).toMatchObject({ data: { sessionEnded: true }, init: { status: 401 } });
    const passed = await accountsClientAction({
      serverAction: () => Promise.resolve({ ok: true, message: 'done' }),
    } as unknown as Parameters<typeof accountsClientAction>[0]);
    expect(passed).toEqual({ ok: true, message: 'done' });
  });
});
