import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  MAX_HEIF_PIXELS,
  MAX_RASTER_PIXELS,
  MAX_UPLOAD_BYTES,
  rasterPixelLimit,
} from '../limits.js';
import { preflight } from '../preflight.js';
import { av01Item, cachedAv1 } from '../test-support/avif-items.js';
import {
  box,
  type BuildItem,
  buildHeif,
  gridPayload,
  hevcItemData,
  hvcC,
  ispe,
} from '../test-support/heif-builder.js';
import { headerBombPng } from '../test-support/png-tools.js';
import { buildRawIco } from '../test-support/ico-tools.js';
import { cachedEncode, makeSingleHeic, P3_NCLX } from '../test-support/heif-fixtures.js';
import { IMAGE_JOB_FAILURE_MESSAGES } from '../types.js';
import { setOomScoreAdj } from '../worker.js';

const tempDirs: string[] = [];
afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('preflight (research R8 steps 1–4)', () => {
  it('refuses files over 20 MB with the FR-016b message, before any parsing', async () => {
    const result = await preflight({
      kind: 'buffer',
      buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1),
    });
    expect(result).toMatchObject({ ok: false, kind: 'too-large' });
    if (!result.ok) {
      expect(result.message).toContain('20 MB');
    }
  });

  it('refuses types off the allowlist by magic bytes, naming the accepted ones', async () => {
    const gif = Buffer.from(`GIF89a${'\0'.repeat(64)}`, 'latin1');
    const result = await preflight({ kind: 'buffer', buffer: gif });
    expect(result).toMatchObject({ ok: false, kind: 'type' });
    if (!result.ok) {
      expect(result.message).toContain('JPEG');
    }
    expect((await preflight({ kind: 'buffer', buffer: Buffer.alloc(8) })).ok).toBe(false);
  });

  it('refuses a header-declared oversize PNG without decoding, naming the limit', async () => {
    const bomb = headerBombPng(30_000, 30_000); // 900 MP declared in ~100 bytes
    const started = Date.now();
    const result = await preflight({ kind: 'buffer', buffer: bomb });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(result).toMatchObject({
      ok: false,
      kind: 'pixels',
      limitMegapixels: MAX_RASTER_PIXELS / 1_000_000,
    });
    if (!result.ok) {
      expect(result.message).toContain('210');
    }
  });

  it('accepts a JPEG and reports orientation-swapped header dimensions', async () => {
    const jpeg = await sharp({
      create: { width: 640, height: 480, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await preflight({ kind: 'buffer', buffer: jpeg });
    expect(result).toMatchObject({
      ok: true,
      contentType: 'image/jpeg',
      pipeline: 'raster',
      width: 480,
      height: 640,
    });
  });

  it.each([
    [1000, 20_000],
    [1000, 40_000],
  ])(
    'refuses a %i×%i PNG as too-tall, before any row or decode',
    async (width, height) => {
      const png = await sharp({
        create: { width, height, channels: 3, background: { r: 0, g: 0, b: 0 } },
      })
        .png()
        .toBuffer();
      const result = await preflight({ kind: 'buffer', buffer: png });
      expect(result).toMatchObject({
        ok: false,
        kind: 'too-tall',
        message: IMAGE_JOB_FAILURE_MESSAGES['too-tall'],
      });
    },
  );

  it('judges too-tall on the oriented size: an EXIF-rotated wide JPEG is refused', async () => {
    const wide = sharp({
      create: {
        width: 20_000,
        height: 1000,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
    }).jpeg();
    const upright = await wide.clone().toBuffer();
    const rotated = await wide.clone().withMetadata({ orientation: 6 }).toBuffer();
    expect(await preflight({ kind: 'buffer', buffer: upright })).toMatchObject({
      ok: true,
      width: 20_000,
    });
    expect(await preflight({ kind: 'buffer', buffer: rotated })).toMatchObject({
      ok: false,
      kind: 'too-tall',
    });
  });

  it('routes HEIC to the walker and reports its colour', async () => {
    const heic = await makeSingleHeic({ width: 128, height: 96, colr: P3_NCLX });
    const result = await preflight({ kind: 'buffer', buffer: heic });
    expect(result).toMatchObject({
      ok: true,
      contentType: 'image/heic',
      pipeline: 'heic',
      width: 128,
      height: 96,
      colour: 'display-p3',
    });
    if (result.ok) {
      expect(result.workCount).toBeGreaterThan(0);
    }
  });

  it('reports a HEIC’s alpha for the worker’s decode backstop', async () => {
    const heic = await makeSingleHeic({ width: 64, height: 64, alpha: true });
    expect(await preflight({ kind: 'buffer', buffer: heic })).toMatchObject({
      ok: true,
      pipeline: 'heic',
      hasAlpha: true,
    });
  });

  it('routes ICO to the structure checks, with null dimensions', async () => {
    const png = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const ico = buildRawIco([{ dirWidth: 16, dirHeight: 16, bytes: png }]);
    expect(await preflight({ kind: 'buffer', buffer: ico })).toMatchObject({
      ok: true,
      contentType: 'image/x-icon',
      pipeline: 'ico',
      width: null,
      height: null,
    });
  });

  it('refuses an unreadable raster as invalid', async () => {
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(64, 7)]);
    expect(await preflight({ kind: 'buffer', buffer: corrupt })).toMatchObject({
      ok: false,
      kind: 'invalid',
    });
  });

  it('reads files through the positional reader (production path)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tms-preflight-'));
    tempDirs.push(dir);
    const path = join(dir, 'input');
    const heic = await makeSingleHeic({ width: 64, height: 64 });
    await writeFile(path, heic);
    const result = await preflight({ kind: 'file', path, sizeBytes: heic.length });
    expect(result).toMatchObject({ ok: true, pipeline: 'heic', width: 64 });
  });
});

