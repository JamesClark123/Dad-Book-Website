/**
 * The site's complete durable state (data-model.md; T015): the three content
 * singletons, photos with their versions and bytes, admin accounts and
 * sessions, and the sign-in throttle counters. PostgreSQL is the sole
 * durable store (research R3); constraints that the schema can carry live
 * here (singleton checks, FKs with their delete behavior, enums), while the
 * transactional invariants live in the repository functions.
 */

import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const photoStatus = pgEnum('photo_status', [
  'processing',
  'ready',
  'failed_upload',
  'remove_failed',
]);

export const photoVariant = pgEnum('photo_variant', [
  'original',
  'w320',
  'w640',
  'w960',
  'w1440',
  'w2048',
  'jpeg1440',
  'share',
  'icon',
]);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const photo = pgTable(
  'photo',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    status: photoStatus('status').notNull(),
    altText: text('alt_text'),
    originalContentType: text('original_content_type').notNull(),
    originalSizeBytes: integer('original_size_bytes').notNull(),
    // Oriented dimensions, written with the ready flip; NULL for ICO uploads.
    width: integer('width'),
    height: integer('height'),
    error: text('error'),
    ...timestamps,
  },
  (table) => [check('photo_size_cap', sql`${table.originalSizeBytes} <= 20971520`)],
);

export const photoVersion = pgTable(
  'photo_version',
  {
    photoId: uuid('photo_id')
      .notNull()
      .references(() => photo.id, { onDelete: 'cascade' }),
    variant: photoVariant('variant').notNull(),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    contentHash: text('content_hash').notNull(),
    isPublic: boolean('is_public').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.photoId, table.variant] }),
    // The original is never public (FR-011a).
    check(
      'photo_version_original_private',
      sql`${table.variant} <> 'original' OR ${table.isPublic} = false`,
    ),
  ],
);

export const photoBlob = pgTable(
  'photo_blob',
  {
    photoId: uuid('photo_id').notNull(),
    variant: photoVariant('variant').notNull(),
    bytes: bytea('bytes').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.photoId, table.variant] }),
    foreignKey({
      columns: [table.photoId, table.variant],
      foreignColumns: [photoVersion.photoId, photoVersion.variant],
      name: 'photo_blob_version_fk',
    }).onDelete('cascade'),
  ],
);

export const book = pgTable(
  'book',
  {
    id: integer('id').primaryKey(),
    title: text('title'),
    subtitle: text('subtitle'),
    blurb: text('blurb'),
    coverPhotoId: uuid('cover_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    /** Array of `{ name, url }` — one field for last-save-wins (FR-013b). */
    retailerLinks: jsonb('retailer_links').notNull().default([]),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('book_singleton', sql`${table.id} = 1`)],
);

export const authorProfile = pgTable(
  'author_profile',
  {
    id: integer('id').primaryKey(),
    name: text('name'),
    /** Rich text (ProseMirror JSON, research R10). */
    shortBio: jsonb('short_bio'),
    fullBio: jsonb('full_bio'),
    headshotPhotoId: uuid('headshot_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    /** Array of `{ photoId, caption }` — one field (FR-013b); no FK (locking protocol). */
    aboutPhotos: jsonb('about_photos').notNull().default([]),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('author_profile_singleton', sql`${table.id} = 1`)],
);

export const siteSettings = pgTable(
  'site_settings',
  {
    id: integer('id').primaryKey(),
    logoPhotoId: uuid('logo_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    copyrightLine: text('copyright_line'),
    contactEmail: text('contact_email'),
    /** Array of `{ platform, url }` from the fixed set (FR-017c). */
    socialLinks: jsonb('social_links').notNull().default([]),
    newsletterUrl: text('newsletter_url'),
    homeTitle: text('home_title'),
    aboutTitle: text('about_title'),
    homeShareDescription: text('home_share_description'),
    aboutShareDescription: text('about_share_description'),
    homeSharePhotoId: uuid('home_share_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    aboutSharePhotoId: uuid('about_share_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    siteIconPhotoId: uuid('site_icon_photo_id').references(() => photo.id, {
      onDelete: 'restrict',
    }),
    launched: boolean('launched').notNull().default(false),
    launchedOnce: boolean('launched_once').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('site_settings_singleton', sql`${table.id} = 1`)],
);

export const adminAccount = pgTable('admin_account', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  /** Only self-set accounts count toward the last-admin rule (FR-019). */
  passwordSelfSet: boolean('password_self_set').notNull().default(false),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  /** NULL for the seeded password, which doesn't expire (FR-018d). */
  tempPasswordSetAt: timestamp('temp_password_set_at', { withTimezone: true }),
  ...timestamps,
});

export const session = pgTable(
  'session',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SHA-256 of the opaque cookie token; the raw token is never stored. */
    tokenHash: text('token_hash').notNull().unique(),
    adminAccountId: uuid('admin_account_id')
      .notNull()
      .references(() => adminAccount.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** 30-day absolute lifetime (plan.md owner decisions). */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // The sign-in prune of expired rows, and "end this admin's sessions".
    index('session_expires_at_idx').on(table.expiresAt),
    index('session_admin_account_id_idx').on(table.adminAccountId),
  ],
);

export const emailThrottle = pgTable(
  'email_throttle',
  {
    /** The submitted, normalized email — whether or not an account exists (FR-020). */
    email: text('email').primaryKey(),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    /** Next allowed password check; the slot is claimed atomically (research R7). */
    notBefore: timestamp('not_before', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('email_throttle_updated_at_idx').on(table.updatedAt)],
);

export const sourceThrottle = pgTable(
  'source_throttle',
  {
    /** `ip4:<addr>` / `ip6-64:<prefix>` / `ip6-56:<prefix>` / `ip6-48:<prefix>`. */
    bucket: text('bucket').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(0),
    blockedUntil: timestamp('blocked_until', { withTimezone: true }),
  },
  (table) => [index('source_throttle_window_start_idx').on(table.windowStart)],
);
