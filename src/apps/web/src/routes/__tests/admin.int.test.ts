import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminSession,
  launchState,
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import {
  CURRENT_PASSWORD_REFUSED_MESSAGE,
  CURRENT_PASSWORD_THROTTLED_MESSAGE,
  changePassword,
} from '../../server/change-password.js';
import { runContentAction, SAVE_FAILED_MESSAGE } from '../../server/content-action.js';
import { snapshotFromRecord } from '../../server/edit-forms.js';
import { encodeEditForm } from '../../utils/edit-form-encoding.js';
import { BOOK_FORM } from '../../server/form-specs.js';
import { hashSessionToken } from '../../server/session.js';
import {
  EXPIRED_TEMP_PASSWORD_MESSAGE,
  SIGN_IN_REFUSED_MESSAGE,
  signIn,
} from '../../server/sign-in.js';
import { adminContext } from '../../server/app-context.js';
import { action as launchAction } from '../admin.launch.js';
import { hash } from '@node-rs/argon2';

/** The action's result body (`runContentAction` answers `data(result, { status })`). */
const contentResult = async (...args: Parameters<typeof runContentAction>) =>
  (await runContentAction(...args)).data;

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

const PASSWORD = 'a-long-enough-password-42';

const realAdmin = async (
  options: { tempSetAt?: Date | null; mustChange?: boolean } = {},
): Promise<string> => {
  const email = 'real@example.com';
  await client.sql`INSERT INTO admin_account
    (email, password_hash, password_self_set, must_change_password, temp_password_set_at)
    VALUES (${email}, ${await hash(PASSWORD)}, ${options.mustChange !== true},
            ${options.mustChange === true}, ${options.tempSetAt?.toISOString() ?? null})`;
  return email;
};

const signInContext = () => ({
  db: client.db,
  remoteAddress: '203.0.113.9',
  forwardedFor: [],
  trustProxy: 0,
});

describe('sign-in (T045; FR-020, FR-021)', () => {
  it('is existence-blind: unknown email and wrong password read identically', async () => {
    await realAdmin();
    const unknown = await signIn(signInContext(), {
      email: 'nobody@example.com',
      password: PASSWORD,
    });
    const wrong = await signIn(signInContext(), {
      email: 'real@example.com',
      password: 'wrong-password-xyz-123',
    });
    expect(unknown).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
    expect(wrong).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
  });

  it('the per-email delay persists across a new connection (FR-021 "restart")', async () => {
    const email = await realAdmin();
    await signIn(signInContext(), { email, password: 'wrong-password-xyz-123' });
    // A correct attempt right after the failure is inside the delay window —
    // through a FRESH client, as after a server restart.
    const fresh = testClient();
    try {
      const refused = await signIn(
        { ...signInContext(), db: fresh.db },
        { email, password: PASSWORD },
      );
      expect(refused).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
    } finally {
      await fresh.sql.end({ timeout: 5 });
    }
  });

  it('an expired temporary password shows its message ONLY after the password verifies, with throttle rows untouched', async () => {
    const email = await realAdmin({
      tempSetAt: new Date(Date.now() - 73 * 60 * 60 * 1000),
      mustChange: true,
    });
    const wrong = await signIn(signInContext(), {
      email,
      password: 'wrong-password-xyz-123',
    });
    expect(wrong).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
    await client.sql`DELETE FROM email_throttle`; // clear the delay
    const correct = await signIn(signInContext(), { email, password: PASSWORD });
    expect(correct).toEqual({
      kind: 'refused',
      message: EXPIRED_TEMP_PASSWORD_MESSAGE,
    });
    // Counted as neither failure nor success: the claim row stays as claimed,
    // with zero recorded failures; source buckets unchanged.
    const [row] = await client.sql`SELECT consecutive_failures FROM email_throttle
      WHERE email = ${email}`;
    expect((row as { consecutive_failures: number }).consecutive_failures).toBe(0);
    const sources = await client.sql`SELECT count(*)::int AS n FROM source_throttle`;
    expect((sources[0] as { n: number }).n).toBeGreaterThan(0); // only the wrong attempt
  });

  it('a seeded password (no temp_password_set_at) never expires and signs in', async () => {
    const email = await realAdmin({ tempSetAt: null, mustChange: true });
    await client.sql`DELETE FROM email_throttle`;
    const outcome = await signIn(signInContext(), { email, password: PASSWORD });
    expect(outcome).toMatchObject({ kind: 'success', mustChangePassword: true });
  });
});

