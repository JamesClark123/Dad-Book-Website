/**
 * Image-item checks for the HEIC/HEIF and AVIF pre-flight (research R8 step
 * 2): a single coded item of the file's codec — HEVC (SPS parses, 4:4:4
 * refused as colour, cropped size equals `ispe`) or AV1 (`av1C` present,
 * sized by its `ispe`, which libheif holds the AV1 sequence header to
 * before decoding) — and a `grid` item (descriptor, `dimg` tiles of that
 * codec, tile limits, descriptor/tile/`ispe` consistency).
 */

import { MAX_HEIF_TILE_SIDE, MAX_HEIF_TILES } from '../limits.js';
import type { PreflightRefusal } from '../types.js';
import { WalkerRefusalError } from './bit-reader.js';
import { COLOUR_MESSAGE, INVALID_FORMAT_MESSAGE, refuse } from './heif-messages.js';
import { type Ctx, findProperty, ispeOf, itemPayload, spsOf } from './heif-items.js';
import type { SpsInfo } from './sps.js';

interface GridInfo {
  readonly rows: number;
  readonly columns: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
}

const parseGridPayload = (payload: Buffer): GridInfo => {
  if (payload.length < 8) {
    throw new WalkerRefusalError('grid payload truncated');
  }
  const flags = payload[1];
  const fieldBytes = (flags & 1) === 1 ? 4 : 2;
  if (payload.length < 4 + 2 * fieldBytes) {
    throw new WalkerRefusalError('grid payload truncated');
  }
  const rows = payload[2] + 1;
  const columns = payload[3] + 1;
  const outputWidth =
    fieldBytes === 2 ? payload.readUInt16BE(4) : payload.readUInt32BE(4);
  const outputHeight =
    fieldBytes === 2 ? payload.readUInt16BE(6) : payload.readUInt32BE(8);
  return { rows, columns, outputWidth, outputHeight };
};

/** The grid's tiles; two `dimg` references from one grid are refused. */
export const tilesOf = (ctx: Ctx, gridItemId: number): readonly number[] => {
  const dimgs = ctx.meta.references.filter(
    (reference) => reference.type === 'dimg' && reference.from === gridItemId,
  );
  const dimg = dimgs[0];
  if (dimg === undefined) {
    throw new WalkerRefusalError('grid has no dimg references');
  }
  if (dimgs.length > 1) {
    throw new WalkerRefusalError('grid has more than one dimg reference');
  }
  return dimg.to;
};

export const checkHevcItem = async (
  ctx: Ctx,
  itemId: number,
): Promise<SpsInfo | PreflightRefusal> => {
  if (ctx.meta.itemTypes.get(itemId) !== 'hvc1') {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `item ${itemId} is not hvc1`,
    });
  }
  const sps = await spsOf(ctx, itemId);
  if (sps.chromaFormatIdc === 3) {
    return refuse('colour', COLOUR_MESSAGE, { detail: '4:4:4 HEVC' });
  }
  const ispe = await ispeOf(ctx, itemId);
  if (sps.croppedWidth !== ispe.width || sps.croppedHeight !== ispe.height) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `cropped ${sps.croppedWidth}×${sps.croppedHeight} != ispe ${ispe.width}×${ispe.height}`,
    });
  }
  return sps;
};

/** A coded picture's decoded (coded) and displayed (cropped) size. */
export interface CodedSize {
  readonly codedWidth: number;
  readonly codedHeight: number;
  readonly croppedWidth: number;
  readonly croppedHeight: number;
}

/** An AV1 item: `av1C` present, sized by its `ispe`. */
const checkAv1Item = async (
  ctx: Ctx,
  itemId: number,
): Promise<CodedSize | PreflightRefusal> => {
  if (findProperty(ctx, itemId, 'av1C') === undefined) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `AV1 item ${itemId} has no av1C`,
    });
  }
  const { width, height } = await ispeOf(ctx, itemId);
  return {
    codedWidth: width,
    codedHeight: height,
    croppedWidth: width,
    croppedHeight: height,
  };
};

