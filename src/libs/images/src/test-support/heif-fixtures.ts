/**
 * High-level HEIC fixture factories over the container builder: single
 * `hvc1` pictures and `grid` images, with optional alpha (single or grid),
 * non-alpha auxiliaries (gain map, depth), and `colr` placement control.
 * Encodes are memoized per (size, format, fill), since the fuzz and cap
 * tests build many variants of the same picture.
 */

import { encodeHevc, type HevcEncoding, type PixelFormat } from './ffmpeg-hevc.js';
import {
  ALPHA_URN,
  auxC,
  type BuildItem,
  type BuildReference,
  buildHeif,
  colrIcc,
  colrNclx,
  gridPayload,
  hevcItemData,
  hvcC,
  ispe,
} from './heif-builder.js';

const encodeCache = new Map<string, Promise<HevcEncoding>>();

export const cachedEncode = (options: {
  width: number;
  height: number;
  pixelFormat?: PixelFormat;
  fill?: string;
  pngInput?: Buffer;
}): Promise<HevcEncoding> => {
  if (options.pngInput) {
    return encodeHevc(options);
  }
  const key = `${options.width}x${options.height}:${options.pixelFormat ?? 'yuv420p'}:${options.fill ?? ''}`;
  let cached = encodeCache.get(key);
  if (cached === undefined) {
    cached = encodeHevc(options);
    encodeCache.set(key, cached);
  }
  return cached;
};

export type ColrSpec =
  | { readonly kind: 'none' }
  | { readonly kind: 'nclx'; readonly primaries: number; readonly transfer: number }
  | { readonly kind: 'icc'; readonly icc: Buffer }
  | {
      readonly kind: 'both';
      readonly icc: Buffer;
      readonly primaries: number;
      readonly transfer: number;
    };

const colrBoxes = (spec: ColrSpec): Buffer[] => {
  switch (spec.kind) {
    case 'none':
      return [];
    case 'nclx':
      return [colrNclx(spec.primaries, spec.transfer)];
    case 'icc':
      return [colrIcc(spec.icc)];
    case 'both':
      return [colrIcc(spec.icc), colrNclx(spec.primaries, spec.transfer)];
  }
};

export const P3_NCLX = { kind: 'nclx', primaries: 12, transfer: 13 } as const;
export const SRGB_NCLX = { kind: 'nclx', primaries: 1, transfer: 13 } as const;
export const BT2020_NCLX = { kind: 'nclx', primaries: 9, transfer: 14 } as const;

export interface SingleHeicOptions {
  readonly width: number;
  readonly height: number;
  readonly fill?: string;
  readonly pngInput?: Buffer;
  readonly pixelFormat?: PixelFormat;
  readonly colr?: ColrSpec;
  readonly alpha?: boolean;
  readonly alphaPixelFormat?: PixelFormat;
}

export const makeSingleHeic = async (options: SingleHeicOptions): Promise<Buffer> => {
  const encoding = await cachedEncode(options);
  const items: BuildItem[] = [
    {
      id: 1,
      type: 'hvc1',
      data: hevcItemData(encoding),
      properties: [
        { box: hvcC(encoding) },
        { box: ispe(options.width, options.height) },
        ...colrBoxes(options.colr ?? { kind: 'none' }).map((b) => ({ box: b })),
      ],
    },
  ];
  const references: BuildReference[] = [];
  if (options.alpha === true) {
    const alphaEncoding = await cachedEncode({
      width: options.width,
      height: options.height,
      pixelFormat: options.alphaPixelFormat ?? 'yuv420p',
      fill: '#ffffff',
    });
    items.push({
      id: 2,
      type: 'hvc1',
      data: hevcItemData(alphaEncoding),
      properties: [
        { box: hvcC(alphaEncoding) },
        { box: ispe(options.width, options.height) },
        { box: auxC(ALPHA_URN) },
      ],
    });
    references.push({ type: 'auxl', from: 2, to: [1] });
  }
  return buildHeif({ primary: 1, items, references });
};

export interface GridHeicOptions {
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly rows: number;
  readonly columns: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly fill?: string;
  readonly colr?: ColrSpec;
  /** Where the colr box sits ('primary' default; Apple puts it on tiles). */
  readonly colrOn?: 'primary' | 'tiles';
  readonly alpha?: 'none' | 'single' | 'grid';
  /** Extra non-alpha auxiliary (gain map / depth), ignored by the checks. */
  readonly auxiliary?: { readonly urn: string };
  /** Overrides for bypass fixtures. */
  readonly overrides?: {
    readonly primaryIspe?: { width: number; height: number };
    readonly gridDescriptor?: {
      rows: number;
      columns: number;
      outputWidth: number;
      outputHeight: number;
    };
    readonly tileCount?: number;
    readonly gridInIdat?: boolean;
    /** Lie about each tile's ispe (SPS-vs-ispe mismatch fixtures). */
    readonly tileIspe?: { width: number; height: number };
    /** Use another derived-item type for the primary (e.g. 'iovl'). */
    readonly primaryType?: string;
  };
}

