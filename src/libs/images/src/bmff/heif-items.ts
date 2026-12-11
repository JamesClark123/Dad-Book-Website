/**
 * Item-level reads for the HEIC/HEIF and AVIF pre-flight (research R8 step
 * 2): an item's properties, its `ispe`, its SPS (via `hvcC`), its `auxC` type,
 * and its payload via `iloc`. Every read is bounded to what the check
 * needs, and every per-property result is cached, so a file that points
 * many items (or many references) at one property pays for it once.
 */

import type { SpsInfo } from './sps.js';
import { parseSps, spsFromHvcC } from './sps.js';
import { WalkerRefusalError } from './bit-reader.js';
import type { CollectedMeta, CountingReader, PropertyBox } from './meta-types.js';

/**
 * The coded-image item type the file's pictures must use: `hvc1` for
 * HEIC/HEIF, `av01` for AVIF (each pre-flight accepts only its own codec).
 */
export type ImageCodec = 'hvc1' | 'av01';

export interface Ctx {
  readonly reader: CountingReader;
  readonly meta: CollectedMeta;
  readonly codec: ImageCodec;
  readonly propertyCache: Map<number, readonly PropertyBox[]>;
  readonly spsCache: Map<PropertyBox, SpsInfo>;
  readonly ispeCache: Map<PropertyBox, { width: number; height: number }>;
  readonly auxTypeCache: Map<PropertyBox, string>;
}

export const createCtx = (
  reader: CountingReader,
  meta: CollectedMeta,
  codec: ImageCodec = 'hvc1',
): Ctx => ({
  reader,
  meta,
  codec,
  propertyCache: new Map(),
  spsCache: new Map(),
  ispeCache: new Map(),
  auxTypeCache: new Map(),
});

export const propertiesOf = (ctx: Ctx, itemId: number): readonly PropertyBox[] => {
  const cached = ctx.propertyCache.get(itemId);
  if (cached !== undefined) {
    return cached;
  }
  const indices = ctx.meta.associations.get(itemId) ?? [];
  const properties: PropertyBox[] = [];
  for (const index of indices) {
    const property = ctx.meta.properties[index - 1];
    if (property === undefined) {
      throw new WalkerRefusalError('ipma points at a missing property');
    }
    properties.push(property);
  }
  ctx.propertyCache.set(itemId, properties);
  return properties;
};

/** Reads at most `maxBytes` of a property's payload. */
export const propertyPayload = async (
  ctx: Ctx,
  property: PropertyBox,
  maxBytes: number = property.payloadLength,
): Promise<Buffer> =>
  ctx.reader.read(property.payloadStart, Math.min(property.payloadLength, maxBytes));

export const findProperty = (
  ctx: Ctx,
  itemId: number,
  type: string,
): PropertyBox | undefined =>
  propertiesOf(ctx, itemId).find((property) => property.type === type);

/** `ispe` is a 4-byte fullbox header plus two 32-bit sizes. */
const ISPE_BYTES = 12;

export const ispeOf = async (
  ctx: Ctx,
  itemId: number,
): Promise<{ width: number; height: number }> => {
  const ispe = findProperty(ctx, itemId, 'ispe');
  if (ispe === undefined || ispe.payloadLength < ISPE_BYTES) {
    throw new WalkerRefusalError('image item has no ispe');
  }
  const cached = ctx.ispeCache.get(ispe);
  if (cached !== undefined) {
    return cached;
  }
  const payload = await propertyPayload(ctx, ispe, ISPE_BYTES);
  const size = { width: payload.readUInt32BE(4), height: payload.readUInt32BE(8) };
  ctx.ispeCache.set(ispe, size);
  return size;
};

const MAX_HVCC_BYTES = 1 << 16;

export const spsOf = async (ctx: Ctx, itemId: number): Promise<SpsInfo> => {
  const hvcc = findProperty(ctx, itemId, 'hvcC');
  if (hvcc === undefined) {
    throw new WalkerRefusalError('HEVC item has no hvcC');
  }
  if (hvcc.payloadLength > MAX_HVCC_BYTES) {
    throw new WalkerRefusalError('hvcC implausibly large');
  }
  const cached = ctx.spsCache.get(hvcc);
  if (cached !== undefined) {
    return cached;
  }
  const sps = parseSps(spsFromHvcC(await propertyPayload(ctx, hvcc)));
  ctx.spsCache.set(hvcc, sps);
  return sps;
};

/** Enough of an `auxC` for any URN libheif recognizes (and then some). */
const AUXC_READ_BYTES = 256;

/** The item's `auxC` URN, or null when it has none. */
export const auxTypeOf = async (ctx: Ctx, itemId: number): Promise<string | null> => {
  const auxC = findProperty(ctx, itemId, 'auxC');
  if (auxC === undefined) {
    return null;
  }
  const cached = ctx.auxTypeCache.get(auxC);
  if (cached !== undefined) {
    return cached;
  }
  const payload = await propertyPayload(ctx, auxC, AUXC_READ_BYTES);
  const nulIndex = payload.indexOf(0, 4);
  const auxType = payload.toString(
    'latin1',
    4,
    nulIndex === -1 ? payload.length : nulIndex,
  );
  ctx.auxTypeCache.set(auxC, auxType);
  return auxType;
};

const MAX_ITEM_PAYLOAD = 1 << 16;

/** Grid descriptor payload via iloc, from the file or `idat`. */
export const itemPayload = async (ctx: Ctx, itemId: number): Promise<Buffer> => {
  const location = ctx.meta.locations.get(itemId);
  if (location === undefined) {
    throw new WalkerRefusalError('item has no location');
  }
  const total = location.extents.reduce((sum, extent) => sum + extent.length, 0);
  if (total > MAX_ITEM_PAYLOAD) {
    throw new WalkerRefusalError('metadata item implausibly large');
  }
  const parts: Buffer[] = [];
  for (const extent of location.extents) {
    if (location.constructionMethod === 0) {
      parts.push(await ctx.reader.read(extent.offset, extent.length));
    } else if (location.constructionMethod === 1) {
      const idat = ctx.meta.idat;
      if (idat === null || extent.offset + extent.length > idat.length) {
        throw new WalkerRefusalError('idat extent out of range');
      }
      parts.push(await ctx.reader.read(idat.start + extent.offset, extent.length));
    } else {
      throw new WalkerRefusalError('unsupported iloc construction method');
    }
  }
  return Buffer.concat(parts);
};
