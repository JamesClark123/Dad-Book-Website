/**
 * Shared types for the image pipeline (research R8). The pre-flight refusal
 * kinds match the upload action's fixed `uploadError` code set one to one
 * (T051); `heic-alpha` exists in the type because the code set reserves it,
 * but it is produced only if research R8's alpha fallback is ever taken —
 * the current budget fixtures fit, so nothing emits it.
 */

export const ALLOWED_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/x-icon',
] as const;

export type AllowedContentType = (typeof ALLOWED_CONTENT_TYPES)[number];

export type PreflightRefusalKind =
  | 'too-large'
  | 'type'
  | 'pixels'
  | 'heic-single'
  | 'colour'
  | 'icon'
  | 'busy'
  | 'invalid'
  | 'heic-alpha'
  | 'too-tall';

export interface PreflightRefusal {
  readonly ok: false;
  readonly kind: PreflightRefusalKind;
  readonly message: string;
  /** For `pixels`: the megapixel limit that was hit (64 or 210). */
  readonly limitMegapixels?: number;
  /** Log-only diagnostics (e.g. the refused colour parameters); never shown to admins. */
  readonly detail?: string;
  /** HEIC/HEIF: the walker's work count, carried on refusals too. */
  readonly workCount?: number;
}

export type ColourClassification = 'srgb' | 'display-p3';

export interface PreflightAccepted {
  readonly ok: true;
  readonly contentType: AllowedContentType;
  readonly pipeline: 'raster' | 'heic' | 'ico';
  /** Header-declared dimensions; null for ICO (usable only as the site icon). */
  readonly width: number | null;
  readonly height: number | null;
  /** HEIC/HEIF only: whether the decode must convert Display P3 → sRGB. */
  readonly colour?: ColourClassification;
  /** HEIC/HEIF only: whether the primary has an alpha plane (decode backstop). */
  readonly hasAlpha?: boolean;
  /** HEIC/HEIF only: the walker's work count (boxes visited + bytes read). */
  readonly workCount?: number;
}

export type PreflightResult = PreflightAccepted | PreflightRefusal;

export const VARIANTS = [
  'original',
  'w320',
  'w640',
  'w960',
  'w1440',
  'w2048',
  'jpeg1440',
  'share',
  'icon',
] as const;

export type Variant = (typeof VARIANTS)[number];

export interface DerivativeFile {
  readonly variant: Variant;
  readonly path: string;
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly sizeBytes: number;
  readonly contentHash: string;
}

/** What the image worker reports back over IPC (small JSON only). */
export interface WorkerSuccess {
  readonly derivatives: readonly DerivativeFile[];
  /** Oriented source dimensions (data-model.md: photo.width/height). */
  readonly width: number;
  readonly height: number;
  readonly peakRssBytes: number;
  readonly oomScoreAdjSet: boolean;
}

export type ImageJobFailureKind =
  | 'decode-failed'
  | 'out-of-memory'
  | 'too-tall'
  | 'timeout'
  | 'interrupted'
  | 'crashed';

/**
 * The fixed, user-facing copy per failure kind: this is what the upload
 * action stores in `photo.error` and the photo library shows. Library and
 * process detail (sharp/libheif text, temp paths, exit codes) never goes
 * here; it is `ImageJobError.detail`, for the server log only.
 */
export const IMAGE_JOB_FAILURE_MESSAGES: Readonly<Record<ImageJobFailureKind, string>> = {
  'decode-failed':
    'This photo couldn’t be processed. Export it again as JPEG and upload that.',
  'out-of-memory':
    'This photo needs more memory to process than the server has. Export a smaller copy and upload that.',
  'too-tall':
    'This photo is too tall and narrow for the site. Crop it and upload it again.',
  timeout: 'Processing this photo took too long. Export a smaller copy and upload that.',
  interrupted: 'Processing was interrupted by a server restart. Upload the photo again.',
  crashed: 'The photo processor stopped unexpectedly. Upload the photo again.',
};

export class ImageJobError extends Error {
  readonly kind: ImageJobFailureKind;
  /** Log-only diagnostics (library message, exit code/signal); never shown to admins. */
  readonly detail: string;

  constructor(kind: ImageJobFailureKind, detail: string) {
    super(IMAGE_JOB_FAILURE_MESSAGES[kind]);
    this.name = 'ImageJobError';
    this.kind = kind;
    this.detail = detail;
  }
}

export interface ImageJob {
  /** The photo row this job will become; `activeIds()` reports it. */
  readonly photoId: string;
  /** The job directory (created by `pool.createJobDir()`); owned by the pool after handoff. */
  readonly jobDir: string;
  /** The streamed upload, always named `input` inside `jobDir`. */
  readonly inputPath: string;
  readonly pipeline: 'raster' | 'heic' | 'ico';
  readonly contentType: AllowedContentType;
  readonly convertP3: boolean;
  /** Letterbox background for the share image (hex, e.g. `#100d08`). */
  readonly shareBackground: string;
  /**
   * HEIC/HEIF: what the pre-flight accepted (`PreflightAccepted` width,
   * height and hasAlpha). The worker refuses to decode a primary that
   * doesn't fit inside that size, or whose alpha libheif sees differently.
   * When absent, the worker re-runs the HEIF pre-flight on the input.
   */
  readonly accepted?: {
    readonly width: number;
    readonly height: number;
    readonly hasAlpha: boolean;
  };
}
