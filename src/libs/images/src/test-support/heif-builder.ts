/**
 * Test-support HEIF/HEIC container builder: assembles ISOBMFF files from
 * encoded HEVC items with full control over the structures the walker
 * checks — grids, tiles, alpha and other auxiliaries, `colr` boxes, `ispe`
 * overrides, `idat` storage, and deliberately malformed variants. Built
 * files are complete enough for libheif to decode (the budget and worker
 * tests do), while the bypass fixtures mutate exactly one claim at a time.
 */

import { stripEmulationPrevention } from '../bmff/bit-reader.js';
import type { HevcEncoding } from './ffmpeg-hevc.js';

const u8 = (value: number): Buffer => Buffer.from([value & 0xff]);
const u16 = (value: number): Buffer => {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
};
const u32 = (value: number): Buffer => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};
const fourCc = (type: string): Buffer => Buffer.from(type, 'latin1');

export const box = (type: string, ...payload: readonly Buffer[]): Buffer => {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32(8 + body.length), fourCc(type), body]);
};

export const fullBox = (
  type: string,
  version: number,
  flags: number,
  ...payload: readonly Buffer[]
): Buffer =>
  box(
    type,
    u8(version),
    u8((flags >> 16) & 0xff),
    u8((flags >> 8) & 0xff),
    u8(flags & 0xff),
    ...payload,
  );

// --- properties ---------------------------------------------------------

export const ispe = (width: number, height: number): Buffer =>
  fullBox('ispe', 0, 0, u32(width), u32(height));

export const colrNclx = (
  primaries: number,
  transfer: number,
  matrix = 1,
  fullRange = true,
): Buffer =>
  box(
    'colr',
    fourCc('nclx'),
    u16(primaries),
    u16(transfer),
    u16(matrix),
    u8(fullRange ? 0x80 : 0),
  );

export const colrIcc = (icc: Buffer, kind: 'prof' | 'rICC' = 'prof'): Buffer =>
  box('colr', fourCc(kind), icc);

export const auxC = (urn: string): Buffer =>
  fullBox('auxC', 0, 0, Buffer.from(`${urn}\0`, 'latin1'));

export const ALPHA_URN = 'urn:mpeg:hevc:2015:auxid:1';
export const GAIN_MAP_URN = 'urn:com:apple:photo:2020:aux:hdrgainmap';
export const DEPTH_URN = 'urn:com:apple:photo:2016:aux:depth';

/** HEVCDecoderConfigurationRecord with the encoding's parameter sets. */
export const hvcC = (encoding: HevcEncoding): Buffer => {
  // PTL for the record header, from the EP-stripped RBSP (header + 1 byte in).
  const ptl = stripEmulationPrevention(encoding.sps.subarray(2)).subarray(1, 13);
  const head = Buffer.concat([
    u8(1), // configurationVersion
    ptl.subarray(0, 1), // profile_space/tier/profile_idc
    ptl.subarray(1, 5), // compatibility flags
    ptl.subarray(5, 11), // constraint flags
    ptl.subarray(11, 12), // level_idc
    u16(0xf000), // min_spatial_segmentation
    u8(0xfc), // parallelismType
    u8(0xfc | encoding.chromaFormatIdc),
    u8(0xf8), // bitDepthLumaMinus8
    u8(0xf8), // bitDepthChromaMinus8
    u16(0), // avgFrameRate
    u8((1 << 3) | (1 << 2) | 3), // numTemporalLayers=1, temporalIdNested, length-1=3
    u8(3), // numOfArrays
  ]);
  const array = (nalUnitType: number, nal: Buffer): Buffer =>
    Buffer.concat([u8(0x80 | nalUnitType), u16(1), u16(nal.length), nal]);
  return box(
    'hvcC',
    head,
    array(32, encoding.vps),
    array(33, encoding.sps),
    array(34, encoding.pps),
  );
};

/** Length-prefixed (4-byte) slice data — an hvc1 item's mdat payload. */
export const hevcItemData = (encoding: HevcEncoding): Buffer =>
  Buffer.concat(encoding.slices.flatMap((slice) => [u32(slice.length), slice]));

export const gridPayload = (
  rows: number,
  columns: number,
  outputWidth: number,
  outputHeight: number,
): Buffer => {
  const large = outputWidth > 0xffff || outputHeight > 0xffff;
  return Buffer.concat([
    u8(0),
    u8(large ? 1 : 0),
    u8(rows - 1),
    u8(columns - 1),
    large ? u32(outputWidth) : u16(outputWidth),
    large ? u32(outputHeight) : u16(outputHeight),
  ]);
};

// --- file assembly ------------------------------------------------------

export interface BuildItem {
  readonly id: number;
  readonly type: string;
  readonly data: Buffer;
  /** Raw property boxes; `essential` marks each (defaults: hvcC/auxC yes). */
  readonly properties?: readonly { readonly box: Buffer; readonly essential?: boolean }[];
  readonly storage?: 'mdat' | 'idat';
}

export interface BuildReference {
  readonly type: string;
  readonly from: number;
  readonly to: readonly number[];
}

export interface BuildSpec {
  readonly primary: number;
  readonly items: readonly BuildItem[];
  readonly references?: readonly BuildReference[];
  readonly majorBrand?: string;
  /** Raw boxes appended inside `meta` after the standard ones (duplicate/misplaced-box fixtures). */
  readonly extraMetaBoxes?: readonly Buffer[];
  /** Raw boxes appended at top level after `mdat`. */
  readonly extraTopLevelBoxes?: readonly Buffer[];
}