describe('change-password (T045; FR-018c/d)', () => {
  it('requires the current password, enforces the policy, and rotates every session', async () => {
    const email = await realAdmin({ mustChange: true, tempSetAt: new Date() });
    const [account] =
      await client.sql`SELECT id FROM admin_account WHERE email = ${email}`;
    const accountId = (account as { id: string }).id;
    const sessionTokenHash = hashSessionToken('submitting-tab');
    await client.sql`INSERT INTO session (token_hash, admin_account_id, expires_at)
      VALUES (${sessionTokenHash}, ${accountId}, now() + interval '1 day')`;
    const session = { accountId, email, sessionTokenHash };

    const badCurrent = await changePassword(client.db, session, {
      currentPassword: 'wrong-password-xyz-123',
      newPassword: 'a-brand-new-password-77',
    });
    expect(badCurrent).toMatchObject({ kind: 'refused', field: 'currentPassword' });

    // The current-password check is throttled like sign-in (claim-then-
    // verify): a retry inside the delay window is refused without a check.
    const throttled = await changePassword(client.db, session, {
      currentPassword: PASSWORD,
      newPassword: 'a-brand-new-password-77',
    });
    // …with its own message: the correct password typed inside the delay
    // must not read as "wrong".
    expect(throttled).toEqual({
      kind: 'refused',
      field: 'currentPassword',
      message: CURRENT_PASSWORD_THROTTLED_MESSAGE,
    });
    expect(badCurrent).toMatchObject({ message: CURRENT_PASSWORD_REFUSED_MESSAGE });
    await client.sql`DELETE FROM email_throttle`;

    const weak = await changePassword(client.db, session, {
      currentPassword: PASSWORD,
      newPassword: 'short',
    });
    expect(weak).toMatchObject({ kind: 'refused', field: 'newPassword' });
    await client.sql`DELETE FROM email_throttle`;

    // A parallel (hijacked) session dies with the change (FR-018c).
    await client.sql`INSERT INTO session (token_hash, admin_account_id, expires_at)
      VALUES (${hashSessionToken('hijacked')}, ${accountId}, now() + interval '1 day')`;
    const success = await changePassword(client.db, session, {
      currentPassword: PASSWORD,
      newPassword: 'a-brand-new-password-77',
    });
    expect(success.kind).toBe('success');
    const sessions = await client.sql`SELECT token_hash FROM session
      WHERE admin_account_id = ${accountId}`;
    expect(sessions).toHaveLength(1);
    expect((sessions[0] as { token_hash: string }).token_hash).not.toBe(
      hashSessionToken('hijacked'),
    );
    const [after] = await client.sql`SELECT password_self_set, must_change_password,
      temp_password_set_at FROM admin_account WHERE id = ${accountId}`;
    expect(after).toMatchObject({
      password_self_set: true,
      must_change_password: false,
      temp_password_set_at: null,
    });
  });

  it('an expired temporary password is refused here too, mid-flow', async () => {
    const email = await realAdmin({
      mustChange: true,
      tempSetAt: new Date(Date.now() - 73 * 60 * 60 * 1000),
    });
    const [account] =
      await client.sql`SELECT id FROM admin_account WHERE email = ${email}`;
    const outcome = await changePassword(
      client.db,
      { accountId: (account as { id: string }).id, email, sessionTokenHash: 'unused' },
      { currentPassword: PASSWORD, newPassword: 'a-brand-new-password-77' },
    );
    expect(outcome).toMatchObject({
      kind: 'refused',
      message: EXPIRED_TEMP_PASSWORD_MESSAGE,
    });
  });

  it('a session that ended before the commit gets session-ended and changes nothing', async () => {
    const email = await realAdmin();
    const [account] =
      await client.sql`SELECT id, password_hash FROM admin_account WHERE email = ${email}`;
    const { id, password_hash: before } = account as {
      id: string;
      password_hash: string;
    };
    // No session row with this hash: it was ended (e.g. another admin reset
    // this account) after the guard admitted the request.
    const outcome = await changePassword(
      client.db,
      { accountId: id, email, sessionTokenHash: hashSessionToken('ended-tab') },
      { currentPassword: PASSWORD, newPassword: 'a-brand-new-password-77' },
    );
    expect(outcome).toEqual({ kind: 'session-ended' });
    const [after] =
      await client.sql`SELECT password_hash FROM admin_account WHERE id = ${id}`;
    expect((after as { password_hash: string }).password_hash).toBe(before);
  });
});

