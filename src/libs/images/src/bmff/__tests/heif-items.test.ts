/**
 * Bounded pre-flight work (PR review): the reviewer's two slow files — an
 * 18 MB `auxC` behind thousands of `auxl` references, and an alpha grid
 * referenced thousands of times — now cost one alpha check and a 256-byte
 * `auxC` read, through the production file-reader path.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { preflight } from '../../preflight.js';
import {
  ALPHA_URN,
  type BuildItem,
  type BuildReference,
  buildHeif,
  fullBox,
  gridPayload,
  hevcItemData,
  hvcC,
  ispe,
} from '../../test-support/heif-builder.js';
import { cachedEncode } from '../../test-support/heif-fixtures.js';

const dirs: string[] = [];
afterAll(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))));

const preflightFile = async (bytes: Buffer) => {
  const dir = await mkdtemp(join(tmpdir(), 'tms-bounds-'));
  dirs.push(dir);
  const path = join(dir, 'input');
  await writeFile(path, bytes);
  return preflight({ kind: 'file', path, sizeBytes: bytes.length });
};

const repeatedAuxl = (from: number, to: number, count: number): BuildReference[] =>
  Array.from({ length: count }, () => ({ type: 'auxl', from, to: [to] }));

describe('pre-flight work is bounded', () => {
  it('a 4 MB auxC behind 5,000 auxl references is read once, 256 bytes of it', async () => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const hugeAuxC = fullBox(
      'auxC',
      0,
      0,
      Buffer.from(`${ALPHA_URN}\0`, 'latin1'),
      Buffer.alloc(4 * 1024 * 1024),
    );
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [{ box: hvcC(tile) }, { box: ispe(64, 64) }],
        },
        {
          id: 2,
          type: 'hvc1',
          data: hevcItemData(tile),
          properties: [{ box: hvcC(tile) }, { box: ispe(64, 64) }, { box: hugeAuxC }],
        },
      ],
      references: repeatedAuxl(2, 1, 5000),
    });
    const result = await preflightFile(file);
    expect(result).toMatchObject({ ok: true, width: 64 });
    if (result.ok) {
      // Far less than the auxC alone: it was never read whole.
      expect(result.workCount).toBeLessThan(file.length / 4);
    }
  });

  it('an alpha grid referenced 3,000 times is checked once', async () => {
    const tile = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const tileItem = (id: number): BuildItem => ({
      id,
      type: 'hvc1',
      data: hevcItemData(tile),
      properties: [{ box: hvcC(tile) }, { box: ispe(64, 64) }],
    });
    const tileIds = Array.from({ length: 16 }, (_, i) => 10 + i);
    const alphaTileIds = Array.from({ length: 16 }, (_, i) => 500 + i);
    const file = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'grid',
          data: gridPayload(4, 4, 256, 256),
          storage: 'idat',
          properties: [{ box: ispe(256, 256) }],
        },
        {
          id: 5,
          type: 'grid',
          data: gridPayload(4, 4, 256, 256),
          storage: 'idat',
          properties: [
            { box: ispe(256, 256) },
            { box: fullBox('auxC', 0, 0, Buffer.from(`${ALPHA_URN}\0`, 'latin1')) },
          ],
        },
        ...tileIds.map(tileItem),
        ...alphaTileIds.map(tileItem),
      ],
      references: [
        { type: 'dimg', from: 1, to: tileIds },
        { type: 'dimg', from: 5, to: alphaTileIds },
        ...repeatedAuxl(5, 1, 3000),
      ],
    });
    const result = await preflightFile(file);
    expect(result).toMatchObject({ ok: true, width: 256 });
    if (result.ok) {
      // Checked once: re-checking the 16 alpha tiles per reference would
      // read their hvcC/ispe 3,000 times over (megabytes on a 49 KB file).
      expect(result.workCount).toBeLessThan(2 * file.length);
    }
  });
});
