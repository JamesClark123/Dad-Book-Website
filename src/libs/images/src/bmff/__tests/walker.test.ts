/**
 * The walker must see what libheif sees (PR review): duplicate structural
 * boxes and duplicate item ids are refused (libheif keeps the first, a map
 * keeps the last), and structural boxes count only under their proper
 * parent. The two crafted files from the review are rebuilt from a real
 * iPhone tile (`test-support/crafted-heif.ts`); `worker.test.ts` proves the
 * worker's backstop on the same files.
 */

import libheif from 'libheif-js';
import { describe, expect, it } from 'vitest';
import { bufferReader } from '../../reader.js';
import {
  twoPrimariesHeic,
  unreferencedGridHeic,
} from '../../test-support/crafted-heif.js';
import {
  box,
  buildHeif,
  fullBox,
  gridPayload,
  ispe,
} from '../../test-support/heif-builder.js';
import { makeSingleHeic } from '../../test-support/heif-fixtures.js';
import { WalkerRefusalError } from '../bit-reader.js';
import { checkHeif } from '../heif-preflight.js';
import { countingReader, READ_BUDGET_SLACK_BYTES, walkHeif } from '../walker.js';

const check = async (file: Buffer) => checkHeif(bufferReader(file));

const u16 = (value: number): Buffer => {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
};

const u32 = (value: number): Buffer => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};

const ftyp = box(
  'ftyp',
  Buffer.from('heic', 'latin1'),
  Buffer.alloc(4),
  Buffer.from('heicmif1', 'latin1'),
);

const expectRefused = async (file: Buffer, detail: RegExp): Promise<void> => {
  const result = await check(file);
  expect(result).toMatchObject({ ok: false, kind: 'invalid' });
  if (!result.ok) {
    expect(result.detail ?? '').toMatch(detail);
  }
};

/** libheif's view of a file: each top-level image's size and primary flag. */
const libheifImages = (file: Buffer) =>
  new libheif.HeifDecoder().decode(file).map((image) => {
    const view = {
      width: image.get_width(),
      height: image.get_height(),
      primary: image.is_primary(),
    };
    image.free();
    return view;
  });

describe('the review’s crafted files, built from a real iPhone tile', () => {
  it('two pitm boxes: libheif takes the first (the grid), so pre-flight refuses the file', async () => {
    const file = await twoPrimariesHeic(3);
    expect(libheifImages(file).find((image) => image.primary)).toMatchObject({
      width: 1536,
      height: 1536,
    });
    await expectRefused(file, /duplicate pitm box/);
  });

  it('an unreferenced grid ahead of a small primary: pre-flight accepts the primary’s size', async () => {
    const file = await unreferencedGridHeic(3);
    // The decoder lists the big grid first; the primary is the small tile.
    const images = libheifImages(file);
    expect(images[0]).toEqual({ width: 1536, height: 1536, primary: false });
    expect(images.filter((image) => image.primary)).toEqual([
      { width: 512, height: 512, primary: true },
    ]);
    expect(await check(file)).toMatchObject({ ok: true, width: 512, height: 512 });
  });
});

