/**
 * The derivative ladder's encoder (research R8 step 9). The source is
 * decoded exactly once, into an intermediate no wider than the widest rung
 * (2048 px, raw 8-bit pixels, oriented and in sRGB); every rung is then
 * resized and encoded from that intermediate. Decoding the full-size source
 * once per rung (seven times) cost minutes on large inputs that libvips
 * cannot shrink on load. A source whose widest WebP rung would be over
 * WebP's 16,383-px limit is refused as `too-tall` before decoding: the job
 * could never finish, and refusing first keeps the intermediate's memory
 * bounded (under 2 × 16,383 px tall).
 */

import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { Sharp } from 'sharp';
import {
  derivativePlan,
  fitsDerivativeLadder,
  JPEG_QUALITY,
  type PlannedDerivative,
  SHARE_HEIGHT,
  SHARE_WIDTH,
  TooTallForLadderError,
  WEBP_QUALITY,
  WEBP_RUNGS,
} from './derivatives.js';
import type { DerivativeFile, ImageJob, Variant } from './types.js';

export interface RasterSource {
  /** A fresh pipeline over the decoded source, oriented and in sRGB. */
  readonly make: () => Sharp;
  readonly width: number;
  readonly height: number;
}

interface Intermediate {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 2 | 3 | 4;
}

const INTERMEDIATE_MAX_WIDTH = Math.max(...WEBP_RUNGS.map((rung) => rung.width));

const sha256File = async (path: string): Promise<string> =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');

export const fileDerivative = async (
  variant: Variant,
  path: string,
  contentType: string,
  width: number,
  height: number,
): Promise<DerivativeFile> => {
  const { size } = await stat(path);
  return {
    variant,
    path,
    contentType,
    width,
    height,
    sizeBytes: size,
    contentHash: await sha256File(path),
  };
};

/** Decodes the source once, down to at most the widest rung. */
const decodeIntermediate = async (source: RasterSource): Promise<Intermediate> => {
  if (!fitsDerivativeLadder(source.width, source.height)) {
    throw new TooTallForLadderError(source.width, source.height);
  }
  const width = Math.min(source.width, INTERMEDIATE_MAX_WIDTH);
  const { data, info } = await source
    .make()
    .resize({ width, withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
};

const fromIntermediate = (intermediate: Intermediate): Sharp =>
  sharp(intermediate.data, {
    raw: {
      width: intermediate.width,
      height: intermediate.height,
      channels: intermediate.channels,
    },
  });

const encodeRung = (
  pipeline: Sharp,
  planned: PlannedDerivative,
  background: string,
): Sharp => {
  if (planned.kind === 'share') {
    return pipeline
      .resize(SHARE_WIDTH, SHARE_HEIGHT, { fit: 'contain', background })
      .flatten({ background })
      .jpeg({ quality: JPEG_QUALITY });
  }
  const resized = pipeline.resize({ width: planned.width, withoutEnlargement: true });
  if (planned.kind === 'jpeg') {
    return resized.flatten({ background }).jpeg({ quality: JPEG_QUALITY });
  }
  return resized.webp({ quality: WEBP_QUALITY });
};

const emitRung = async (
  intermediate: Intermediate,
  planned: PlannedDerivative,
  job: ImageJob,
): Promise<DerivativeFile> => {
  const isWebp = planned.kind === 'webp';
  const path = join(job.jobDir, `${planned.variant}.${isWebp ? 'webp' : 'jpg'}`);
  const info = await encodeRung(
    fromIntermediate(intermediate),
    planned,
    job.shareBackground,
  ).toFile(path);
  return fileDerivative(
    planned.variant,
    path,
    isWebp ? 'image/webp' : 'image/jpeg',
    info.width,
    info.height,
  );
};

/**
 * Writes the original plus every planned rung. `afterDecode` runs once the
 * source has been decoded into the intermediate, so a caller holding the
 * full-size pixels (the HEIC path's WASM buffer) can free them before the
 * encodes.
 */
export const emitRasterDerivatives = async (
  source: RasterSource,
  job: ImageJob,
  afterDecode: () => void = () => undefined,
): Promise<DerivativeFile[]> => {
  const intermediate = await decodeIntermediate(source);
  afterDecode();
  const derivatives: DerivativeFile[] = [
    await fileDerivative(
      'original',
      job.inputPath,
      job.contentType,
      source.width,
      source.height,
    ),
  ];
  for (const planned of derivativePlan(source.width)) {
    derivatives.push(await emitRung(intermediate, planned, job));
  }
  return derivatives;
};
