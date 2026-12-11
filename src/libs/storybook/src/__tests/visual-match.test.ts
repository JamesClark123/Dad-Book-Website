import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { storybookCommands, tmsVisualMatch } from '../commands/index.js';
import { runVisualMatch } from '../commands/visual-match.js';
import { baselineLocation } from '../visual/baseline-path.js';

const solidPng = (rgb: readonly [number, number, number]): Buffer => {
  const png = new PNG({ width: 20, height: 20 });
  for (let i = 0; i < 400; i += 1) {
    png.data[i * 4] = rgb[0];
    png.data[i * 4 + 1] = rgb[1];
    png.data[i * 4 + 2] = rgb[2];
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
};

const BLACK = solidPng([0, 0, 0]);
const WHITE = solidPng([255, 255, 255]);

const tempDirs: string[] = [];
const makeRequest = (capture: Buffer, updateBaselines = false) => {
  const dir = mkdtempSync(join(tmpdir(), 'tms-storybook-'));
  tempDirs.push(dir);
  const testPath = join(dir, 'src', 'ui', '__tests', 'button.test.tsx');
  return {
    request: {
      testPath,
      storyFileName: 'button.stories.tsx',
      name: 'button-mobile-dark',
      updateBaselines,
      capture: async () => capture,
    },
    location: baselineLocation(testPath, 'button.stories.tsx', 'button-mobile-dark'),
  };
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('runVisualMatch', () => {
  it('creates a missing baseline on first run', async () => {
    const { request, location } = makeRequest(BLACK);
    expect(await runVisualMatch(request)).toEqual({ outcome: 'created' });
    expect(readFileSync(location.baselinePath)).toEqual(BLACK);
    expect(
      location.baselinePath.includes(
        join('__stories', '__screenshots__', 'button.stories.tsx'),
      ),
    ).toBe(true);
  });

  it('matches against an existing baseline and clears stale artifacts', async () => {
    const { request, location } = makeRequest(BLACK);
    await runVisualMatch(request);
    await runVisualMatch({ ...request, capture: async () => WHITE }); // writes artifacts
    expect(existsSync(location.actualPath)).toBe(true);
    expect(await runVisualMatch(request)).toEqual({ outcome: 'match' });
    expect(existsSync(location.actualPath)).toBe(false);
    expect(existsSync(location.diffPath)).toBe(false);
  });

  it('reports a mismatch with actual + diff artifacts', async () => {
    const { request, location } = makeRequest(BLACK);
    await runVisualMatch(request);
    const outcome = await runVisualMatch({ ...request, capture: async () => WHITE });
    expect(outcome.outcome).toBe('mismatch');
    if (outcome.outcome === 'mismatch') {
      expect(outcome.message).toContain('100.00% of pixels changed');
      expect(outcome.message).toContain('UPDATE_SCREENSHOTS=1');
    }
    expect(existsSync(location.actualPath)).toBe(true);
    expect(existsSync(location.diffPath)).toBe(true);
  });

  it('reports a size mismatch naming both sizes', async () => {
    const { request, location } = makeRequest(BLACK);
    await runVisualMatch(request);
    const small = new PNG({ width: 10, height: 20 });
    const outcome = await runVisualMatch({
      ...request,
      capture: async () => PNG.sync.write(small),
    });
    expect(outcome.outcome).toBe('mismatch');
    if (outcome.outcome === 'mismatch') {
      expect(outcome.message).toContain('20×20');
      expect(outcome.message).toContain('10×20');
    }
    expect(existsSync(location.actualPath)).toBe(true);
    expect(existsSync(location.diffPath)).toBe(false);
  });

  it('rewrites the baseline in update mode', async () => {
    const { request, location } = makeRequest(BLACK);
    await runVisualMatch(request);
    const outcome = await runVisualMatch({
      ...request,
      capture: async () => WHITE,
      updateBaselines: true,
    });
    expect(outcome).toEqual({ outcome: 'updated' });
    expect(readFileSync(location.baselinePath)).toEqual(WHITE);
    expect(existsSync(location.actualPath)).toBe(false);
  });
});

describe('tmsVisualMatch browser command', () => {
  const fakeContext = (testPath: string | undefined, capture: Buffer) =>
    ({
      testPath,
      iframe: {
        locator: () => ({
          screenshot: async () => capture,
        }),
      },
    }) as unknown as Parameters<typeof tmsVisualMatch>[0];

  it('is exported in the command map under its registration name', () => {
    expect(storybookCommands.tmsVisualMatch).toBe(tmsVisualMatch);
  });

  it('refuses when the test has no file path', async () => {
    const result = await tmsVisualMatch(
      fakeContext(undefined, BLACK),
      'button.stories.tsx',
      'button-mobile-dark',
    );
    expect(result.outcome).toBe('mismatch');
  });

  it('captures through the iframe body and stores the baseline', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tms-storybook-'));
    tempDirs.push(dir);
    const testPath = join(dir, '__tests', 'button.test.tsx');
    const result = await tmsVisualMatch(
      fakeContext(testPath, BLACK),
      'button.stories.tsx',
      'button-mobile-dark',
    );
    expect(result).toEqual({ outcome: 'created' });
    const { baselinePath } = baselineLocation(
      testPath,
      'button.stories.tsx',
      'button-mobile-dark',
    );
    expect(readFileSync(baselinePath)).toEqual(BLACK);
  });
});
