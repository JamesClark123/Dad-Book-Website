/**
 * Upload and decode limits (FR-016b; research R8), exported from this
 * side-effect-free subpath (`@tms/images/limits`) so client code (the photo
 * library's pre-send size check) can import the numbers without pulling
 * sharp or libheif into a browser bundle.
 */

/** FR-016b: photo uploads up to 20 MB. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * HEIC/HEIF pixel cap, checked against a grid's output size (= the primary
 * `ispe`): the WASM decode materializes full RGBA, so this cap and the
 * container memory floor are a pair (64 MP ↔ ≥ 1 GB; plan.md owner
 * decisions).
 */
export const MAX_HEIF_PIXELS = 64_000_000;

/**
 * A single (non-grid) HEVC picture's coded-size cap: HEVC level 6.2's
 * `MaxLumaPs`. libde265 decodes a single picture into its own buffer before
 * libheif copies it, so it costs more per pixel than a grid tile.
 */
export const MAX_HEIF_SINGLE_PIXELS = 35_651_584;

/** Each grid tile's coded size is at most this per side. */
export const MAX_HEIF_TILE_SIDE = 4096;

/** A grid's `dimg` reference count: rows × columns ≤ this. */
export const MAX_HEIF_TILES = 1024;

/** Pixel cap for sharp-decoded formats, where libvips streams. */
export const MAX_RASTER_PIXELS = 210_000_000;

/**
 * The pixel cap for a sharp-decoded type. libvips streams JPEG/PNG/WebP,
 * but its AVIF loader (libheif) decodes the whole picture into memory like
 * the HEIC path does, so AVIF gets the HEIF cap. This is the primary's
 * header size; the AVIF's alpha and grid tiles are sized by the ISOBMFF
 * walker (`checkAvif`).
 */
export const rasterPixelLimit = (contentType: string): number =>
  contentType === 'image/avif' ? MAX_HEIF_PIXELS : MAX_RASTER_PIXELS;

/** ICO frames are at most 256×256 with 1–16 directory entries. */
export const MAX_ICO_SIDE = 256;
export const MAX_ICO_ENTRIES = 16;

/** Widths photos must meet for page uses (cover, headshot, About, share). */
export const MIN_PAGE_USE_WIDTH = 320;

/** The pool SIGKILLs a job's child after this (overridable in tests). */
export const IMAGE_JOB_TIMEOUT_MS = 180_000;

/**
 * The image worker process's peak-RSS budget (research R8 set 700 MB as the
 * target). Measured at the 64 MP cap with WASM libheif, the worst accepted
 * shape (the 64 MP grid, no alpha — research R8's alpha fallback refuses
 * larger-than-MaxLumaPs grids with alpha) peaks at 574–748 MB depending on
 * harness conditions (the 748 MB figure came from a budget fixture that
 * still carried a grid alpha the fallback refuses; without it, ~590 MB),
 * so the regression gate sits at 800 MB; the T062
 * deployment notes use the measured figures, and the PR flags the raised
 * gate as an owner decision alongside the 64 MP ↔ container-floor pair.
 */
export const HEIF_PEAK_BUDGET_MB = 800;
