/**
 * ICO structure checks (research R8 step 4) and the bounded BMP/DIB frame
 * decoder (step 7). Directory bytes aren't authoritative, so every limit
 * comes from each frame's own header; the decoder reads only inside the
 * ranges the checks validated. BI_BITFIELDS frames must use the standard
 * BGRA masks (after a 40-byte header or inside a V2–V5 one), and a 32-bpp
 * frame whose alpha bytes are all zero takes its transparency from the AND
 * mask, as Windows and browsers do. Pure (no sharp), so unit tests cover it in
 * Node; the worker composes it with sharp for PNG re-encoding.
 */

import { MAX_ICO_ENTRIES, MAX_ICO_SIDE } from './limits.js';
import type { PositionalReader } from './reader.js';
import type { PreflightRefusal } from './types.js';

export { buildIco } from './ico-build.js';

export const ICON_MESSAGE =
  'This .ico file isn’t a valid icon the site can process. Export a simple .ico (or a PNG) and upload that.';

const refuse = (detail: string): PreflightRefusal => ({
  ok: false,
  kind: 'icon',
  message: ICON_MESSAGE,
  detail,
});

export interface IcoPngFrame {
  readonly kind: 'png';
  readonly offset: number;
  readonly size: number;
  readonly width: number;
  readonly height: number;
}

export interface IcoBmpFrame {
  readonly kind: 'bmp';
  readonly offset: number;
  readonly size: number;
  readonly width: number;
  readonly height: number;
  readonly bitCount: number;
  readonly topDown: boolean;
  readonly paletteOffset: number;
  readonly paletteCount: number;
  readonly xorOffset: number;
  readonly andOffset: number;
}

export type IcoFrame = IcoPngFrame | IcoBmpFrame;

export interface IcoAccepted {
  readonly ok: true;
  readonly frames: readonly IcoFrame[];
}

export type IcoCheckResult = IcoAccepted | PreflightRefusal;

const PNG_MAGIC_HI = 0x89504e47;
const PNG_MAGIC_LO = 0x0d0a1a0a;
const BI_RGB = 0;
const BI_BITFIELDS = 3;

const rowStride = (bits: number): number => ((bits + 31) >> 5) << 2;

const checkPngFrame = async (
  reader: PositionalReader,
  offset: number,
  size: number,
): Promise<IcoPngFrame | PreflightRefusal> => {
  if (size < 33) {
    return refuse('PNG frame too short for IHDR');
  }
  const head = await reader.read(offset, 24);
  if (head.toString('latin1', 12, 16) !== 'IHDR') {
    return refuse('PNG frame missing IHDR');
  }
  const width = head.readUInt32BE(16);
  const height = head.readUInt32BE(20);
  if (width < 1 || width > MAX_ICO_SIDE || height < 1 || height > MAX_ICO_SIDE) {
    return refuse(`PNG frame IHDR declares ${width}×${height}`);
  }
  return { kind: 'png', offset, size, width, height };
};

const STANDARD_BITFIELDS = [0x00ff0000, 0x0000ff00, 0x000000ff] as const;

/** BITMAPV2INFOHEADER (52 bytes) and later carry the RGB masks in the header. */
const HEADER_MASKS_MIN_SIZE = 52;
/** BITMAPV3INFOHEADER (56 bytes) and later add an alpha mask. */
const HEADER_ALPHA_MASK_MIN_SIZE = 56;
const STANDARD_ALPHA_MASK = 0xff000000;

/**
 * BI_BITFIELDS: only the standard BGRA layout is decoded, so any other
 * channel masks are refused rather than decoded as if they were BGRA. The
 * masks follow a 40-byte header, or sit inside a V2–V5 header (with an
 * alpha mask from V3 on, which must be the standard one or absent).
 * Resolves to the mask bytes that follow the header.
 */
const checkBitfields = async (
  reader: PositionalReader,
  offset: number,
  size: number,
  biSize: number,
  bitCount: number,
): Promise<number | PreflightRefusal> => {
  if (bitCount !== 32) {
    return refuse('BI_BITFIELDS only supported at 32 bpp');
  }
  if (biSize > 40 && biSize < HEADER_MASKS_MIN_SIZE) {
    return refuse('BMP header too short for its bitfields');
  }
  const trailing = biSize === 40 ? 12 : 0;
  if (biSize + trailing > size) {
    return refuse('BMP bitfields truncated');
  }
  const masks = await reader.read(
    offset + 40,
    biSize >= HEADER_ALPHA_MASK_MIN_SIZE ? 16 : 12,
  );
  for (let i = 0; i < 3; i += 1) {
    if (masks.readUInt32LE(i * 4) !== STANDARD_BITFIELDS[i]) {
      return refuse('BMP bitfields are not the standard BGRA masks');
    }
  }
  const alphaMask = masks.length === 16 ? masks.readUInt32LE(12) : 0;
  if (alphaMask !== 0 && alphaMask !== STANDARD_ALPHA_MASK) {
    return refuse('BMP alpha mask is not the standard one');
  }
  return trailing;
};

