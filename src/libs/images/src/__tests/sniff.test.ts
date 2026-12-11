import { describe, expect, it } from 'vitest';
import { sniffContentType } from '../sniff.js';

const isoBmff = (major: string, compatible: string[] = []): Buffer => {
  const brands = Buffer.concat([
    Buffer.from(major, 'latin1'),
    Buffer.from([0, 0, 0, 0]),
    ...compatible.map((brand) => Buffer.from(brand, 'latin1')),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + brands.length);
  return Buffer.concat([size, Buffer.from('ftyp', 'latin1'), brands, Buffer.alloc(32)]);
};

describe('sniffContentType (FR-016c magic bytes)', () => {
  it('sniffs JPEG', () => {
    expect(sniffContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(
      'image/jpeg',
    );
  });

  it('sniffs PNG', () => {
    expect(
      sniffContentType(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
      ),
    ).toBe('image/png');
  });

  it('sniffs WebP (RIFF container)', () => {
    const header = Buffer.alloc(16);
    header.write('RIFF', 0, 'latin1');
    header.write('WEBP', 8, 'latin1');
    expect(sniffContentType(header)).toBe('image/webp');
  });

  it('sniffs ICO', () => {
    expect(sniffContentType(Buffer.from([0, 0, 1, 0, 2, 0, 0, 0]))).toBe('image/x-icon');
  });

  it('sniffs HEIC and HEIF brands', () => {
    expect(sniffContentType(isoBmff('heic'))).toBe('image/heic');
    expect(sniffContentType(isoBmff('heix'))).toBe('image/heic');
    expect(sniffContentType(isoBmff('mif1'))).toBe('image/heif');
    expect(sniffContentType(isoBmff('mif1', ['heic']))).toBe('image/heic');
  });

  it('sniffs AVIF, compatible brands included', () => {
    expect(sniffContentType(isoBmff('avif'))).toBe('image/avif');
    expect(sniffContentType(isoBmff('mif1', ['avif']))).toBe('image/avif');
  });

  it('returns null off the allowlist', () => {
    expect(sniffContentType(Buffer.from('GIF89a........', 'latin1'))).toBeNull();
    expect(sniffContentType(Buffer.from('%PDF-1.7......', 'latin1'))).toBeNull();
    expect(sniffContentType(isoBmff('qt  '))).toBeNull(); // QuickTime movie
    expect(sniffContentType(Buffer.alloc(4))).toBeNull();
    expect(sniffContentType(Buffer.from([0, 0, 2, 0, 1, 0]))).toBeNull(); // .cur
  });

  it('refuses a malformed ftyp size', () => {
    const header = Buffer.alloc(32);
    header.writeUInt32BE(9); // not a multiple of 4
    header.write('ftyp', 4, 'latin1');
    header.write('heic', 8, 'latin1');
    expect(sniffContentType(header)).toBeNull();
  });
});
