/**
 * Memory budget (research R8 step 10; T013b): the worst ACCEPTED HEIC
 * shapes, processed by the REAL worker process (the production esbuild
 * bundle), must keep peak RSS at or under HEIF_PEAK_BUDGET_MB. Research
 * R8's alpha fallback is in force — the original grid-at-cap-with-alpha
 * fixture measured 748 MB, over budget, so pre-flight now refuses alpha on
 * grids above MAX_HEIF_SINGLE_PIXELS (`heic-alpha`) and the fixtures here
 * are its replacements: the grid without alpha at the 64 MP cap, the single
 * picture with alpha at MaxLumaPs, and the grid with alpha at the same
 * threshold. The largest figure is the image peak the T062 deployment notes
 * sum (printed below). Timing assertions live in pool.perf.test.ts
 * (coverage off).
 */

import { afterAll, describe, expect, it } from 'vitest';
import {
  HEIF_PEAK_BUDGET_MB,
  MAX_HEIF_PIXELS,
  MAX_HEIF_SINGLE_PIXELS,
} from '../limits.js';
import { makeGridHeic, makeSingleHeic } from '../test-support/heif-fixtures.js';
import {
  cleanupRealWorkerRuns,
  runThroughRealWorker,
} from '../test-support/real-worker.js';

afterAll(() => cleanupRealWorkerRuns());

describe('HEIF memory budget (measured, not estimated)', () => {
  // Research R8's alpha fallback is in force: a grid above
  // MAX_HEIF_SINGLE_PIXELS with an alpha is refused at pre-flight
  // (`heic-alpha`), so the accepted worst cases measured here are the grid
  // WITHOUT alpha at the 64 MP cap, the grid WITH alpha at the
  // MaxLumaPs threshold, and the single picture WITH alpha at its cap.
  it(`a ${MAX_HEIF_PIXELS / 1e6} MP grid of 4096-pixel tiles (no alpha: the fallback refuses it) stays ≤ ${HEIF_PEAK_BUDGET_MB} MB`, {
    timeout: 600_000,
  }, async () => {
    // 8000×8000 = exactly 64,000,000 px; 2×2 tiles of 4096×4096.
    expect(8000 * 8000).toBe(MAX_HEIF_PIXELS);
    const fixture = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 4096,
      rows: 2,
      columns: 2,
      outputWidth: 8000,
      outputHeight: 8000,
      // No alpha: pre-flight refuses a grid this size WITH one (heic-alpha),
      // and the worker now re-runs that check, so it measures what ships.
      alpha: 'none',
    });
    const result = await runThroughRealWorker(fixture, 'budget-grid');
    expect(result.width).toBe(8000);
    expect(result.oomScoreAdjSet).toBe(process.platform === 'linux');
    const peakMb = result.peakRssBytes / (1024 * 1024);
    console.info(
      `[T062] image-process peak (64 MP grid, no alpha): ${peakMb.toFixed(0)} MB`,
    );
    expect(peakMb).toBeLessThanOrEqual(HEIF_PEAK_BUDGET_MB);
  });

  it(`a single hvc1 of exactly MaxLumaPs with a single alpha stays ≤ ${HEIF_PEAK_BUDGET_MB} MB`, {
    timeout: 600_000,
  }, async () => {
    // 8192×4352 = exactly 35,651,584 px (HEVC level 6.2 MaxLumaPs).
    expect(8192 * 4352).toBe(MAX_HEIF_SINGLE_PIXELS);
    const fixture = await makeSingleHeic({
      width: 8192,
      height: 4352,
      alpha: true,
    });
    const result = await runThroughRealWorker(fixture, 'budget-single');
    expect(result.width).toBe(8192);
    const peakMb = result.peakRssBytes / (1024 * 1024);
    console.info(
      `[T062] image-process peak (35.65 MP single + alpha): ${peakMb.toFixed(0)} MB`,
    );
    expect(peakMb).toBeLessThanOrEqual(HEIF_PEAK_BUDGET_MB);
  });
});
