import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildIco, checkIco, decodeBmpFrame } from '../ico.js';
import { bufferReader } from '../reader.js';
import { headerBombPng } from '../test-support/png-tools.js';
import { buildBmpFrame, buildRawIco } from '../test-support/ico-tools.js';

const pngFrame = async (size: number, rgb: [number, number, number]): Promise<Buffer> =>
  sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 1 },
    },
  })
    .png()
    .toBuffer();

describe('checkIco (research R8 step 4)', () => {
  it('accepts a PNG-framed icon', async () => {
    const ico = buildRawIco([
      { dirWidth: 32, dirHeight: 32, bytes: await pngFrame(32, [10, 20, 30]) },
      { dirWidth: 64, dirHeight: 64, bytes: await pngFrame(64, [40, 50, 60]) },
    ]);
    const result = await checkIco(bufferReader(ico));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frames.map((frame) => frame.kind)).toEqual(['png', 'png']);
      expect(result.frames[0]).toMatchObject({ width: 32, height: 32 });
    }
  });

  it('accepts a BMP-framed icon and reports its layout', async () => {
    const bmp = buildBmpFrame({
      width: 16,
      height: 16,
      bitCount: 32,
      pixel: () => [255, 0, 0, 255],
    });
    const result = await checkIco(
      bufferReader(buildRawIco([{ dirWidth: 16, dirHeight: 16, bytes: bmp }])),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frames[0]).toMatchObject({
        kind: 'bmp',
        width: 16,
        height: 16,
        bitCount: 32,
      });
    }
  });

  it('limits come from the frame header, not the directory: a 30000×30000 PNG behind a "256×256" entry is refused', async () => {
    const ico = buildRawIco([
      { dirWidth: 0, dirHeight: 0, bytes: headerBombPng(30000, 30000) },
    ]);
    const result = await checkIco(bufferReader(ico));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('icon');
      expect(result.detail).toContain('30000');
    }
  });

  it('refuses a BMP header claiming more pixel data than its byte range holds', async () => {
    const bmp = buildBmpFrame({
      width: 32,
      height: 32,
      bitCount: 24,
      pixel: () => [1, 2, 3, 255],
      truncateBy: 64,
    });
    const result = await checkIco(
      bufferReader(buildRawIco([{ dirWidth: 32, dirHeight: 32, bytes: bmp }])),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.detail).toContain('shorter');
    }
  });

  it('refuses an entry whose offset lies past the end of the file', async () => {
    const ico = buildRawIco([
      {
        dirWidth: 16,
        dirHeight: 16,
        bytes: await pngFrame(16, [0, 0, 0]),
        forcedOffset: 1 << 20,
      },
    ]);
    const result = await checkIco(bufferReader(ico));
    expect(result.ok).toBe(false);
  });

  it('refuses overlapping frames', async () => {
    const png = await pngFrame(16, [0, 0, 0]);
    const base = buildRawIco([
      { dirWidth: 16, dirHeight: 16, bytes: png },
      { dirWidth: 16, dirHeight: 16, bytes: png },
    ]);
    // Point the second entry back into the first frame's range.
    base.writeUInt32LE(6 + 32, 6 + 16 + 12);
    const result = await checkIco(bufferReader(base));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.detail).toContain('overlap');
    }
  });

  it.each([
    ['zero entries', (ico: Buffer) => ico.writeUInt16LE(0, 4)],
    ['17 entries', (ico: Buffer) => ico.writeUInt16LE(17, 4)],
    ['a cursor type', (ico: Buffer) => ico.writeUInt16LE(2, 2)],
  ])('refuses a directory with %s', async (_name, mutate) => {
    const ico = buildRawIco([
      { dirWidth: 16, dirHeight: 16, bytes: await pngFrame(16, [0, 0, 0]) },
    ]);
    mutate(ico);
    expect((await checkIco(bufferReader(ico))).ok).toBe(false);
  });

  it('refuses unsupported BMP bit depths and odd mask heights', async () => {
    const bmp = buildBmpFrame({
      width: 8,
      height: 8,
      bitCount: 32,
      pixel: () => [0, 0, 0, 255],
    });
    bmp.writeUInt16LE(16, 14); // 16 bpp
    expect(
      (
        await checkIco(
          bufferReader(buildRawIco([{ dirWidth: 8, dirHeight: 8, bytes: bmp }])),
        )
      ).ok,
    ).toBe(false);

    const odd = buildBmpFrame({
      width: 8,
      height: 8,
      bitCount: 32,
      pixel: () => [0, 0, 0, 255],
    });
    odd.writeInt32LE(15, 8); // biHeight no longer twice the frame height
    expect(
      (
        await checkIco(
          bufferReader(buildRawIco([{ dirWidth: 8, dirHeight: 8, bytes: odd }])),
        )
      ).ok,
    ).toBe(false);
  });

  it('refuses non-standard 32-bpp bitfields masks', async () => {
    const bmp = buildBmpFrame({
      width: 8,
      height: 8,
      bitCount: 32,
      pixel: () => [0, 0, 0, 255],
    });
    bmp.writeUInt32LE(3, 16); // BI_BITFIELDS without mask bytes present
    expect(
      (
        await checkIco(
          bufferReader(buildRawIco([{ dirWidth: 8, dirHeight: 8, bytes: bmp }])),
        )
      ).ok,
    ).toBe(false);
  });
});

