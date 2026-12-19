/**
 * The design system's single dark black-and-gold theme (FR-010, Constitution
 * Amendment B — `.claude/rules/theming.md`).
 *
 * This table is the documented source for `globals.css`: every CSS custom
 * property on `:root` is defined here first, and the unit tests assert that
 * (a) `globals.css` carries exactly these oklch values and (b) every
 * documented foreground/background pair meets WCAG 2.2 AA (FR-010a). There
 * is no light theme and no `prefers-color-scheme` branching; this one theme
 * is the document default.
 */

export interface OklchColor {
  /** Perceptual lightness, 0–1. */
  readonly l: number;
  /** Chroma. */
  readonly c: number;
  /** Hue in degrees. */
  readonly h: number;
}

export const THEME_COLORS = {
  background: { l: 0.16, c: 0.012, h: 80 },
  foreground: { l: 0.95, c: 0.02, h: 90 },
  card: { l: 0.2, c: 0.015, h: 80 },
  'card-foreground': { l: 0.95, c: 0.02, h: 90 },
  popover: { l: 0.2, c: 0.015, h: 80 },
  'popover-foreground': { l: 0.95, c: 0.02, h: 90 },
  primary: { l: 0.83, c: 0.12, h: 88 },
  'primary-foreground': { l: 0.2, c: 0.02, h: 80 },
  secondary: { l: 0.24, c: 0.015, h: 80 },
  'secondary-foreground': { l: 0.95, c: 0.02, h: 90 },
  muted: { l: 0.24, c: 0.015, h: 80 },
  'muted-foreground': { l: 0.76, c: 0.03, h: 85 },
  accent: { l: 0.28, c: 0.03, h: 85 },
  'accent-foreground': { l: 0.95, c: 0.02, h: 90 },
  destructive: { l: 0.7, c: 0.19, h: 25 },
  'destructive-foreground': { l: 0.16, c: 0.02, h: 27 },
  border: { l: 0.32, c: 0.02, h: 82 },
  input: { l: 0.32, c: 0.02, h: 82 },
  ring: { l: 0.83, c: 0.12, h: 88 },
} as const satisfies Record<string, OklchColor>;

export type ThemeColorName = keyof typeof THEME_COLORS;

/**
 * WCAG 2.2 AA contrast documentation (FR-010a), one row per token pair the
 * theme uses as text-on-surface. `minRatio` 4.5 is AA for normal text; the
 * unit test computes each pair's actual ratio and fails below the floor.
 */
export interface ContrastPair {
  readonly foreground: ThemeColorName;
  readonly background: ThemeColorName;
  readonly minRatio: number;
  readonly usage: string;
}

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: 'foreground',
    background: 'background',
    minRatio: 4.5,
    usage: 'Body text on the page background',
  },
  {
    foreground: 'card-foreground',
    background: 'card',
    minRatio: 4.5,
    usage: 'Text on cards and raised panels',
  },
  {
    foreground: 'popover-foreground',
    background: 'popover',
    minRatio: 4.5,
    usage: 'Text in popovers, menus, and dialogs',
  },
  {
    foreground: 'primary-foreground',
    background: 'primary',
    minRatio: 4.5,
    usage: 'Button labels on the gold primary surface',
  },
  {
    foreground: 'secondary-foreground',
    background: 'secondary',
    minRatio: 4.5,
    usage: 'Button labels on the secondary surface',
  },
  {
    foreground: 'muted-foreground',
    background: 'background',
    minRatio: 4.5,
    usage: 'Secondary text on the page background',
  },
  {
    foreground: 'muted-foreground',
    background: 'card',
    minRatio: 4.5,
    usage: 'Secondary text on cards',
  },
  {
    foreground: 'muted-foreground',
    background: 'muted',
    minRatio: 4.5,
    usage: 'Secondary text on muted surfaces',
  },
  {
    foreground: 'accent-foreground',
    background: 'accent',
    minRatio: 4.5,
    usage: 'Text on hovered/active accent surfaces',
  },
  {
    foreground: 'destructive-foreground',
    background: 'destructive',
    minRatio: 4.5,
    usage: 'Labels on destructive buttons',
  },
  {
    foreground: 'destructive',
    background: 'background',
    minRatio: 4.5,
    usage: 'Error and destructive text on the page background',
  },
  {
    foreground: 'destructive',
    background: 'popover',
    minRatio: 4.5,
    usage: 'Error and destructive text in popovers, menus, and dialogs',
  },
  {
    foreground: 'primary',
    background: 'background',
    minRatio: 4.5,
    usage: 'Gold links and emphasis on the page background',
  },
];

/** Non-color tokens carried on `:root` alongside the palette. */
export const THEME_SCALARS = {
  radius: '0.5rem',
} as const;

export const toCssOklch = (color: OklchColor): string =>
  `oklch(${color.l} ${color.c} ${color.h})`;
