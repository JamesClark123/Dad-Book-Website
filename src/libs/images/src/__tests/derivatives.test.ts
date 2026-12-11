import { describe, expect, it } from 'vitest';
import {
  derivativePlan,
  fitsDerivativeLadder,
  refuseIfTooTall,
  WEBP_MAX_SIDE,
  widestRungHeight,
} from '../derivatives.js';
import { IMAGE_JOB_FAILURE_MESSAGES, type PreflightAccepted } from '../types.js';

const variants = (sourceWidth: number): string[] =>
  derivativePlan(sourceWidth).map((planned) => planned.variant);

describe('derivativePlan (research R8 step 9)', () => {
  it('a large photo gets every rung, the JPEG fallback, and the share image', () => {
    expect(variants(4032)).toEqual([
      'w320',
      'w640',
      'w960',
      'w1440',
      'w2048',
      'jpeg1440',
      'share',
    ]);
  });

  it('rungs above the source width are dropped', () => {
    expect(variants(1000)).toEqual(['w320', 'w640', 'w960', 'jpeg1440', 'share']);
  });

  it('w320 always exists, emitted at min(source, 320)', () => {
    const narrow = derivativePlan(180);
    expect(narrow[0]).toEqual({ variant: 'w320', kind: 'webp', width: 180 });
  });

  it('jpeg1440 is emitted at min(source, 1440)', () => {
    const plan = derivativePlan(1000);
    expect(plan.find((p) => p.variant === 'jpeg1440')).toEqual({
      variant: 'jpeg1440',
      kind: 'jpeg',
      width: 1000,
    });
  });

  it('no share image below 320 px (FR-011b fallbacks need ≥ 320)', () => {
    expect(variants(319)).toEqual(['w320', 'jpeg1440']);
    expect(variants(320)).toContain('share');
  });

  it('the share image is the fixed 1200×630 letterbox', () => {
    const share = derivativePlan(2000).find((p) => p.variant === 'share');
    expect(share).toEqual({ variant: 'share', kind: 'share', width: 1200, height: 630 });
  });
});

describe('the ladder fits WebP’s 16,383-px limit (too-tall)', () => {
  it.each([
    // [width, height, widest WebP rung's height]
    [1000, 20_000, 19_200], // widest rung w960
    [1000, 40_000, 38_400],
    [1000, 17_000, 16_320],
    [3000, 24_000, 16_384], // widest rung w2048
    [3000, 23_997, 16_382],
    [200, 16_383, 16_383], // narrower than w320: the rung is the source
    [200, 16_384, 16_384],
  ])('a %i×%i source’s widest rung is %i px tall', (width, height, rungHeight) => {
    expect(widestRungHeight(width, height)).toBe(rungHeight);
    expect(fitsDerivativeLadder(width, height)).toBe(rungHeight <= WEBP_MAX_SIDE);
  });

  it('pre-flight refuses a too-tall source with the fixed copy, keeping the numbers in detail', () => {
    const accepted: PreflightAccepted = {
      ok: true,
      contentType: 'image/png',
      pipeline: 'raster',
      width: 1000,
      height: 20_000,
    };
    expect(refuseIfTooTall(accepted)).toEqual({
      ok: false,
      kind: 'too-tall',
      message: IMAGE_JOB_FAILURE_MESSAGES['too-tall'],
      detail: expect.stringContaining('19200 px tall'),
    });
  });

  it('pre-flight passes a source that fits, and one with no dimensions (ICO)', () => {
    const fits: PreflightAccepted = {
      ok: true,
      contentType: 'image/png',
      pipeline: 'raster',
      width: 20_000,
      height: 1000, // a wide panorama is fine
    };
    expect(refuseIfTooTall(fits)).toBe(fits);
    const ico: PreflightAccepted = {
      ok: true,
      contentType: 'image/x-icon',
      pipeline: 'ico',
      width: null,
      height: null,
    };
    expect(refuseIfTooTall(ico)).toBe(ico);
  });
});
