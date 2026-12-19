/**
 * nclx classification (FR-016e, PR review): primaries decide the gamut
 * first; the transfer only has to be an sRGB-compatible curve.
 */

import { describe, expect, it } from 'vitest';
import { bufferReader } from '../../reader.js';
import { makeSingleHeic } from '../../test-support/heif-fixtures.js';
import { classifyNclx } from '../heif-colour.js';
import { checkHeif } from '../heif-preflight.js';

const nclx = (primaries: number, transfer: number): Buffer => {
  const payload = Buffer.alloc(11);
  payload.write('nclx', 0, 'latin1');
  payload.writeUInt16BE(primaries, 4);
  payload.writeUInt16BE(transfer, 6);
  payload.writeUInt16BE(1, 8);
  return payload;
};

describe('classifyNclx', () => {
  it.each([
    [1, 1, 'srgb'],
    [1, 2, 'srgb'],
    [1, 6, 'srgb'], // BT.601 curve, written by some Android/camera encoders
    [1, 13, 'srgb'],
    [1, 14, 'srgb'],
    [12, 13, 'display-p3'],
    [12, 2, 'display-p3'],
    [12, 1, 'display-p3'],
    [2, 2, 'unspecified-as-srgb'],
    [2, 13, 'unspecified-as-srgb'],
    [9, 2, 'unknown'], // BT.2020 with an unspecified transfer: no longer sRGB
    [11, 13, 'unknown'], // DCI-P3 (DCI white)
    [9, 14, 'unknown'],
    [1, 16, 'unknown'], // PQ
    [12, 18, 'unknown'], // HLG
    [2, 8, 'unknown'], // linear
  ] as const)('primaries %d, transfer %d → %s', (primaries, transfer, expected) => {
    expect(classifyNclx(nclx(primaries, transfer))).toBe(expected);
  });

  it('refuses a truncated nclx', () => {
    expect(() => classifyNclx(Buffer.from('nclx', 'latin1'))).toThrow(
      'nclx colr truncated',
    );
  });
});

describe('through the pre-flight', () => {
  it('BT.2020 primaries with an unspecified transfer are refused as colour', async () => {
    const file = await makeSingleHeic({
      width: 64,
      height: 64,
      colr: { kind: 'nclx', primaries: 9, transfer: 2 },
    });
    expect(await checkHeif(bufferReader(file))).toMatchObject({
      ok: false,
      kind: 'colour',
    });
  });

  it('BT.709 primaries with the BT.601 transfer pass through as sRGB', async () => {
    const file = await makeSingleHeic({
      width: 64,
      height: 64,
      colr: { kind: 'nclx', primaries: 1, transfer: 6 },
    });
    expect(await checkHeif(bufferReader(file))).toMatchObject({
      ok: true,
      colour: 'srgb',
    });
  });
});
