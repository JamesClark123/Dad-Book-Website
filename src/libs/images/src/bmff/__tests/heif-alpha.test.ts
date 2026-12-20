/**
 * Alpha planes the pre-flight must size or refuse (PR #3 second review):
 * the AVC alpha URN, alpha attached to a grid tile, to another alpha, or
 * to the primary plus something else, and AVIF alphas of a different size
 * than the primary. Each malicious file is built with the container
 * builder from real HEVC/AV1 items, next to a control that must pass.
 */

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { preflight } from '../../preflight.js';
import { bufferReader } from '../../reader.js';
import { AVIF_ALPHA_URN, av01Item, cachedAv1 } from '../../test-support/avif-items.js';
import {
  ALPHA_URN,
  auxC,
  type BuildItem,
  type BuildReference,
  buildHeif,
  DEPTH_URN,
  gridPayload,
  hevcItemData,
  hvcC,
  ispe,
} from '../../test-support/heif-builder.js';
import { cachedEncode } from '../../test-support/heif-fixtures.js';
import { ALPHA_AUX_TYPES } from '../heif-alpha.js';
import { checkAvif, checkHeif } from '../heif-preflight.js';

const AVC_ALPHA_URN = 'urn:mpeg:avc:2015:auxid:1';

const hevcItem = async (id: number, size: number, urn?: string): Promise<BuildItem> => {
  const encoding = await cachedEncode({ width: size, height: size, fill: '#808080' });
  return {
    id,
    type: 'hvc1',
    data: hevcItemData(encoding),
    properties: [
      { box: hvcC(encoding) },
      { box: ispe(size, size) },
      ...(urn === undefined ? [] : [{ box: auxC(urn) }]),
    ],
  };
};

/** A 2×2 HEVC grid of 64-px tiles (ids 10–13) as item `id`. */
const hevcGrid = async (id: number, urn?: string): Promise<BuildItem[]> => [
  {
    id,
    type: 'grid',
    data: gridPayload(2, 2, 128, 128),
    properties: [
      { box: ispe(128, 128) },
      ...(urn === undefined ? [] : [{ box: auxC(urn) }]),
    ],
  },
  ...(await Promise.all([10, 11, 12, 13].map((tile) => hevcItem(id * 10 + tile, 64)))),
];

const gridTiles = (id: number): number[] =>
  [10, 11, 12, 13].map((tile) => id * 10 + tile);

const heic = (primary: number, items: BuildItem[], references: BuildReference[]) =>
  checkHeif(bufferReader(buildHeif({ primary, items, references })));

const avif = (primary: number, items: BuildItem[], references: BuildReference[] = []) =>
  checkAvif(bufferReader(buildHeif({ primary, items, references, majorBrand: 'avif' })));

