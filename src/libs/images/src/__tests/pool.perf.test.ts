/**
 * Coverage-free timing assertions (research R16; run by `test:perf`, not
 * `test:unit` — wall-clock gates flake under v8 coverage on shared runners):
 * each memory-budget fixture must finish within a third of the job timeout,
 * so IMAGE_JOB_TIMEOUT_MS sits well above a measured 64 MP decode.
 */

import { describe, expect, it } from 'vitest';
import { IMAGE_JOB_TIMEOUT_MS, MAX_HEIF_PIXELS } from '../limits.js';
import { makeGridHeic, makeSingleHeic } from '../test-support/heif-fixtures.js';
import { runThroughRealWorker } from '../test-support/real-worker.js';

describe('budget fixtures finish within a third of the job timeout', () => {
  it(`the ${MAX_HEIF_PIXELS / 1e6} MP grid`, { timeout: 600_000 }, async () => {
    const fixture = await makeGridHeic({
      tileWidth: 4096,
      tileHeight: 4096,
      rows: 2,
      columns: 2,
      outputWidth: 8000,
      outputHeight: 8000,
    });
    const started = Date.now();
    await runThroughRealWorker(fixture, 'perf-grid');
    const elapsed = Date.now() - started;
    console.info(`[perf] 64 MP grid job: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(IMAGE_JOB_TIMEOUT_MS / 3);
  });

  it('the MaxLumaPs single picture', { timeout: 600_000 }, async () => {
    const fixture = await makeSingleHeic({ width: 8192, height: 4352, alpha: true });
    const started = Date.now();
    await runThroughRealWorker(fixture, 'perf-single');
    const elapsed = Date.now() - started;
    console.info(`[perf] 35.65 MP single job: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(IMAGE_JOB_TIMEOUT_MS / 3);
  });
});
