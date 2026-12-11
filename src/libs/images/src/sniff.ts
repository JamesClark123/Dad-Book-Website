/**
 * Magic-byte content-type sniffing (FR-016c; research R8 step 1). The
 * client's claimed type is never trusted; the allowlist is enforced on what
 * the bytes actually are.
 */

import type { AllowedContentType } from './types.js';

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx']);
const HEIF_BRANDS = new Set(['mif1', 'msf1', 'heif', 'heim', 'heis', 'hevm', 'hevs']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

const sniffIsoBmff = (header: Buffer): AllowedContentType | null => {
  if (header.length < 16 || header.toString('latin1', 4, 8) !== 'ftyp') {
    return null;
  }
  const boxSize = header.readUInt32BE(0);
  if (boxSize < 16 || boxSize % 4 !== 0) {
    return null;
  }
  const majorBrand = header.toString('latin1', 8, 12);
  const brands = [majorBrand];
  // Compatible brands run from offset 16 to the end of the ftyp box.
  for (let offset = 16; offset + 4 <= Math.min(boxSize, header.length); offset += 4) {
    brands.push(header.toString('latin1', offset, offset + 4));
  }
  if (brands.some((brand) => AVIF_BRANDS.has(brand))) {
    return 'image/avif';
  }
  if (brands.some((brand) => HEIC_BRANDS.has(brand))) {
    return 'image/heic';
  }
  if (brands.some((brand) => HEIF_BRANDS.has(brand))) {
    return 'image/heif';
  }
  return null;
};

/**
 * Sniffs the allowlisted content type from the file's first bytes (pass at
 * least 64). Returns null for anything off the allowlist.
 */
export const sniffContentType = (header: Buffer): AllowedContentType | null => {
  if (
    header.length >= 3 &&
    header[0] === 0xff &&
    header[1] === 0xd8 &&
    header[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    header.length >= 8 &&
    header.readUInt32BE(0) === 0x89504e47 &&
    header.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    return 'image/png';
  }
  if (
    header.length >= 12 &&
    header.toString('latin1', 0, 4) === 'RIFF' &&
    header.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    header.length >= 6 &&
    header.readUInt16LE(0) === 0 &&
    header.readUInt16LE(2) === 1 &&
    header.readUInt16LE(4) >= 1
  ) {
    return 'image/x-icon';
  }
  return sniffIsoBmff(header);
};

/** How many header bytes `sniffContentType` wants. */
export const SNIFF_LENGTH = 64;