describe('duplicate and misplaced structural boxes', () => {
  it.each([
    ['iinf', fullBox('iinf', 0, 0, u16(0))],
    ['iloc', fullBox('iloc', 1, 0, Buffer.from([0x44, 0]), u16(0))],
    ['iref', fullBox('iref', 0, 0)],
    ['iprp', box('iprp')],
    ['idat', box('idat')],
  ])('a second %s in meta is refused', async (type, extra) => {
    // A grid in idat with one tile, so every structural box is present once.
    const file = buildHeif({
      primary: 1,
      items: [
        { id: 1, type: 'grid', data: gridPayload(1, 1, 8, 8), storage: 'idat' },
        { id: 2, type: 'hvc1', data: Buffer.alloc(4) },
      ],
      references: [{ type: 'dimg', from: 1, to: [2] }],
      extraMetaBoxes: [extra],
    });
    await expectRefused(file, new RegExp(`duplicate ${type} box`));
  });

  it('a second top-level meta is refused', async () => {
    const file = buildHeif({
      primary: 1,
      items: [{ id: 1, type: 'hvc1', data: Buffer.alloc(4) }],
      extraTopLevelBoxes: [fullBox('meta', 0, 0, fullBox('pitm', 0, 0, u16(9)))],
    });
    await expectRefused(file, /duplicate meta box/);
  });

  it('a second ipco or ipma inside iprp is refused', async () => {
    for (const type of ['ipco', 'ipma']) {
      const iprp = box('iprp', box('ipco'), fullBox('ipma', 0, 0, u32(0)), box(type));
      const meta = fullBox('meta', 0, 0, iprp);
      await expectRefused(Buffer.concat([ftyp, meta]), new RegExp(`duplicate ${type}`));
    }
  });

  it.each([
    [
      'ipco at top level',
      Buffer.concat([ftyp, box('ipco')]),
      /ipco box misplaced under top/,
    ],
    [
      'iloc inside iprp',
      Buffer.concat([ftyp, fullBox('meta', 0, 0, box('iprp', fullBox('iloc', 1, 0)))]),
      /iloc box misplaced under iprp/,
    ],
    [
      'pitm inside iinf',
      Buffer.concat([
        ftyp,
        fullBox(
          'meta',
          0,
          0,
          fullBox('iinf', 0, 0, u16(0), fullBox('pitm', 0, 0, u16(1))),
        ),
      ]),
      /pitm box misplaced under iinf/,
    ],
  ])('%s is refused', async (_label, file, detail) => {
    await expectRefused(file, detail);
  });

  it('boxes inside ipco and iref are properties and references, never structure', async () => {
    // A property box that happens to be called "meta" is just a property.
    const file = await makeSingleHeic({ width: 64, height: 64 });
    const meta = await walkHeif(bufferReader(file));
    expect(meta.properties.length).toBeGreaterThan(0);
    const odd = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: Buffer.alloc(4),
          properties: [{ box: fullBox('meta', 0, 0) }, { box: ispe(8, 8) }],
        },
      ],
    });
    const walked = await walkHeif(bufferReader(odd));
    expect(walked.properties.map((property) => property.type)).toEqual(['meta', 'ispe']);
  });
});

describe('duplicate item ids', () => {
  const metaWith = (...children: Buffer[]) =>
    Buffer.concat([ftyp, fullBox('meta', 0, 0, ...children)]);

  it('an item declared twice in iinf is refused', async () => {
    const file = buildHeif({
      primary: 1,
      items: [
        { id: 1, type: 'hvc1', data: Buffer.alloc(4) },
        { id: 1, type: 'grid', data: Buffer.alloc(8) },
      ],
    });
    await expectRefused(file, /item 1 appears twice in infe/);
  });

  it('an item located twice in iloc is refused', async () => {
    const entry = Buffer.concat([u16(1), u16(0), u16(0), u16(0)]); // no extents
    const iloc = fullBox('iloc', 1, 0, Buffer.from([0x44, 0x00]), u16(2), entry, entry);
    await expect(walkHeif(bufferReader(metaWith(iloc)))).rejects.toThrow(
      /item 1 appears twice in iloc/,
    );
  });

  it('an item associated twice in ipma is refused', async () => {
    const entry = Buffer.concat([u16(1), Buffer.from([1, 0x81])]);
    const ipma = fullBox('ipma', 0, 0, u32(2), entry, entry);
    const iprp = box('iprp', box('ipco', ispe(8, 8)), ipma);
    await expect(walkHeif(bufferReader(metaWith(iprp)))).rejects.toThrow(
      /item 1 appears twice in ipma/,
    );
  });
});

describe('the read budget', () => {
  it('refuses once reads exceed twice the file size plus the slack', async () => {
    const reader = countingReader(bufferReader(Buffer.alloc(1 << 20)), {
      boxes: 0,
      bytesRead: 0,
    });
    const allowed = 2 * (1 << 20) + READ_BUDGET_SLACK_BYTES;
    let read = 0;
    let refusal: unknown = null;
    while (refusal === null && read <= allowed + (1 << 20)) {
      try {
        await reader.read(0, 1 << 20);
        read += 1 << 20;
      } catch (error) {
        refusal = error;
      }
    }
    expect(refusal).toBeInstanceOf(WalkerRefusalError);
    expect(read).toBeGreaterThan(allowed - (1 << 20));
    expect(read).toBeLessThanOrEqual(allowed);
  });
});
