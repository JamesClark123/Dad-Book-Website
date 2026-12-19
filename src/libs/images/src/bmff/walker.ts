/**
 * Bounded ISOBMFF box walker (research R8 step 2). Iterative with an
 * explicit stack, every box's size validated against its parent, ≤ 10,000
 * boxes visited, every entry count checked against the bytes remaining
 * before its loop, and every read charged to a byte budget — each
 * violation a typed `WalkerRefusalError` ("unsupported format").
 *
 * The walker must see the same structure libheif does, so it is strict
 * where the two could disagree: the structural boxes (`meta`, `pitm`,
 * `iinf`, `iloc`, `iref`, `iprp`, `ipco`, `ipma`, `idat`) may each appear
 * once, and only under their proper parent (`meta` at top level; `pitm`,
 * `iinf`, `iref`, `iprp`, `iloc`, `idat` in `meta`; `ipco`/`ipma` in
 * `iprp`; `infe` in `iinf`). libheif reads the first of a duplicate and
 * ignores a misplaced box, so either would let the pre-flight check
 * different items than the decoder decodes; both are refused. Containers
 * are descended only under their proper parent, which bounds nesting at
 * four levels. The walker counts its work (boxes visited + bytes read) and
 * returns it with the result, so the fuzz tests bound it deterministically.
 */

import type { PositionalReader } from '../reader.js';
import { WalkerRefusalError } from './bit-reader.js';
import {
  parseIloc,
  parseInfe,
  parseIpma,
  parsePitm,
  parseReference,
  readUInt,
} from './box-parsers.js';
import type { CollectedMeta, CountingReader, WorkCounter } from './meta-types.js';

export type {
  CollectedMeta,
  CountingReader,
  ItemLocation,
  ItemReference,
  PropertyBox,
  WorkCounter,
} from './meta-types.js';

export const MAX_BOXES = 10_000;

/**
 * Bytes the pre-flight may read beyond twice the file size. The walker
 * reads each byte at most once, and the checks read each property or item
 * payload at most once (results are cached), so honest files stay well
 * under 2 × size; the slack covers the per-box headers.
 */
export const READ_BUDGET_SLACK_BYTES = 4 * 1024 * 1024;

export const countingReader = (
  reader: PositionalReader,
  work: WorkCounter,
): CountingReader => ({
  size: reader.size,
  read: async (offset, length) => {
    if (offset < 0 || length < 0 || offset + length > reader.size) {
      throw new WalkerRefusalError('read outside the file');
    }
    work.bytesRead += length;
    if (work.bytesRead > 2 * reader.size + READ_BUDGET_SLACK_BYTES) {
      throw new WalkerRefusalError('pre-flight read budget exhausted');
    }
    return reader.read(offset, length);
  },
});

interface Frame {
  offset: number;
  readonly end: number;
  readonly parentType: string;
  readonly irefVersion: number;
}

/** Each structural box's only allowed parent ('top' = the file itself). */
const PROPER_PARENT: Readonly<Record<string, string>> = {
  meta: 'top',
  pitm: 'meta',
  iinf: 'meta',
  iref: 'meta',
  iprp: 'meta',
  iloc: 'meta',
  idat: 'meta',
  ipco: 'iprp',
  ipma: 'iprp',
  infe: 'iinf',
};

/** Structural boxes that may appear at most once per file. */
const UNIQUE_BOXES = new Set([
  'meta',
  'pitm',
  'iinf',
  'iloc',
  'iref',
  'iprp',
  'ipco',
  'ipma',
  'idat',
]);

const CONTAINERS = new Set(['meta', 'iprp', 'ipco', 'iinf', 'iref']);

/** ipco children are properties and iref children are references: opaque. */
const OPAQUE_PARENTS = new Set(['ipco', 'iref']);

interface BoxHeader {
  readonly type: string;
  readonly payloadStart: number;
  readonly boxEnd: number;
}

const readBoxHeader = async (
  reader: CountingReader,
  frame: Frame,
): Promise<BoxHeader> => {
  const headerStart = frame.offset;
  const remaining = frame.end - headerStart;
  if (remaining < 8) {
    throw new WalkerRefusalError('trailing bytes too short for a box');
  }
  const header = await reader.read(headerStart, 8);
  let size = header.readUInt32BE(0);
  const type = header.toString('latin1', 4, 8);
  let payloadStart = headerStart + 8;
  if (size === 1) {
    if (remaining < 16) {
      throw new WalkerRefusalError('largesize header truncated');
    }
    const large = await reader.read(headerStart + 8, 8);
    size = Number(large.readBigUInt64BE(0));
    if (!Number.isSafeInteger(size) || size < 16 || size > remaining) {
      throw new WalkerRefusalError('largesize out of range');
    }
    payloadStart = headerStart + 16;
  } else if (size === 0) {
    if (frame.parentType !== 'top') {
      throw new WalkerRefusalError('size-0 box below top level');
    }
    size = remaining;
  } else if (size < 8 || size > remaining) {
    throw new WalkerRefusalError('box size out of range');
  }
  return { type, payloadStart, boxEnd: headerStart + size };
};

