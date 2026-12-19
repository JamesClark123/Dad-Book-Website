/**
 * Pre-flight (research R8 steps 1–4): main-thread, header-only checks run
 * before the `processing` row exists, so every refusal stores nothing.
 * Magic-byte type allowlist and the 20 MB cap; header dimension checks
 * (sharp metadata for sharp-decoded formats — 210 MP, or the 64 MP HEIF
 * cap for AVIF, which libvips can't stream — and the ISOBMFF walker for
 * HEIC/HEIF and AVIF, which sizes the primary, its grid tiles and its
 * alpha plane before libheif decodes them); HEIC colour classification and
 * whether it has an alpha (for the worker's decode backstop); ICO
 * structure. The queue-slot
 * reservation (step 5) is composed by the upload action via `pool.reserve()`.
 */

import sharp from 'sharp';
import type { Metadata } from 'sharp';
import { checkAvif, checkHeif } from './bmff/heif-preflight.js';
import { refuseIfTooTall } from './derivatives.js';
import { checkIco } from './ico.js';
import { MAX_RASTER_PIXELS, MAX_UPLOAD_BYTES, rasterPixelLimit } from './limits.js';
import { bufferReader, fileReader, type PositionalReader } from './reader.js';
import { SNIFF_LENGTH, sniffContentType } from './sniff.js';
import type { PreflightResult } from './types.js';

// The main process only reads metadata here; keep libvips' operation cache
// from holding memory in the process that also serves the site (R8).
sharp.cache(false);

export const TOO_LARGE_MESSAGE =
  'Photos can be at most 20 MB. Choose a smaller file and upload that.';

export const TYPE_MESSAGE =
  'That file isn’t an image type the site accepts: JPEG, PNG, WebP, AVIF, or HEIC (or .ico for the site icon).';

export const rasterPixelsMessage = (
  megapixels: number,
  limitPixels: number = MAX_RASTER_PIXELS,
): string =>
  `This photo is too large — ${limitPixels === MAX_RASTER_PIXELS ? 'photos' : 'AVIF photos'} can be at most ${limitPixels / 1_000_000} megapixels (this one declares ${megapixels.toFixed(1)}). Export a smaller copy and upload that.`;

export type PreflightInput =
  | { readonly kind: 'file'; readonly path: string; readonly sizeBytes: number }
  | { readonly kind: 'buffer'; readonly buffer: Buffer };

const openReader = async (
  input: PreflightInput,
): Promise<{ reader: PositionalReader; dispose: () => Promise<void> }> => {
  if (input.kind === 'buffer') {
    return { reader: bufferReader(input.buffer), dispose: async () => undefined };
  }
  const reader = await fileReader(input.path, input.sizeBytes);
  return { reader, dispose: () => reader.dispose() };
};

const sharpInput = (input: PreflightInput): string | Buffer =>
  input.kind === 'file' ? input.path : input.buffer;

export const preflight = async (input: PreflightInput): Promise<PreflightResult> => {
  const size = input.kind === 'file' ? input.sizeBytes : input.buffer.length;
  if (size > MAX_UPLOAD_BYTES) {
    return { ok: false, kind: 'too-large', message: TOO_LARGE_MESSAGE };
  }
  const { reader, dispose } = await openReader(input);
  try {
    if (reader.size < 16) {
      return { ok: false, kind: 'type', message: TYPE_MESSAGE };
    }
    const header = await reader.read(0, Math.min(SNIFF_LENGTH, reader.size));
    const contentType = sniffContentType(header);
    if (contentType === null) {
      return { ok: false, kind: 'type', message: TYPE_MESSAGE };
    }

    if (contentType === 'image/heic' || contentType === 'image/heif') {
      const result = await checkHeif(reader);
      if (!result.ok) {
        return result;
      }
      return {
        ok: true,
        contentType,
        pipeline: 'heic',
        width: result.width,
        height: result.height,
        colour: result.colour,
        hasAlpha: result.hasAlpha,
        workCount: result.workCount,
      };
    }

    if (contentType === 'image/x-icon') {
      const result = await checkIco(reader);
      if (!result.ok) {
        return result;
      }
      return { ok: true, contentType, pipeline: 'ico', width: null, height: null };
    }

    if (contentType === 'image/avif') {
      // libvips decodes AVIF through libheif, alpha and grid tiles at their
      // own sizes, while sharp's metadata reports only the primary's.
      const walked = await checkAvif(reader);
      if (!walked.ok) {
        return walked;
      }
    }

    let metadata: Metadata;
    try {
      // metadata() reads only the header, so no pixel limit is needed here;
      // the area check below refuses oversize declarations with the limit
      // named, and the worker's decode enforces limitInputPixels as backstop.
      metadata = await sharp(sharpInput(input), {
        limitInputPixels: false,
      }).metadata();
    } catch {
      return {
        ok: false,
        kind: 'invalid',
        message:
          'This image file couldn’t be read. Export it again as JPEG and upload that.',
      };
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (width < 1 || height < 1) {
      return {
        ok: false,
        kind: 'invalid',
        message:
          'This image file couldn’t be read. Export it again as JPEG and upload that.',
      };
    }
    const limitPixels = rasterPixelLimit(contentType);
    if (width * height > limitPixels) {
      return {
        ok: false,
        kind: 'pixels',
        message: rasterPixelsMessage((width * height) / 1_000_000, limitPixels),
        limitMegapixels: limitPixels / 1_000_000,
      };
    }
    const oriented = (metadata.orientation ?? 1) >= 5;
    return refuseIfTooTall({
      ok: true,
      contentType,
      pipeline: 'raster',
      width: oriented ? height : width,
      height: oriented ? width : height,
    });
  } finally {
    await dispose();
  }
};