describe('decodeBmpFrame', () => {
  const decode = async (options: Parameters<typeof buildBmpFrame>[0]) => {
    const ico = buildRawIco([
      {
        dirWidth: options.width,
        dirHeight: options.height,
        bytes: buildBmpFrame(options),
      },
    ]);
    const reader = bufferReader(ico);
    const checked = await checkIco(reader);
    if (!checked.ok || checked.frames[0]?.kind !== 'bmp') {
      throw new Error('fixture failed its own check');
    }
    return decodeBmpFrame(reader, checked.frames[0]);
  };

  it('decodes 32-bpp BGRA with its alpha channel', async () => {
    const rgba = await decode({
      width: 2,
      height: 2,
      bitCount: 32,
      pixel: (x, y) => (x === 0 && y === 0 ? [255, 0, 0, 128] : [0, 0, 255, 255]),
    });
    expect([rgba[0], rgba[1], rgba[2], rgba[3]]).toEqual([255, 0, 0, 128]);
    expect([rgba[4], rgba[5], rgba[6], rgba[7]]).toEqual([0, 0, 255, 255]);
  });

  it.each([1, 4, 8] as const)('decodes %d-bpp palette frames', async (bitCount) => {
    const rgba = await decode({
      width: 8,
      height: 2,
      bitCount,
      pixel: (x) => (x % 2 === 0 ? [10, 20, 30, 255] : [200, 100, 50, 255]),
    });
    expect([rgba[0], rgba[1], rgba[2]]).toEqual([10, 20, 30]);
    expect([rgba[4], rgba[5], rgba[6]]).toEqual([200, 100, 50]);
  });

  it('applies the AND mask as transparency for 24-bpp frames', async () => {
    const rgba = await decode({
      width: 2,
      height: 1,
      bitCount: 24,
      pixel: (x) => [50, 60, 70, x === 0 ? 0 : 255],
    });
    expect(rgba[3]).toBe(0);
    expect(rgba[7]).toBe(255);
  });
});

describe('buildIco', () => {
  it('produces a container our own checks accept', async () => {
    const png = await pngFrame(48, [1, 2, 3]);
    const ico = buildIco([{ png, width: 48, height: 48 }]);
    const result = await checkIco(bufferReader(ico));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frames[0]).toMatchObject({ kind: 'png', width: 48, height: 48 });
    }
  });

  it('writes 0 for 256-pixel directory sizes', async () => {
    const png = await pngFrame(256, [0, 0, 0]);
    const ico = buildIco([{ png, width: 256, height: 256 }]);
    expect(ico[6]).toBe(0);
    expect(ico[7]).toBe(0);
    expect((await checkIco(bufferReader(ico))).ok).toBe(true);
  });
});

