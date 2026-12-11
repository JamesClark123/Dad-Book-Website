/**
 * The derivative ladder (research R8 step 9; data-model.md photo_version).
 * Pure plan: `w320` always exists for raster photos (at min(source, 320)),
 * the larger WebP rungs only when they don't exceed the source width,
 * `jpeg1440` at min(source, 1440), and the 1200×630 letterboxed `share`
 * image only for sources at least 320 px wide. A source whose widest WebP
 * rung would be taller than WebP's 16,383-px limit can never finish, so it
 * is refused as `too-tall`: at pre-flight for raster types (whose header
 * dimensions are already oriented), and in the worker before the ladder's
 * intermediate is decoded — the only check for HEIC/HEIF, whose `ispe`
 * size is pre-rotation, so its orientation is known only after libheif's
 * decode.
 */

import { MIN_PAGE_USE_WIDTH } from './limits.js';
import {
  IMAGE_JOB_FAILURE_MESSAGES,
  type PreflightAccepted,
  type PreflightResult,
  type Variant,
} from './types.js';

export const WEBP_RUNGS = [
  { variant: 'w320', width: 320 },
  { variant: 'w640', width: 640 },
  { variant: 'w960', width: 960 },
  { variant: 'w1440', width: 1440 },
  { variant: 'w2048', width: 2048 },
] as const;

export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;
export const WEBP_QUALITY = 80;
export const JPEG_QUALITY = 80;

export type PlannedDerivative =
  | { readonly variant: Variant; readonly kind: 'webp'; readonly width: number }
  | { readonly variant: Variant; readonly kind: 'jpeg'; readonly width: number }
  | {
      readonly variant: 'share';
      readonly kind: 'share';
      readonly width: typeof SHARE_WIDTH;
      readonly height: typeof SHARE_HEIGHT;
    };

export const derivativePlan = (sourceWidth: number): readonly PlannedDerivative[] => {
  const plan: PlannedDerivative[] = [];
  for (const rung of WEBP_RUNGS) {
    if (rung.variant === 'w320') {
      plan.push({
        variant: 'w320',
        kind: 'webp',
        width: Math.min(sourceWidth, rung.width),
      });
    } else if (rung.width <= sourceWidth) {
      plan.push({ variant: rung.variant, kind: 'webp', width: rung.width });
    }
  }
  plan.push({
    variant: 'jpeg1440',
    kind: 'jpeg',
    width: Math.min(sourceWidth, 1440),
  });
  if (sourceWidth >= MIN_PAGE_USE_WIDTH) {
    plan.push({
      variant: 'share',
      kind: 'share',
      width: SHARE_WIDTH,
      height: SHARE_HEIGHT,
    });
  }
  return plan;
};

/** WebP's per-side limit: a rung taller than this cannot be encoded. */
export const WEBP_MAX_SIDE = 16_383;

/** The height of the widest WebP rung the plan emits for this (oriented) source. */
export const widestRungHeight = (width: number, height: number): number => {
  const widest = Math.max(
    ...derivativePlan(width)
      .filter((planned) => planned.kind === 'webp')
      .map((planned) => planned.width),
  );
  return Math.round((height * widest) / width);
};

/** Whether every WebP rung of this (oriented) source fits WebP's limit. */
export const fitsDerivativeLadder = (width: number, height: number): boolean =>
  widestRungHeight(width, height) <= WEBP_MAX_SIDE;

const tooTallDetail = (width: number, height: number): string =>
  `a ${width}×${height} image is too tall for the derivative ladder: its widest WebP rung would be ${widestRungHeight(width, height)} px tall (WebP allows ${WEBP_MAX_SIDE})`;

/** A source too tall and narrow for the ladder (job failure kind `too-tall`). */
export class TooTallForLadderError extends Error {
  constructor(width: number, height: number) {
    super(tooTallDetail(width, height));
    this.name = 'TooTallForLadderError';
  }
}

/** Pre-flight: refuses an accepted source whose ladder could never be encoded. */
export const refuseIfTooTall = (accepted: PreflightAccepted): PreflightResult => {
  const { width, height } = accepted;
  if (width === null || height === null || fitsDerivativeLadder(width, height)) {
    return accepted;
  }
  return {
    ok: false,
    kind: 'too-tall',
    message: IMAGE_JOB_FAILURE_MESSAGES['too-tall'],
    detail: tooTallDetail(width, height),
  };
};