const checkBmpFrame = async (
  reader: PositionalReader,
  offset: number,
  size: number,
): Promise<IcoBmpFrame | PreflightRefusal> => {
  if (size < 40) {
    return refuse('BMP frame shorter than its header');
  }
  const header = await reader.read(offset, 40);
  const biSize = header.readUInt32LE(0);
  const width = header.readInt32LE(4);
  const rawHeight = header.readInt32LE(8);
  const planes = header.readUInt16LE(12);
  const bitCount = header.readUInt16LE(14);
  const compression = header.readUInt32LE(16);
  const clrUsed = header.readUInt32LE(32);

  if (biSize < 40 || biSize > size) {
    return refuse('BMP biSize invalid');
  }
  if (planes !== 1) {
    return refuse('BMP biPlanes must be 1');
  }
  if (width < 1 || width > MAX_ICO_SIDE) {
    return refuse(`BMP width ${width} out of range`);
  }
  const absHeight = Math.abs(rawHeight);
  if (absHeight % 2 !== 0) {
    return refuse('BMP height must cover the colour and AND-mask halves');
  }
  const height = absHeight / 2;
  if (height < 1 || height > MAX_ICO_SIDE) {
    return refuse(`BMP frame height ${height} out of range`);
  }
  if (![1, 4, 8, 24, 32].includes(bitCount)) {
    return refuse(`BMP bit count ${bitCount} unsupported`);
  }

  let maskBytes = 0;
  if (compression === BI_BITFIELDS) {
    const masks = await checkBitfields(reader, offset, size, biSize, bitCount);
    if (typeof masks !== 'number') {
      return masks;
    }
    maskBytes = masks;
  } else if (compression !== BI_RGB) {
    return refuse(`BMP compression ${compression} unsupported`);
  }

  const maxPalette = bitCount <= 8 ? 1 << bitCount : 0;
  let paletteCount = 0;
  if (bitCount <= 8) {
    paletteCount = clrUsed === 0 ? maxPalette : clrUsed;
  } else if (clrUsed !== 0) {
    paletteCount = clrUsed; // "important colours" palettes on true-colour BMPs
  }
  if (paletteCount > (maxPalette === 0 ? 256 : maxPalette)) {
    return refuse(`BMP palette of ${paletteCount} exceeds 2^bpp`);
  }

  const paletteOffset = offset + biSize + maskBytes;
  const xorOffset = paletteOffset + paletteCount * 4;
  const xorBytes = rowStride(width * bitCount) * height;
  const andOffset = xorOffset + xorBytes;
  const andBytes = rowStride(width) * height;
  const expectedEnd = andOffset + andBytes;
  if (expectedEnd > offset + size) {
    return refuse('BMP frame shorter than its computed pixel data');
  }
  return {
    kind: 'bmp',
    offset,
    size,
    width,
    height,
    bitCount,
    topDown: rawHeight < 0,
    paletteOffset,
    paletteCount,
    xorOffset,
    andOffset,
  };
};

/** Directory + per-frame header checks (pre-flight, step 4). */
export const checkIco = async (reader: PositionalReader): Promise<IcoCheckResult> => {
  if (reader.size < 6 + 16) {
    return refuse('file too short for an icon directory');
  }
  const header = await reader.read(0, 6);
  if (header.readUInt16LE(0) !== 0 || header.readUInt16LE(2) !== 1) {
    return refuse('not an ICO directory');
  }
  const count = header.readUInt16LE(4);
  if (count < 1 || count > MAX_ICO_ENTRIES) {
    return refuse(`icon directory declares ${count} entries`);
  }
  const directoryEnd = 6 + count * 16;
  if (directoryEnd > reader.size) {
    return refuse('icon directory truncated');
  }
  const entries = await reader.read(6, count * 16);
  const ranges: { offset: number; size: number }[] = [];
  const frames: IcoFrame[] = [];
  for (let i = 0; i < count; i += 1) {
    const base = i * 16;
    const size = entries.readUInt32LE(base + 8);
    const offset = entries.readUInt32LE(base + 12);
    if (offset < directoryEnd || size < 16 || offset + size > reader.size) {
      return refuse(`frame ${i} lies outside the file`);
    }
    ranges.push({ offset, size });
    const magic = await reader.read(offset, 8);
    const isPng =
      magic.readUInt32BE(0) === PNG_MAGIC_HI && magic.readUInt32BE(4) === PNG_MAGIC_LO;
    const frame = isPng
      ? await checkPngFrame(reader, offset, size)
      : await checkBmpFrame(reader, offset, size);
    if ('message' in frame) {
      return frame;
    }
    frames.push(frame);
  }
  const sorted = [...ranges].sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (previous !== undefined && current !== undefined) {
      if (previous.offset + previous.size > current.offset) {
        return refuse('icon frames overlap');
      }
    }
  }
  return { ok: true, frames };
};