export const buildHeif = (spec: BuildSpec): Buffer => {
  const ftyp = box(
    'ftyp',
    fourCc(spec.majorBrand ?? 'heic'),
    u32(0),
    fourCc('heic'),
    fourCc('mif1'),
  );

  const hdlr = fullBox(
    'hdlr',
    0,
    0,
    u32(0),
    fourCc('pict'),
    u32(0),
    u32(0),
    u32(0),
    u8(0),
  );
  const pitm = fullBox('pitm', 0, 0, u16(spec.primary));
  const infes = spec.items.map((item) =>
    fullBox('infe', 2, 0, u16(item.id), u16(0), fourCc(item.type), u8(0)),
  );
  const iinf = fullBox('iinf', 0, 0, u16(spec.items.length), ...infes);

  const references = spec.references ?? [];
  const iref =
    references.length === 0
      ? Buffer.alloc(0)
      : fullBox(
          'iref',
          0,
          0,
          ...references.map((reference) =>
            box(
              reference.type,
              u16(reference.from),
              u16(reference.to.length),
              ...reference.to.map((to) => u16(to)),
            ),
          ),
        );

  // ipco: property boxes deduplicated by Buffer identity; ipma: 1-based
  // indices, widened to 16 bits (flags & 1) when the pool outgrows 7 bits.
  const propertyBoxes: Buffer[] = [];
  const propertyIndex = new Map<Buffer, number>();
  const itemAssociations: {
    id: number;
    entries: { index: number; essential: boolean }[];
  }[] = [];
  for (const item of spec.items) {
    const entries: { index: number; essential: boolean }[] = [];
    for (const property of item.properties ?? []) {
      let index = propertyIndex.get(property.box);
      if (index === undefined) {
        propertyBoxes.push(property.box);
        index = propertyBoxes.length;
        propertyIndex.set(property.box, index);
      }
      const type = property.box.toString('latin1', 4, 8);
      const essential = property.essential ?? (type === 'hvcC' || type === 'auxC');
      entries.push({ index, essential });
    }
    itemAssociations.push({ id: item.id, entries });
  }
  const wide = propertyBoxes.length > 127;
  if (propertyBoxes.length > 32767) {
    throw new Error('builder supports at most 32767 properties');
  }
  const ipmaEntries = itemAssociations.map(({ id, entries }) =>
    Buffer.concat([
      u16(id),
      u8(entries.length),
      ...entries.map(({ index, essential }) =>
        wide ? u16((essential ? 0x8000 : 0) | index) : u8((essential ? 0x80 : 0) | index),
      ),
    ]),
  );
  const ipco = box('ipco', ...propertyBoxes);
  const ipma = fullBox('ipma', 0, wide ? 1 : 0, u32(spec.items.length), ...ipmaEntries);
  const iprp = box('iprp', ipco, ipma);

  // iloc: two passes — identical Buffer references share one mdat extent.
  const idatItems = spec.items.filter((item) => item.storage === 'idat');
  const idatChunks: Buffer[] = [];
  const idatOffsets = new Map<number, number>();
  for (const item of idatItems) {
    idatOffsets.set(
      item.id,
      idatChunks.reduce((sum, c) => sum + c.length, 0),
    );
    idatChunks.push(item.data);
  }
  const idatPayload = Buffer.concat(idatChunks);
  const idat = idatItems.length > 0 ? box('idat', idatPayload) : Buffer.alloc(0);

  const mdatItems = spec.items.filter((item) => item.storage !== 'idat');
  const mdatBuffers: Buffer[] = [];
  const mdatRelative = new Map<Buffer, number>();
  for (const item of mdatItems) {
    if (!mdatRelative.has(item.data)) {
      mdatRelative.set(
        item.data,
        mdatBuffers.reduce((sum, c) => sum + c.length, 0),
      );
      mdatBuffers.push(item.data);
    }
  }
  const mdatPayload = Buffer.concat(mdatBuffers);

  const ilocFor = (mdatPayloadStart: number): Buffer => {
    const entries = spec.items.map((item) => {
      const offset =
        item.storage === 'idat'
          ? (idatOffsets.get(item.id) ?? 0)
          : mdatPayloadStart + (mdatRelative.get(item.data) ?? 0);
      return Buffer.concat([
        u16(item.id),
        u16(item.storage === 'idat' ? 1 : 0), // construction method (v1)
        u16(0), // data_reference_index
        u16(1), // extent_count
        u32(offset),
        u32(item.data.length),
      ]);
    });
    return fullBox(
      'iloc',
      1,
      0,
      u8(0x44), // offset_size 4, length_size 4
      u8(0x00), // base_offset_size 0, index_size 0
      u16(spec.items.length),
      ...entries,
    );
  };

  // Compute layout with a placeholder iloc (its size is position-independent).
  const metaFor = (iloc: Buffer): Buffer =>
    fullBox(
      'meta',
      0,
      0,
      hdlr,
      pitm,
      iinf,
      iref,
      iprp,
      iloc,
      idat,
      ...(spec.extraMetaBoxes ?? []),
    );
  const placeholderMeta = metaFor(ilocFor(0));
  const mdatPayloadStart = ftyp.length + placeholderMeta.length + 8;
  const meta = metaFor(ilocFor(mdatPayloadStart));
  const mdat = box('mdat', mdatPayload);
  return Buffer.concat([ftyp, meta, mdat, ...(spec.extraTopLevelBoxes ?? [])]);
};
