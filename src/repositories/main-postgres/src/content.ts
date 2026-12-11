/**
 * Content repository (T016): reads and per-field patches for the three
 * singletons, with the FR-019a locking protocol — referenced photos locked
 * `FOR SHARE` and re-checked inside the transaction (the jsonb
 * `about_photos` list has no FK, so zero rows means "removed concurrently"
 * and the save is refused naming the photo) — and the FR-011d launch gate /
 * clear-protection evaluated inside the same transaction.
 */

import {
  checkClearProtection,
  checkLaunch,
  checkTakeOfflinePhrase,
  isEmptyBio,
  type LaunchGateInput,
} from '@tms/domain';
import { eq, sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';
import {
  authorProfile,
  book,
  photoBlob,
  photoVersion,
  siteSettings,
} from './schema/index.js';

export interface RetailerLink {
  readonly name: string;
  readonly url: string;
}

export interface SocialLink {
  readonly platform: string;
  readonly url: string;
}

export interface AboutPhoto {
  readonly photoId: string;
  readonly caption: string | null;
}

export type BookRow = typeof book.$inferSelect;
export type AuthorProfileRow = typeof authorProfile.$inferSelect;
export type SiteSettingsRow = typeof siteSettings.$inferSelect;

export const readBook = async (db: Db): Promise<BookRow> => {
  const [row] = await db.select().from(book).where(eq(book.id, 1));
  if (row === undefined) {
    throw new Error('book singleton missing — store not seeded');
  }
  return row;
};

export const readAuthorProfile = async (db: Db): Promise<AuthorProfileRow> => {
  const [row] = await db.select().from(authorProfile).where(eq(authorProfile.id, 1));
  if (row === undefined) {
    throw new Error('author_profile singleton missing — store not seeded');
  }
  return row;
};

export const readSiteSettings = async (db: Db): Promise<SiteSettingsRow> => {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 1));
  if (row === undefined) {
    throw new Error('site_settings singleton missing — store not seeded');
  }
  return row;
};

export type ContentTarget = 'book' | 'author' | 'site';

export type ContentSaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string; readonly field?: string };

/** What a referenced photo must satisfy for the use that references it. */
interface PhotoRequirement {
  readonly use: string;
  readonly needsAltText: boolean;
  readonly minWidth: number;
  readonly allowIco: boolean;
}

const PAGE_USE = { needsAltText: true, minWidth: 320, allowIco: false };

const PHOTO_FIELDS: Record<string, Omit<PhotoRequirement, 'use'> & { use: string }> = {
  'book.coverPhotoId': { use: 'the book cover', ...PAGE_USE },
  'author.headshotPhotoId': { use: 'the headshot', ...PAGE_USE },
  'site.logoPhotoId': {
    use: 'the logo',
    needsAltText: true,
    minWidth: 0,
    allowIco: false,
  },
  'site.homeSharePhotoId': {
    use: 'the Home share image',
    needsAltText: false,
    minWidth: 320,
    allowIco: false,
  },
  'site.aboutSharePhotoId': {
    use: 'the About share image',
    needsAltText: false,
    minWidth: 320,
    allowIco: false,
  },
  'site.siteIconPhotoId': {
    use: 'the site icon',
    needsAltText: false,
    minWidth: 0,
    allowIco: true,
  },
};

interface ReferencedPhoto {
  readonly photoId: string;
  readonly requirement: PhotoRequirement;
  /** The form field that references it, so a refusal can be shown there. */
  readonly field: string;
}

const referencedPhotos = (
  target: ContentTarget,
  fields: Record<string, unknown>,
): ReferencedPhoto[] => {
  const references: ReferencedPhoto[] = [];
  for (const [field, value] of Object.entries(fields)) {
    const requirement = PHOTO_FIELDS[`${target}.${field}`];
    if (requirement !== undefined && typeof value === 'string') {
      references.push({ photoId: value, requirement, field });
    }
    if (target === 'author' && field === 'aboutPhotos' && Array.isArray(value)) {
      for (const entry of value as readonly { photoId?: unknown }[]) {
        if (typeof entry.photoId === 'string') {
          references.push({
            photoId: entry.photoId,
            requirement: { use: 'the About photos', ...PAGE_USE },
            field,
          });
        }
      }
    }
  }
  return references;
};

