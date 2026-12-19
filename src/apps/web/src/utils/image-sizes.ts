/**
 * The `sizes` attributes of the public responsive images, derived from the
 * widths their CSS gives them (SC-007: the browser picks the WebP rung from
 * `sizes`, so overstating the width downloads a bigger rung than needed —
 * and the cover is the LCP image). Keep each block in step with the classes
 * it names; `__tests/image-sizes.test.tsx` renders both
 * images across viewport widths and checks the rendered width against the
 * slot `sizes` declares.
 */

/** Tailwind's `lg` breakpoint (`@tms/styles-tailwind` keeps the default). */
const LG_PX = 1024;

/** Below this viewport width, `vw` share × viewport is under `capPx`. */
const capStartsAt = (capPx: number, vw: number): number => Math.ceil((capPx * 100) / vw);

/** hero-view.tsx: `w-[85vw] max-w-xs sm:w-1/2 lg:w-[420px] lg:max-w-none` —
 * min(85vw, 320px) below `lg` (half the row at `sm` is never wider), 420px
 * from `lg`. */
export const HERO_COVER_WIDTHS = { vw: 85, capPx: 320, lgPx: 420 } as const;

export const HERO_COVER_SIZES = `(min-width: ${LG_PX}px) ${HERO_COVER_WIDTHS.lgPx}px, (min-width: ${capStartsAt(
  HERO_COVER_WIDTHS.capPx,
  HERO_COVER_WIDTHS.vw,
)}px) ${HERO_COVER_WIDTHS.capPx}px, ${HERO_COVER_WIDTHS.vw}vw`;

/** author-section-view.tsx: `w-[60vw] max-w-60 sm:w-64` — min(60vw, 240px)
 * at every width (`max-w-60` caps `sm:w-64`). */
export const HEADSHOT_WIDTHS = { vw: 60, capPx: 240 } as const;

export const HEADSHOT_SIZES = `(min-width: ${capStartsAt(
  HEADSHOT_WIDTHS.capPx,
  HEADSHOT_WIDTHS.vw,
)}px) ${HEADSHOT_WIDTHS.capPx}px, ${HEADSHOT_WIDTHS.vw}vw`;