const adminArgsFor = async (form: FormData, path = 'http://x/admin/book') => {
  const session = await adminSession(client);
  const context = contextFor(client);
  context.set(adminContext, {
    accountId: session.accountId,
    email: 'admin@example.com',
    mustChangePassword: false,
  });
  const request = new Request(path, { method: 'POST', body: form });
  return { request, context, session };
};

describe('content saves (T047–T049; FR-013a/b)', () => {
  it('a full stale-tab form changes one field and keeps another admin’s newer save', async () => {
    // Tab A loads the form.
    const [bookRow] = await client.sql`SELECT * FROM book WHERE id = 1`;
    const loaded = snapshotFromRecord(BOOK_FORM, {
      title: null,
      subtitle: null,
      blurb: null,
      coverPhotoId: null,
      retailerLinks: (bookRow as { retailer_links: unknown }).retailer_links,
    });
    // Admin B saves a title meanwhile.
    await client.sql`UPDATE book SET title = 'B’s newer title' WHERE id = 1`;
    // Tab A posts the FULL form (no client-side diff) changing only the blurb.
    const form = encodeEditForm(loaded.values, loaded.origHashes);
    form.set('field_blurb', 'A’s blurb.');
    const { request, context } = await adminArgsFor(form);
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(result.errors).toBeUndefined();
    expect(Object.keys(result.savedHashes ?? {})).toEqual(['blurb']);
    const [after] =
      await client.sql`SELECT title, blurb, subtitle FROM book WHERE id = 1`;
    expect(after).toMatchObject({
      title: 'B’s newer title', // untouched by A's stale full form
      blurb: 'A’s blurb.',
      subtitle: null, // the untouched NULL optional field was not written
    });
  });

  it('clear-protection refuses a save that would clear launch content while live (FR-011d)', async () => {
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET title = 'T', blurb = 'B',
      cover_photo_id = ${photoId},
      retailer_links = '[{"name":"S","url":"https://s.example"}]' WHERE id = 1`;
    await client.sql`UPDATE author_profile SET name = 'J',
      headshot_photo_id = ${photoId},
      short_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}'::jsonb,
      full_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}'::jsonb
      WHERE id = 1`;
    await launchState(client, true, true);
    const form = new FormData();
    form.set('field_title', ''); // clearing the title
    const { request, context } = await adminArgsFor(form);
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(result.errors?.form).toContain('live');
    const [after] = await client.sql`SELECT title FROM book WHERE id = 1`;
    expect(after).toMatchObject({ title: 'T' });
  });

  it('a save referencing a concurrently removed photo is refused naming the photo (FR-019a)', async () => {
    const form = new FormData();
    form.set('field_coverPhotoId', '00000000-0000-4000-8000-000000000000');
    const { request, context } = await adminArgsFor(form);
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    // Shown on the picker that references it, not as a form-level error.
    expect(result.errors?.coverPhotoId).toContain('removed by another admin');
    expect(result.errors?.form).toBeUndefined();
  });

  it('a durability failure surfaces as an error, never as saved (FR-013a)', async () => {
    const broken = contextFor(client);
    // A context whose db connection is dead: the action must refuse loudly.
    const { createClient } = await import('@tms/main-postgres');
    const dead = createClient('postgres://x:x@127.0.0.1:1/x?connect_timeout=1', {
      max: 1,
    });
    try {
      const context = contextFor(dead);
      context.set(adminContext, {
        accountId: '00000000-0000-4000-8000-000000000001',
        email: 'x@example.com',
        mustChangePassword: false,
      });
      const form = new FormData();
      form.set('field_title', 'New');
      const request = new Request('http://x/admin/book', { method: 'POST', body: form });
      // Returned, not thrown: a thrown action would replace the form (and the
      // admin's unsaved edits) with the error page.
      const logged: string[] = [];
      const result = await contentResult(context, request, BOOK_FORM, 'book', (message) =>
        logged.push(message),
      );
      expect(result.errors?.form).toBe(SAVE_FAILED_MESSAGE);
      expect(result.savedHashes).toBeUndefined();
      expect(result.submitted?.values).toEqual({ title: 'New' });
      expect(logged).toEqual(['content save (book) failed']);
    } finally {
      await dead.sql.end({ timeout: 1 });
      void broken;
    }
  });
});

describe('the launch action (T050; FR-011c/d; research R14)', () => {
  const launchArgs = async (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      form.set(key, value);
    }
    const { request, context } = await adminArgsFor(form, 'http://x/admin/launch');
    return {
      request,
      context,
      params: {},
      url: new URL('http://x/admin/launch'),
      pattern: '/admin/launch',
    } as unknown as Parameters<typeof launchAction>[0];
  };

  const redirectOf = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise;
    } catch (error) {
      if (error instanceof Response) {
        return error.headers.get('Location') ?? '';
      }
    }
    throw new Error('expected a redirect');
  };

  it('refuses launching before the gate passes', async () => {
    const location = await redirectOf(
      launchAction(await launchArgs({ launched: 'true' })),
    );
    expect(location).toBe('/admin?launchError=gate');
    const [row] = await client.sql`SELECT launched FROM site_settings WHERE id = 1`;
    expect(row).toMatchObject({ launched: false });
  });

  it('launches once the content is complete, and sets launched_once', async () => {
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET title = 'T', blurb = 'B',
      cover_photo_id = ${photoId},
      retailer_links = '[{"name":"S","url":"https://s.example"}]' WHERE id = 1`;
    await client.sql`UPDATE author_profile SET name = 'J',
      headshot_photo_id = ${photoId},
      short_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}'::jsonb,
      full_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}'::jsonb
      WHERE id = 1`;
    const location = await redirectOf(
      launchAction(await launchArgs({ launched: 'true' })),
    );
    expect(location).toBe('/admin');
    const [row] = await client.sql`SELECT launched, launched_once FROM site_settings`;
    expect(row).toMatchObject({ launched: true, launched_once: true });
  });

  it('off after first launch demands the exact typed phrase, server-side', async () => {
    await launchState(client, true, true);
    const missing = await redirectOf(
      launchAction(await launchArgs({ launched: 'false' })),
    );
    expect(missing).toBe('/admin?launchError=phrase');
    const wrong = await redirectOf(
      launchAction(
        await launchArgs({ launched: 'false', confirm_phrase: 'turn it off' }),
      ),
    );
    expect(wrong).toBe('/admin?launchError=phrase');
    let [row] = await client.sql`SELECT launched FROM site_settings WHERE id = 1`;
    expect(row).toMatchObject({ launched: true });
    const ok = await redirectOf(
      launchAction(
        await launchArgs({
          launched: 'false',
          confirm_phrase: '  Take the SITE offline ',
        }),
      ),
    );
    expect(ok).toBe('/admin');
    [row] = await client.sql`SELECT launched, launched_once FROM site_settings`;
    expect(row).toMatchObject({ launched: false, launched_once: true });
  });
});

