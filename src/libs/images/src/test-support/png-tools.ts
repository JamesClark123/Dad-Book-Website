/**
 * Test-support PNG chunk tooling: inserts ancillary chunks (eXIf, tEXt)
 * into a valid PNG so the ICO rebuild tests can prove they don't survive,
 * and fabricates a PNG whose IHDR declares absurd dimensions (header-bomb
 * fixtures) without any real pixel data behind it.
 */

import { crc32 } from 'node:zlib';

const u32 = (value: number): Buffer => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value >>> 0);
  return buffer;
};

export const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export const pngChunk = (type: string, payload: Buffer): Buffer => {
  const typeBytes = Buffer.from(type, 'latin1');
  const crc = crc32(Buffer.concat([typeBytes, payload]));
  return Buffer.concat([u32(payload.length), typeBytes, payload, u32(crc)]);
};

/** Inserts chunks right after IHDR, keeping the PNG decodable. */
export const insertChunksAfterIhdr = (png: Buffer, chunks: readonly Buffer[]): Buffer => {
  // IHDR is always first: signature (8) + length (4) + type (4) + 13 + CRC (4).
  const ihdrEnd = 8 + 4 + 4 + 13 + 4;
  return Buffer.concat([png.subarray(0, ihdrEnd), ...chunks, png.subarray(ihdrEnd)]);
};

/** A minimal EXIF (TIFF) payload for an `eXIf` chunk. */
export const tinyExifPayload = (): Buffer =>
  Buffer.concat([
    Buffer.from('II', 'latin1'), // little-endian TIFF
    Buffer.from([42, 0]),
    Buffer.from([8, 0, 0, 0]), // IFD0 offset
    Buffer.from([1, 0]), // one entry
    Buffer.from([0x0f, 0x01]), // Make
    Buffer.from([2, 0]), // ASCII
    Buffer.from([4, 0, 0, 0]),
    Buffer.from('Tst\0', 'latin1'),
    Buffer.from([0, 0, 0, 0]), // next IFD
  ]);

/**
 * A structurally plausible PNG whose IHDR claims `width`×`height` but whose
 * data is an empty IDAT: enough for header reads, never decodable at size.
 */
export const headerBombPng = (width: number, height: number): Buffer => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', Buffer.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

/** Chunk types present in a PNG buffer, in order. */
export const listPngChunks = (png: Buffer): string[] => {
  const types: string[] = [];
  let offset = 8;
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    types.push(png.toString('latin1', offset + 4, offset + 8));
    offset += 12 + length;
  }
  return types;
};