/** Re-heads a 40-byte-header 32-bpp frame as BI_BITFIELDS with the given masks. */
const withBitfields = (
  frame: Buffer,
  biSize: number,
  masks: readonly number[],
): Buffer => {
  const header = Buffer.alloc(Math.max(biSize, 40));
  frame.copy(header, 0, 0, 40);
  header.writeUInt32LE(biSize, 0);
  header.writeUInt32LE(3, 16); // BI_BITFIELDS
  const maskBytes = Buffer.alloc(masks.length * 4);
  for (const [i, mask] of masks.entries()) {
    maskBytes.writeUInt32LE(mask >>> 0, i * 4);
  }
  if (biSize === 40) {
    return Buffer.concat([header, maskBytes, frame.subarray(40)]);
  }
  maskBytes.copy(header, 40, 0, Math.min(maskBytes.length, biSize - 40));
  return Buffer.concat([header, frame.subarray(40)]);
};

const BGRA = [0x00ff0000, 0x0000ff00, 0x000000ff];

const checkFrame = async (bytes: Buffer) => {
  const ico = buildRawIco([{ dirWidth: 2, dirHeight: 1, bytes }]);
  const reader = bufferReader(ico);
  return { reader, checked: await checkIco(reader) };
};

const twoPixelFrame = (): Buffer =>
  buildBmpFrame({
    width: 2,
    height: 1,
    bitCount: 32,
    pixel: (x) => (x === 0 ? [255, 0, 0, 0] : [0, 0, 255, 255]),
  });

describe('32-bpp frames without alpha, and BI_BITFIELDS masks', () => {
  it('a 32-bpp frame whose alpha bytes are all zero takes its transparency from the AND mask', async () => {
    const frame = twoPixelFrame(); // AND mask: pixel 0 transparent
    frame[40 + 3] = 0;
    frame[40 + 7] = 0; // a pre-alpha icon: every alpha byte zero
    const { reader, checked } = await checkFrame(frame);
    if (!checked.ok || checked.frames[0]?.kind !== 'bmp') {
      throw new Error('fixture failed its own check');
    }
    const rgba = await decodeBmpFrame(reader, checked.frames[0]);
    expect([...rgba]).toEqual([255, 0, 0, 0, 0, 0, 255, 255]);
  });

  it('a 32-bpp frame with real alpha keeps it and ignores the AND mask', async () => {
    const frame = twoPixelFrame();
    frame[40 + 3] = 77; // pixel 1 (bottom-up row, x = 1) alpha stays 255
    const { reader, checked } = await checkFrame(frame);
    if (!checked.ok || checked.frames[0]?.kind !== 'bmp') {
      throw new Error('fixture failed its own check');
    }
    const rgba = await decodeBmpFrame(reader, checked.frames[0]);
    expect([rgba[3], rgba[7]]).toEqual([77, 255]);
  });

  it('accepts standard BGRA masks after a 40-byte header and inside V2, V3 and V5 headers', async () => {
    for (const [biSize, masks] of [
      [40, BGRA],
      [52, BGRA],
      [56, [...BGRA, 0xff000000]],
      [124, [...BGRA, 0]],
    ] as const) {
      const { reader, checked } = await checkFrame(
        withBitfields(twoPixelFrame(), biSize, masks),
      );
      expect(checked.ok, `biSize ${biSize}`).toBe(true);
      if (checked.ok && checked.frames[0]?.kind === 'bmp') {
        const rgba = await decodeBmpFrame(reader, checked.frames[0]);
        expect([...rgba.subarray(4, 8)]).toEqual([0, 0, 255, 255]);
      }
    }
  });

  it.each([
    [
      'swapped red/blue masks in a V5 header',
      124,
      [0x000000ff, 0x0000ff00, 0x00ff0000, 0],
    ],
    ['a non-standard alpha mask in a V3 header', 56, [...BGRA, 0x0000ff00]],
    ['bitfields in a header too short to hold them', 44, BGRA],
  ] as const)('refuses %s', async (_label, biSize, masks) => {
    const { checked } = await checkFrame(withBitfields(twoPixelFrame(), biSize, masks));
    expect(checked).toMatchObject({ ok: false, kind: 'icon' });
  });

  it('refuses a 40-byte-header BI_BITFIELDS frame too short to hold its masks', async () => {
    const tiny = buildBmpFrame({
      width: 1,
      height: 1,
      bitCount: 32,
      pixel: () => [1, 2, 3, 255],
    });
    tiny.writeUInt32LE(3, 16); // 48 bytes: no room for 12 mask bytes
    const { checked } = await checkFrame(tiny);
    expect(checked).toMatchObject({ ok: false, detail: 'BMP bitfields truncated' });
  });
});