describe('sign-in source blocking (FR-021)', () => {
  it('a blocked source is refused at once and still counted', async () => {
    await realAdmin();
    await client.sql`INSERT INTO source_throttle (bucket, window_start, count, blocked_until)
      VALUES ('ip4:203.0.113.9', now(), 100, now() + interval '30 minutes')`;
    const outcome = await signIn(signInContext(), {
      email: 'real@example.com',
      password: PASSWORD,
    });
    expect(outcome.kind).toBe('refused');
    if (outcome.kind === 'refused') {
      expect(outcome.message).toContain('network');
    }
    const [row] = await client.sql`SELECT count FROM source_throttle
      WHERE bucket = 'ip4:203.0.113.9'`;
    expect((row as { count: number }).count).toBe(101);
  });
});

describe('the site-icon save prepares the lazy icon variant (T049; FR-016c)', () => {
  const siteIconForm = (photoId: string) => {
    const form = new FormData();
    form.set('field_siteIconPhotoId', photoId);
    return form;
  };

  it('encodes the 64×64 icon before the transaction and stores it with the save', async () => {
    const { SITE_FORM } = await import('../../server/form-specs.js');
    const photoId = await readyCoverPhoto(client, 'Icon source');
    // The fixture's w320 blob must be a real image for sharp to encode.
    const sharp = (await import('sharp')).default;
    const png = await sharp({
      create: { width: 320, height: 480, channels: 3, background: '#223344' },
    })
      .png()
      .toBuffer();
    await client.sql`UPDATE photo_blob SET bytes = ${png}
      WHERE photo_id = ${photoId} AND variant = 'w320'`;
    const { request, context } = await adminArgsFor(
      siteIconForm(photoId),
      'http://x/admin/site',
    );
    const result = await contentResult(context, request, SITE_FORM, 'site');
    expect(result.errors).toBeUndefined();
    const [settings] = await client.sql`SELECT site_icon_photo_id FROM site_settings`;
    expect(settings).toMatchObject({ site_icon_photo_id: photoId });
    const [icon] = await client.sql`SELECT content_type, width FROM photo_version
      WHERE photo_id = ${photoId} AND variant = 'icon'`;
    expect(icon).toMatchObject({ content_type: 'image/png', width: 64 });

    // Re-selecting the same photo is a no-op save (already current).
    const again = await adminArgsFor(siteIconForm(photoId), 'http://x/admin/site');
    const unchanged = await contentResult(
      again.context,
      again.request,
      SITE_FORM,
      'site',
    );
    expect(unchanged.errors).toBeUndefined();
  });

  it('a photo with no w320 derivative refuses the icon selection', async () => {
    const { SITE_FORM } = await import('../../server/form-specs.js');
    const photoId = await readyCoverPhoto(client, 'Broken');
    await client.sql`DELETE FROM photo_version WHERE photo_id = ${photoId} AND variant = 'w320'`;
    const { request, context } = await adminArgsFor(
      siteIconForm(photoId),
      'http://x/admin/site',
    );
    const result = await contentResult(context, request, SITE_FORM, 'site');
    expect(result.errors?.siteIconPhotoId).toContain('isn’t ready');
  });
});

