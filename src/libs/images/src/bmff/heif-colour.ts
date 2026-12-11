/**
 * HEIC/HEIF colour classification (research R8 step 3, FR-016e): the
 * primary's `colr` (a grid without one falls back to its first tile's)
 * decides sRGB pass-through, Display P3 conversion, or refusal.
 *
 * `nclx` is decided on the primaries first, because they set the gamut:
 * BT.709 (1) is sRGB, Display P3 (12) is converted, unspecified (2) is
 * treated as sRGB like a missing `colr` (some Android encoders write it);
 * anything else (BT.2020, DCI-P3, …) is refused. The transfer then only
 * has to be one sRGB-compatible curve — unspecified (2), BT.709 (1),
 * BT.601 (6, the same curve), sRGB (13), or BT.2020 10-bit (14, the same
 * curve as BT.709); PQ, HLG, linear and the rest are refused.
 */

import type { ColourClassification, PreflightRefusal } from '../types.js';
import { WalkerRefusalError } from './bit-reader.js';
import { COLOUR_MESSAGE, refuse } from './heif-messages.js';
import { type Ctx, propertiesOf, propertyPayload } from './heif-items.js';
import { classifyIcc, type IccClass } from './icc.js';

type NclxClass = ColourClassification | 'unspecified-as-srgb' | 'unknown';

const SRGB_COMPATIBLE_TRANSFERS = new Set([1, 2, 6, 13, 14]);

const PRIMARIES_CLASS: Readonly<Record<number, NclxClass>> = {
  1: 'srgb',
  2: 'unspecified-as-srgb',
  12: 'display-p3',
};

export const classifyNclx = (payload: Buffer): NclxClass => {
  if (payload.length < 11) {
    throw new WalkerRefusalError('nclx colr truncated');
  }
  const primaries = payload.readUInt16BE(4);
  const transfer = payload.readUInt16BE(6);
  const byPrimaries = PRIMARIES_CLASS[primaries];
  if (byPrimaries === undefined || !SRGB_COMPATIBLE_TRANSFERS.has(transfer)) {
    return 'unknown';
  }
  return byPrimaries;
};

const MAX_COLR_BYTES = 1 << 20;

interface ColrReading {
  readonly icc: IccClass | null;
  readonly nclx: NclxClass | null;
}

const readColrBoxes = async (
  ctx: Ctx,
  itemId: number,
  fallbackItemId: number | null,
): Promise<ColrReading | PreflightRefusal | null> => {
  let colrBoxes = propertiesOf(ctx, itemId).filter((p) => p.type === 'colr');
  if (colrBoxes.length === 0 && fallbackItemId !== null) {
    colrBoxes = propertiesOf(ctx, fallbackItemId).filter((p) => p.type === 'colr');
  }
  if (colrBoxes.length === 0) {
    return null;
  }
  let icc: IccClass | null = null;
  let nclx: NclxClass | null = null;
  for (const box of colrBoxes) {
    if (box.payloadLength > MAX_COLR_BYTES) {
      throw new WalkerRefusalError('colr implausibly large');
    }
    const payload = await propertyPayload(ctx, box);
    const colourType = payload.toString('latin1', 0, 4);
    if (colourType === 'nclx') {
      nclx = classifyNclx(payload);
    } else if (colourType === 'prof' || colourType === 'rICC') {
      icc = classifyIcc(payload.subarray(4));
    } else {
      return refuse('colour', COLOUR_MESSAGE, { detail: `colr type ${colourType}` });
    }
  }
  return { icc, nclx };
};

const classifyWithIcc = (
  icc: IccClass,
  nclx: NclxClass | null,
): ColourClassification | PreflightRefusal => {
  if (icc === 'unknown') {
    return refuse('colour', COLOUR_MESSAGE, { detail: 'unrecognized ICC profile' });
  }
  // The ICC takes precedence; refuse only when a definite nclx disagrees.
  if (nclx !== null && nclx !== 'unspecified-as-srgb' && nclx !== icc) {
    return refuse('colour', COLOUR_MESSAGE, {
      detail: `ICC says ${icc} but nclx says ${nclx}`,
    });
  }
  return icc;
};

export const classifyColour = async (
  ctx: Ctx,
  primaryId: number,
  firstTileId: number | null,
): Promise<ColourClassification | PreflightRefusal> => {
  const reading = await readColrBoxes(ctx, primaryId, firstTileId);
  if (reading === null) {
    return 'srgb'; // the HEIF default
  }
  if ('ok' in reading) {
    return reading;
  }
  if (reading.icc !== null) {
    return classifyWithIcc(reading.icc, reading.nclx);
  }
  if (reading.nclx === 'unknown') {
    return refuse('colour', COLOUR_MESSAGE, { detail: 'nclx colour space unsupported' });
  }
  return reading.nclx === 'display-p3' ? 'display-p3' : 'srgb';
};
