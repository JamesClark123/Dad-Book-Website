/**
 * Leaf-box parsers for the ISOBMFF walker (research R8 step 2): `pitm`,
 * `infe`, `iloc`, `ipma`, and the `iref` children. Every count is checked
 * against the bytes left before its loop, and an item id that appears twice
 * in `infe`, `iloc`, or `ipma` is refused: libheif keeps the first entry
 * while a map keeps the last, so a duplicate would let the pre-flight check
 * a different item than the decoder decodes.
 */

import { WalkerRefusalError } from './bit-reader.js';
import type { CollectedMeta } from './meta-types.js';

export const readUInt = (buffer: Buffer, offset: number, bytes: number): number => {
  let value = 0;
  for (let i = 0; i < bytes; i += 1) {
    value = value * 256 + buffer[offset + i];
  }
  if (!Number.isSafeInteger(value)) {
    throw new WalkerRefusalError('integer field too large');
  }
  return value;
};

const refuseDuplicateItem = (
  seen: ReadonlyMap<number, unknown>,
  itemId: number,
  box: string,
): void => {
  if (seen.has(itemId)) {
    throw new WalkerRefusalError(`item ${itemId} appears twice in ${box}`);
  }
};

export const parsePitm = (payload: Buffer, meta: CollectedMeta): void => {
  const version = payload[0];
  const idBytes = version === 0 ? 2 : 4;
  if (payload.length < 4 + idBytes) {
    throw new WalkerRefusalError('pitm truncated');
  }
  meta.primaryItemId = readUInt(payload, 4, idBytes);
};

export const parseInfe = (payload: Buffer, meta: CollectedMeta): void => {
  const version = payload[0];
  if (version < 2) {
    throw new WalkerRefusalError('infe version unsupported');
  }
  const idBytes = version === 2 ? 2 : 4;
  if (payload.length < 4 + idBytes + 2 + 4) {
    throw new WalkerRefusalError('infe truncated');
  }
  const itemId = readUInt(payload, 4, idBytes);
  refuseDuplicateItem(meta.itemTypes, itemId, 'infe');
  const typeOffset = 4 + idBytes + 2;
  const itemType = payload.toString('latin1', typeOffset, typeOffset + 4);
  meta.itemTypes.set(itemId, itemType);
};

export const parseIloc = (payload: Buffer, meta: CollectedMeta): void => {
  const version = payload[0];
  if (version > 2) {
    throw new WalkerRefusalError('iloc version unsupported');
  }
  if (payload.length < 8) {
    throw new WalkerRefusalError('iloc truncated');
  }
  const sizes = payload[4];
  const offsetSize = (sizes >> 4) & 0xf;
  const lengthSize = sizes & 0xf;
  const sizes2 = payload[5];
  const baseOffsetSize = (sizes2 >> 4) & 0xf;
  const indexSize = version === 0 ? 0 : sizes2 & 0xf;
  for (const fieldSize of [offsetSize, lengthSize, baseOffsetSize, indexSize]) {
    if (fieldSize !== 0 && fieldSize !== 4 && fieldSize !== 8) {
      throw new WalkerRefusalError('iloc field size invalid');
    }
  }
  let cursor = 6;
  const countBytes = version === 2 ? 4 : 2;
  const itemCount = readUInt(payload, cursor, countBytes);
  cursor += countBytes;
  const idBytes = version === 2 ? 4 : 2;
  const minPerItem = idBytes + (version === 0 ? 0 : 2) + 2 + baseOffsetSize + 2;
  if (itemCount * minPerItem > payload.length - cursor) {
    throw new WalkerRefusalError('iloc item count exceeds box');
  }
  for (let i = 0; i < itemCount; i += 1) {
    const itemId = readUInt(payload, cursor, idBytes);
    refuseDuplicateItem(meta.locations, itemId, 'iloc');
    cursor += idBytes;
    let constructionMethod = 0;
    if (version !== 0) {
      constructionMethod = readUInt(payload, cursor, 2) & 0xf;
      cursor += 2;
    }
    cursor += 2; // data_reference_index
    const baseOffset =
      baseOffsetSize === 0 ? 0 : readUInt(payload, cursor, baseOffsetSize);
    cursor += baseOffsetSize;
    const extentCount = readUInt(payload, cursor, 2);
    cursor += 2;
    const perExtent = indexSize + offsetSize + lengthSize;
    if (extentCount * perExtent > payload.length - cursor) {
      throw new WalkerRefusalError('iloc extent count exceeds box');
    }
    const extents: { offset: number; length: number }[] = [];
    for (let e = 0; e < extentCount; e += 1) {
      cursor += indexSize;
      const extentOffset = offsetSize === 0 ? 0 : readUInt(payload, cursor, offsetSize);
      cursor += offsetSize;
      const extentLength = lengthSize === 0 ? 0 : readUInt(payload, cursor, lengthSize);
      cursor += lengthSize;
      extents.push({ offset: baseOffset + extentOffset, length: extentLength });
    }
    meta.locations.set(itemId, { constructionMethod, baseOffset, extents });
  }
};

export const parseIpma = (payload: Buffer, meta: CollectedMeta): void => {
  const version = payload[0];
  const flags = readUInt(payload, 1, 3);
  if (payload.length < 8) {
    throw new WalkerRefusalError('ipma truncated');
  }
  const entryCount = readUInt(payload, 4, 4);
  let cursor = 8;
  const idBytes = version < 1 ? 2 : 4;
  const assocBytes = (flags & 1) === 1 ? 2 : 1;
  if (entryCount * (idBytes + 1) > payload.length - cursor) {
    throw new WalkerRefusalError('ipma entry count exceeds box');
  }
  for (let i = 0; i < entryCount; i += 1) {
    const itemId = readUInt(payload, cursor, idBytes);
    refuseDuplicateItem(meta.associations, itemId, 'ipma');
    cursor += idBytes;
    const associationCount = payload[cursor];
    cursor += 1;
    if (associationCount * assocBytes > payload.length - cursor) {
      throw new WalkerRefusalError('ipma association count exceeds box');
    }
    const indices: number[] = [];
    for (let a = 0; a < associationCount; a += 1) {
      const raw = readUInt(payload, cursor, assocBytes);
      cursor += assocBytes;
      const mask = assocBytes === 2 ? 0x7fff : 0x7f;
      const index = raw & mask;
      if (index !== 0) {
        indices.push(index);
      }
    }
    meta.associations.set(itemId, indices);
  }
};

export const parseReference = (
  type: string,
  payload: Buffer,
  irefVersion: number,
  meta: CollectedMeta,
): void => {
  const idBytes = irefVersion === 0 ? 2 : 4;
  if (payload.length < idBytes + 2) {
    throw new WalkerRefusalError('item reference truncated');
  }
  const from = readUInt(payload, 0, idBytes);
  const count = readUInt(payload, idBytes, 2);
  const listStart = idBytes + 2;
  if (count * idBytes > payload.length - listStart) {
    throw new WalkerRefusalError('item reference count exceeds box');
  }
  const to: number[] = [];
  for (let i = 0; i < count; i += 1) {
    to.push(readUInt(payload, listStart + i * idBytes, idBytes));
  }
  meta.references.push({ type, from, to });
};
