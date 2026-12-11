/**
 * The shared content action against a real Postgres (review findings on
 * PR #3): refusals land on the field they concern with nothing saved and
 * the submission echoed for a native re-render, a partial (native) post
 * never clears what it didn't send, the contact email is stored
 * lower-cased, and a save that throws is returned as a form error.
 */

import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminSession,
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import { adminContext } from '../app-context.js';
import {
  runContentAction,
  SAVE_FAILED_MESSAGE,
  SAVE_FAILED_STATUS,
} from '../content-action.js';
import { PHOTO_UNAVAILABLE_MESSAGE } from '../edit-forms.js';
import { AUTHOR_FORM, BOOK_FORM, SITE_FORM } from '../form-specs.js';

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

const post = async (form: FormData, path = 'http://x/admin/book') => {
  const session = await adminSession(client);
  const context = contextFor(client);
  context.set(adminContext, {
    accountId: session.accountId,
    email: 'admin@example.com',
    mustChangePassword: false,
  });
  return { context, request: new Request(path, { method: 'POST', body: form }) };
};

const formOf = (fields: Record<string, string>): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  return form;
};

describe('content action refusals', () => {
  it('a photo without alt text is refused on its picker; nothing else is saved', async () => {
    const photoId = await readyCoverPhoto(client, 'x');
    await client.sql`UPDATE photo SET alt_text = NULL WHERE id = ${photoId}`;
    const { context, request } = await post(
      formOf({ field_title: 'A title', field_coverPhotoId: photoId }),
    );
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(result.errors).toEqual({
      coverPhotoId: 'The photo selected for the book cover needs alt text first.',
    });
    expect(result.submitted?.values).toMatchObject({ title: 'A title' });
    const [row] = await client.sql`SELECT title FROM book WHERE id = 1`;
    expect(row).toMatchObject({ title: null });
  });

  it('an About photo that is gone is refused on the About photos list', async () => {
    const form = formOf({
      field_aboutPhotos: '',
      'field_aboutPhotos.0.photoId': '00000000-0000-4000-8000-000000000000',
    });
    const { context, request } = await post(form, 'http://x/admin/author');
    const result = await contentResult(context, request, AUTHOR_FORM, 'author');
    expect(result.errors?.aboutPhotos).toContain('removed by another admin');
  });

  it('a non-UUID photo id never reaches the database', async () => {
    const { context, request } = await post(formOf({ field_coverPhotoId: 'nope' }));
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(result.errors).toEqual({ coverPhotoId: PHOTO_UNAVAILABLE_MESSAGE });
  });

  it('a bio the schema refuses is a field error under that bio', async () => {
    const form = formOf({
      field_shortBio: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph' }, { type: 'paragraph' }],
      }),
    });
    const { context, request } = await post(form, 'http://x/admin/author');
    const result = await contentResult(context, request, AUTHOR_FORM, 'author');
    expect(Object.keys(result.errors ?? {})).toEqual(['shortBio']);
  });
});

describe('content action saves', () => {
  it('a partial post writes only what it carries', async () => {
    await client.sql`UPDATE book SET title = 'Kept', blurb = 'Kept too' WHERE id = 1`;
    const { context, request } = await post(formOf({ field_subtitle: 'Only this' }));
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(Object.keys(result.savedHashes ?? {})).toEqual(['subtitle']);
    const [row] = await client.sql`SELECT title, subtitle, blurb FROM book WHERE id = 1`;
    expect(row).toMatchObject({
      title: 'Kept',
      subtitle: 'Only this',
      blurb: 'Kept too',
    });
  });

  it('an empty post (nothing submitted) saves nothing and succeeds', async () => {
    const { context, request } = await post(new FormData());
    const result = await contentResult(context, request, BOOK_FORM, 'book');
    expect(result).toEqual({ savedHashes: {} });
  });

  it('stores the contact email lower-cased', async () => {
    const { context, request } = await post(
      formOf({ field_contactEmail: ' Jane@Example.COM ' }),
      'http://x/admin/site',
    );
    const result = await contentResult(context, request, SITE_FORM, 'site');
    expect(result.errors).toBeUndefined();
    const [row] = await client.sql`SELECT contact_email FROM site_settings WHERE id = 1`;
    expect(row).toMatchObject({ contact_email: 'jane@example.com' });
  });

  it('a save that throws is logged and returned as a form error', async () => {
    const { context, request } = await post(formOf({ field_title: 'New' }));
    // Break the write mid-flight: the singleton rows are gone.
    await client.sql`DELETE FROM book`;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await runContentAction(context, request, BOOK_FORM, 'book');
    expect(response.data).toMatchObject({
      errors: { form: SAVE_FAILED_MESSAGE },
      submitted: { values: { title: 'New' } },
    });
    // Non-2xx: React Router skips revalidating the page's loaders, which
    // would otherwise throw against the failing store and replace the form.
    expect(response.init?.status).toBe(SAVE_FAILED_STATUS);
    expect(logged).toHaveBeenCalledWith('content save (book) failed', expect.any(Error));
    logged.mockRestore();
  });
});

describe('content action statuses', () => {
  it('a save and a field refusal answer 200 (loaders revalidate as usual)', async () => {
    const saved = await post(formOf({ field_subtitle: 'New' }));
    const savedResponse = await runContentAction(
      saved.context,
      saved.request,
      BOOK_FORM,
      'book',
    );
    expect(savedResponse.init?.status).toBe(200);
    expect(Object.keys(savedResponse.data.savedHashes ?? {})).toEqual(['subtitle']);

    const refused = await post(formOf({ field_coverPhotoId: 'not-a-uuid' }));
    const refusedResponse = await runContentAction(
      refused.context,
      refused.request,
      BOOK_FORM,
      'book',
    );
    expect(refusedResponse.init?.status).toBe(200);
    expect(refusedResponse.data.errors?.coverPhotoId).toBeDefined();
  });
});
