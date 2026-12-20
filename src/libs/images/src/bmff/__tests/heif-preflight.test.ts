/**
 * HEIF pre-flight matrix (T013b). Fixture provenance:
 * - `fixtures/iphone-portrait.heic` / `fixtures/iphone-landscape.heic` —
 *   real iPhone photos (Display P3 grids with EXIF + GPS) from the
 *   drewnoakes/metadata-extractor-images corpus (heic/IMG_2929.HEIC and
 *   heic/IMG_1034.heic).
 * - Everything synthetic is built at test time by `src/test-support/`:
 *   x265-encoded HEVC assembled into containers by our own builder, so each
 *   bypass fixture mutates exactly one claim. A current-iPhone gain-map
 *   photo was not sourceable, so the gain-map/depth cases are synthetic
 *   containers with Apple's auxiliary URNs.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_HEIF_PIXELS, MAX_HEIF_SINGLE_PIXELS } from '../../limits.js';
import { preflight } from '../../preflight.js';
import { bufferReader } from '../../reader.js';
import {
  auxC,
  box,
  buildHeif,
  colrIcc,
  colrNclx,
  fullBox,
  gridPayload,
  hevcItemData,
  hvcC,
  ispe,
} from '../../test-support/heif-builder.js';
import {
  BT2020_NCLX,
  cachedEncode,
  makeGridHeic,
  makeSingleHeic,
  P3_NCLX,
  SRGB_NCLX,
} from '../../test-support/heif-fixtures.js';
import { checkHeif } from '../heif-preflight.js';

const FIXTURES = join(import.meta.dirname, '..', '..', '__tests', 'fixtures');

const check = async (file: Buffer) => checkHeif(bufferReader(file));

const iccFor = async (profile: 'srgb' | 'p3'): Promise<Buffer> => {
  const png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: { r: 9, g: 9, b: 9 } },
  })
    .withIccProfile(profile)
    .png()
    .toBuffer();
  const { icc } = await sharp(png).metadata();
  if (icc === undefined) {
    throw new Error('no ICC attached');
  }
  return icc;
};

describe('real iPhone photos', () => {
  it('the portrait HEIC is accepted and classified Display P3 (colr on the grid or its tiles)', async () => {
    const result = await check(readFileSync(join(FIXTURES, 'iphone-portrait.heic')));
    expect(result).toMatchObject({
      ok: true,
      width: 3024,
      height: 4032,
      colour: 'display-p3',
    });
  });

  it('the landscape HEIC is accepted and classified Display P3', async () => {
    const result = await check(readFileSync(join(FIXTURES, 'iphone-landscape.heic')));
    expect(result).toMatchObject({
      ok: true,
      width: 4032,
      height: 3024,
      colour: 'display-p3',
    });
  });
});

describe('colour classification (FR-016e)', () => {
  it('refuses BT.2020 nclx with the colour message', async () => {
    const file = await makeSingleHeic({ width: 64, height: 64, colr: BT2020_NCLX });
    const result = await check(file);
    expect(result).toMatchObject({ ok: false, kind: 'colour' });
    if (!result.ok) {
      expect(result.message).toContain('Export it as JPEG');
    }
  });

  it('a grid whose colr sits only on the tiles classifies from the tiles', async () => {
    const file = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      colr: P3_NCLX,
      colrOn: 'tiles',
    });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'display-p3' });
  });

  it('an ICC + nclx pair that agrees is accepted (ICC precedence)', async () => {
    const file = await makeSingleHeic({
      width: 64,
      height: 64,
      colr: { kind: 'both', icc: await iccFor('p3'), primaries: 12, transfer: 13 },
    });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'display-p3' });
  });

  it('an ICC + nclx pair that disagrees is refused', async () => {
    const file = await makeSingleHeic({
      width: 64,
      height: 64,
      colr: { kind: 'both', icc: await iccFor('p3'), primaries: 9, transfer: 14 },
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'colour' });
  });

  it('nclx with unspecified (2) primaries is treated as sRGB, not refused', async () => {
    const file = await makeSingleHeic({
      width: 64,
      height: 64,
      colr: { kind: 'nclx', primaries: 2, transfer: 2 },
    });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'srgb' });
  });

  it('no colr at all is the HEIF default: sRGB', async () => {
    const file = await makeSingleHeic({ width: 64, height: 64 });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'srgb' });
  });

  it('4:4:4 (chroma_format_idc 3) is refused as colour, not invalid', async () => {
    const file = await makeSingleHeic({
      width: 128,
      height: 128,
      pixelFormat: 'yuv444p',
      colr: SRGB_NCLX,
    });
    const result = await check(file);
    expect(result).toMatchObject({ ok: false, kind: 'colour' });
  });
});

describe('cap bypass attempts are refused at pre-flight, without decoding', () => {
  it('a small ispe on a grid whose descriptor declares 30000×30000', async () => {
    const file = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 2,
      columns: 2,
      outputWidth: 512,
      outputHeight: 512,
      overrides: {
        gridDescriptor: { rows: 2, columns: 2, outputWidth: 30000, outputHeight: 30000 },
        primaryIspe: { width: 512, height: 512 },
      },
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('a dimg count above 1024 (one tile referenced repeatedly)', async () => {
    const file = await makeGridHeic({
      tileWidth: 64,
      tileHeight: 64,
      rows: 5,
      columns: 206, // 1030 references to the same shared tile bytes
      outputWidth: 13000,
      outputHeight: 300,
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('a tile whose hvcC SPS size exceeds its ispe', async () => {
    const file = await makeGridHeic({
      tileWidth: 512,
      tileHeight: 512,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 250,
      overrides: { tileIspe: { width: 256, height: 256 } },
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('an iovl primary', async () => {
    const file = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      overrides: { primaryType: 'iovl' },
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });
});

describe('HEIF caps and SPS cases', () => {
  it('a grid just under 64 MP whose padded tile area exceeds 64 MP is ACCEPTED (512-px tiles)', async () => {
    // 7996×7996 = 63.94 MP output; 16×16 tiles of 512 pad to 8192² = 67.1 MP.
    const file = await makeGridHeic({
      tileWidth: 512,
      tileHeight: 512,
      rows: 16,
      columns: 16,
      outputWidth: 7996,
      outputHeight: 7996,
    });
    const result = await check(file);
    expect(result).toMatchObject({ ok: true, width: 7996, height: 7996 });
  });

  it('a grid over 64 MP is refused as pixels with the 64 MP limit', async () => {
    const file = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 4096,
      rows: 2,
      columns: 2,
      outputWidth: 8192,
      outputHeight: 8192, // 67.1 MP
    });
    const result = await check(file);
    expect(result).toMatchObject({ ok: false, kind: 'pixels', limitMegapixels: 64 });
    if (!result.ok) {
      expect(result.message).toContain('64');
    }
  });

  it('a 1×1 grid whose tile exceeds 4096 per side is refused', async () => {
    const file = await makeGridHeic({
      tileWidth: 4160,
      tileHeight: 64,
      rows: 1,
      columns: 1,
      outputWidth: 4160,
      outputHeight: 64,
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('a single-image HEIC whose size is not a multiple of 8 (conformance window) is accepted', async () => {
    const file = await makeSingleHeic({ width: 500, height: 332 });
    expect(await check(file)).toMatchObject({ ok: true, width: 500, height: 332 });
  });

  it('a monochrome alpha plane is accepted', async () => {
    const file = await makeSingleHeic({
      width: 256,
      height: 256,
      alpha: true,
      alphaPixelFormat: 'gray',
    });
    expect(await check(file)).toMatchObject({ ok: true });
  });

  it('a single hvc1 over the single-picture cap is refused as heic-single (not pixels), while a grid of the same size is accepted', {
    timeout: 300_000,
  }, async () => {
    // 8192×4360 coded = 35.72 MP > MaxLumaPs (ispe crops to 8192×4352).
    const over = await makeSingleHeic({ width: 8192, height: 4360 });
    expect(8192 * 4360 > MAX_HEIF_SINGLE_PIXELS).toBe(true);
    const result = await check(over);
    expect(result).toMatchObject({ ok: false, kind: 'heic-single' });
    if (!result.ok) {
      expect(result.message).toContain('35.6');
    }

    const gridSameSize = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 2180,
      rows: 2,
      columns: 2,
      outputWidth: 8192,
      outputHeight: 4360,
    });
    expect(await check(gridSameSize)).toMatchObject({ ok: true, width: 8192 });
  });

  it('the alpha fallback: a grid above MaxLumaPs with an alpha is refused as heic-alpha', async () => {
    const file = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 4096,
      rows: 2,
      columns: 2,
      outputWidth: 8000,
      outputHeight: 8000, // 64 MP: fine without alpha, refused with it
      alpha: 'grid',
    });
    const result = await check(file);
    expect(result).toMatchObject({ ok: false, kind: 'heic-alpha' });
    if (!result.ok) {
      expect(result.message).toContain('smaller than 35.6 megapixels');
      expect(result.message).toContain('WebP');
    }
    // A single alpha on the same oversize grid is refused the same way.
    const singleAlpha = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 4096,
      rows: 2,
      columns: 2,
      outputWidth: 8000,
      outputHeight: 8000,
      alpha: 'single',
    });
    expect(await check(singleAlpha)).toMatchObject({ ok: false, kind: 'heic-alpha' });
  });

  it('a grid at the heic-alpha threshold keeps its alpha', async () => {
    const file = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 2176,
      rows: 2,
      columns: 2,
      outputWidth: 8192,
      outputHeight: 4352, // exactly MAX_HEIF_SINGLE_PIXELS
      alpha: 'grid',
    });
    expect(await check(file)).toMatchObject({ ok: true, width: 8192 });
  });

  it('a grid primary with a grid alpha is accepted', async () => {
    const file = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      alpha: 'grid',
    });
    expect(await check(file)).toMatchObject({ ok: true });
  });

  it('a reference chain beyond the three allowed shapes is refused', async () => {
    // Alpha grid whose "tiles" are themselves grids.
    const tile = await cachedEncode({ width: 256, height: 256, fill: '#808080' });
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [{ box: hvcC(tile) }, { box: ispe(256, 256) }],
        },
        {
          id: 2,
          type: 'grid',
          data: gridPayload(1, 1, 256, 256),
          properties: [
            { box: ispe(256, 256) },
            { box: auxC('urn:mpeg:hevc:2015:auxid:1') },
          ],
        },
        {
          id: 3,
          type: 'grid',
          data: gridPayload(1, 1, 256, 256),
          properties: [{ box: ispe(256, 256) }],
        },
      ],
      references: [
        { type: 'auxl', from: 2, to: [1] },
        { type: 'dimg', from: 2, to: [3] }, // alpha grid tile is a grid
        { type: 'dimg', from: 3, to: [1] },
      ],
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('a gain-map auxl (and a depth auxl) is ignored: accepted and classified P3', async () => {
    const gainMap = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      colr: P3_NCLX,
      auxiliary: { urn: 'urn:com:apple:photo:2020:aux:hdrgainmap' },
    });
    expect(await check(gainMap)).toMatchObject({ ok: true, colour: 'display-p3' });

    const depth = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      colr: P3_NCLX,
      auxiliary: { urn: 'urn:com:apple:photo:2016:aux:depth' },
    });
    expect(await check(depth)).toMatchObject({ ok: true, colour: 'display-p3' });
  });

  it('exports the caps the fixtures are built against', () => {
    expect(MAX_HEIF_PIXELS).toBe(64_000_000);
    expect(MAX_HEIF_SINGLE_PIXELS).toBe(35_651_584);
  });
});

describe('walker invariants (explicit fixtures)', () => {
  const ftyp = box(
    'ftyp',
    Buffer.from('heic', 'latin1'),
    Buffer.alloc(4),
    Buffer.from('heicmif1', 'latin1'),
  );

  const expectInvalid = async (file: Buffer, detail: RegExp) => {
    const result = await check(file);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('invalid');
      expect(result.detail ?? '').toMatch(detail);
    }
  };

  it('a box of size 0 below top level', async () => {
    const sizeZeroChild = Buffer.concat([
      Buffer.from([0, 0, 0, 0]),
      Buffer.from('free', 'latin1'),
    ]);
    const meta = fullBox('meta', 0, 0, sizeZeroChild);
    await expectInvalid(Buffer.concat([ftyp, meta]), /size-0/);
  });

  it('size 1 with an out-of-range largesize', async () => {
    const large = Buffer.alloc(16);
    large.writeUInt32BE(1, 0);
    large.write('free', 4, 'latin1');
    large.writeBigUInt64BE(1n << 40n, 8);
    const meta = fullBox('meta', 0, 0, large);
    await expectInvalid(Buffer.concat([ftyp, meta]), /largesize/);
  });

  it('a box whose size is under 8', async () => {
    const tiny = Buffer.alloc(8);
    tiny.writeUInt32BE(4, 0);
    tiny.write('free', 4, 'latin1');
    const meta = fullBox('meta', 0, 0, tiny);
    await expectInvalid(Buffer.concat([ftyp, meta]), /size out of range/);
  });

  it('a self-referencing dimg cannot recurse', async () => {
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'grid',
          data: gridPayload(1, 1, 64, 64),
          properties: [{ box: ispe(64, 64) }],
        },
      ],
      references: [{ type: 'dimg', from: 1, to: [1] }],
    });
    await expectInvalid(file, /repeat|self|hvc1|not hvc1/);
  });

  it('a container nested under the wrong parent is refused, so nesting stays bounded', async () => {
    let nested = fullBox('meta', 0, 0);
    for (let i = 0; i < 9; i += 1) {
      nested = fullBox('meta', 0, 0, nested);
    }
    await expectInvalid(Buffer.concat([ftyp, nested]), /meta box misplaced under meta/);
  });

  it('an item_count larger than the bytes left', async () => {
    const iinf = fullBox('iinf', 0, 0, Buffer.from([0xff, 0xff]));
    const meta = fullBox('meta', 0, 0, iinf);
    await expectInvalid(Buffer.concat([ftyp, meta]), /entry count|truncated/);
  });

  it('trailing garbage shorter than a box header', async () => {
    const meta = fullBox('meta', 0, 0, fullBox('pitm', 0, 0, Buffer.from([0, 1])));
    await expectInvalid(Buffer.concat([ftyp, meta, Buffer.from([1, 2, 3])]), /trailing/);
  });

  it('a missing pitm refuses cleanly', async () => {
    const file = Buffer.concat([ftyp, fullBox('meta', 0, 0)]);
    await expectInvalid(file, /no pitm/);
  });
});

describe('seeded mutation fuzz (5,000 byte-level mutations)', () => {
  const WORK_BOUND_FACTOR = 24;

  const fuzz = async (base: Buffer, seed: number) => {
    await fc.assert(
      fc.asyncProperty(
        fc.nat({ max: base.length - 1 }),
        fc.nat({ max: 255 }),
        async (position, byte) => {
          const mutated = Buffer.from(base);
          mutated[position] = byte;
          const started = Date.now();
          // Must return a result or a typed refusal, never throw.
          const result = await preflight({ kind: 'buffer', buffer: mutated });
          expect(typeof result.ok).toBe('boolean');
          if (!result.ok && result.workCount !== undefined) {
            expect(result.workCount).toBeLessThan(
              10_000 + WORK_BOUND_FACTOR * base.length,
            );
          }
          if (result.ok && 'workCount' in result && result.workCount !== undefined) {
            expect(result.workCount).toBeLessThan(
              10_000 + WORK_BOUND_FACTOR * base.length,
            );
          }
          // 1 s wall-clock backstop per case (failures name the seed via fast-check).
          expect(Date.now() - started).toBeLessThan(1000);
        },
      ),
      { numRuns: 2500, seed },
    );
  };

  it('HEIF mutations never escape the typed result contract', {
    timeout: 240_000,
  }, async () => {
    const base = await makeGridHeic({
      tileWidth: 64,
      tileHeight: 64,
      rows: 2,
      columns: 2,
      outputWidth: 128,
      outputHeight: 128,
      colr: P3_NCLX,
      alpha: 'single',
    });
    await fuzz(base, 20261209);
  });

  it('ICO mutations never escape the typed result contract', {
    timeout: 240_000,
  }, async () => {
    const png = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 8, g: 8, b: 8, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const { buildRawIco, buildBmpFrame } = await import(
      '../../test-support/ico-tools.js'
    );
    const base = buildRawIco([
      { dirWidth: 32, dirHeight: 32, bytes: png },
      {
        dirWidth: 16,
        dirHeight: 16,
        bytes: buildBmpFrame({
          width: 16,
          height: 16,
          bitCount: 32,
          pixel: () => [1, 2, 3, 255],
        }),
      },
    ]);
    await fuzz(base, 20261210);
  });
});

describe('colr placement fallback', () => {
  it('nclx colr on the primary wins over nothing on tiles', async () => {
    const file = await makeGridHeic({
      tileWidth: 256,
      tileHeight: 256,
      rows: 1,
      columns: 2,
      outputWidth: 500,
      outputHeight: 256,
      colr: P3_NCLX,
      colrOn: 'primary',
    });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'display-p3' });
  });

  it('an unknown colr colour type is refused', async () => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const weirdColr = box('colr', Buffer.from('xxxx', 'latin1'), Buffer.alloc(7));
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [{ box: hvcC(tile) }, { box: ispe(64, 64) }, { box: weirdColr }],
        },
      ],
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'colour' });
  });

  it('an ICC colr with an unrecognized profile is refused', async () => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [
            { box: hvcC(tile) },
            { box: ispe(64, 64) },
            { box: colrIcc(Buffer.alloc(200)) },
          ],
        },
      ],
    });
    expect(await check(file)).toMatchObject({ ok: false, kind: 'colour' });
  });

  it('two nclx interpretations: srgb via bt709 transfer', async () => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [
            { box: hvcC(tile) },
            { box: ispe(64, 64) },
            { box: colrNclx(1, 1) },
          ],
        },
      ],
    });
    expect(await check(file)).toMatchObject({ ok: true, colour: 'srgb' });
  });
});

describe('references libheif could resolve differently are refused', () => {
  const tileItem = async (id: number, extra: Buffer[] = []) => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    return {
      id,
      type: 'hvc1',
      data: hevcItemData(tile),
      properties: [
        { box: hvcC(tile) },
        { box: ispe(64, 64) },
        ...extra.map((b) => ({ box: b })),
      ],
    };
  };

  it('a primary with two different alpha items', async () => {
    const alphaUrn = 'urn:mpeg:hevc:2015:auxid:1';
    const file = buildHeif({
      primary: 1,
      items: [
        await tileItem(1),
        await tileItem(2, [auxC(alphaUrn)]),
        await tileItem(3, [auxC(alphaUrn)]),
      ],
      references: [
        { type: 'auxl', from: 2, to: [1] },
        { type: 'auxl', from: 3, to: [1] },
      ],
    });
    expect(await check(file)).toMatchObject({
      ok: false,
      kind: 'invalid',
      detail: 'primary has more than one alpha item',
    });
  });

  it('a grid with two dimg references', async () => {
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'grid',
          data: gridPayload(1, 1, 64, 64),
          storage: 'idat',
          properties: [{ box: ispe(64, 64) }],
        },
        await tileItem(10),
        await tileItem(11),
      ],
      references: [
        { type: 'dimg', from: 1, to: [10] },
        { type: 'dimg', from: 1, to: [11] },
      ],
    });
    expect(await check(file)).toMatchObject({
      ok: false,
      kind: 'invalid',
      detail: 'grid has more than one dimg reference',
    });
  });
});