type Rgba = readonly [number, number, number, number];

const paletteColour = (palette: Buffer, paletteCount: number, index: number): Rgba => {
  if (index >= paletteCount) {
    return [0, 0, 0, 255];
  }
  const base = index * 4;
  return [palette[base + 2], palette[base + 1], palette[base], 255];
};

/** The colour (and, at 32 bpp, alpha) of pixel x in a row of XOR data. */
const xorPixel = (
  frame: IcoBmpFrame,
  xor: Buffer,
  rowStart: number,
  x: number,
  palette: Buffer,
): Rgba => {
  if (frame.bitCount === 32) {
    const px = rowStart + x * 4;
    return [xor[px + 2], xor[px + 1], xor[px], xor[px + 3]];
  }
  if (frame.bitCount === 24) {
    const px = rowStart + x * 3;
    return [xor[px + 2], xor[px + 1], xor[px], 255];
  }
  let index: number;
  if (frame.bitCount === 8) {
    index = xor[rowStart + x];
  } else if (frame.bitCount === 4) {
    const byte = xor[rowStart + (x >> 1)];
    index = x % 2 === 0 ? byte >> 4 : byte & 0xf;
  } else {
    index = (xor[rowStart + (x >> 3)] >> (7 - (x & 7))) & 1;
  }
  return paletteColour(palette, frame.paletteCount, index);
};

const maskSaysTransparent = (and: Buffer, rowStart: number, x: number): boolean =>
  ((and[rowStart + (x >> 3)] >> (7 - (x & 7))) & 1) === 1;

/**
 * Whether a 32-bpp frame's alpha bytes are all zero: icons written before
 * alpha existed keep their transparency in the AND mask only, and Windows
 * and browsers fall back to the mask for them (else they'd be invisible).
 */
const alphaIsAllZero = (frame: IcoBmpFrame, xor: Buffer, xorStride: number): boolean => {
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if (xor[y * xorStride + x * 4 + 3] !== 0) {
        return false;
      }
    }
  }
  return true;
};

const pixelAlpha = (
  alphaFromMask: boolean,
  colourAlpha: number,
  and: Buffer,
  andRowStart: number,
  x: number,
): number => {
  if (!alphaFromMask) {
    return colourAlpha;
  }
  return maskSaysTransparent(and, andRowStart, x) ? 0 : 255;
};

/**
 * Decodes a validated BMP/DIB frame to RGBA, reading only inside the ranges
 * `checkIco` computed (step 7). Alpha comes from the 32-bpp alpha channel,
 * or from the AND mask below 32 bpp and for 32-bpp frames whose alpha
 * bytes are all zero.
 */
export const decodeBmpFrame = async (
  reader: PositionalReader,
  frame: IcoBmpFrame,
): Promise<Buffer> => {
  const { width, height, bitCount } = frame;
  const palette =
    frame.paletteCount > 0
      ? await reader.read(frame.paletteOffset, frame.paletteCount * 4)
      : Buffer.alloc(0);
  const xorStride = rowStride(width * bitCount);
  const andStride = rowStride(width);
  const xor = await reader.read(frame.xorOffset, xorStride * height);
  const and = await reader.read(frame.andOffset, andStride * height);
  const alphaFromMask = bitCount !== 32 || alphaIsAllZero(frame, xor, xorStride);
  const rgba = Buffer.alloc(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const sourceRow = frame.topDown ? y : height - 1 - y;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = xorPixel(frame, xor, sourceRow * xorStride, x, palette);
      const out = (y * width + x) * 4;
      rgba[out] = r;
      rgba[out + 1] = g;
      rgba[out + 2] = b;
      rgba[out + 3] = pixelAlpha(alphaFromMask, a, and, sourceRow * andStride, x);
    }
  }
  return rgba;
};