export const makeGridHeic = async (options: GridHeicOptions): Promise<Buffer> => {
  const tile = await cachedEncode({
    width: options.tileWidth,
    height: options.tileHeight,
    fill: options.fill ?? '#808080',
  });
  const tileData = hevcItemData(tile);
  const descriptor = options.overrides?.gridDescriptor ?? {
    rows: options.rows,
    columns: options.columns,
    outputWidth: options.outputWidth,
    outputHeight: options.outputHeight,
  };
  const tileCount = options.overrides?.tileCount ?? options.rows * options.columns;

  const colr = colrBoxes(options.colr ?? { kind: 'none' });
  const colrOn = options.colrOn ?? 'primary';

  const items: BuildItem[] = [];
  const references: BuildReference[] = [];
  const primaryIspe = options.overrides?.primaryIspe ?? {
    width: descriptor.outputWidth,
    height: descriptor.outputHeight,
  };
  items.push({
    id: 1,
    type: options.overrides?.primaryType ?? 'grid',
    data: gridPayload(
      descriptor.rows,
      descriptor.columns,
      descriptor.outputWidth,
      descriptor.outputHeight,
    ),
    storage: options.overrides?.gridInIdat === false ? 'mdat' : 'idat',
    properties: [
      { box: ispe(primaryIspe.width, primaryIspe.height) },
      ...(colrOn === 'primary' ? colr.map((b) => ({ box: b })) : []),
    ],
  });
  const tileIds: number[] = [];
  const tileHvcc = hvcC(tile);
  const tileIspe = ispe(
    options.overrides?.tileIspe?.width ?? options.tileWidth,
    options.overrides?.tileIspe?.height ?? options.tileHeight,
  );
  const tileColr = colrOn === 'tiles' ? colr.map((b) => ({ box: b })) : [];
  for (let i = 0; i < tileCount; i += 1) {
    const id = 10 + i;
    tileIds.push(id);
    items.push({
      id,
      type: 'hvc1',
      data: tileData, // shared extent: every tile points at one encode
      properties: [{ box: tileHvcc }, { box: tileIspe }, ...tileColr],
    });
  }
  references.push({ type: 'dimg', from: 1, to: tileIds });

  if (options.alpha === 'single') {
    const alpha = await cachedEncode({
      width: descriptor.outputWidth,
      height: descriptor.outputHeight,
      fill: '#ffffff',
    });
    items.push({
      id: 5,
      type: 'hvc1',
      data: hevcItemData(alpha),
      properties: [
        { box: hvcC(alpha) },
        { box: ispe(descriptor.outputWidth, descriptor.outputHeight) },
        { box: auxC(ALPHA_URN) },
      ],
    });
    references.push({ type: 'auxl', from: 5, to: [1] });
  } else if (options.alpha === 'grid') {
    items.push({
      id: 5,
      type: 'grid',
      data: gridPayload(
        descriptor.rows,
        descriptor.columns,
        descriptor.outputWidth,
        descriptor.outputHeight,
      ),
      storage: 'idat',
      properties: [
        { box: ispe(descriptor.outputWidth, descriptor.outputHeight) },
        { box: auxC(ALPHA_URN) },
      ],
    });
    const alphaTileIds: number[] = [];
    const alphaTileIspe = ispe(options.tileWidth, options.tileHeight);
    for (let i = 0; i < tileCount; i += 1) {
      const id = 500 + i;
      alphaTileIds.push(id);
      items.push({
        id,
        type: 'hvc1',
        data: tileData,
        properties: [{ box: tileHvcc }, { box: alphaTileIspe }],
      });
    }
    references.push({ type: 'dimg', from: 5, to: alphaTileIds });
    references.push({ type: 'auxl', from: 5, to: [1] });
  }

  if (options.auxiliary !== undefined) {
    const aux = await cachedEncode({ width: 320, height: 240, fill: '#404040' });
    items.push({
      id: 7,
      type: 'hvc1',
      data: hevcItemData(aux),
      properties: [
        { box: hvcC(aux) },
        { box: ispe(320, 240) },
        { box: auxC(options.auxiliary.urn) },
      ],
    });
    references.push({ type: 'auxl', from: 7, to: [1] });
  }

  return buildHeif({ primary: 1, items, references });
};
