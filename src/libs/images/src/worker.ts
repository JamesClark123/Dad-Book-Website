/**
 * The image worker: decode/convert/encode for one job, run in a child Node
 * process the pool forks per job (research R8 steps 6–10). HEIC pixels come
 * from WASM libheif — the `pitm` primary only, refused unless it fits the
 * size the pre-flight accepted and has the alpha it accepted
 * (`heif-decode.ts`); transformations are
 * applied on decode, so no EXIF re-rotation — and Display P3 converts to
 * sRGB in place on the decoded RGBA,
 * ICO frames are each decoded and re-encoded as fresh PNG frames, and
 * everything else goes through sharp (EXIF orientation applied, metadata
 * stripped, converted to sRGB; AVIF at the HEIF pixel cap). Each source is
 * decoded once for the whole ladder (`raster-derivatives.ts`). Derivatives
 * are written as files in the job directory; IPC carries only small JSON.
 *
 * Imported directly by unit tests (`processJob`); run as the forked child
 * when `TMS_IMAGE_WORKER=1` (the pool sets it).
 */

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { checkHeif } from './bmff/heif-preflight.js';
import { type AcceptedHeif, decodeHeifPrimary } from './heif-decode.js';
import { buildIco, checkIco, decodeBmpFrame } from './ico.js';
import { rasterPixelLimit } from './limits.js';
import { convertP3ToSrgbInPlace } from './p3.js';
import {
  emitRasterDerivatives,
  fileDerivative,
  type RasterSource,
} from './raster-derivatives.js';
import { bufferReader } from './reader.js';
import type { DerivativeFile, ImageJob } from './types.js';

export interface WorkerJobOutput {
  readonly derivatives: readonly DerivativeFile[];
  readonly width: number | null;
  readonly height: number | null;
}

const sha256 = (bytes: Buffer): string =>
  createHash('sha256').update(bytes).digest('hex');

/** What the pre-flight accepted: from the job, else re-checked here. */
const acceptedHeif = async (job: ImageJob, bytes: Buffer): Promise<AcceptedHeif> => {
  if (job.accepted !== undefined) {
    return job.accepted;
  }
  const checked = await checkHeif(bufferReader(bytes));
  if (!checked.ok) {
    throw new Error(`HEIF failed re-validation: ${checked.detail ?? checked.message}`);
  }
  return checked;
};

const processHeic = async (job: ImageJob): Promise<WorkerJobOutput> => {
  const bytes = await readFile(job.inputPath);
  const decoded = await decodeHeifPrimary(bytes, await acceptedHeif(job, bytes));
  try {
    if (job.convertP3) {
      convertP3ToSrgbInPlace(decoded.rgba);
    }
    const raw = Buffer.from(
      decoded.rgba.buffer,
      decoded.rgba.byteOffset,
      decoded.rgba.byteLength,
    );
    const source: RasterSource = {
      // No .rotate(): libheif already applied the HEIF transformations, and
      // EXIF re-rotation would double-rotate portrait photos.
      make: () =>
        sharp(raw, {
          raw: { width: decoded.width, height: decoded.height, channels: 4 },
          limitInputPixels: false,
        }),
      width: decoded.width,
      height: decoded.height,
    };
    // The full-size WASM pixels are freed as soon as the ladder's
    // intermediate exists, before the encodes.
    const derivatives = await emitRasterDerivatives(source, job, () => decoded.release());
    return { derivatives, width: decoded.width, height: decoded.height };
  } finally {
    decoded.release();
  }
};

const processIco = async (job: ImageJob): Promise<WorkerJobOutput> => {
  const bytes = await readFile(job.inputPath);
  const reader = bufferReader(bytes);
  const checked = await checkIco(reader);
  if (!checked.ok) {
    throw new Error(`ICO failed re-validation: ${checked.detail ?? checked.message}`);
  }
  const rebuilt: { png: Buffer; width: number; height: number }[] = [];
  for (const frame of checked.frames) {
    if (frame.kind === 'png') {
      const png = await sharp(bytes.subarray(frame.offset, frame.offset + frame.size), {
        limitInputPixels: 65536,
      })
        .ensureAlpha()
        .png()
        .toBuffer();
      rebuilt.push({ png, width: frame.width, height: frame.height });
    } else {
      const rgba = await decodeBmpFrame(reader, frame);
      const png = await sharp(rgba, {
        raw: { width: frame.width, height: frame.height, channels: 4 },
      })
        .png()
        .toBuffer();
      rebuilt.push({ png, width: frame.width, height: frame.height });
    }
  }
  const container = buildIco(rebuilt);
  const iconPath = join(job.jobDir, 'icon.ico');
  await writeFile(iconPath, container);
  const largest = rebuilt.reduce((a, b) => (b.width > a.width ? b : a));
  const derivatives: DerivativeFile[] = [
    // ICO photos have no page uses, so width/height stay NULL on the row.
    await fileDerivative('original', job.inputPath, job.contentType, 0, 0),
    {
      variant: 'icon',
      path: iconPath,
      contentType: 'image/x-icon',
      width: largest.width,
      height: largest.height,
      sizeBytes: container.length,
      contentHash: sha256(container),
    },
  ];
  return { derivatives, width: null, height: null };
};

const processRaster = async (job: ImageJob): Promise<WorkerJobOutput> => {
  const limitInputPixels = rasterPixelLimit(job.contentType);
  const metadata = await sharp(job.inputPath, { limitInputPixels }).metadata();
  // autoOrient dimensions: swap when EXIF orientation ≥ 5.
  const swapped = (metadata.orientation ?? 1) >= 5;
  const source: RasterSource = {
    make: () =>
      sharp(job.inputPath, { limitInputPixels })
        .rotate()
        .withIccProfile('srgb', { attach: false }),
    width: swapped ? metadata.height : metadata.width,
    height: swapped ? metadata.width : metadata.height,
  };
  const derivatives = await emitRasterDerivatives(source, job);
  return { derivatives, width: source.width, height: source.height };
};

export const processJob = async (job: ImageJob): Promise<WorkerJobOutput> => {
  switch (job.pipeline) {
    case 'heic':
      return processHeic(job);
    case 'ico':
      return processIco(job);
    case 'raster':
      return processRaster(job);
  }
};

/**
 * Best-effort oom_score_adj raise (research R8): where `/proc` is missing or
 * the write fails, the child logs a warning and carries on; the worker
 * reports whether it succeeded, and the images-selftest CLI fails unless it
 * did, so the built image never silently loses the property.
 */
export const setOomScoreAdj = (procPath = '/proc/self/oom_score_adj'): boolean => {
  try {
    writeFileSync(procPath, '1000');
    return true;
  } catch (error) {
    console.warn(
      `image worker: could not raise oom_score_adj (${String(error)}); ` +
        'an out-of-memory may now kill more than this job',
    );
    return false;
  }
};
