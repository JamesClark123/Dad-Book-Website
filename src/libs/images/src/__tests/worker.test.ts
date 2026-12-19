/**
 * Decode/encode matrix for the image worker (T013b). Runs `processJob`
 * in-process (the pool's process isolation is covered by pool.test.ts and
 * the budget suite). Fixture provenance is documented in
 * `src/bmff/__tests/heif-preflight.test.ts`.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import libheif from 'libheif-js';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { TooTallForLadderError } from '../derivatives.js';
import { checkIco } from '../ico.js';
import { failureReply } from '../job-failures.js';
import { convertP3PixelExact } from '../p3.js';
import { bufferReader } from '../reader.js';
import { deltaE2000, type Rgb } from '../test-support/colour-diff.js';
import { buildBmpFrame, buildRawIco } from '../test-support/ico-tools.js';
import {
  insertChunksAfterIhdr,
  listPngChunks,
  pngChunk,
  tinyExifPayload,
} from '../test-support/png-tools.js';
import { twoPrimariesHeic, unreferencedGridHeic } from '../test-support/crafted-heif.js';
import {
  auxC,
  buildHeif,
  hevcItemData,
  hvcC,
  ispe,
} from '../test-support/heif-builder.js';
import {
  cachedEncode,
  makeSingleHeic,
  P3_NCLX,
  SRGB_NCLX,
} from '../test-support/heif-fixtures.js';
import { preflight } from '../preflight.js';
import type { DerivativeFile, ImageJob } from '../types.js';
import { processJob } from '../worker.js';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const SHARE_BACKGROUND = '#100d08';

const tempDirs: string[] = [];
afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

const runJob = async (
  bytes: Buffer,
  overrides: Partial<ImageJob>,
): Promise<{
  derivatives: readonly DerivativeFile[];
  width: number | null;
  height: number | null;
  byVariant: (variant: string) => DerivativeFile;
}> => {
  const jobDir = await mkdtemp(join(tmpdir(), 'tms-images-test-'));
  tempDirs.push(jobDir);
  const inputPath = join(jobDir, 'input');
  await writeFile(inputPath, bytes);
  const output = await processJob({
    photoId: 'test-photo',
    jobDir,
    inputPath,
    pipeline: 'raster',
    contentType: 'image/jpeg',
    convertP3: false,
    shareBackground: SHARE_BACKGROUND,
    ...overrides,
  });
  return {
    ...output,
    byVariant: (variant) => {
      const found = output.derivatives.find((d) => d.variant === variant);
      if (found === undefined) {
        throw new Error(`no ${variant} derivative`);
      }
      return found;
    },
  };
};

/** Average RGB of a patch, from any sharp-decodable derivative. */
const patchAverage = async (
  path: string,
  box: { left: number; top: number; width: number; height: number },
): Promise<Rgb> => {
  const { data, info } = await sharp(path)
    .extract(box)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let r = 0;
  let g = 0;
  let b = 0;
  const pixels = info.width * info.height;
  for (let i = 0; i < pixels; i += 1) {
    r += data[i * info.channels] ?? 0;
    g += data[i * info.channels + 1] ?? 0;
    b += data[i * info.channels + 2] ?? 0;
  }
  return [r / pixels, g / pixels, b / pixels];
};

