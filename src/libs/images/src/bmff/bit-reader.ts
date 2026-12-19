/**
 * MSB-first bit reader for HEVC SPS parsing (research R8 step 2). Every
 * read is bounded by the buffer; `ue(v)` refuses more than 31 leading zero
 * bits (fewer where the caller says so: picture sizes and crop offsets
 * allow 16) — both surface as `WalkerRefusalError`, the walker's typed
 * "unsupported format" refusal.
 */

/** Leading-zero cap for size fields: values up to 2^17 − 2, far above any picture side. */
export const MAX_SIZE_UE_LEADING_ZEROS = 16;

export class WalkerRefusalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WalkerRefusalError';
  }
}

export class BitReader {
  private readonly bytes: Buffer;
  private bitOffset = 0;

  constructor(bytes: Buffer) {
    this.bytes = bytes;
  }

  readBit(): number {
    const byteIndex = this.bitOffset >> 3;
    if (byteIndex >= this.bytes.length) {
      throw new WalkerRefusalError('SPS truncated');
    }
    const byte = this.bytes[byteIndex];
    const bit = (byte >> (7 - (this.bitOffset & 7))) & 1;
    this.bitOffset += 1;
    return bit;
  }

  readBits(count: number): number {
    if (count > 32) {
      throw new WalkerRefusalError('bit read too wide');
    }
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      value = (value << 1) | this.readBit();
    }
    return value >>> 0;
  }

  skipBits(count: number): void {
    const end = this.bitOffset + count;
    if (end > this.bytes.length * 8) {
      throw new WalkerRefusalError('SPS truncated');
    }
    this.bitOffset = end;
  }

  /**
   * Unsigned exp-Golomb; refuses more than `maxLeadingZeros` (≤ 31) leading
   * zeros. `2 ** n` rather than `1 << n`, which is negative at n = 31.
   */
  readUe(maxLeadingZeros = 31): number {
    let leadingZeros = 0;
    while (this.readBit() === 0) {
      leadingZeros += 1;
      if (leadingZeros > maxLeadingZeros) {
        throw new WalkerRefusalError('exp-Golomb value too wide');
      }
    }
    if (leadingZeros === 0) {
      return 0;
    }
    return 2 ** leadingZeros - 1 + this.readBits(leadingZeros);
  }
}

/** Strips emulation-prevention bytes: each `00 00 03` becomes `00 00`. */
export const stripEmulationPrevention = (nal: Buffer): Buffer => {
  const out = Buffer.alloc(nal.length);
  let outLength = 0;
  let zeros = 0;
  for (const byte of nal) {
    if (zeros === 2 && byte === 0x03) {
      zeros = 0;
      continue; // drop the escape byte
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    out[outLength] = byte;
    outLength += 1;
  }
  return out.subarray(0, outLength);
};
