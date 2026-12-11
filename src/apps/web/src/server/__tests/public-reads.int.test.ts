/**
 * The batched public read path: request singletons, photo visibility, the
 * one-round-trip photo set, and the readers built on them (T025, T052;
 * FR-011b, FR-014a).
 */

import { randomUUID } from 'node:crypto';
import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  launchState,
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { loader as launchLoader } from '../../routes/admin.launch.js';
import type { FullViewGrant } from '../gate-decision.js';
import { isPhotoPublic } from '../photo-visibility.js';
import { readAboutView, readSiteChrome } from '../public-content.js';
import {
  loadPhotoSet,
  photoPathFor,
  responsiveImageOf,
  shareImageOf,
} from '../public-photo-set.js';
import { readSingletons } from '../request-singletons.js';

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

// The readers only demand a grant's presence; the gate is tested elsewhere.
const GRANT = {} as FullViewGrant;

describe('isPhotoPublic (FR-014a)', () => {
  it('pre-launch: only the site icon, and only its icon variant', async () => {
    const id = randomUUID();
    await client.sql`UPDATE site_settings SET site_icon_photo_id = NULL WHERE id = 1`;
    const singletons = await readSingletons(client.db);
    const withIcon = {
      ...singletons,
      settings: { ...singletons.settings, siteIconPhotoId: id },
    };
    expect(isPhotoPublic(withIcon, id, 'icon')).toBe(true);
    expect(isPhotoPublic(withIcon, id, 'w2048')).toBe(false);
    expect(isPhotoPublic(withIcon, id)).toBe(false);
    expect(isPhotoPublic(withIcon, randomUUID(), 'icon')).toBe(false);
  });

  it('launched: every photo public content references, About photos included', async () => {
    const about = randomUUID();
    const singletons = await readSingletons(client.db);
    const launched = {
      settings: { ...singletons.settings, launched: true },
      book: singletons.book,
      profile: {
        ...singletons.profile,
        aboutPhotos: [{ photoId: about, caption: null }, { caption: 'no id' }],
      },
    };
    expect(isPhotoPublic(launched, about, 'w640')).toBe(true);
    expect(isPhotoPublic(launched, randomUUID(), 'w640')).toBe(false);
  });
});

