/**
 * WASM libheif decode of a HEIC/HEIF's primary image (research R8 step 6).
 *
 * The decoder returns every top-level image; only the `pitm` primary is the
 * one the pre-flight checked, so only it is decoded (a file with no primary
 * is refused) and every other handle is freed undecoded. As a backstop
 * against the pre-flight and libheif ever disagreeing about the primary,
 * its size must fit inside the size the pre-flight accepted (allowing the
 * 90° rotation and the crop HEIF transformations apply) — checked on the
 * handle before anything is decoded, and on the decoded image before its
 * pixels are used — and libheif must agree with the pre-flight about
 * whether the primary has an alpha plane, checked on the handle before
 * decoding, so an alpha the pre-flight never sized is never decoded. A
 * mismatch fails the job.
 */

import libheif, { type HeifImage } from 'libheif-js';

export interface AcceptedSize {
  readonly width: number;
  readonly height: number;
}

/** What the pre-flight accepted: the primary's size and whether it has an alpha. */
export interface AcceptedHeif extends AcceptedSize {
  readonly hasAlpha: boolean;
}

export interface DecodedHeif {
  /** Interleaved RGBA — a zero-copy view on the WASM heap until `release()`. */
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Frees the WASM image; safe to call more than once. */
  readonly release: () => void;
}

/**
 * Grown once, in one step, before the first decode: WebAssembly memory can
 * only grow, and each incremental grow during a 64 MP decode leaves the
 * copied-from pages resident — measured, that doubled the process peak. A
 * single large grow commits nothing until pages are touched, so small
 * photos cost nothing and the worst accepted case stays inside the budget.
 */
const WASM_PREGROW_BYTES = 1024 * 1024 * 1024;
let preGrown = false;

const preGrowWasmHeap = (): void => {
  if (preGrown) {
    return;
  }
  preGrown = true;
  try {
    const pointer = libheif._malloc(WASM_PREGROW_BYTES);
    if (pointer !== 0) {
      libheif._free(pointer);
    }
  } catch {
    // Best effort: decoding still works, with growth-copy overhead.
  }
};

/** Whether width×height fits inside the accepted size, in either orientation. */
export const fitsAcceptedSize = (
  width: number,
  height: number,
  accepted: AcceptedSize,
): boolean =>
  Math.min(width, height) <= Math.min(accepted.width, accepted.height) &&
  Math.max(width, height) <= Math.max(accepted.width, accepted.height);

const sizeMismatch = (
  what: string,
  width: number,
  height: number,
  accepted: AcceptedSize,
): Error =>
  new Error(
    `${what} is ${width}×${height} but the pre-flight accepted ${accepted.width}×${accepted.height}`,
  );

const alphaMismatch = (hasAlpha: boolean): Error =>
  new Error(
    hasAlpha
      ? 'libheif found an alpha plane on the primary that the pre-flight did not accept'
      : 'the pre-flight accepted an alpha plane that libheif does not find on the primary',
  );

/** Picks the primary handle and frees every other one. */
const takePrimary = (images: readonly HeifImage[]): HeifImage => {
  const primary = images.find((image) => image.is_primary());
  for (const image of images) {
    if (image !== primary) {
      image.free();
    }
  }
  if (primary === undefined) {
    throw new Error('libheif found no primary image');
  }
  return primary;
};

interface DecodedChannel {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly stride: number;
}

/** Repacks a padded-stride channel row by row (rare; costs one copy). */
const packRows = (channel: DecodedChannel): Uint8Array => {
  const rowBytes = channel.width * 4;
  const packed = new Uint8Array(rowBytes * channel.height);
  for (let y = 0; y < channel.height; y += 1) {
    const start = y * channel.stride;
    packed.set(channel.data.subarray(start, start + rowBytes), y * rowBytes);
  }
  return packed;
};

/** The decoded WASM image; `release()` frees it (idempotent). */
class WasmDecodedImage implements DecodedHeif {
  rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  private readonly image: HeifImage;
  private readonly decoded: unknown;
  private released = false;

  constructor(image: HeifImage, decoded: unknown, channel: DecodedChannel) {
    this.image = image;
    this.decoded = decoded;
    this.rgba = channel.data;
    this.width = channel.width;
    this.height = channel.height;
  }

  release(): void {
    if (this.released) {
      return;
    }
    this.released = true;
    libheif.heif_image_release(this.decoded);
    this.image.free();
  }
}

export const decodeHeifPrimary = async (
  bytes: Buffer,
  accepted: AcceptedHeif,
): Promise<DecodedHeif> => {
  preGrowWasmHeap();
  const image = takePrimary(new libheif.HeifDecoder().decode(bytes));
  const handleWidth = image.get_width();
  const handleHeight = image.get_height();
  if (!fitsAcceptedSize(handleWidth, handleHeight, accepted)) {
    image.free();
    throw sizeMismatch('the primary image', handleWidth, handleHeight, accepted);
  }
  const hasAlpha = image.has_alpha_channel();
  if (hasAlpha !== accepted.hasAlpha) {
    image.free();
    throw alphaMismatch(hasAlpha);
  }
  const result = await libheif.heif_js_decode_image2(
    image.handle,
    libheif.heif_colorspace.heif_colorspace_RGB,
    libheif.heif_chroma.heif_chroma_interleaved_RGBA,
  );
  if (result === null || typeof result !== 'object' || 'code' in result) {
    image.free();
    // libheif's own text (e.g. "Memory allocation error") lets the child
    // classify an out-of-memory decode (job-failures.ts).
    throw new Error(
      `libheif failed to decode the image: ${result?.message ?? 'no detail'}`,
    );
  }
  const interleaved = result.channels.find(
    (channel) => channel.id === libheif.heif_channel.heif_channel_interleaved,
  );
  if (interleaved === undefined) {
    libheif.heif_image_release(result.image);
    image.free();
    throw new Error('libheif returned no interleaved channel');
  }
  const decoded = new WasmDecodedImage(image, result.image, interleaved);
  if (!fitsAcceptedSize(decoded.width, decoded.height, accepted)) {
    decoded.release();
    throw sizeMismatch('the decoded image', decoded.width, decoded.height, accepted);
  }
  if (interleaved.stride !== interleaved.width * 4) {
    const packed = packRows(interleaved);
    decoded.release();
    decoded.rgba = packed;
  }
  return decoded;
};