const decodeHeifRgba = async (
  bytes: Buffer,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> => {
  const images = new libheif.HeifDecoder().decode(bytes);
  const image = images[0];
  if (image === undefined) {
    throw new Error('no image');
  }
  const width = image.get_width();
  const height = image.get_height();
  const data = new Uint8ClampedArray(width * height * 4);
  const ok = await new Promise<boolean>((resolve) =>
    image.display({ data, width, height }, (result) => resolve(result !== null)),
  );
  image.free();
  if (!ok) {
    throw new Error('decode failed');
  }
  return { data, width, height };
};

const scanForExif = (bytes: Buffer): boolean =>
  bytes.includes(Buffer.from('Exif\0\0')) ||
  bytes.includes(Buffer.from('Exif\0', 'latin1'));

describe('real iPhone portrait HEIC (Display P3, EXIF + GPS)', () => {
  it('comes out upright, stripped of EXIF/GPS, and colour-converted within ΔE2000 ≤ 2', {
    timeout: 300_000,
  }, async () => {
    const heic = await readFile(join(FIXTURES, 'iphone-portrait.heic'));
    const job = await runJob(heic, {
      pipeline: 'heic',
      contentType: 'image/heic',
      convertP3: true,
    });

    // Upright: libheif applied the HEIF transformations; no EXIF re-rotation.
    expect(job.width).toBe(3024);
    expect(job.height).toBe(4032);
    const jpeg = job.byVariant('jpeg1440');
    expect(jpeg.width).toBe(1440);
    expect(jpeg.height).toBe(1920);

    // No GPS/EXIF in any variant, by raw scan (the original keeps its bytes).
    for (const derivative of job.derivatives) {
      if (derivative.variant === 'original') {
        continue;
      }
      const bytes = await readFile(derivative.path);
      expect(scanForExif(bytes), `${derivative.variant} carries EXIF`).toBe(false);
      expect(bytes.includes(Buffer.from('GPS', 'latin1'))).toBe(false);
    }
    // The private original is byte-identical (it still has its location data).
    expect(await readFile(job.byVariant('original').path)).toEqual(heic);

    // Colour: a center patch of jpeg1440 matches the reference render
    // (libheif RGBA + exact P3→sRGB per pixel) within ΔE2000 ≤ 2.
    const reference = await decodeHeifRgba(heic);
    const cx = Math.floor(reference.width / 2);
    const cy = Math.floor(reference.height / 2);
    let refR = 0;
    let refG = 0;
    let refB = 0;
    const patch = 40;
    for (let y = 0; y < patch; y += 1) {
      for (let x = 0; x < patch; x += 1) {
        const i = ((cy + y) * reference.width + cx + x) * 4;
        const exact = convertP3PixelExact([
          reference.data[i] ?? 0,
          reference.data[i + 1] ?? 0,
          reference.data[i + 2] ?? 0,
        ]);
        refR += exact[0];
        refG += exact[1];
        refB += exact[2];
      }
    }
    const referenceRgb: Rgb = [refR / patch ** 2, refG / patch ** 2, refB / patch ** 2];
    const scale = jpeg.width / reference.width;
    const actual = await patchAverage(jpeg.path, {
      left: Math.floor(cx * scale),
      top: Math.floor(cy * scale),
      width: Math.ceil(patch * scale),
      height: Math.ceil(patch * scale),
    });
    expect(deltaE2000(referenceRgb, actual)).toBeLessThanOrEqual(2);
  });
});

describe('colour swatches', () => {
  const swatchPng = async (rgb: Rgb): Promise<Buffer> =>
    sharp({
      create: {
        width: 400,
        height: 400,
        channels: 3,
        background: { r: rgb[0], g: rgb[1], b: rgb[2] },
      },
    })
      .png()
      .toBuffer();

  it('a Display P3 swatch HEIC converts to its expected sRGB value (ΔE2000 ≤ 2)', {
    timeout: 120_000,
  }, async () => {
    const p3Value: Rgb = [230, 80, 60];
    const heic = await makeSingleHeic({
      width: 400,
      height: 400,
      pngInput: await swatchPng(p3Value),
      colr: P3_NCLX,
    });
    const job = await runJob(heic, {
      pipeline: 'heic',
      contentType: 'image/heic',
      convertP3: true,
    });
    const expected = convertP3PixelExact(p3Value);
    const actual = await patchAverage(job.byVariant('w320').path, {
      left: 100,
      top: 100,
      width: 50,
      height: 50,
    });
    expect(deltaE2000(expected, actual)).toBeLessThanOrEqual(2);
  });

  it('an sRGB HEIC passes through unchanged (ΔE2000 ≤ 2)', {
    timeout: 120_000,
  }, async () => {
    const value: Rgb = [60, 120, 180];
    const heic = await makeSingleHeic({
      width: 400,
      height: 400,
      pngInput: await swatchPng(value),
      colr: SRGB_NCLX,
    });
    const job = await runJob(heic, {
      pipeline: 'heic',
      contentType: 'image/heic',
      convertP3: false,
    });
    const actual = await patchAverage(job.byVariant('w320').path, {
      left: 100,
      top: 100,
      width: 50,
      height: 50,
    });
    expect(deltaE2000(value, actual)).toBeLessThanOrEqual(2);
  });
});

describe('ICO rebuild (research R8 step 7)', () => {
  it('a PNG frame carrying eXIf + tEXt is re-encoded with no ancillary chunk', async () => {
    const basePng = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 10, g: 200, b: 30, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const taintedPng = insertChunksAfterIhdr(basePng, [
      pngChunk('eXIf', tinyExifPayload()),
      pngChunk('tEXt', Buffer.from('Comment\0secret location', 'latin1')),
    ]);
    const ico = buildRawIco([{ dirWidth: 32, dirHeight: 32, bytes: taintedPng }]);
    const job = await runJob(ico, { pipeline: 'ico', contentType: 'image/x-icon' });

    expect(job.width).toBeNull();
    expect(job.height).toBeNull();
    const icon = job.byVariant('icon');
    const iconBytes = await readFile(icon.path);
    const checked = await checkIco(bufferReader(iconBytes));
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      const frame = checked.frames[0];
      expect(frame?.kind).toBe('png');
      if (frame !== undefined) {
        const framePng = iconBytes.subarray(frame.offset, frame.offset + frame.size);
        const chunks = listPngChunks(framePng);
        expect(chunks).not.toContain('eXIf');
        expect(chunks).not.toContain('tEXt');
        expect(chunks[0]).toBe('IHDR');
      }
    }
    expect(iconBytes.includes(Buffer.from('secret location', 'latin1'))).toBe(false);
  });

  it('a BMP-frame ICO is rebuilt from pixels as a fresh PNG frame', async () => {
    const bmp = buildBmpFrame({
      width: 16,
      height: 16,
      bitCount: 32,
      pixel: (x) => (x < 8 ? [255, 0, 0, 255] : [0, 0, 255, 64]),
    });
    const ico = buildRawIco([{ dirWidth: 16, dirHeight: 16, bytes: bmp }]);
    const job = await runJob(ico, { pipeline: 'ico', contentType: 'image/x-icon' });
    const iconBytes = await readFile(job.byVariant('icon').path);
    expect(iconBytes.includes(bmp.subarray(40, 104))).toBe(false); // not a byte copy
    const checked = await checkIco(bufferReader(iconBytes));
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.frames[0]?.kind).toBe('png');
      const frame = checked.frames[0];
      if (frame !== undefined) {
        const { data, info } = await sharp(
          iconBytes.subarray(frame.offset, frame.offset + frame.size),
        )
          .raw()
          .toBuffer({ resolveWithObject: true });
        expect([data[0], data[1], data[2], data[3]]).toEqual([255, 0, 0, 255]);
        const right = 8 * info.channels; // pixel (8, 0): the blue half

        expect([data[right], data[right + 1], data[right + 2], data[right + 3]]).toEqual([
          0, 0, 255, 64,
        ]);
      }
    }
  });
});