describe('the photo set (one round trip per page)', () => {
  it('ignores null and non-string ids and returns nothing for an empty list', async () => {
    const set = await loadPhotoSet(client.db, [null, undefined, 42]);
    expect(set.summaries.size).toBe(0);
    expect(set.versions.size).toBe(0);
  });

  it('a photo that is not ready, or has no jpeg1440, yields no responsive image', async () => {
    const id = await readyCoverPhoto(client, 'Cover');
    const singletons = await readSingletons(client.db);
    const reads = (set: Awaited<ReturnType<typeof loadPhotoSet>>) => ({
      set,
      singletons,
      adminPreview: false,
    });
    expect(
      responsiveImageOf(reads(await loadPhotoSet(client.db, [id])), id, '1px'),
    ).not.toBeNull();
    await client.sql`DELETE FROM photo_version WHERE photo_id = ${id} AND variant = 'jpeg1440'`;
    expect(
      responsiveImageOf(reads(await loadPhotoSet(client.db, [id])), id, '1px'),
    ).toBeNull();
    await client.sql`UPDATE photo SET status = 'remove_failed' WHERE id = ${id}`;
    expect(
      responsiveImageOf(reads(await loadPhotoSet(client.db, [id])), id, '1px'),
    ).toBeNull();
    expect(
      responsiveImageOf(reads(await loadPhotoSet(client.db, [])), null, '1px'),
    ).toBeNull();
  });

  it('share images fall through candidates without a public share variant', async () => {
    const withShare = await readyCoverPhoto(client, 'Cover');
    const set = await loadPhotoSet(client.db, [withShare]);
    const share = shareImageOf(set, 'https://books.example', [
      null,
      randomUUID(),
      withShare,
    ]);
    expect(share?.url).toBe(
      `https://books.example/images/${withShare}/share-abcd5a4e.jpg`,
    );
    expect(shareImageOf(set, 'https://books.example', [null])).toBeNull();
  });

  it('admin previews address not-yet-public photos through /admin (T052)', async () => {
    const id = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${id} WHERE id = 1`;
    const version = {
      variant: 'w320',
      contentType: 'image/webp',
      width: 320,
      height: 480,
      contentHash: 'h',
      isPublic: true,
    } as const;
    const unlaunched = await readSingletons(client.db);
    expect(photoPathFor(unlaunched, id, true)(id, version)).toContain('/admin/photos/');
    expect(photoPathFor(unlaunched, id, false)(id, version)).toContain('/images/');
    await launchState(client, true, true);
    const launched = await readSingletons(client.db);
    expect(photoPathFor(launched, id, true)(id, version)).toContain('/images/');
  });
});

describe('readSiteChrome logo (T040)', () => {
  it('uses the public w320 rung, through /admin in an unlaunched admin preview', async () => {
    const logo = await readyCoverPhoto(client, 'Logo');
    await client.sql`UPDATE site_settings SET logo_photo_id = ${logo} WHERE id = 1`;
    await client.sql`UPDATE author_profile SET name = 'Jane' WHERE id = 1`;
    const singletons = await readSingletons(client.db);
    const visitor = await readSiteChrome(GRANT, {
      db: client.db,
      singletons,
      adminPreview: false,
    });
    expect(visitor.logo).toEqual({
      src: `/images/${logo}/w320-abcd0320.webp`,
      alt: 'Jane',
      width: 320,
      height: 480,
    });
    const preview = await readSiteChrome(GRANT, {
      db: client.db,
      singletons,
      adminPreview: true,
    });
    expect(preview.logo?.src).toContain('/admin/photos/');
  });

  it('a logo without a public w320 rung renders no logo', async () => {
    const logo = await readyCoverPhoto(client, 'Logo');
    await client.sql`DELETE FROM photo_version WHERE photo_id = ${logo} AND variant = 'w320'`;
    await client.sql`UPDATE site_settings SET logo_photo_id = ${logo} WHERE id = 1`;
    const chrome = await readSiteChrome(GRANT, {
      db: client.db,
      singletons: await readSingletons(client.db),
      adminPreview: false,
    });
    expect(chrome.logo).toBeNull();
    expect(chrome.authorName).toBeNull();
  });
});

describe('readAboutView (FR-004, FR-011b)', () => {
  it('reads every About photo in one batch, keeping order and skipping unusable ones', async () => {
    const first = await readyCoverPhoto(client, 'First');
    const second = await readyCoverPhoto(client, 'Second');
    const broken = await readyCoverPhoto(client, 'Broken');
    await client.sql`UPDATE photo SET status = 'remove_failed' WHERE id = ${broken}`;
    const aboutPhotos = [
      { photoId: second, caption: ' Two ' },
      { photoId: broken, caption: null },
      { photoId: first, caption: null },
    ];
    await client.sql`UPDATE author_profile SET about_photos = ${JSON.stringify(aboutPhotos)}::jsonb,
      short_bio = '{"not":"a doc"}'::jsonb WHERE id = 1`;
    const about = await readAboutView(
      GRANT,
      { db: client.db, singletons: await readSingletons(client.db), adminPreview: false },
      'https://books.example',
    );
    expect(about.photos.map((photo) => photo.image.alt)).toEqual(['Second', 'First']);
    expect(about.photos[0]?.caption).toBe('Two');
    // An unparseable short bio gives no description rather than throwing.
    expect(about.meta.description).toBeNull();
  });
});

describe('/admin/launch loader', () => {
  it('redirects a GET to the dashboard', () => {
    const response = launchLoader();
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/admin');
  });
});
