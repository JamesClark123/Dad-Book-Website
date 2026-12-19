/**
 * The public image shapes the readers hand to pages, and the `sizes` slots
 * for the hero cover and the headshot. The per-request builders that fill
 * them live in `public-photo-set.ts` (one batched read per page).
 */

/** How wide the hero cover and the headshot render (srcset `sizes`),
 * derived from the widths their CSS gives them (utils/image-sizes.ts). */
export { HEADSHOT_SIZES, HERO_COVER_SIZES } from '../utils/image-sizes.js';

export interface ResponsiveImage {
  /** The broadly-supported fallback (`jpeg1440`). */
  readonly src: string;
  /** The WebP rungs, `url NNNw` per emitted width. */
  readonly srcSet: string;
  readonly sizes: string;
  /** Intrinsic dimensions of the fallback (no layout shift, SC-007). */
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

export interface ShareImage {
  /** Absolute URL — link-preview bots need one (FR-011b). */
  readonly url: string;
  readonly width: number;
  readonly height: number;
}