describe('raster pipeline (sharp)', () => {
  it('a 4000×300 image rotated 90° by EXIF measures 300 wide', async () => {
    const jpeg = await sharp({
      create: {
        width: 4000,
        height: 300,
        channels: 3,
        background: { r: 80, g: 80, b: 80 },
      },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const job = await runJob(jpeg, { pipeline: 'raster', contentType: 'image/jpeg' });
    expect(job.width).toBe(300);
    expect(job.height).toBe(4000);
    const w320 = job.byVariant('w320');
    expect(w320.width).toBe(300);
    // EXIF orientation never survives into derivatives.
    expect(scanForExif(await readFile(w320.path))).toBe(false);
  });

  it('a 180×180 PNG is accepted with w320 at 180 px and no share image', async () => {
    const png = await sharp({
      create: { width: 180, height: 180, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    const job = await runJob(png, { pipeline: 'raster', contentType: 'image/png' });
    expect(job.byVariant('w320')).toMatchObject({ width: 180, height: 180 });
    expect(job.derivatives.some((d) => d.variant === 'share')).toBe(false);
    expect(job.derivatives.some((d) => d.variant === 'w640')).toBe(false);
  });

  it("a 2:3 source's share image contains the whole picture, letterboxed on the caller's background", async () => {
    const png = await sharp({
      create: {
        width: 640,
        height: 960,
        channels: 3,
        background: { r: 200, g: 200, b: 200 },
      },
    })
      .png()
      .toBuffer();
    const job = await runJob(png, { pipeline: 'raster', contentType: 'image/png' });
    const share = job.byVariant('share');
    expect(share.width).toBe(1200);
    expect(share.height).toBe(630);
    // Letterbox bars at the sides are the background; the center is content.
    const bar = await patchAverage(share.path, {
      left: 10,
      top: 300,
      width: 20,
      height: 20,
    });
    const content = await patchAverage(share.path, {
      left: 590,
      top: 300,
      width: 20,
      height: 20,
    });
    expect(deltaE2000(bar, [16, 13, 8])).toBeLessThanOrEqual(5); // #100d08
    expect(deltaE2000(content, [200, 200, 200])).toBeLessThanOrEqual(3);
    // Content aspect preserved: 630 tall → 420 wide, centered.
    const edge = await patchAverage(share.path, {
      left: 370,
      top: 300,
      width: 10,
      height: 10,
    });
    expect(deltaE2000(edge, [16, 13, 8])).toBeLessThanOrEqual(5);
  });

  it('emits the full ladder with content hashes and sizes', async () => {
    const jpeg = await sharp({
      create: {
        width: 2500,
        height: 1000,
        channels: 3,
        background: { r: 9, g: 9, b: 9 },
      },
    })
      .jpeg()
      .toBuffer();
    const job = await runJob(jpeg, { pipeline: 'raster', contentType: 'image/jpeg' });
    expect(job.derivatives.map((d) => d.variant)).toEqual([
      'original',
      'w320',
      'w640',
      'w960',
      'w1440',
      'w2048',
      'jpeg1440',
      'share',
    ]);
    for (const derivative of job.derivatives) {
      expect(derivative.sizeBytes).toBeGreaterThan(0);
      expect(derivative.contentHash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(job.byVariant('w640').contentType).toBe('image/webp');
    expect(job.byVariant('jpeg1440').contentType).toBe('image/jpeg');
  });
});

describe('the HEIC primary and the decode backstop (PR review)', () => {
  const heicJob = { pipeline: 'heic', contentType: 'image/heic' } as const;

  it('decodes the pitm primary, not the decoder’s first image', {
    timeout: 120_000,
  }, async () => {
    // images[0] is an unreferenced 1536×1536 grid; the primary is one tile.
    const job = await runJob(await unreferencedGridHeic(3), heicJob);
    expect(job.width).toBe(512);
    expect(job.height).toBe(512);
  });

  it('without the accepted size in the job, re-runs the pre-flight and refuses what it refuses', async () => {
    await expect(runJob(await twoPrimariesHeic(3), heicJob)).rejects.toThrow(
      /HEIF failed re-validation: duplicate pitm box/,
    );
  });

  it('refuses, before decoding, a primary larger than the size the pre-flight accepted', async () => {
    // What the old last-wins walker accepted for this file: the 512×512 tile.
    await expect(
      runJob(await twoPrimariesHeic(3), {
        ...heicJob,
        accepted: { width: 512, height: 512, hasAlpha: false },
      }),
    ).rejects.toThrow(
      'the primary image is 1536×1536 but the pre-flight accepted 512×512',
    );
  });

  it('refuses, before decoding, an alpha plane the pre-flight did not accept', async () => {
    const heic = await makeSingleHeic({ width: 64, height: 64, alpha: true });
    await expect(
      runJob(heic, { ...heicJob, accepted: { width: 64, height: 64, hasAlpha: false } }),
    ).rejects.toThrow(
      'libheif found an alpha plane on the primary that the pre-flight did not accept',
    );
  });

  it('refuses when the pre-flight accepted an alpha libheif does not find', async () => {
    const heic = await makeSingleHeic({ width: 64, height: 64 });
    await expect(
      runJob(heic, { ...heicJob, accepted: { width: 64, height: 64, hasAlpha: true } }),
    ).rejects.toThrow(
      'the pre-flight accepted an alpha plane that libheif does not find on the primary',
    );
  });

  it('agrees with libheif that an AVC-URN auxiliary is alpha, and decodes it', async () => {
    const picture = await cachedEncode({ width: 64, height: 64, fill: '#808080' });
    const heic = buildHeif({
      primary: 1,
      items: [
        {
          id: 1,
          type: 'hvc1',
          data: hevcItemData(picture),
          properties: [{ box: hvcC(picture) }, { box: ispe(64, 64) }],
        },
        {
          id: 2,
          type: 'hvc1',
          data: hevcItemData(picture),
          properties: [
            { box: hvcC(picture) },
            { box: ispe(64, 64) },
            { box: auxC('urn:mpeg:avc:2015:auxid:1') },
          ],
        },
      ],
      references: [{ type: 'auxl', from: 2, to: [1] }],
    });
    const checked = await preflight({ kind: 'buffer', buffer: heic });
    expect(checked).toMatchObject({ ok: true, hasAlpha: true });
    const job = await runJob(heic, heicJob); // the worker re-runs the pre-flight
    expect(job.width).toBe(64);
  });

  it('decodes when the job’s accepted size matches', { timeout: 120_000 }, async () => {
    const heic = await makeSingleHeic({ width: 400, height: 300, colr: SRGB_NCLX });
    const job = await runJob(heic, {
      ...heicJob,
      accepted: { width: 400, height: 300, hasAlpha: false },
    });
    expect(job.width).toBe(400);
  });
});

describe('raster limits', () => {
  it('fails a source too tall for any WebP rung before decoding it', async () => {
    const png = await sharp({
      create: {
        width: 100,
        height: 40_000,
        channels: 3,
        background: { r: 5, g: 5, b: 5 },
      },
    })
      .png()
      .toBuffer();
    await expect(runJob(png, { contentType: 'image/png' })).rejects.toThrow(
      /too tall for the derivative ladder/,
    );
  });

  it('fails a 1000×20000 source as too-tall before decoding, not at the w960 WebP encode', async () => {
    const png = await sharp({
      create: {
        width: 1000,
        height: 20_000,
        channels: 3,
        background: { r: 5, g: 5, b: 5 },
      },
    })
      .png()
      .toBuffer();
    const error = await runJob(png, { contentType: 'image/png' }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(TooTallForLadderError);
    expect(failureReply(error)).toMatchObject({ error: { kind: 'too-tall' } });
  });

  it('processes an AVIF through sharp', async () => {
    const avif = await sharp({
      create: { width: 400, height: 200, channels: 3, background: { r: 9, g: 99, b: 9 } },
    })
      .avif({ effort: 0 })
      .toBuffer();
    const job = await runJob(avif, { contentType: 'image/avif' });
    expect(job.byVariant('w320')).toMatchObject({ width: 320, height: 160 });
  });
});
