/**
 * Test-support AV1 items for the container builder: real `av01` pictures
 * cut out of sharp-encoded AVIFs (the bitstream and its `av1C`), so the
 * AVIF bypass fixtures are assembled from what libheif would decode, one
 * claim mutated at a time. Encodes are memoized per size.
 */

import sharp from 'sharp';
import { walkHeif } from '../bmff/walker.js';
import { bufferReader } from '../reader.js';
import { auxC, type BuildItem, box, ispe } from './heif-builder.js';

export const AVIF_ALPHA_URN = 'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha';

export interface Av1Encoding {
  readonly width: number;
  readonly height: number;
  /** The item's bitstream (its mdat payload). */
  readonly data: Buffer;
  /** The item's `av1C` property box. */
  readonly av1C: Buffer;
}

const extractPrimary = async (
  avif: Buffer,
  width: number,
  height: number,
): Promise<Av1Encoding> => {
  const meta = await walkHeif(bufferReader(avif));
  const extent = meta.locations.get(1)?.extents[0];
  const av1C = meta.properties.find((property) => property.type === 'av1C');
  if (extent === undefined || av1C === undefined) {
    throw new Error('sharp wrote an AVIF without item 1 or its av1C');
  }
  return {
    width,
    height,
    data: avif.subarray(extent.offset, extent.offset + extent.length),
    av1C: box(
      'av1C',
      avif.subarray(av1C.payloadStart, av1C.payloadStart + av1C.payloadLength),
    ),
  };
};

const encodeAv1 = async (width: number, height: number): Promise<Av1Encoding> => {
  const avif = await sharp({
    create: { width, height, channels: 3, background: { r: 90, g: 120, b: 150 } },
  })
    .avif({ effort: 0 })
    .toBuffer();
  return extractPrimary(avif, width, height);
};

const encodeCache = new Map<string, Promise<Av1Encoding>>();

/** A real AV1 picture of `width`×`height` (memoized). */
export const cachedAv1 = (width: number, height: number): Promise<Av1Encoding> => {
  const key = `${width}x${height}`;
  let cached = encodeCache.get(key);
  if (cached === undefined) {
    cached = encodeAv1(width, height);
    encodeCache.set(key, cached);
  }
  return cached;
};

export interface Av01ItemOptions {
  /** The `ispe` to declare (defaults to the encoding's real size). */
  readonly ispe?: { readonly width: number; readonly height: number };
  /** Tag the item as an alpha auxiliary with this URN. */
  readonly alphaUrn?: string;
}

/** An `av01` builder item for `encoding`. */
export const av01Item = (
  id: number,
  encoding: Av1Encoding,
  options: Av01ItemOptions = {},
): BuildItem => {
  const size = options.ispe ?? encoding;
  return {
    id,
    type: 'av01',
    data: encoding.data,
    properties: [
      { box: encoding.av1C, essential: true },
      { box: ispe(size.width, size.height) },
      ...(options.alphaUrn === undefined ? [] : [{ box: auxC(options.alphaUrn) }]),
    ],
  };
};
