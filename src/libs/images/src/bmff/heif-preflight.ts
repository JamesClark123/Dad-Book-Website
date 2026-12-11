/**
 * HEIC/HEIF and AVIF pre-flight checks (research R8 steps 2–3): the primary
 * item, its grid tiles, and its alpha auxiliary are the only items libheif
 * decodes for display, so they are the ones sized; every alpha-URN `auxl`
 * is examined wherever it points (`heif-alpha.ts`); grid descriptors, tile
 * sizes, and `ispe` must agree; and the pixel caps are checked against what
 * libheif actually allocates. A HEIC's pictures must be `hvc1` and an
 * AVIF's `av01`. For HEIC the `colr` classification then decides sRGB
 * pass-through vs Display P3 conversion vs refusal (FR-016e); AVIF goes on
 * to sharp, which converts colour itself.
 *
 * The work is bounded: each alpha item is checked once however many `auxl`
 * references point at it (and a primary with two different alpha items is
 * refused as ambiguous), per-property results are cached, reads are capped
 * at what each check needs, and the reader's byte budget refuses the rest.
 */

import { MAX_HEIF_PIXELS, MAX_HEIF_SINGLE_PIXELS } from '../limits.js';
import type { PositionalReader } from '../reader.js';
import type { ColourClassification, PreflightRefusal } from '../types.js';
import { WalkerRefusalError } from './bit-reader.js';
import { checkAlpha, type PrimaryShape } from './heif-alpha.js';
import { classifyColour } from './heif-colour.js';
import { checkCodedItem, checkGrid, tilesOf } from './heif-grid.js';
import { type Ctx, createCtx, type ImageCodec } from './heif-items.js';
import {
  HEIC_SINGLE_MESSAGE,
  heifPixelsMessage,
  INVALID_FORMAT_MESSAGE,
  refuse,
} from './heif-messages.js';
import { countingReader, walkHeif } from './walker.js';

export { ALPHA_AUX_TYPES } from './heif-alpha.js';
export {
  COLOUR_MESSAGE,
  HEIC_ALPHA_MESSAGE,
  HEIC_SINGLE_MESSAGE,
  heifPixelsMessage,
  INVALID_FORMAT_MESSAGE,
} from './heif-messages.js';

/** What the structural checks accept, for HEIC and AVIF alike. */
export interface WalkedAccepted {
  readonly ok: true;
  readonly width: number;
  readonly height: number;
  /** Whether the primary has an alpha plane libheif will composite. */
  readonly hasAlpha: boolean;
  readonly workCount: number;
}

export interface HeifAccepted extends WalkedAccepted {
  readonly colour: ColourClassification;
}

export type HeifCheckResult = HeifAccepted | PreflightRefusal;
export type AvifCheckResult = WalkedAccepted | PreflightRefusal;

interface CheckedStructure extends PrimaryShape {
  readonly primaryId: number;
  readonly hasAlpha: boolean;
}

const pixelsRefusal = (ctx: Ctx, pixels: number): PreflightRefusal =>
  refuse(
    'pixels',
    heifPixelsMessage(pixels / 1_000_000, ctx.codec === 'av01' ? 'AVIF' : 'HEIC'),
    {
      limitMegapixels: MAX_HEIF_PIXELS / 1_000_000,
    },
  );

/**
 * The single-picture cap: an HEVC picture is held to MaxLumaPs (libde265
 * decodes it whole before libheif copies it); an AV1 picture to the HEIF
 * pixel cap, the limit AVIF has always had (`rasterPixelLimit`).
 */
const singlePictureProblem = (
  ctx: Ctx,
  codedWidth: number,
  codedHeight: number,
): PreflightRefusal | null => {
  const pixels = codedWidth * codedHeight;
  if (ctx.codec === 'hvc1') {
    return pixels > MAX_HEIF_SINGLE_PIXELS
      ? refuse('heic-single', HEIC_SINGLE_MESSAGE)
      : null;
  }
  return pixels > MAX_HEIF_PIXELS ? pixelsRefusal(ctx, pixels) : null;
};

