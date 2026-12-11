/**
 * The lazy `icon` variant for a raster photo selected as the site icon
 * (research R8 step 9; data-model.md photo transitions): a center-cropped
 * 64×64 PNG, generated from an existing derivative's bytes (never the
 * original, which may be HEIC — sharp can't decode that, and the w320
 * variant always exists for raster photos). Runs in the main process via
 * sharp's own thread pool, before the site-icon save opens its transaction.
 */

import { createHash } from 'node:crypto';
import sharp from 'sharp';

export interface IconVariant {
  readonly bytes: Buffer;
  readonly width: 64;
  readonly height: 64;
  readonly contentType: 'image/png';
  readonly contentHash: string;
}

export const generateIconPng = async (derivativeBytes: Buffer): Promise<IconVariant> => {
  const bytes = await sharp(derivativeBytes, { limitInputPixels: 2048 * 2048 * 4 })
    .resize(64, 64, { fit: 'cover' })
    .png()
    .toBuffer();
  return {
    bytes,
    width: 64,
    height: 64,
    contentType: 'image/png',
    contentHash: createHash('sha256').update(bytes).digest('hex'),
  };
};
