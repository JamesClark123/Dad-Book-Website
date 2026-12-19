/**
 * oklch → sRGB conversion and WCAG 2.2 relative-luminance contrast, used to
 * verify the FR-010a contrast documentation in `tokens.ts`. Pure math, no
 * dependencies; conversion follows the OKLab reference (Björn Ottosson) and
 * WCAG 2.x's relative-luminance definition.
 */

import type { OklchColor } from './tokens.js';

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Linear-light sRGB components for an oklch color (may be out of gamut before clamping). */
export const oklchToLinearSrgb = (
  color: OklchColor,
): readonly [number, number, number] => {
  const hRad = (color.h * Math.PI) / 180;
  const a = color.c * Math.cos(hRad);
  const b = color.c * Math.sin(hRad);
  const l_ = color.l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = color.l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = color.l - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};

const toGammaSrgb = (c: number): number =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

/** CSS hex form of an oklch color, gamut-clipped to sRGB. */
export const oklchToHex = (color: OklchColor): string => {
  const channels = oklchToLinearSrgb(color).map((c) =>
    Math.round(toGammaSrgb(c) * 255)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${channels.join('')}`;
};

/** WCAG relative luminance of an oklch color. */
export const relativeLuminance = (color: OklchColor): number => {
  const [r, g, b] = oklchToLinearSrgb(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio between two colors, ≥ 1. */
export const contrastRatio = (a: OklchColor, b: OklchColor): number => {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
};
