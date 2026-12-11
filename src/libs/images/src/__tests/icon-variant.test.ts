import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
// The barrel is the package's public surface; importing through it keeps it
// covered and honest.
import {
  bufferReader,
  fileReader,
  generateIconPng,
  ImageJobError,
  type PositionalReader,
} from '../index.js';
// The worker module is deliberately NOT on the barrel: importing it loads
// WASM libheif, which belongs in the child process only.
import { processJob } from '../worker.js';

const tempDirs: string[] = [];
afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('generateIconPng (the lazy raster icon variant)', () => {
  it('center-crops to a 64×64 PNG with a content hash, from derivative bytes', async () => {
    const w320 = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 3,
        background: { r: 10, g: 200, b: 50 },
      },
    })
      .webp()
      .toBuffer();
    const icon = await generateIconPng(w320);
    expect(icon).toMatchObject({ width: 64, height: 64, contentType: 'image/png' });
    expect(icon.contentHash).toMatch(/^[0-9a-f]{64}$/);
    const meta = await sharp(icon.bytes).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(64);
    expect(meta.height).toBe(64);
  });
});

describe('readers', () => {
  it('bufferReader refuses out-of-range reads', async () => {
    const reader = bufferReader(Buffer.from('0123456789'));
    expect(reader.size).toBe(10);
    await expect(reader.read(8, 4)).rejects.toThrowError(RangeError);
    await expect(reader.read(-1, 2)).rejects.toThrowError(RangeError);
    expect((await reader.read(2, 3)).toString()).toBe('234');
  });

  it('fileReader reads by position, refuses out-of-range, and disposes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tms-reader-'));
    tempDirs.push(dir);
    const path = join(dir, 'f');
    await writeFile(path, 'hello world');
    const reader = await fileReader(path, 11);
    expect((await reader.read(6, 5)).toString()).toBe('world');
    await expect(reader.read(6, 6)).rejects.toThrowError(RangeError);
    await reader.dispose();
  });

  it('fileReader surfaces truncation as a RangeError', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tms-reader-'));
    tempDirs.push(dir);
    const path = join(dir, 'short');
    await writeFile(path, 'abc');
    // Declared size larger than the file: reads past the end must not hang.
    const reader = await fileReader(path, 10);
    await expect(reader.read(0, 10)).rejects.toThrowError(/truncated/);
    await reader.dispose();
  });
});

describe('worker error paths', () => {
  const jobAt = async (bytes: Buffer) => {
    const jobDir = await mkdtemp(join(tmpdir(), 'tms-worker-err-'));
    tempDirs.push(jobDir);
    const inputPath = join(jobDir, 'input');
    await writeFile(inputPath, bytes);
    return { jobDir, inputPath };
  };

  it('a HEIC libheif cannot parse rejects (the pool maps it to decode-failed)', async () => {
    const { jobDir, inputPath } = await jobAt(Buffer.alloc(64, 7));
    await expect(
      processJob({
        photoId: 'x',
        jobDir,
        inputPath,
        pipeline: 'heic',
        contentType: 'image/heic',
        convertP3: false,
        shareBackground: '#000000',
        // Past the worker's own re-validation, so libheif itself sees it.
        accepted: { width: 64, height: 64, hasAlpha: false },
      }),
    ).rejects.toThrowError(/libheif/);
  });

  it('an ICO that no longer passes re-validation rejects', async () => {
    const { jobDir, inputPath } = await jobAt(Buffer.from([0, 0, 1, 0, 1, 0]));
    await expect(
      processJob({
        photoId: 'x',
        jobDir,
        inputPath,
        pipeline: 'ico',
        contentType: 'image/x-icon',
        convertP3: false,
        shareBackground: '#000000',
      }),
    ).rejects.toThrowError(/re-validation/);
  });

  it('a corrupt raster rejects through sharp', async () => {
    const { jobDir, inputPath } = await jobAt(
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(32, 9)]),
    );
    await expect(
      processJob({
        photoId: 'x',
        jobDir,
        inputPath,
        pipeline: 'raster',
        contentType: 'image/jpeg',
        convertP3: false,
        shareBackground: '#000000',
      }),
    ).rejects.toThrow();
  });

  it('ImageJobError is exported through the barrel', () => {
    expect(new ImageJobError('interrupted', 'x').kind).toBe('interrupted');
  });

  it('the PositionalReader type round-trips through the barrel', async () => {
    const reader: PositionalReader = bufferReader(Buffer.from('abc'));
    expect(reader.size).toBe(3);
  });
});
