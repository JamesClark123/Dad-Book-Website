/**
 * Photo-picker options for the admin edit forms (T047–T049; FR-016d):
 * which `ready` photos a use may select, with admin-only thumbnail URLs
 * (the photo may not be publicly visible yet, FR-014a).
 * - Page uses (cover, headshot, About, logo) need non-empty alt text.
 * - Cover/headshot/About/share images need width ≥ 320; the logo takes any
 *   raster; ICO-typed photos are selectable ONLY as the site icon.
 * - The site icon takes any ready photo — no alt text needed (FR-016d).
 */

import { MIN_PAGE_USE_WIDTH } from '@tms/images';
import {
  type Db,
  listPhotos,
  listVersionsForPhotos,
  type PhotoListing,
} from '@tms/main-postgres';
import { adminPhotoPath } from './photo-urls.js';

export interface PhotoOption {
  readonly id: string;
  readonly label: string;
  readonly width: number | null;
  /** Admin-only thumbnail (never served to visitors), when one exists. */
  readonly thumbnail: string | null;
}

export type PickerUse = 'cover' | 'headshot' | 'about' | 'share' | 'logo' | 'site-icon';

const isIco = (photo: PhotoListing): boolean =>
  photo.originalContentType === 'image/x-icon';

const hasAltText = (photo: PhotoListing): boolean =>
  photo.altText !== null && photo.altText.trim() !== '';

export const eligibleForUse = (photo: PhotoListing, use: PickerUse): boolean => {
  if (photo.status !== 'ready') {
    return false;
  }
  if (use === 'site-icon') {
    return true; // any ready photo; the site icon needs no alt text (FR-016d)
  }
  if (isIco(photo)) {
    return false; // ICO photos are usable only as the site icon (FR-016c).
  }
  switch (use) {
    case 'logo':
      return hasAltText(photo);
    case 'share':
      return photo.width !== null && photo.width >= MIN_PAGE_USE_WIDTH;
    default:
      return (
        hasAltText(photo) && photo.width !== null && photo.width >= MIN_PAGE_USE_WIDTH
      );
  }
};

export const photoOptions = async (
  db: Db,
  use: PickerUse,
): Promise<readonly PhotoOption[]> => {
  const photos = (await listPhotos(db)).filter((photo) => eligibleForUse(photo, use));
  const versionsByPhoto = await listVersionsForPhotos(
    db,
    photos.map((photo) => photo.id),
  );
  const options: PhotoOption[] = [];
  for (const photo of photos) {
    const versions = versionsByPhoto.get(photo.id) ?? [];
    const thumb = versions.find((version) => version.variant === 'w320') ?? null;
    options.push({
      id: photo.id,
      label: `${photo.altText ?? (isIco(photo) ? 'Icon upload' : photo.id.slice(0, 8))}${
        photo.width === null ? '' : ` (${photo.width}px wide)`
      }`,
      width: photo.width,
      thumbnail: thumb === null ? null : adminPhotoPath(photo.id, thumb),
    });
  }
  return options;
};
