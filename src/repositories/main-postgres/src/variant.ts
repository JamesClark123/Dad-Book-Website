/** The photo-variant slots (data-model.md: photo_version.variant). */
export const VARIANTS = [
  'original',
  'w320',
  'w640',
  'w960',
  'w1440',
  'w2048',
  'jpeg1440',
  'share',
  'icon',
] as const;

export type Variant = (typeof VARIANTS)[number];
