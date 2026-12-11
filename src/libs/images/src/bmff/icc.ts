/**
 * ICC profile classification (research R8 step 3): identifies sRGB and
 * Display P3 by their colorant tags (`rXYZ`/`gXYZ`/`bXYZ`) and a sanity
 * check on the TRC, within a tolerance. Anything else is `unknown`, which
 * the caller refuses with the colour message rather than mis-colouring.
 */

import { WalkerRefusalError } from './bit-reader.js';

export type IccClass = 'srgb' | 'display-p3' | 'unknown';

interface Xyz {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

// D50-adapted colorants as written into ICC profiles.
const SRGB_COLORANTS: readonly Xyz[] = [
  { x: 0.436, y: 0.2225, z: 0.0139 },
  { x: 0.3851, y: 0.7169, z: 0.0971 },
  { x: 0.1431, y: 0.0606, z: 0.7141 },
];

const DISPLAY_P3_COLORANTS: readonly Xyz[] = [
  { x: 0.5151, y: 0.2412, z: -0.0011 },
  { x: 0.292, y: 0.6922, z: 0.0419 },
  { x: 0.1571, y: 0.0666, z: 0.7841 },
];

const TOLERANCE = 0.02;

const s15Fixed16 = (buffer: Buffer, offset: number): number =>
  buffer.readInt32BE(offset) / 65536;

interface IccTag {
  readonly offset: number;
  readonly size: number;
}

const readTagTable = (icc: Buffer): Map<string, IccTag> => {
  if (icc.length < 132) {
    throw new WalkerRefusalError('ICC profile too short');
  }
  const tagCount = icc.readUInt32BE(128);
  if (tagCount * 12 > icc.length - 132) {
    throw new WalkerRefusalError('ICC tag count exceeds profile');
  }
  const tags = new Map<string, IccTag>();
  for (let i = 0; i < tagCount; i += 1) {
    const entry = 132 + i * 12;
    const signature = icc.toString('latin1', entry, entry + 4);
    const offset = icc.readUInt32BE(entry + 4);
    const size = icc.readUInt32BE(entry + 8);
    if (offset + size > icc.length) {
      throw new WalkerRefusalError('ICC tag outside profile');
    }
    tags.set(signature, { offset, size });
  }
  return tags;
};

const readXyzTag = (icc: Buffer, tag: IccTag): Xyz | null => {
  if (tag.size < 20 || icc.toString('latin1', tag.offset, tag.offset + 4) !== 'XYZ ') {
    return null;
  }
  return {
    x: s15Fixed16(icc, tag.offset + 8),
    y: s15Fixed16(icc, tag.offset + 12),
    z: s15Fixed16(icc, tag.offset + 16),
  };
};

const matches = (actual: Xyz, expected: Xyz): boolean =>
  Math.abs(actual.x - expected.x) <= TOLERANCE &&
  Math.abs(actual.y - expected.y) <= TOLERANCE &&
  Math.abs(actual.z - expected.z) <= TOLERANCE;

/** A linear TRC can't be sRGB's or P3's shared transfer curve. */
const trcLooksLikeSrgbTransfer = (icc: Buffer, tags: Map<string, IccTag>): boolean => {
  const trc = tags.get('rTRC');
  if (trc === undefined) {
    return true; // absent: colorants decide
  }
  const type = icc.toString('latin1', trc.offset, trc.offset + 4);
  if (type === 'para') {
    return true; // parametric curves are what sRGB/P3 profiles write
  }
  if (type === 'curv') {
    if (trc.size < 12) {
      return false;
    }
    const count = icc.readUInt32BE(trc.offset + 8);
    if (count === 0) {
      return false; // identity (linear)
    }
    if (count === 1) {
      // Single gamma value, u8Fixed8: sRGB-ish only near 2.2–2.4.
      const gamma = icc.readUInt16BE(trc.offset + 12) / 256;
      return gamma > 2.0 && gamma < 2.6;
    }
    return true; // a lookup table, as real sRGB profiles ship
  }
  return false;
};

export const classifyIcc = (icc: Buffer): IccClass => {
  let tags: Map<string, IccTag>;
  try {
    tags = readTagTable(icc);
  } catch {
    return 'unknown';
  }
  const colorants: Xyz[] = [];
  for (const signature of ['rXYZ', 'gXYZ', 'bXYZ']) {
    const tag = tags.get(signature);
    if (tag === undefined) {
      return 'unknown';
    }
    const xyz = readXyzTag(icc, tag);
    if (xyz === null) {
      return 'unknown';
    }
    colorants.push(xyz);
  }
  if (!trcLooksLikeSrgbTransfer(icc, tags)) {
    return 'unknown';
  }
  if (colorants.every((xyz, i) => matches(xyz, SRGB_COLORANTS[i] ?? xyz))) {
    return 'srgb';
  }
  if (colorants.every((xyz, i) => matches(xyz, DISPLAY_P3_COLORANTS[i] ?? xyz))) {
    return 'display-p3';
  }
  return 'unknown';
};