interface LockedPhoto {
  readonly id: string;
  readonly status: string;
  readonly alt_text: string | null;
  readonly width: number | null;
  readonly original_content_type: string;
}

/** Why a locked photo row can't serve the use, or null when it can. */
const photoProblem = (
  row: LockedPhoto | undefined,
  requirement: PhotoRequirement,
): string | null => {
  if (row === undefined) {
    return `A photo selected for ${requirement.use} was removed by another admin — refresh and pick again.`;
  }
  if (row.status !== 'ready') {
    return `The photo selected for ${requirement.use} isn’t ready to use.`;
  }
  if (requirement.needsAltText && (row.alt_text === null || row.alt_text.trim() === '')) {
    return `The photo selected for ${requirement.use} needs alt text first.`;
  }
  if (requirement.minWidth > 0 && (row.width ?? 0) < requirement.minWidth) {
    return `The photo selected for ${requirement.use} must be at least ${requirement.minWidth} px wide.`;
  }
  if (!requirement.allowIco && row.original_content_type === 'image/x-icon') {
    return `An .ico file can only be used as the site icon, not ${requirement.use}.`;
  }
  return null;
};

/**
 * Locks the referenced photos `FOR SHARE` and re-checks, inside the
 * transaction, that every row came back and meets the use's requirements.
 */
const checkReferencedPhotos = async (
  tx: Db,
  references: readonly ReferencedPhoto[],
): Promise<ContentSaveResult> => {
  if (references.length === 0) {
    return { ok: true };
  }
  const ids = [...new Set(references.map((reference) => reference.photoId))];
  const rows = (await tx.execute(
    rawSql`SELECT id, status, alt_text, width, original_content_type
           FROM photo WHERE id = ANY(ARRAY[${rawSql.join(
             ids.map((id) => rawSql`${id}`),
             rawSql`, `,
           )}]::uuid[]) FOR SHARE`,
  )) as unknown as LockedPhoto[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const reference of references) {
    const problem = photoProblem(byId.get(reference.photoId), reference.requirement);
    if (problem !== null) {
      return { ok: false, message: problem, field: reference.field };
    }
  }
  return { ok: true };
};

interface Singletons {
  readonly bookRow: BookRow;
  readonly authorRow: AuthorProfileRow;
  readonly settingsRow: SiteSettingsRow;
}

/** Locks the three singletons `FOR UPDATE` in a fixed order. */
const lockSingletons = async (tx: Db): Promise<Singletons> => {
  const [bookRow] = await tx.select().from(book).where(eq(book.id, 1)).for('update');
  const [authorRow] = await tx
    .select()
    .from(authorProfile)
    .where(eq(authorProfile.id, 1))
    .for('update');
  const [settingsRow] = await tx
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
    .for('update');
  if (bookRow === undefined || authorRow === undefined || settingsRow === undefined) {
    throw new Error('content singletons missing — store not seeded');
  }
  return { bookRow, authorRow, settingsRow };
};

export const launchStateOf = (
  bookRow: BookRow,
  authorRow: AuthorProfileRow,
): LaunchGateInput => ({
  bookTitle: bookRow.title,
  bookBlurb: bookRow.blurb,
  coverPhotoId: bookRow.coverPhotoId,
  retailerLinkCount: Array.isArray(bookRow.retailerLinks)
    ? bookRow.retailerLinks.length
    : 0,
  authorName: authorRow.name,
  headshotPhotoId: authorRow.headshotPhotoId,
  shortBioEmpty: isEmptyBio('short-bio', authorRow.shortBio),
  fullBioEmpty: isEmptyBio('full-bio', authorRow.fullBio),
});

const TABLES = { book, author: authorProfile, site: siteSettings } as const;

/** The site-icon save may need the lazily generated `icon` variant. */
export interface PreparedIconVariant {
  readonly photoId: string;
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
  readonly contentType: string;
  readonly contentHash: string;
}

