/**
 * Display P3 → sRGB conversion, in place on decoded RGBA (research R8
 * step 6): linearize with the sRGB transfer (which P3 shares), apply the
 * D65 P3→sRGB matrix, clip to gamut, re-encode. LUT-backed so a 64 MP
 * frame converts without 10⁸ pow() calls; alpha is untouched.
 */

// Linear Display P3 → linear sRGB (both D65; CSS Color 4 matrices).
const M = [
  [1.224940176280559, -0.22494017628056, 0],
  [-0.04205695470968802, 1.042056954709688, 0],
  [-0.01963755459033443, -0.07863604555063188, 1.098273590140963],
] as const;

const srgbDecode = (encoded: number): number =>
  encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;

const srgbEncode = (linear: number): number =>
  linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;

const LINEARIZE = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  LINEARIZE[i] = srgbDecode(i / 255);
}

const ENCODE_STEPS = 65536;
const ENCODE = new Uint8Array(ENCODE_STEPS);
for (let i = 0; i < ENCODE_STEPS; i += 1) {
  ENCODE[i] = Math.round(srgbEncode(i / (ENCODE_STEPS - 1)) * 255);
}

const clip01 = (value: number): number => (value < 0 ? 0 : Math.min(value, 1));

/** Converts an RGBA buffer's colour from Display P3 to sRGB in place. */
export const convertP3ToSrgbInPlace = (rgba: Uint8Array): void => {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = LINEARIZE[rgba[i]];
    const g = LINEARIZE[rgba[i + 1]];
    const b = LINEARIZE[rgba[i + 2]];
    const row0 = M[0];
    const row1 = M[1];
    const row2 = M[2];
    const outR = clip01(row0[0] * r + row0[1] * g + row0[2] * b);
    const outG = clip01(row1[0] * r + row1[1] * g + row1[2] * b);
    const outB = clip01(row2[0] * r + row2[1] * g + row2[2] * b);
    rgba[i] = ENCODE[Math.round(outR * (ENCODE_STEPS - 1))];
    rgba[i + 1] = ENCODE[Math.round(outG * (ENCODE_STEPS - 1))];
    rgba[i + 2] = ENCODE[Math.round(outB * (ENCODE_STEPS - 1))];
  }
};

/** Exact (non-LUT) conversion of one pixel, for tests to compare against. */
export const convertP3PixelExact = (
  rgb: readonly [number, number, number],
): readonly [number, number, number] => {
  const [r, g, b] = rgb.map((channel) => srgbDecode(channel / 255)) as [
    number,
    number,
    number,
  ];
  const out = M.map((row) => clip01(row[0] * r + row[1] * g + row[2] * b));
  return [
    Math.round(srgbEncode(out[0]) * 255),
    Math.round(srgbEncode(out[1]) * 255),
    Math.round(srgbEncode(out[2]) * 255),
  ];
};