const checkSinglePrimary = async (
  ctx: Ctx,
  primaryId: number,
): Promise<PrimaryShape | PreflightRefusal> => {
  const coded = await checkCodedItem(ctx, primaryId);
  if ('ok' in coded) {
    return coded;
  }
  const problem = singlePictureProblem(ctx, coded.codedWidth, coded.codedHeight);
  if (problem !== null) {
    return problem;
  }
  return {
    width: coded.croppedWidth,
    height: coded.croppedHeight,
    isGrid: false,
    firstTile: null,
  };
};

const checkGridPrimary = async (
  ctx: Ctx,
  primaryId: number,
): Promise<PrimaryShape | PreflightRefusal> => {
  const grid = await checkGrid(ctx, primaryId);
  if ('ok' in grid) {
    return grid;
  }
  const pixels = grid.outputWidth * grid.outputHeight;
  if (pixels > MAX_HEIF_PIXELS) {
    return pixelsRefusal(ctx, pixels);
  }
  return {
    width: grid.outputWidth,
    height: grid.outputHeight,
    isGrid: true,
    firstTile: tilesOf(ctx, primaryId)[0] ?? null,
  };
};

const checkPrimary = (
  ctx: Ctx,
  primaryId: number,
): Promise<PrimaryShape | PreflightRefusal> => {
  const primaryType = ctx.meta.itemTypes.get(primaryId);
  if (primaryType === 'grid') {
    return checkGridPrimary(ctx, primaryId);
  }
  if (primaryType === ctx.codec) {
    return checkSinglePrimary(ctx, primaryId);
  }
  return Promise.resolve(
    refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `primary item type ${primaryType ?? 'missing'}`,
    }),
  );
};

/** The primary and its alpha: sizes, caps, and whether it has an alpha. */
const checkStructure = async (ctx: Ctx): Promise<CheckedStructure | PreflightRefusal> => {
  const primaryId = ctx.meta.primaryItemId;
  if (primaryId === null) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, { detail: 'no pitm' });
  }
  const primary = await checkPrimary(ctx, primaryId);
  if ('ok' in primary) {
    return primary;
  }
  const alpha = await checkAlpha(ctx, primaryId, primary);
  if ('ok' in alpha) {
    return alpha;
  }
  return { ...primary, primaryId, hasAlpha: alpha.hasAlpha };
};

const accepted = (ctx: Ctx, structure: CheckedStructure): WalkedAccepted => ({
  ok: true,
  width: structure.width,
  height: structure.height,
  hasAlpha: structure.hasAlpha,
  workCount: ctx.meta.work.boxes + ctx.meta.work.bytesRead,
});

const checkHeifWalked = async (ctx: Ctx): Promise<HeifCheckResult> => {
  const structure = await checkStructure(ctx);
  if ('ok' in structure) {
    return structure;
  }
  const colour = await classifyColour(ctx, structure.primaryId, structure.firstTile);
  if (typeof colour !== 'string') {
    return colour;
  }
  return { ...accepted(ctx, structure), colour };
};

const checkAvifWalked = async (ctx: Ctx): Promise<AvifCheckResult> => {
  const structure = await checkStructure(ctx);
  return 'ok' in structure ? structure : accepted(ctx, structure);
};

/** Walks the file, then runs `check`; walker violations become refusals. */
const walkAndCheck = async <T>(
  rawReader: PositionalReader,
  codec: ImageCodec,
  check: (ctx: Ctx) => Promise<T | PreflightRefusal>,
): Promise<T | PreflightRefusal> => {
  try {
    const meta = await walkHeif(rawReader, { boxes: 0, bytesRead: 0 });
    return await check(createCtx(countingReader(rawReader, meta.work), meta, codec));
  } catch (error) {
    if (error instanceof WalkerRefusalError || error instanceof RangeError) {
      return refuse('invalid', INVALID_FORMAT_MESSAGE, { detail: error.message });
    }
    throw error;
  }
};

/** The full HEIC/HEIF pre-flight (dimensions, caps, alpha, colour). */
export const checkHeif = (rawReader: PositionalReader): Promise<HeifCheckResult> =>
  walkAndCheck(rawReader, 'hvc1', checkHeifWalked);

/** The AVIF pre-flight: the same structural checks over `av01` items. */
export const checkAvif = (rawReader: PositionalReader): Promise<AvifCheckResult> =>
  walkAndCheck(rawReader, 'av01', checkAvifWalked);