describe('HEIC: every alpha-URN auxl is sized or refused', () => {
  it('treats the AVC alpha URN as alpha, like libheif', () => {
    expect(ALPHA_AUX_TYPES.has(AVC_ALPHA_URN)).toBe(true);
  });

  it('refuses an oversized grid alpha tagged with the AVC URN (previously ignored, then decoded)', async () => {
    // 64² primary, 128² alpha grid: the reviewer's 24576² alpha in miniature.
    const result = await heic(
      1,
      [await hevcItem(1, 64), ...(await hevcGrid(2, AVC_ALPHA_URN))],
      [
        { type: 'dimg', from: 2, to: gridTiles(2) },
        { type: 'auxl', from: 2, to: [1] },
      ],
    );
    expect(result).toMatchObject({
      ok: false,
      kind: 'invalid',
      detail: 'alpha grid size differs from the primary',
    });
  });

  it('control: an AVC-URN alpha the size of the primary is accepted and reported', async () => {
    const result = await heic(
      1,
      [await hevcItem(1, 64), await hevcItem(2, 64, AVC_ALPHA_URN)],
      [{ type: 'auxl', from: 2, to: [1] }],
    );
    expect(result).toMatchObject({ ok: true, width: 64, hasAlpha: true });
  });

  it('refuses an alpha attached to a grid tile, which libheif decodes while assembling the grid', async () => {
    const result = await heic(
      1,
      [...(await hevcGrid(1)), ...(await hevcGrid(2, ALPHA_URN))],
      [
        { type: 'dimg', from: 1, to: gridTiles(1) },
        { type: 'dimg', from: 2, to: gridTiles(2) },
        { type: 'auxl', from: 2, to: [gridTiles(1)[1]] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    if (!result.ok) {
      expect(result.detail).toMatch(
        /alpha item 2 is attached to item 21, not the primary/,
      );
    }
  });

  it('refuses an alpha attached to the primary’s alpha item', async () => {
    const result = await heic(
      1,
      [
        await hevcItem(1, 64),
        await hevcItem(2, 64, ALPHA_URN),
        await hevcItem(3, 256, ALPHA_URN),
      ],
      [
        { type: 'auxl', from: 2, to: [1] },
        { type: 'auxl', from: 3, to: [2] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    if (!result.ok) {
      expect(result.detail).toMatch(/alpha item 3 is attached to item 2/);
    }
  });

  it('refuses an alpha that names the primary and a tile in one reference', async () => {
    const result = await heic(
      1,
      [...(await hevcGrid(1)), await hevcItem(2, 128, ALPHA_URN)],
      [
        { type: 'dimg', from: 1, to: gridTiles(1) },
        { type: 'auxl', from: 2, to: [gridTiles(1)[0], 1] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('refuses a primary tagged as its own alpha', async () => {
    const result = await heic(
      1,
      [await hevcItem(1, 64, ALPHA_URN)],
      [{ type: 'auxl', from: 1, to: [1] }],
    );
    expect(result).toMatchObject({
      ok: false,
      detail: 'the primary is itself an alpha auxiliary',
    });
  });

  it('control: a depth map on a tile is not alpha, so it is still ignored', async () => {
    const result = await heic(
      1,
      [...(await hevcGrid(1)), await hevcItem(2, 64, DEPTH_URN)],
      [
        { type: 'dimg', from: 1, to: gridTiles(1) },
        { type: 'auxl', from: 2, to: [gridTiles(1)[0]] },
      ],
    );
    expect(result).toMatchObject({ ok: true, width: 128, hasAlpha: false });
  });

  it('control: a thumbnail with its own alpha is accepted; libheif never decodes it for the primary', async () => {
    // Primary 1 + alpha 2; thumbnail 3 (`thmb` → 1) + its alpha 4. The
    // thumbnail's alpha is far larger than anything the primary allows,
    // and still isn't sized: it is never decoded.
    const result = await heic(
      1,
      [
        await hevcItem(1, 64),
        await hevcItem(2, 64, ALPHA_URN),
        await hevcItem(3, 32),
        await hevcItem(4, 256, ALPHA_URN),
      ],
      [
        { type: 'auxl', from: 2, to: [1] },
        { type: 'thmb', from: 3, to: [1] },
        { type: 'auxl', from: 4, to: [3] },
      ],
    );
    expect(result).toMatchObject({ ok: true, width: 64, hasAlpha: true });
  });

  it('control: a thumbnail alpha on a primary without one leaves hasAlpha false', async () => {
    const result = await heic(
      1,
      [await hevcItem(1, 64), await hevcItem(3, 32), await hevcItem(4, 32, ALPHA_URN)],
      [
        { type: 'thmb', from: 3, to: [1] },
        { type: 'auxl', from: 4, to: [3] },
      ],
    );
    expect(result).toMatchObject({ ok: true, width: 64, hasAlpha: false });
  });

  it('refuses the primary’s alpha when it is also attached to the thumbnail', async () => {
    const result = await heic(
      1,
      [await hevcItem(1, 64), await hevcItem(2, 64, ALPHA_URN), await hevcItem(3, 32)],
      [
        { type: 'auxl', from: 2, to: [1] },
        { type: 'thmb', from: 3, to: [1] },
        { type: 'auxl', from: 2, to: [3] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    if (!result.ok) {
      expect(result.detail).toMatch(/alpha item 2 is attached to item 3/);
    }
  });

  it('refuses an alpha attached to a tile of the primary’s grid alpha', async () => {
    const result = await heic(
      1,
      [
        await hevcItem(1, 128),
        ...(await hevcGrid(2, ALPHA_URN)),
        await hevcItem(3, 256, ALPHA_URN),
      ],
      [
        { type: 'dimg', from: 2, to: gridTiles(2) },
        { type: 'auxl', from: 2, to: [1] },
        { type: 'auxl', from: 3, to: [gridTiles(2)[0]] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    if (!result.ok) {
      expect(result.detail).toMatch(/alpha item 3 is attached to item 30/);
    }
  });

  it('refuses an av01 alpha in a HEIC', async () => {
    const result = await heic(
      1,
      [
        await hevcItem(1, 64),
        av01Item(2, await cachedAv1(64, 64), { alphaUrn: ALPHA_URN }),
      ],
      [{ type: 'auxl', from: 2, to: [1] }],
    );
    expect(result).toMatchObject({ ok: false, detail: 'alpha item type av01' });
  });
});

describe('AVIF: the alpha plane is held to the primary', () => {
  it('refuses an alpha larger than the primary (decoded at its own size by libvips)', async () => {
    const result = await avif(
      1,
      [
        av01Item(1, await cachedAv1(64, 64)),
        av01Item(2, await cachedAv1(256, 256), { alphaUrn: AVIF_ALPHA_URN }),
      ],
      [{ type: 'auxl', from: 2, to: [1] }],
    );
    expect(result).toMatchObject({
      ok: false,
      kind: 'invalid',
      detail: 'alpha 256×256 differs from the primary 64×64',
    });
    // The same file reaches the user as a refusal, before sharp sees it.
    const file = buildHeif({
      primary: 1,
      majorBrand: 'avif',
      items: [
        av01Item(1, await cachedAv1(64, 64)),
        av01Item(2, await cachedAv1(256, 256), { alphaUrn: AVIF_ALPHA_URN }),
      ],
      references: [{ type: 'auxl', from: 2, to: [1] }],
    });
    expect(await preflight({ kind: 'buffer', buffer: file })).toMatchObject({
      ok: false,
      kind: 'invalid',
    });
  });

  it('refuses an alpha smaller than the primary', async () => {
    const result = await avif(
      1,
      [
        av01Item(1, await cachedAv1(256, 256)),
        av01Item(2, await cachedAv1(64, 64), { alphaUrn: AVIF_ALPHA_URN }),
      ],
      [{ type: 'auxl', from: 2, to: [1] }],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('refuses an av01 alpha with no av1C', async () => {
    const result = await avif(
      1,
      [
        av01Item(1, await cachedAv1(64, 64)),
        {
          id: 2,
          type: 'av01',
          data: Buffer.alloc(16),
          properties: [{ box: ispe(64, 64) }, { box: auxC(AVIF_ALPHA_URN) }],
        },
      ],
      [{ type: 'auxl', from: 2, to: [1] }],
    );
    expect(result).toMatchObject({ ok: false, detail: 'AV1 item 2 has no av1C' });
  });

  it('refuses an alpha attached to an AVIF grid tile', async () => {
    const tile = await cachedAv1(64, 64);
    const result = await avif(
      1,
      [
        {
          id: 1,
          type: 'grid',
          data: gridPayload(1, 2, 128, 64),
          properties: [{ box: ispe(128, 64) }],
        },
        av01Item(10, tile),
        av01Item(11, tile),
        av01Item(2, await cachedAv1(256, 256), { alphaUrn: AVIF_ALPHA_URN }),
      ],
      [
        { type: 'dimg', from: 1, to: [10, 11] },
        { type: 'auxl', from: 2, to: [11] },
      ],
    );
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('refuses an AVIF grid alpha whose output differs from the primary', async () => {
    const tile = await cachedAv1(64, 64);
    const result = await avif(
      1,
      [
        av01Item(1, await cachedAv1(64, 64)),
        {
          id: 2,
          type: 'grid',
          data: gridPayload(1, 2, 128, 64),
          properties: [{ box: ispe(128, 64) }, { box: auxC(AVIF_ALPHA_URN) }],
        },
        av01Item(20, tile),
        av01Item(21, tile),
      ],
      [
        { type: 'dimg', from: 2, to: [20, 21] },
        { type: 'auxl', from: 2, to: [1] },
      ],
    );
    expect(result).toMatchObject({
      ok: false,
      detail: 'alpha grid size differs from the primary',
    });
  });

  it('control: an AVIF grid with a matching grid alpha is accepted', async () => {
    const tile = await cachedAv1(64, 64);
    const result = await avif(
      1,
      [
        {
          id: 1,
          type: 'grid',
          data: gridPayload(1, 2, 128, 64),
          properties: [{ box: ispe(128, 64) }],
        },
        {
          id: 2,
          type: 'grid',
          data: gridPayload(1, 2, 128, 64),
          properties: [{ box: ispe(128, 64) }, { box: auxC(AVIF_ALPHA_URN) }],
        },
        av01Item(10, tile),
        av01Item(11, tile),
        av01Item(20, tile),
        av01Item(21, tile),
      ],
      [
        { type: 'dimg', from: 1, to: [10, 11] },
        { type: 'dimg', from: 2, to: [20, 21] },
        { type: 'auxl', from: 2, to: [1] },
      ],
    );
    expect(result).toMatchObject({ ok: true, width: 128, height: 64, hasAlpha: true });
  });

  it('control: a sharp-encoded AVIF with alpha passes pre-flight', async () => {
    const encoded = await sharp({
      create: {
        width: 96,
        height: 64,
        channels: 4,
        background: { r: 9, g: 9, b: 9, alpha: 0.5 },
      },
    })
      .avif({ effort: 0 })
      .toBuffer();
    expect(await checkAvif(bufferReader(encoded))).toMatchObject({
      ok: true,
      width: 96,
      height: 64,
      hasAlpha: true,
    });
    expect(await preflight({ kind: 'buffer', buffer: encoded })).toMatchObject({
      ok: true,
      contentType: 'image/avif',
      pipeline: 'raster',
      width: 96,
      height: 64,
    });
  });
});
