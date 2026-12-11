/**
 * Test-support ICO construction: valid PNG- and BMP-framed icons plus the
 * malformed variants the pre-flight refusals cover (header bombs, byte
 * ranges that lie, overlapping frames). Independent of the production
 * `buildIco`, so the checks aren't tested against their own writer.
 */

export interface RawIcoFrame {
  /** Directory width/height bytes (0 means 256) — may deliberately lie. */
  readonly dirWidth: number;
  readonly dirHeight: number;
  readonly bytes: Buffer;
  /** Overrides the computed offset (overlap fixtures). */
  readonly forcedOffset?: number;
  /** Overrides the stored byte count (truncation fixtures). */
  readonly forcedSize?: number;
}

export const buildRawIco = (frames: readonly RawIcoFrame[]): Buffer => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const directory = Buffer.alloc(frames.length * 16);
  let offset = 6 + directory.length;
  const payloads: Buffer[] = [];
  frames.forEach((frame, i) => {
    const base = i * 16;
    directory.writeUInt8(frame.dirWidth & 0xff, base);
    directory.writeUInt8(frame.dirHeight & 0xff, base + 1);
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(frame.forcedSize ?? frame.bytes.length, base + 8);
    directory.writeUInt32LE(frame.forcedOffset ?? offset, base + 12);
    payloads.push(frame.bytes);
    offset += frame.bytes.length;
  });
  return Buffer.concat([header, directory, ...payloads]);
};

export interface BmpFrameOptions {
  readonly width: number;
  readonly height: number;
  readonly bitCount: 1 | 4 | 8 | 24 | 32;
  /** RGBA pixel source, row-major top-down. */
  readonly pixel: (x: number, y: number) => readonly [number, number, number, number];
  /** Lie about the pixel-data length (short-frame fixtures). */
  readonly truncateBy?: number;
}

const stride = (bits: number): number => ((bits + 31) >> 5) << 2;

/** Encodes a BMP/DIB icon frame (bottom-up) with palette + AND mask. */
export const buildBmpFrame = (options: BmpFrameOptions): Buffer => {
  const { width, height, bitCount } = options;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(bitCount, 14);
  header.writeUInt32LE(0, 16); // BI_RGB

  // Palette: sample the distinct colours for indexed modes.
  const paletteColours: string[] = [];
  const paletteIndex = new Map<string, number>();
  const indexOf = (rgb: readonly [number, number, number]): number => {
    const key = rgb.join(',');
    let index = paletteIndex.get(key);
    if (index === undefined) {
      index = paletteColours.length;
      paletteIndex.set(key, index);
      paletteColours.push(key);
    }
    return index;
  };

  const xorStride = stride(width * bitCount);
  const andStride = stride(width);
  const xor = Buffer.alloc(xorStride * height);
  const and = Buffer.alloc(andStride * height);
  for (let y = 0; y < height; y += 1) {
    const row = height - 1 - y; // bottom-up
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = options.pixel(x, y);
      if (bitCount === 32) {
        const px = row * xorStride + x * 4;
        xor[px] = b;
        xor[px + 1] = g;
        xor[px + 2] = r;
        xor[px + 3] = a;
      } else if (bitCount === 24) {
        const px = row * xorStride + x * 3;
        xor[px] = b;
        xor[px + 1] = g;
        xor[px + 2] = r;
      } else {
        const index = indexOf([r, g, b]);
        if (index >= 1 << bitCount) {
          throw new Error('too many colours for the palette');
        }
        if (bitCount === 8) {
          xor[row * xorStride + x] = index;
        } else if (bitCount === 4) {
          const at = row * xorStride + (x >> 1);
          xor[at] = (xor[at] ?? 0) | (x % 2 === 0 ? index << 4 : index);
        } else {
          const at = row * xorStride + (x >> 3);
          xor[at] = (xor[at] ?? 0) | (index << (7 - (x & 7)));
        }
      }
      if (a < 128) {
        const at = row * andStride + (x >> 3);
        and[at] = (and[at] ?? 0) | (1 << (7 - (x & 7)));
      }
    }
  }

  const paletteCount = bitCount <= 8 ? 1 << bitCount : 0;
  const palette = Buffer.alloc(paletteCount * 4);
  paletteColours.forEach((key, index) => {
    const [r, g, b] = key.split(',').map(Number);
    palette.writeUInt8(b ?? 0, index * 4);
    palette.writeUInt8(g ?? 0, index * 4 + 1);
    palette.writeUInt8(r ?? 0, index * 4 + 2);
  });

  const full = Buffer.concat([header, palette, xor, and]);
  return options.truncateBy === undefined
    ? full
    : full.subarray(0, full.length - options.truncateBy);
};
