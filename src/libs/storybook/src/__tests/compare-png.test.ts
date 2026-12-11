import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { comparePng } from '../visual/compare-png.js';

const solidPng = (
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): Buffer => {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i += 1) {
    png.data[i * 4] = rgba[0];
    png.data[i * 4 + 1] = rgba[1];
    png.data[i * 4 + 2] = rgba[2];
    png.data[i * 4 + 3] = rgba[3];
  }
  return PNG.sync.write(png);
};

/** A 100×100 black square with the top-left `patch`×`patch` pixels white. */
const patchedPng = (patch: number): Buffer => {
  const png = PNG.sync.read(solidPng(100, 100, [0, 0, 0, 255]));
  for (let y = 0; y < patch; y += 1) {
    for (let x = 0; x < patch; x += 1) {
      const i = (y * 100 + x) * 4;
      png.data[i] = 255;
      png.data[i + 1] = 255;
      png.data[i + 2] = 255;
    }
  }
  return PNG.sync.write(png);
};

describe('comparePng', () => {
  const black = solidPng(100, 100, [0, 0, 0, 255]);

  it('matches identical images', () => {
    const outcome = comparePng(black, solidPng(100, 100, [0, 0, 0, 255]));
    expect(outcome).toEqual({ kind: 'match', diffRatio: 0 });
  });

  it('tolerates differences at or below 1% of pixels', () => {
    // 10×10 = 100 differing pixels of 10,000 → exactly 1%.
    const outcome = comparePng(patchedPng(10), black);
    expect(outcome.kind).toBe('match');
  });

  it('fails above the tolerance and returns a diff image', () => {
    // 11×11 = 121 differing pixels → 1.21%.
    const outcome = comparePng(patchedPng(11), black);
    expect(outcome.kind).toBe('mismatch');
    if (outcome.kind === 'mismatch') {
      expect(outcome.diffRatio).toBeCloseTo(0.0121, 4);
      expect(outcome.maxDiffRatio).toBe(0.01);
      const diff = PNG.sync.read(outcome.diffPng);
      expect(diff.width).toBe(100);
      expect(diff.height).toBe(100);
    }
  });

  it('honors a custom maxDiffRatio', () => {
    const outcome = comparePng(patchedPng(11), black, { maxDiffRatio: 0.02 });
    expect(outcome.kind).toBe('match');
  });

  it('reports size mismatches without diffing', () => {
    const outcome = comparePng(solidPng(50, 100, [0, 0, 0, 255]), black);
    expect(outcome).toEqual({
      kind: 'size-mismatch',
      actualSize: [50, 100],
      baselineSize: [100, 100],
    });
  });
});