export interface ContentSaveOptions {
  readonly target: ContentTarget;
  /** Normalized changed fields (camelCase column → value) from changedFields(). */
  readonly fields: Record<string, unknown>;
  /** Encoded before the transaction opened (data-model.md photo transitions). */
  readonly preparedIcon?: PreparedIconVariant;
}

/**
 * Saves only the given (changed) fields in one transaction: photo-reference
 * locking, clear-protection, the optional lazy icon variant, and the column
 * updates commit or refuse together.
 */
export const saveContentFields = async (
  db: Db,
  options: ContentSaveOptions,
): Promise<ContentSaveResult> =>
  db.transaction(async (tx) => {
    const { bookRow, authorRow, settingsRow } = await lockSingletons(tx);

    const photosOk = await checkReferencedPhotos(
      tx,
      referencedPhotos(options.target, options.fields),
    );
    if (!photosOk.ok) {
      return photosOk;
    }

    // Post-save launch state: current rows with the changed fields applied.
    const nextBook =
      options.target === 'book' ? { ...bookRow, ...options.fields } : bookRow;
    const nextAuthor =
      options.target === 'author' ? { ...authorRow, ...options.fields } : authorRow;
    const protection = checkClearProtection(
      settingsRow.launched,
      launchStateOf(nextBook as BookRow, nextAuthor as AuthorProfileRow),
    );
    if (!protection.ok) {
      return protection;
    }

    if (options.preparedIcon !== undefined) {
      const icon = options.preparedIcon;
      const [photoRow] = (await tx.execute(
        rawSql`SELECT status FROM photo WHERE id = ${icon.photoId}::uuid FOR SHARE`,
      )) as unknown as { status: string }[];
      if (photoRow === undefined || photoRow.status !== 'ready') {
        return {
          ok: false,
          message: 'The photo selected for the site icon isn’t ready to use.',
          field: 'siteIconPhotoId',
        };
      }
      await tx
        .insert(photoVersion)
        .values({
          photoId: icon.photoId,
          variant: 'icon',
          contentType: icon.contentType,
          width: icon.width,
          height: icon.height,
          contentHash: icon.contentHash,
          isPublic: true,
        })
        .onConflictDoNothing();
      await tx
        .insert(photoBlob)
        .values({ photoId: icon.photoId, variant: 'icon', bytes: icon.bytes })
        .onConflictDoNothing();
    }

    const table = TABLES[options.target];
    await tx
      .update(table)
      .set({ ...options.fields, updatedAt: new Date() })
      .where(eq(table.id, 1));
    return { ok: true };
  });

export type LaunchResult =
  | { readonly ok: true; readonly launched: boolean }
  | { readonly ok: false; readonly reason: 'gate' | 'phrase'; readonly message: string };

/**
 * Turns the site on (gate per FR-011d, `launched_once` set with the first
 * launch) or off. Both checks read the LOCKED rows: the launch gate, and —
 * once the site has ever launched — the typed take-offline phrase (research
 * R14), so a concurrent first launch can't let an unconfirmed "off" through.
 */
export const setLaunched = async (
  db: Db,
  on: boolean,
  offlinePhrase?: string | null,
): Promise<LaunchResult> =>
  db.transaction(async (tx) => {
    const { bookRow, authorRow, settingsRow } = await lockSingletons(tx);
    if (on) {
      const gate = checkLaunch(launchStateOf(bookRow, authorRow));
      if (!gate.ok) {
        return { ok: false, reason: 'gate', message: gate.message };
      }
      await tx
        .update(siteSettings)
        .set({ launched: true, launchedOnce: true, updatedAt: new Date() })
        .where(eq(siteSettings.id, 1));
      return { ok: true, launched: true };
    }
    if (settingsRow.launchedOnce && !checkTakeOfflinePhrase(offlinePhrase)) {
      return {
        ok: false,
        reason: 'phrase',
        message: 'The confirmation phrase is required.',
      };
    }
    if (!settingsRow.launched) {
      return { ok: true, launched: false };
    }
    await tx
      .update(siteSettings)
      .set({ launched: false, updatedAt: new Date() })
      .where(eq(siteSettings.id, 1));
    return { ok: true, launched: false };
  });
