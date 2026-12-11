/**
 * The admin edit forms' field kinds (FR-013b; research R15), on their own so
 * browser code can use them: `server/form-specs.ts` adds the validators for
 * the loader and action, and the form's unsaved-changes tracking compares
 * values by the same per-kind normalizers (`comparableFormValues`).
 */

import type { FieldKind } from '@tms/domain/normalize-field';

export type FieldKinds = Readonly<Record<string, FieldKind>>;

export const BOOK_FIELD_KINDS: FieldKinds = {
  title: { kind: 'text' },
  subtitle: { kind: 'text' },
  blurb: { kind: 'text' },
  coverPhotoId: { kind: 'photo-id' },
  retailerLinks: { kind: 'list', keys: ['name', 'url'] },
};

export const AUTHOR_FIELD_KINDS: FieldKinds = {
  name: { kind: 'text' },
  shortBio: { kind: 'rich-text', bio: 'short-bio' },
  fullBio: { kind: 'rich-text', bio: 'full-bio' },
  headshotPhotoId: { kind: 'photo-id' },
  aboutPhotos: { kind: 'list', keys: ['photoId', 'caption'] },
};

export const SITE_FIELD_KINDS: FieldKinds = {
  logoPhotoId: { kind: 'photo-id' },
  copyrightLine: { kind: 'text' },
  contactEmail: { kind: 'email' },
  socialLinks: { kind: 'list', keys: ['platform', 'url'] },
  newsletterUrl: { kind: 'text' },
  homeTitle: { kind: 'text' },
  homeShareDescription: { kind: 'text' },
  homeSharePhotoId: { kind: 'photo-id' },
  aboutTitle: { kind: 'text' },
  aboutShareDescription: { kind: 'text' },
  aboutSharePhotoId: { kind: 'photo-id' },
  siteIconPhotoId: { kind: 'photo-id' },
};