/** Refuses a structural box that is duplicated or not under its parent. */
const checkPlacement = (type: string, parentType: string, seen: Set<string>): void => {
  const properParent = PROPER_PARENT[type];
  if (properParent === undefined) {
    return;
  }
  if (properParent !== parentType) {
    throw new WalkerRefusalError(`${type} box misplaced under ${parentType}`);
  }
  if (UNIQUE_BOXES.has(type)) {
    if (seen.has(type)) {
      throw new WalkerRefusalError(`duplicate ${type} box`);
    }
    seen.add(type);
  }
};

/** The frame for a container's children (after its fullbox header). */
const containerFrame = async (
  reader: CountingReader,
  box: BoxHeader,
  frame: Frame,
): Promise<Frame> => {
  const { type, payloadStart, boxEnd } = box;
  if (type !== 'meta' && type !== 'iinf' && type !== 'iref') {
    return { offset: payloadStart, end: boxEnd, parentType: type, irefVersion: 0 };
  }
  const head = await reader.read(payloadStart, Math.min(8, boxEnd - payloadStart));
  if (head.length < 4) {
    throw new WalkerRefusalError('fullbox header truncated');
  }
  const version = head[0];
  let childStart = payloadStart + 4;
  if (type === 'iinf') {
    const countBytes = version === 0 ? 2 : 4;
    if (head.length < 4 + countBytes) {
      throw new WalkerRefusalError('iinf truncated');
    }
    const entryCount = readUInt(head, 4, countBytes);
    childStart += countBytes;
    // Each infe child is at least a 12-byte box.
    if (entryCount * 12 > boxEnd - childStart) {
      throw new WalkerRefusalError('iinf entry count exceeds box');
    }
  }
  return {
    offset: childStart,
    end: boxEnd,
    parentType: type,
    irefVersion: type === 'iref' ? version : frame.irefVersion,
  };
};

/** Payload bytes a leaf parser may load whole (all are small metadata boxes). */
const MAX_LEAF_PAYLOAD = 1 << 20;

const loadPayload = async (reader: CountingReader, box: BoxHeader): Promise<Buffer> => {
  const length = box.boxEnd - box.payloadStart;
  if (length > MAX_LEAF_PAYLOAD) {
    throw new WalkerRefusalError('metadata box implausibly large');
  }
  return reader.read(box.payloadStart, length);
};

const LEAF_PARSERS: Readonly<
  Record<string, (payload: Buffer, meta: CollectedMeta) => void>
> = {
  pitm: parsePitm,
  infe: parseInfe,
  iloc: parseIloc,
  ipma: parseIpma,
};

const collectLeaf = async (
  reader: CountingReader,
  box: BoxHeader,
  frame: Frame,
  meta: CollectedMeta,
): Promise<void> => {
  if (frame.parentType === 'ipco') {
    meta.properties.push({
      type: box.type,
      payloadStart: box.payloadStart,
      payloadLength: box.boxEnd - box.payloadStart,
    });
    return;
  }
  if (frame.parentType === 'iref') {
    parseReference(box.type, await loadPayload(reader, box), frame.irefVersion, meta);
    return;
  }
  if (box.type === 'idat') {
    meta.idat = { start: box.payloadStart, length: box.boxEnd - box.payloadStart };
    return;
  }
  const parse = LEAF_PARSERS[box.type];
  if (parse !== undefined) {
    parse(await loadPayload(reader, box), meta);
  }
  // Anything else is opaque (ftyp, mdat, hdlr, …).
};

/**
 * Walks the file and collects everything the HEIF checks need; `ipco`
 * children are recorded in order as the 1-based property list.
 */
export const walkHeif = async (
  rawReader: PositionalReader,
  work: WorkCounter = { boxes: 0, bytesRead: 0 },
): Promise<CollectedMeta> => {
  const reader = countingReader(rawReader, work);
  const meta: CollectedMeta = {
    primaryItemId: null,
    itemTypes: new Map(),
    locations: new Map(),
    references: [],
    properties: [],
    associations: new Map(),
    idat: null,
    work,
  };
  const seen = new Set<string>();
  const stack: Frame[] = [
    { offset: 0, end: reader.size, parentType: 'top', irefVersion: 0 },
  ];

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame === undefined || frame.offset >= frame.end) {
      stack.pop();
      continue;
    }
    work.boxes += 1;
    if (work.boxes > MAX_BOXES) {
      throw new WalkerRefusalError('too many boxes');
    }
    const box = await readBoxHeader(reader, frame);
    frame.offset = box.boxEnd; // advance before any descent
    if (!OPAQUE_PARENTS.has(frame.parentType)) {
      checkPlacement(box.type, frame.parentType, seen);
      if (CONTAINERS.has(box.type)) {
        stack.push(await containerFrame(reader, box, frame));
        continue;
      }
    }
    await collectLeaf(reader, box, frame, meta);
  }

  return meta;
};
