/**
 * Public photo visibility (FR-014a, research R9; contracts/http.md
 * `/images/*`), decided from the request's singletons with no further
 * reads. Before launch only the site icon's `icon` variant is public (the
 * holding page may use it) — never the photo's other rungs. While launched,
 * a photo is public iff public content references it. Returns a boolean
 * only; no content leaves this check.
 */

import type { AboutPhoto } from '@tms/main-postgres';
import type { Singletons } from './request-singletons.js';

const referencedPhotoIds = ({ settings, book, profile }: Singletons): string[] => {
  const ids = [
    settings.siteIconPhotoId,
    settings.logoPhotoId,
    settings.homeSharePhotoId,
    settings.aboutSharePhotoId,
    book.coverPhotoId,
    profile.headshotPhotoId,
    ...(profile.aboutPhotos as readonly AboutPhoto[]).map((entry) => entry.photoId),
  ];
  return ids.filter((id): id is string => typeof id === 'string');
};

/** `variant` omitted means "any variant other than `icon`". */
export const isPhotoPublic = (
  singletons: Singletons,
  photoId: string,
  variant?: string,
): boolean => {
  if (variant === 'icon' && singletons.settings.siteIconPhotoId === photoId) {
    return true;
  }
  if (!singletons.settings.launched) {
    return false;
  }
  return referencedPhotoIds(singletons).includes(photoId);
};
