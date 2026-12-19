/**
 * The ladder encoder decodes its source once (PR review: it used to decode
 * the full-size source once per rung) and derives every rung from a
 * ≤ 2048-px intermediate.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { TooTallForLadderError } from '../derivatives.js';
import { emitRasterDerivatives, type RasterSource } from '../raster-derivatives.js';
import type { ImageJob } from '../types.js';

const dirs: string[] = [];
afterAll(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))));

const jobFor = async (): Promise<ImageJob> => {
  const jobDir = await mkdtemp(join(tmpdir(), 'tms-ladder-'));
  dirs.push(jobDir);
  const inputPath = join(jobDir, 'input');
  await writeFile(inputPath, 'original bytes');
  return {
    photoId: 'ladder',
    jobDir,
    inputPath,
    pipeline: 'raster',
    contentType: 'image/png',
    convertP3: false,
    shareBackground: '#100d08',
  };
};

describe('emitRasterDerivatives', () => {
  it('decodes the source once for the whole ladder, then frees it before encoding', async () => {
    const png = await sharp({
      create: {
        width: 3000,
        height: 2000,
        channels: 3,
        background: { r: 9, g: 9, b: 9 },
      },
    })
      .png()
      .toBuffer();
    const make = vi.fn(() => sharp(png));
    const source: RasterSource = { make, width: 3000, height: 2000 };
    const afterDecode = vi.fn();

    const derivatives = await emitRasterDerivatives(source, await jobFor(), afterDecode);

    expect(make).toHaveBeenCalledTimes(1);
    expect(afterDecode).toHaveBeenCalledTimes(1);
    expect(derivatives.map((d) => [d.variant, d.width, d.height])).toEqual([
      ['original', 3000, 2000],
      ['w320', 320, 213],
      ['w640', 640, 427],
      ['w960', 960, 640],
      ['w1440', 1440, 960],
      ['w2048', 2048, 1365],
      ['jpeg1440', 1440, 960],
      ['share', 1200, 630],
    ]);
  });

  it.each([
    [1000, 20_000], // the w960 rung would be 19,200 px tall (used to fail at the WebP encode)
    [1000, 40_000],
  ])(
    'refuses a %i×%i source as too tall for the ladder, without decoding',
    async (width, height) => {
      const make = vi.fn(() => sharp(Buffer.alloc(0)));
      const source: RasterSource = { make, width, height };
      const refusal = emitRasterDerivatives(source, await jobFor());
      await expect(refusal).rejects.toBeInstanceOf(TooTallForLadderError);
      await expect(refusal).rejects.toThrow(/widest WebP rung would be \d+ px tall/);
      expect(make).not.toHaveBeenCalled();
    },
  );
});