/** An AVIF whose header declares `width`×`height` (no real pixel data). */
const avifDeclaring = (width: number, height: number): Buffer =>
  buildHeif({
    primary: 1,
    majorBrand: 'avif',
    items: [
      {
        id: 1,
        type: 'av01',
        data: Buffer.alloc(16),
        properties: [
          { box: box('av1C', Buffer.from([0x81, 0x00, 0x0c, 0x00])), essential: true },
          { box: ispe(width, height) },
        ],
      },
    ],
  });

describe('AVIF gets the HEIF pixel cap (libvips cannot stream it)', () => {
  it('refuses an AVIF declaring 81 MP with the 64 MP limit, without decoding', async () => {
    const result = await preflight({ kind: 'buffer', buffer: avifDeclaring(9000, 9000) });
    expect(result).toMatchObject({
      ok: false,
      kind: 'pixels',
      limitMegapixels: MAX_HEIF_PIXELS / 1_000_000,
    });
    if (!result.ok) {
      expect(result.message).toContain('AVIF photos can be at most 64 megapixels');
    }
  });

  it('accepts a real small AVIF on the raster pipeline', async () => {
    const avif = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .avif({ effort: 0 })
      .toBuffer();
    expect(await preflight({ kind: 'buffer', buffer: avif })).toMatchObject({
      ok: true,
      contentType: 'image/avif',
      pipeline: 'raster',
      width: 64,
      height: 48,
    });
  });

  it('caps AVIF at 64 MP and the streamed raster types at 210 MP', () => {
    expect(rasterPixelLimit('image/avif')).toBe(MAX_HEIF_PIXELS);
    expect(rasterPixelLimit('image/png')).toBe(MAX_RASTER_PIXELS);
  });
});

describe('setOomScoreAdj', () => {
  it('reports success on Linux and logs a warning where /proc is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(setOomScoreAdj('/nonexistent/oom_score_adj')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('oom_score_adj'));
    warn.mockRestore();
    if (process.platform === 'linux') {
      expect(setOomScoreAdj()).toBe(true);
    }
  });
});

/** An AVIF grid of `columns` av01 tiles (ids 10…), declared tile and output sizes. */
const avifGrid = async (
  columns: number,
  tile: { width: number; height: number },
  output: { width: number; height: number },
): Promise<Buffer> => {
  const encoding = await cachedAv1(64, 64);
  const tileIds = Array.from({ length: columns }, (_, index) => 10 + index);
  const items: BuildItem[] = [
    {
      id: 1,
      type: 'grid',
      data: gridPayload(1, columns, output.width, output.height),
      properties: [{ box: ispe(output.width, output.height) }],
    },
    ...tileIds.map((id) => av01Item(id, encoding, { ispe: tile })),
  ];
  return buildHeif({
    primary: 1,
    majorBrand: 'avif',
    items,
    references: [{ type: 'dimg', from: 1, to: tileIds }],
  });
};

describe('AVIF goes through the ISOBMFF walker (grid tiles and alpha sized like HEIC)', () => {
  it('accepts an AVIF grid of av01 tiles', async () => {
    const file = await avifGrid(2, { width: 64, height: 64 }, { width: 128, height: 64 });
    expect(await preflight({ kind: 'buffer', buffer: file })).toMatchObject({
      ok: true,
      contentType: 'image/avif',
      width: 128,
      height: 64,
    });
  });

  it('refuses an AVIF grid over 64 MP with the AVIF copy', async () => {
    const file = await avifGrid(
      5,
      { width: 4096, height: 4096 },
      { width: 20_000, height: 4096 },
    );
    const result = await preflight({ kind: 'buffer', buffer: file });
    expect(result).toMatchObject({ ok: false, kind: 'pixels', limitMegapixels: 64 });
    if (!result.ok) {
      expect(result.message).toContain('AVIF photos can be at most 64 megapixels');
    }
  });

  it('refuses an AVIF tile larger than 4096 per side (a 1×1 grid bounds nothing else)', async () => {
    const file = await avifGrid(
      1,
      { width: 30_000, height: 30_000 },
      { width: 64, height: 64 },
    );
    expect(await preflight({ kind: 'buffer', buffer: file })).toMatchObject({
      ok: false,
      kind: 'invalid',
      detail: 'tile 30000×30000 exceeds 4096',
    });
  });

  it('refuses an AVIF whose picture is HEVC, or an av01 item with no av1C', async () => {
    const hevc = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const hevcInAvif = buildHeif({
      primary: 1,
      majorBrand: 'avif',
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(hevc),
          properties: [{ box: hvcC(hevc) }, { box: ispe(64, 64) }],
        },
      ],
    });
    expect(await preflight({ kind: 'buffer', buffer: hevcInAvif })).toMatchObject({
      ok: false,
      detail: 'primary item type hvc1',
    });
    const noConfig = buildHeif({
      primary: 1,
      majorBrand: 'avif',
      items: [
        {
          id: 1,
          type: 'av01',
          data: Buffer.alloc(16),
          properties: [{ box: ispe(64, 64) }],
        },
      ],
    });
    expect(await preflight({ kind: 'buffer', buffer: noConfig })).toMatchObject({
      ok: false,
      detail: 'AV1 item 1 has no av1C',
    });
  });
});
