/** The fixed FR-017c platform set, shared by the site form's validator
 * (server) and its platform picker + footer icons (client). */
export const SOCIAL_PLATFORMS = [
  'facebook',
  'instagram',
  'x',
  'tiktok',
  'youtube',
  'goodreads',
] as const;

export type SocialPlatformName = (typeof SOCIAL_PLATFORMS)[number];
