/**
 * Minimal typings for libheif-js (the package ships none). Only the surface
 * the worker uses is declared; the decode API is verified by the unit tests
 * against real HEIC fixtures.
 */
declare module 'libheif-js' {
  export interface HeifDisplayTarget {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  }

  export class HeifImage {
    readonly handle: unknown;
    get_width(): number;
    get_height(): number;
    /** Whether this top-level image is the file's `pitm` primary. */
    is_primary(): boolean;
    /** Whether libheif will composite an alpha plane into this image. */
    has_alpha_channel(): boolean;
    display(
      target: HeifDisplayTarget,
      callback: (result: HeifDisplayTarget | null) => void,
    ): void;
    free(): void;
  }

  export class HeifDecoder {
    decode(data: Buffer | ArrayBuffer | Uint8Array): HeifImage[];
  }

  export interface HeifDecodedChannel {
    readonly id: unknown;
    readonly stride: number;
    readonly width: number;
    readonly height: number;
    /** A zero-copy view on the WASM heap, valid until heif_image_release. */
    readonly data: Uint8Array;
  }

  export interface HeifDecodedImage {
    readonly image: unknown;
    readonly width: number;
    readonly height: number;
    readonly channels: readonly HeifDecodedChannel[];
  }

  const libheif: {
    HeifDecoder: typeof HeifDecoder;
    HeifImage: typeof HeifImage;
    heif_colorspace: { heif_colorspace_RGB: unknown };
    heif_chroma: { heif_chroma_interleaved_RGBA: unknown };
    heif_channel: { heif_channel_interleaved: unknown };
    heif_js_decode_image2(
      handle: unknown,
      colorspace: unknown,
      chroma: unknown,
    ): Promise<HeifDecodedImage | { code: unknown; message?: string } | null>;
    heif_image_release(image: unknown): void;
    _malloc(bytes: number): number;
    _free(pointer: number): void;
  };
  export default libheif;
}
