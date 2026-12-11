/**
 * The HEIC/HEIF and AVIF pre-flight's user-facing refusal copy (research
 * R8 steps 2–3) and the refusal constructor its checks share.
 */

import { MAX_HEIF_PIXELS } from '../limits.js';
import type { PreflightRefusal } from '../types.js';

export const INVALID_FORMAT_MESSAGE =
  'This image file isn’t in a format the site can process. Export it as JPEG and upload that.';

export const COLOUR_MESSAGE =
  'This photo uses a colour format the site can’t convert. Export it as JPEG and upload that.';

/**
 * Research R8's alpha fallback, taken because the measured peak of a 64 MP
 * grid WITH a full-size alpha (748 MB) exceeds HEIF_PEAK_BUDGET_MB while
 * every other accepted shape fits (grid without alpha at the 64 MP cap:
 * 589 MB; single picture with alpha at MaxLumaPs: 600 MB; grid with alpha
 * at MaxLumaPs: 582 MB). Alpha is therefore refused on grids above
 * MAX_HEIF_SINGLE_PIXELS; N in the message is that smallest threshold.
 */
export const HEIC_ALPHA_MESSAGE =
  'This HEIC has a transparent background and is too large to process with it (over 35.6 megapixels). Export it smaller than 35.6 megapixels, or as WebP, and upload that.';

export const HEIC_SINGLE_MESSAGE =
  'This HEIC is stored as one large picture, and HEICs stored that way can be at most 35.6 MP. Export it as JPEG and upload that.';

export const heifPixelsMessage = (
  megapixels: number,
  format: 'HEIC' | 'AVIF' = 'HEIC',
): string =>
  `This photo is too large — ${format} photos can be at most ${MAX_HEIF_PIXELS / 1_000_000} megapixels (this one declares ${megapixels.toFixed(1)}). Export a smaller copy and upload that.`;

export const refuse = (
  kind: PreflightRefusal['kind'],
  message: string,
  extra: Partial<PreflightRefusal> = {},
): PreflightRefusal => ({ ok: false, kind, message, ...extra });
