import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTRAST_PAIRS,
  contrastRatio,
  oklchToHex,
  relativeLuminance,
  THEME_COLORS,
  THEME_SCALARS,
  toCssOklch,
} from '../index.js';

const globalsCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'globals.css'),
  'utf8',
);

describe('WCAG 2.2 AA contrast documentation (FR-010a)', () => {
  for (const pair of CONTRAST_PAIRS) {
    it(`${pair.foreground} on ${pair.background} ≥ ${pair.minRatio}:1 (${pair.usage})`, () => {
      const ratio = contrastRatio(
        THEME_COLORS[pair.foreground],
        THEME_COLORS[pair.background],
      );
      expect(ratio).toBeGreaterThanOrEqual(pair.minRatio);
    });
  }

  it('documents every text-bearing foreground token in at least one pair', () => {
    const documented = new Set(CONTRAST_PAIRS.map((p) => p.foreground));
    for (const name of [
      'foreground',
      'card-foreground',
      'popover-foreground',
      'primary-foreground',
      'secondary-foreground',
      'muted-foreground',
      'accent-foreground',
      'destructive-foreground',
    ] as const) {
      expect(documented.has(name), `${name} has no documented pair`).toBe(true);
    }
  });
});

describe('globals.css stays in sync with tokens.ts', () => {
  for (const [name, color] of Object.entries(THEME_COLORS)) {
    it(`--${name} carries ${toCssOklch(color)}`, () => {
      expect(globalsCss).toContain(`--${name}: ${toCssOklch(color)};`);
    });
  }

  it('carries the scalar tokens', () => {
    for (const [name, value] of Object.entries(THEME_SCALARS)) {
      expect(globalsCss).toContain(`--${name}: ${value};`);
    }
  });

  it('defines the single dark theme on :root with no light-mode branching (FR-010)', () => {
    expect(globalsCss).toContain(':root {');
    expect(globalsCss).not.toContain('.dark');
    expect(globalsCss).not.toContain('prefers-color-scheme');
    expect(globalsCss).toContain('color-scheme: dark');
  });

  it('honors reduced motion (FR-010c)', () => {
    expect(globalsCss).toContain('prefers-reduced-motion: reduce');
  });
});

describe('contrast math', () => {
  it('converts pure black and white', () => {
    expect(relativeLuminance({ l: 0, c: 0, h: 0 })).toBeCloseTo(0, 5);
    expect(relativeLuminance({ l: 1, c: 0, h: 0 })).toBeCloseTo(1, 2);
    expect(contrastRatio({ l: 1, c: 0, h: 0 }, { l: 0, c: 0, h: 0 })).toBeCloseTo(21, 0);
  });

  it('is symmetric', () => {
    const a = THEME_COLORS.primary;
    const b = THEME_COLORS.background;
    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 10);
  });

  it('renders hex forms for documentation', () => {
    expect(oklchToHex({ l: 0, c: 0, h: 0 })).toBe('#000000');
    expect(oklchToHex({ l: 1, c: 0, h: 0 })).toBe('#ffffff');
    expect(oklchToHex(THEME_COLORS.primary)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
