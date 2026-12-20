/**
 * `ue(v)` at the edges (PR review): 31 leading zeros used to overflow
 * `1 << 31` into a negative number; size fields now allow only 16.
 */

import { describe, expect, it } from 'vitest';
import {
  BitReader,
  MAX_SIZE_UE_LEADING_ZEROS,
  WalkerRefusalError,
} from '../bit-reader.js';

/** An exp-Golomb code with `zeros` leading zeros and an all-ones suffix. */
const ueBits = (zeros: number): Buffer => {
  const bits = `${'0'.repeat(zeros)}1${'1'.repeat(zeros)}`;
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8 + 8, '0');
  const bytes = Buffer.alloc(padded.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(padded.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
};

describe('BitReader.readUe', () => {
  it('reads 0 and small codes', () => {
    expect(new BitReader(Buffer.from([0b1_010_0000])).readUe()).toBe(0);
    const reader = new BitReader(Buffer.from([0b010_011_00]));
    expect(reader.readUe()).toBe(1);
    expect(reader.readUe()).toBe(2);
  });

  it('31 leading zeros give 2^32 − 2, a positive number (no 32-bit overflow)', () => {
    expect(new BitReader(ueBits(31)).readUe()).toBe(2 ** 32 - 2);
  });

  it('32 leading zeros are refused', () => {
    expect(() => new BitReader(ueBits(32)).readUe()).toThrow(WalkerRefusalError);
  });

  it(`size fields allow ${MAX_SIZE_UE_LEADING_ZEROS} leading zeros and refuse more`, () => {
    expect(new BitReader(ueBits(16)).readUe(MAX_SIZE_UE_LEADING_ZEROS)).toBe(2 ** 17 - 2);
    expect(() => new BitReader(ueBits(17)).readUe(MAX_SIZE_UE_LEADING_ZEROS)).toThrow(
      'exp-Golomb value too wide',
    );
  });
});