describe('site-icon prepare branches (T049)', () => {
  it('clearing the icon and re-posting the current icon skip preparation', async () => {
    const { SITE_FORM } = await import('../../server/form-specs.js');
    const photoId = await readyCoverPhoto(client, 'Icon');
    const sharp = (await import('sharp')).default;
    const png = await sharp({
      create: { width: 320, height: 480, channels: 3, background: '#223344' },
    })
      .png()
      .toBuffer();
    await client.sql`UPDATE photo_blob SET bytes = ${png}
      WHERE photo_id = ${photoId} AND variant = 'w320'`;
    // Select it once (prepares the icon variant).
    const first = new FormData();
    first.set('field_siteIconPhotoId', photoId);
    const a = await adminArgsFor(first, 'http://x/admin/site');
    await contentResult(a.context, a.request, SITE_FORM, 'site');
    // Re-post the SAME value without an orig hash: counts as changed, but
    // the icon is already current → no re-encode, save succeeds.
    const again = new FormData();
    again.set('field_siteIconPhotoId', photoId);
    const b = await adminArgsFor(again, 'http://x/admin/site');
    const rePost = await contentResult(b.context, b.request, SITE_FORM, 'site');
    expect(rePost.errors).toBeUndefined();
    // Clearing the icon is a photo-less save: nothing to prepare.
    const clearing = new FormData();
    clearing.set('field_siteIconPhotoId', '');
    const c = await adminArgsFor(clearing, 'http://x/admin/site');
    const cleared = await contentResult(c.context, c.request, SITE_FORM, 'site');
    expect(cleared.errors).toBeUndefined();
    const [row] = await client.sql`SELECT site_icon_photo_id FROM site_settings`;
    expect(row).toMatchObject({ site_icon_photo_id: null });
  });
});
