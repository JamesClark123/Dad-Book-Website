import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { classifyIcc } from '../icc.js';

let srgbIcc: Buffer;
let p3Icc: Buffer;

const iccFor = async (profile: 'srgb' | 'p3'): Promise<Buffer> => {
  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 2, b: 3 } },
  })
    .withIccProfile(profile)
    .png()
    .toBuffer();
  const { icc } = await sharp(png).metadata();
  if (icc === undefined) {
    throw new Error('sharp attached no ICC profile');
  }
  return icc;
};

beforeAll(async () => {
  srgbIcc = await iccFor('srgb');
  p3Icc = await iccFor('p3');
});

describe('classifyIcc (research R8 step 3)', () => {
  it('classifies real sRGB and Display P3 profiles by their colorants', () => {
    expect(classifyIcc(srgbIcc)).toBe('srgb');
    expect(classifyIcc(p3Icc)).toBe('display-p3');
  });

  it('returns unknown for shifted colorants (e.g. Adobe-RGB-like)', () => {
    const shifted = Buffer.from(p3Icc);
    const tagCount = shifted.readUInt32BE(128);
    for (let i = 0; i < tagCount; i += 1) {
      const entry = 132 + i * 12;
      if (shifted.toString('latin1', entry, entry + 4) === 'rXYZ') {
        const offset = shifted.readUInt32BE(entry + 4);
        shifted.writeInt32BE(Math.round(0.6 * 65536), offset + 8);
      }
    }
    expect(classifyIcc(shifted)).toBe('unknown');
  });

  it('returns unknown for a linear TRC', () => {
    const linear = Buffer.from(srgbIcc);
    const tagCount = linear.readUInt32BE(128);
    for (let i = 0; i < tagCount; i += 1) {
      const entry = 132 + i * 12;
      if (linear.toString('latin1', entry, entry + 4) === 'rTRC') {
        const offset = linear.readUInt32BE(entry + 4);
        linear.write('curv', offset, 'latin1');
        linear.writeUInt32BE(0, offset + 4);
        linear.writeUInt32BE(0, offset + 8); // zero entries = identity
      }
    }
    expect(classifyIcc(linear)).toBe('unknown');
  });

  it('returns unknown for truncated or structurally broken profiles', () => {
    expect(classifyIcc(Buffer.alloc(16))).toBe('unknown');
    const bogusCount = Buffer.from(srgbIcc.subarray(0, 140));
    bogusCount.writeUInt32BE(10_000, 128);
    expect(classifyIcc(bogusCount)).toBe('unknown');
    const outsideTag = Buffer.from(srgbIcc);
    outsideTag.writeUInt32BE(srgbIcc.length * 2, 132 + 4);
    expect(classifyIcc(outsideTag)).toBe('unknown');
  });

  it('accepts a single-gamma curv TRC near 2.2 and refuses one far from it', () => {
    const withGamma = (gamma: number): Buffer => {
      const profile = Buffer.from(srgbIcc);
      const tagCount = profile.readUInt32BE(128);
      for (let i = 0; i < tagCount; i += 1) {
        const entry = 132 + i * 12;
        if (profile.toString('latin1', entry, entry + 4) === 'rTRC') {
          const offset = profile.readUInt32BE(entry + 4);
          profile.write('curv', offset, 'latin1');
          profile.writeUInt32BE(0, offset + 4);
          profile.writeUInt32BE(1, offset + 8);
          profile.writeUInt16BE(Math.round(gamma * 256), offset + 12);
        }
      }
      return profile;
    };
    expect(classifyIcc(withGamma(2.2))).toBe('srgb');
    expect(classifyIcc(withGamma(1.0))).toBe('unknown');
  });

  it('returns unknown for a colorant tag of the wrong type', () => {
    const wrongType = Buffer.from(srgbIcc);
    const tagCount = wrongType.readUInt32BE(128);
    for (let i = 0; i < tagCount; i += 1) {
      const entry = 132 + i * 12;
      if (wrongType.toString('latin1', entry, entry + 4) === 'gXYZ') {
        const offset = wrongType.readUInt32BE(entry + 4);
        wrongType.write('text', offset, 'latin1');
      }
    }
    expect(classifyIcc(wrongType)).toBe('unknown');
  });

  it('returns unknown when a colorant tag is missing', () => {
    const noColorants = Buffer.from(srgbIcc);
    const tagCount = noColorants.readUInt32BE(128);
    for (let i = 0; i < tagCount; i += 1) {
      const entry = 132 + i * 12;
      if (noColorants.toString('latin1', entry, entry + 4) === 'bXYZ') {
        noColorants.write('zXYZ', entry, 'latin1');
      }
    }
    expect(classifyIcc(noColorants)).toBe('unknown');
  });
});
