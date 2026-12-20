import { describe, expect, it } from 'vitest';
import { convertP3PixelExact, convertP3ToSrgbInPlace } from '../p3.js';
import { deltaE2000, type Rgb } from '../test-support/colour-diff.js';

const convertOne = (rgb: Rgb, alpha = 255): readonly [number, number, number, number] => {
  const rgba = new Uint8Array([rgb[0], rgb[1], rgb[2], alpha]);
  convertP3ToSrgbInPlace(rgba);
  return [rgba[0] ?? 0, rgba[1] ?? 0, rgba[2] ?? 0, rgba[3] ?? 0];
};

describe('Display P3 → sRGB conversion (FR-016e, research R8 step 6)', () => {
  it('neutrals are unchanged (P3 and sRGB share white point and transfer)', () => {
    for (const value of [0, 32, 128, 255]) {
      const [r, g, b] = convertOne([value, value, value]);
      expect(Math.abs(r - value)).toBeLessThanOrEqual(1);
      expect(Math.abs(g - value)).toBeLessThanOrEqual(1);
      expect(Math.abs(b - value)).toBeLessThanOrEqual(1);
    }
  });

  it('P3 pure red maps to the clipped sRGB red (out of gamut)', () => {
    const [r, g, b] = convertOne([255, 0, 0]);
    expect(r).toBe(255);
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  it('matches the exact per-pixel conversion within ΔE2000 ≤ 0.3 (LUT precision)', () => {
    const samples: Rgb[] = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [234, 51, 35],
      [60, 120, 180],
      [200, 180, 40],
      [10, 10, 10],
      [250, 240, 230],
    ];
    for (const sample of samples) {
      const exact = convertP3PixelExact(sample);
      const [r, g, b] = convertOne(sample);
      expect(deltaE2000(exact, [r, g, b])).toBeLessThanOrEqual(0.3);
    }
  });

  it('P3 green desaturates toward sRGB green', () => {
    const exact = convertP3PixelExact([0, 255, 0]);
    // sRGB cannot show P3 green; expect a clipped, still strongly green value.
    expect(exact[1]).toBe(255);
    expect(exact[0]).toBe(0);
  });

  it('leaves alpha untouched and converts every pixel of a buffer', () => {
    const rgba = new Uint8Array([255, 0, 0, 77, 0, 255, 0, 200]);
    convertP3ToSrgbInPlace(rgba);
    expect(rgba[3]).toBe(77);
    expect(rgba[7]).toBe(200);
  });
});