/** A single coded picture of the file's codec (`ctx.codec`), sized. */
export const checkCodedItem = async (
  ctx: Ctx,
  itemId: number,
): Promise<CodedSize | PreflightRefusal> => {
  const type = ctx.meta.itemTypes.get(itemId);
  if (type !== ctx.codec) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `item ${itemId} is ${type ?? 'missing'}, not ${ctx.codec}`,
    });
  }
  return ctx.codec === 'av01' ? checkAv1Item(ctx, itemId) : checkHevcItem(ctx, itemId);
};

interface TileSize {
  readonly width: number;
  readonly height: number;
}

/** Checks every tile; all must be valid items of the file's codec and one coded size. */
const checkTiles = async (
  ctx: Ctx,
  tiles: readonly number[],
): Promise<TileSize | PreflightRefusal> => {
  let size: TileSize | null = null;
  for (const tileId of tiles) {
    const coded = await checkCodedItem(ctx, tileId);
    if ('ok' in coded) {
      return coded;
    }
    if (coded.codedWidth > MAX_HEIF_TILE_SIDE || coded.codedHeight > MAX_HEIF_TILE_SIDE) {
      return refuse('invalid', INVALID_FORMAT_MESSAGE, {
        detail: `tile ${coded.codedWidth}×${coded.codedHeight} exceeds ${MAX_HEIF_TILE_SIDE}`,
      });
    }
    size ??= { width: coded.codedWidth, height: coded.codedHeight };
    if (coded.codedWidth !== size.width || coded.codedHeight !== size.height) {
      return refuse('invalid', INVALID_FORMAT_MESSAGE, {
        detail: 'grid tiles differ in size',
      });
    }
  }
  return size ?? { width: 0, height: 0 };
};

const tileCountProblem = (
  grid: GridInfo,
  tiles: readonly number[],
  gridItemId: number,
): string | null => {
  if (
    tiles.length !== grid.rows * grid.columns ||
    tiles.length === 0 ||
    tiles.length > MAX_HEIF_TILES
  ) {
    return `grid declares ${grid.rows}×${grid.columns} but references ${tiles.length} tiles`;
  }
  if (new Set(tiles).size !== tiles.length || tiles.includes(gridItemId)) {
    return 'grid tile references repeat or self-reference';
  }
  return null;
};

const tilesFitOutput = (grid: GridInfo, tile: TileSize): boolean =>
  (grid.columns - 1) * tile.width < grid.outputWidth &&
  grid.outputWidth <= grid.columns * tile.width &&
  (grid.rows - 1) * tile.height < grid.outputHeight &&
  grid.outputHeight <= grid.rows * tile.height;

export interface GridCheck {
  readonly outputWidth: number;
  readonly outputHeight: number;
}

/** Checks a grid item (primary or alpha): descriptor, tiles, consistency. */
export const checkGrid = async (
  ctx: Ctx,
  gridItemId: number,
): Promise<GridCheck | PreflightRefusal> => {
  const grid = parseGridPayload(await itemPayload(ctx, gridItemId));
  const tiles = tilesOf(ctx, gridItemId);
  const countProblem = tileCountProblem(grid, tiles, gridItemId);
  if (countProblem !== null) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, { detail: countProblem });
  }
  const tile = await checkTiles(ctx, tiles);
  if ('ok' in tile) {
    return tile;
  }
  if (!tilesFitOutput(grid, tile)) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `grid output ${grid.outputWidth}×${grid.outputHeight} inconsistent with ${grid.columns}×${grid.rows} tiles of ${tile.width}×${tile.height}`,
    });
  }
  const ispe = await ispeOf(ctx, gridItemId);
  if (ispe.width !== grid.outputWidth || ispe.height !== grid.outputHeight) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: 'grid ispe differs from its output size',
    });
  }
  return { outputWidth: grid.outputWidth, outputHeight: grid.outputHeight };
};
