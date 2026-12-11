/**
 * SocialIcon: the platform glyph for a footer social link (FR-017c), drawn
 * from simple-icons' CC0 path data and rendered in the current text color.
 * Decorative only — the link carries the accessible name.
 */

import {
  siFacebook,
  siGoodreads,
  siInstagram,
  siTiktok,
  siX,
  siYoutube,
} from 'simple-icons';

export type SocialPlatform =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'tiktok'
  | 'youtube'
  | 'goodreads';

const ICON_PATHS: Record<SocialPlatform, string> = {
  facebook: siFacebook.path,
  instagram: siInstagram.path,
  x: siX.path,
  tiktok: siTiktok.path,
  youtube: siYoutube.path,
  goodreads: siGoodreads.path,
};

/** The platform's human name, for the link's accessible label. */
export const SOCIAL_PLATFORM_NAMES: Record<SocialPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  x: 'X',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  goodreads: 'Goodreads',
};

export const SocialIcon = ({ platform }: { readonly platform: SocialPlatform }) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <path d={ICON_PATHS[platform]} />
  </svg>
);
