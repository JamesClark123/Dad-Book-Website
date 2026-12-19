/**
 * Content singletons (T019a): per-field patches, photo-reference
 * requirements inside the save transaction, clear-protection, the launch
 * gate, and the lazy site-icon variant.
 */

import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import {
  readAuthorProfile,
  readBook,
  readSiteSettings,
  saveContentFields,
  setLaunched,
} from '../content.js';
import { readVariantBytes } from '../photo-reads.js';
import { listVersions } from '../photos.js';
import { readyPhoto, seedContent, testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

afterAll(async () => {
  await client.sql.end();
});

const BIO = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const fillLaunchContent = async (): Promise<void> => {
  const cover = await readyPhoto(client, { width: 800 });
  const headshot = await readyPhoto(client, { width: 640 });
  const book = await saveContentFields(client.db, {
    target: 'book',
    fields: {
      title: 'The Book',
      blurb: 'A fine blurb.',
      coverPhotoId: cover,
      retailerLinks: [{ name: 'Amazon', url: 'https://amazon.test/book' }],
    },
  });
  expect(book.ok).toBe(true);
  const author = await saveContentFields(client.db, {
    target: 'author',
    fields: {
      name: 'Dad',
      headshotPhotoId: headshot,
      shortBio: BIO('short'),
      fullBio: BIO('long'),
    },
  });
  expect(author.ok).toBe(true);
};

describe('per-field patches (FR-013b)', () => {
  it('writes only the given fields', async () => {
    await client.db.execute(
      rawSql`UPDATE book SET subtitle = 'kept subtitle' WHERE id = 1`,
    );
    const result = await saveContentFields(client.db, {
      target: 'book',
      fields: { title: 'Only the title' },
    });
    expect(result.ok).toBe(true);
    const row = await readBook(client.db);
    expect(row.title).toBe('Only the title');
    expect(row.subtitle).toBe('kept subtitle');
  });

  it('patches each singleton through its own target', async () => {
    expect(
      (
        await saveContentFields(client.db, {
          target: 'author',
          fields: { name: 'Dad' },
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await saveContentFields(client.db, {
          target: 'site',
          fields: { copyrightLine: '© Dad' },
        })
      ).ok,
    ).toBe(true);
    expect((await readAuthorProfile(client.db)).name).toBe('Dad');
    expect((await readSiteSettings(client.db)).copyrightLine).toBe('© Dad');
  });
});

describe('photo-reference requirements inside the transaction', () => {
  it('refuses a cover without alt text', async () => {
    const id = await readyPhoto(client, { altText: null });
    const result = await saveContentFields(client.db, {
      target: 'book',
      fields: { coverPhotoId: id },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('alt text');
    }
  });

  it('refuses a cover narrower than 320 px but allows it as the logo', async () => {
    const id = await readyPhoto(client, { width: 200 });
    const cover = await saveContentFields(client.db, {
      target: 'book',
      fields: { coverPhotoId: id },
    });
    expect(cover.ok).toBe(false);
    const logo = await saveContentFields(client.db, {
      target: 'site',
      fields: { logoPhotoId: id },
    });
    expect(logo.ok).toBe(true);
  });

  it('share images need width but not alt text', async () => {
    const id = await readyPhoto(client, { width: 640, altText: null });
    const result = await saveContentFields(client.db, {
      target: 'site',
      fields: { homeSharePhotoId: id },
    });
    expect(result.ok).toBe(true);
  });

  it('an ICO photo is selectable only as the site icon (FR-016c)', async () => {
    const id = await readyPhoto(client, { contentType: 'image/x-icon' });
    const logo = await saveContentFields(client.db, {
      target: 'site',
      fields: { logoPhotoId: id },
    });
    expect(logo.ok).toBe(false);
    if (!logo.ok) {
      expect(logo.message).toContain('site icon');
    }
    const icon = await saveContentFields(client.db, {
      target: 'site',
      fields: { siteIconPhotoId: id },
    });
    expect(icon.ok).toBe(true);
  });

  it('refuses a photo that is not ready', async () => {
    const { insertProcessingPhoto } = await import('../photos.js');
    const id = crypto.randomUUID();
    await insertProcessingPhoto(client.db, {
      id,
      contentType: 'image/jpeg',
      sizeBytes: 10,
    });
    const result = await saveContentFields(client.db, {
      target: 'book',
      fields: { coverPhotoId: id },
    });
    expect(result.ok).toBe(false);
  });
});

describe('launch gate and clear-protection (FR-011c/d)', () => {
  it('refuses launching before the gate passes, naming what is missing', async () => {
    const result = await setLaunched(client.db, true);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('title');
    }
  });

  it('launches once the content is complete, setting launched_once', async () => {
    await fillLaunchContent();
    expect(await setLaunched(client.db, true)).toEqual({ ok: true, launched: true });
    const settings = await readSiteSettings(client.db);
    expect(settings.launched).toBe(true);
    expect(settings.launchedOnce).toBe(true);
  });

  it('while live, a save that would clear a required field is refused', async () => {
    await fillLaunchContent();
    await setLaunched(client.db, true);
    const cleared = await saveContentFields(client.db, {
      target: 'book',
      fields: { title: null },
    });
    expect(cleared.ok).toBe(false);
    if (!cleared.ok) {
      expect(cleared.message).toContain('live');
    }
    const links = await saveContentFields(client.db, {
      target: 'book',
      fields: { retailerLinks: [] },
    });
    expect(links.ok).toBe(false);
  });

  it('switching off keeps launched_once (503 behavior, not coming-soon)', async () => {
    await fillLaunchContent();
    await setLaunched(client.db, true);
    expect(await setLaunched(client.db, false, 'take the site offline')).toEqual({
      ok: true,
      launched: false,
    });
    const settings = await readSiteSettings(client.db);
    expect(settings.launched).toBe(false);
    expect(settings.launchedOnce).toBe(true);
  });

  it('pre-launch, clearing fields is unrestricted', async () => {
    await fillLaunchContent();
    const cleared = await saveContentFields(client.db, {
      target: 'book',
      fields: { title: null },
    });
    expect(cleared.ok).toBe(true);
  });
});

describe('edge branches', () => {
  it('switching off while already off is a no-op', async () => {
    expect(await setLaunched(client.db, false)).toEqual({ ok: true, launched: false });
  });

  it('about-photos rows without a photoId string are ignored by the reference check', async () => {
    const result = await saveContentFields(client.db, {
      target: 'author',
      fields: { aboutPhotos: [{ caption: 'no photo id' }] },
    });
    expect(result.ok).toBe(true);
  });

  it('a prepared icon for a photo that is not ready refuses the save', async () => {
    const { insertProcessingPhoto } = await import('../photos.js');
    const id = crypto.randomUUID();
    await insertProcessingPhoto(client.db, {
      id,
      contentType: 'image/png',
      sizeBytes: 5,
    });
    const result = await saveContentFields(client.db, {
      target: 'site',
      fields: { siteIconPhotoId: id },
      preparedIcon: {
        photoId: id,
        bytes: Buffer.from('x'),
        width: 64,
        height: 64,
        contentType: 'image/png',
        contentHash: 'h',
      },
    });
    expect(result.ok).toBe(false);
  });
});

describe('the lazy site-icon variant', () => {
  it('stores the prepared icon variant and the reference together', async () => {
    const id = await readyPhoto(client, { width: 640 });
    const result = await saveContentFields(client.db, {
      target: 'site',
      fields: { siteIconPhotoId: id },
      preparedIcon: {
        photoId: id,
        bytes: Buffer.from('png-bytes'),
        width: 64,
        height: 64,
        contentType: 'image/png',
        contentHash: 'icon-hash',
      },
    });
    expect(result.ok).toBe(true);
    expect((await readSiteSettings(client.db)).siteIconPhotoId).toBe(id);
    const versions = await listVersions(client.db, id);
    expect(versions.map((v) => v.variant)).toContain('icon');
    const bytes = await readVariantBytes(client.db, id, 'icon', 'icon-hash');
    expect(bytes?.bytes.toString()).toBe('png-bytes');
  });
});
