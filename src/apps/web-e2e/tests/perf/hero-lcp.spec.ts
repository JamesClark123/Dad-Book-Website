/**
 * SC-007 perf gate (T034a; research R16): on an emulated mid-range phone —
 * 150 ms RTT, 1.6 Mbps down, 750 kbps up, 4x CPU throttle — the Home hero's
 * LCP across 10 cold loads must be ≤ 2.5 s at p75, with one full-sample
 * retry. Runs only in the `perf` project (E2E_PERF=1), scheduled nightly —
 * never on the PR gate.
 */

import { type Browser, expect, test } from '@playwright/test';

const SAMPLES = 10;
const P75_BUDGET_MS = 2_500;

const coldLcp = async (browser: Browser, baseURL: string): Promise<number> => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(baseURL, { waitUntil: 'load' });
  const lcp = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let latest = 0;
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            latest = entry.startTime;
          }
        });
        observer.observe({
          type: 'largest-contentful-paint',
          buffered: true,
        } as PerformanceObserverInit);
        // LCP settles once loading stops; sample shortly after `load`.
        setTimeout(() => {
          observer.disconnect();
          resolve(latest);
        }, 1_000);
      }),
  );
  await context.close();
  return lcp;
};

const p75 = (samples: readonly number[]): number => {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.75) - 1] ?? Number.POSITIVE_INFINITY;
};

test('hero LCP p75 ≤ 2.5 s on an emulated mid-range phone (SC-007)', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(10 * 60_000);
  const target = baseURL ?? 'http://127.0.0.1:3000';
  const run = async (): Promise<number> => {
    const samples: number[] = [];
    for (let index = 0; index < SAMPLES; index += 1) {
      samples.push(await coldLcp(browser, target));
    }
    return p75(samples);
  };
  let result = await run();
  if (result > P75_BUDGET_MS) {
    // One full-sample retry (research R16): perf runs share hardware.
    result = await run();
  }
  expect(result).toBeLessThanOrEqual(P75_BUDGET_MS);
});
