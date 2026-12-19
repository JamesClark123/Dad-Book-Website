import { describe, expect, it } from 'vitest';
import {
  BitReader,
  stripEmulationPrevention,
  WalkerRefusalError,
} from '../bit-reader.js';
import { parseSps, spsFromHvcC } from '../sps.js';
import { encodeHevc } from '../../test-support/ffmpeg-hevc.js';
import { hvcC } from '../../test-support/heif-builder.js';

describe('stripEmulationPrevention', () => {
  it('turns every 00 00 03 into 00 00', () => {
    expect(
      stripEmulationPrevention(
        Buffer.from([0x11, 0x00, 0x00, 0x03, 0x01, 0x00, 0x00, 0x03, 0x03]),
      ),
    ).toEqual(Buffer.from([0x11, 0x00, 0x00, 0x01, 0x00, 0x00, 0x03]));
  });

  it('leaves 00 00 03 03 producing a literal 03', () => {
    expect(stripEmulationPrevention(Buffer.from([0x00, 0x00, 0x03, 0x00]))).toEqual(
      Buffer.from([0x00, 0x00, 0x00]),
    );
  });
});

describe('BitReader', () => {
  it('reads MSB-first and refuses over-wide exp-Golomb values', () => {
    const reader = new BitReader(Buffer.from([0b10110000]));
    expect(reader.readBit()).toBe(1);
    expect(reader.readBits(3)).toBe(0b011);
    expect(() => new BitReader(Buffer.alloc(8)).readUe()).toThrowError(
      WalkerRefusalError,
    );
  });

  it('decodes small exp-Golomb values', () => {
    // 1 → 0; 010 → 1; 011 → 2; 00100 → 3
    const reader = new BitReader(Buffer.from([0b10100110, 0b01000000]));
    expect(reader.readUe()).toBe(0);
    expect(reader.readUe()).toBe(1);
    expect(reader.readUe()).toBe(2);
    expect(reader.readUe()).toBe(3);
  });

  it('refuses reads past the end', () => {
    const reader = new BitReader(Buffer.from([0xff]));
    reader.readBits(8);
    expect(() => reader.readBit()).toThrowError(WalkerRefusalError);
  });
});

describe('parseSps on real x265 output', () => {
  it('reads the coded size of a 4:2:0 encode', async () => {
    const encoding = await encodeHevc({ width: 512, height: 512, fill: '#123456' });
    const sps = parseSps(encoding.sps);
    expect(sps.codedWidth).toBe(512);
    expect(sps.codedHeight).toBe(512);
    expect(sps.chromaFormatIdc).toBe(1);
    expect(sps.croppedWidth).toBe(512);
  });

  it('reads the conformance window of a non-multiple-of-8 picture', async () => {
    const encoding = await encodeHevc({ width: 500, height: 332, fill: '#222222' });
    const sps = parseSps(encoding.sps);
    expect(sps.croppedWidth).toBe(500);
    expect(sps.croppedHeight).toBe(332);
    expect(sps.codedWidth % 8).toBe(0);
    expect(sps.codedHeight % 8).toBe(0);
  });

  it('an SPS with an emulation-prevention byte before the size fields parses correctly', async () => {
    const encoding = await encodeHevc({ width: 496, height: 336, fill: '#010101' });
    // x265's constraint flags are all-zero, so the PTL region always carries
    // 00 00 03 escapes ahead of the size fields.
    expect(encoding.sps.includes(Buffer.from([0x00, 0x00, 0x03]))).toBe(true);
    const sps = parseSps(encoding.sps);
    expect(sps.croppedWidth).toBe(496);
    expect(sps.croppedHeight).toBe(336);
  });

  it('reports 4:2:2 and 4:4:4 chroma formats', async () => {
    const encoding422 = await encodeHevc({
      width: 256,
      height: 128,
      pixelFormat: 'yuv422p',
      fill: '#333333',
    });
    expect(parseSps(encoding422.sps).chromaFormatIdc).toBe(2);
    const encoding444 = await encodeHevc({
      width: 256,
      height: 128,
      pixelFormat: 'yuv444p',
      fill: '#333333',
    });
    expect(parseSps(encoding444.sps).chromaFormatIdc).toBe(3);
  });

  it('reports monochrome (4:0:0) — the common alpha-plane format', async () => {
    const encoding = await encodeHevc({
      width: 256,
      height: 128,
      pixelFormat: 'gray',
      fill: '#808080',
    });
    expect(parseSps(encoding.sps).chromaFormatIdc).toBe(0);
  });

  it('refuses sps_max_sub_layers_minus1 above 6', async () => {
    const encoding = await encodeHevc({ width: 64, height: 64, fill: '#000000' });
    const mutated = Buffer.from(encoding.sps);
    // byte 2: vps_id(4) | max_sub_layers_minus1(3) | nesting(1)
    mutated[2] = ((mutated[2] ?? 0) & 0xf0) | (7 << 1) | ((mutated[2] ?? 0) & 1);
    expect(() => parseSps(mutated)).toThrowError(WalkerRefusalError);
  });

  it('refuses a truncated SPS', () => {
    expect(() => parseSps(Buffer.from([0x42, 0x01]))).toThrowError(WalkerRefusalError);
    expect(() => parseSps(Buffer.from([0x42, 0x01, 0x01, 0x00]))).toThrowError(
      WalkerRefusalError,
    );
  });
});

describe('spsFromHvcC', () => {
  it('extracts the SPS array from a configuration record', async () => {
    const encoding = await encodeHevc({ width: 128, height: 64, fill: '#445566' });
    const record = hvcC(encoding);
    expect(spsFromHvcC(record.subarray(8))).toEqual(encoding.sps);
  });

  it('refuses records that are truncated or carry no SPS', async () => {
    const encoding = await encodeHevc({ width: 128, height: 64, fill: '#445566' });
    const record = hvcC(encoding).subarray(8);
    expect(() => spsFromHvcC(record.subarray(0, 10))).toThrowError(WalkerRefusalError);
    // Flip the SPS array's NAL type so no array is type 33.
    const noSps = Buffer.from(record);
    // numOfArrays at 22; first array header at 23 (VPS); walk to SPS array:
    const vpsLength = noSps.readUInt16BE(26);
    const spsArrayAt = 23 + 3 + 2 + vpsLength;
    noSps[spsArrayAt] = 0x80 | 34; // call it a PPS
    expect(() => spsFromHvcC(noSps)).toThrowError(/no SPS/);
  });

  it('refuses NAL counts that exceed the record', () => {
    const bogus = Buffer.alloc(30);
    bogus[22] = 1; // one array
    bogus[23] = 0x80 | 33;
    bogus.writeUInt16BE(400, 24); // 400 NALs cannot fit
    expect(() => spsFromHvcC(bogus)).toThrowError(WalkerRefusalError);
  });
});
