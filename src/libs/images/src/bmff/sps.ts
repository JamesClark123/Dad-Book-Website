/**
 * HEVC SPS reader (research R8 step 2): extracts the coded size, chroma
 * format, and conformance window from the SPS inside an item's `hvcC`
 * (HEVCDecoderConfigurationRecord). Emulation-prevention bytes are stripped
 * first; `chroma_format_idc` 3 (4:4:4) is reported so the caller can refuse
 * it with the colour remedy rather than a bare format error.
 */

import {
  BitReader,
  MAX_SIZE_UE_LEADING_ZEROS,
  stripEmulationPrevention,
  WalkerRefusalError,
} from './bit-reader.js';

export interface SpsInfo {
  readonly codedWidth: number;
  readonly codedHeight: number;
  readonly croppedWidth: number;
  readonly croppedHeight: number;
  /** 0 monochrome · 1 4:2:0 · 2 4:2:2 · 3 4:4:4 (refused by the caller). */
  readonly chromaFormatIdc: number;
}

const SPS_NAL_TYPE = 33;

/** Pulls the first SPS NAL out of an HEVCDecoderConfigurationRecord. */
export const spsFromHvcC = (hvcc: Buffer): Buffer => {
  // HEVCDecoderConfigurationRecord: 22 fixed bytes, then numOfArrays.
  if (hvcc.length < 23) {
    throw new WalkerRefusalError('hvcC too short');
  }
  const numArrays = hvcc[22];
  let offset = 23;
  for (let arrayIndex = 0; arrayIndex < numArrays; arrayIndex += 1) {
    if (offset + 3 > hvcc.length) {
      throw new WalkerRefusalError('hvcC array truncated');
    }
    const nalType = hvcc[offset] & 0x3f;
    const nalCount = hvcc.readUInt16BE(offset + 1);
    offset += 3;
    // Each NAL needs at least its 2-byte length prefix.
    if (offset + nalCount * 2 > hvcc.length) {
      throw new WalkerRefusalError('hvcC NAL count exceeds record');
    }
    for (let nalIndex = 0; nalIndex < nalCount; nalIndex += 1) {
      if (offset + 2 > hvcc.length) {
        throw new WalkerRefusalError('hvcC truncated');
      }
      const nalLength = hvcc.readUInt16BE(offset);
      offset += 2;
      if (offset + nalLength > hvcc.length) {
        throw new WalkerRefusalError('hvcC NAL overruns record');
      }
      if (nalType === SPS_NAL_TYPE) {
        return hvcc.subarray(offset, offset + nalLength);
      }
      offset += nalLength;
    }
  }
  throw new WalkerRefusalError('hvcC carries no SPS');
};

const SUB_WIDTH_C: Record<number, number> = { 0: 1, 1: 2, 2: 2, 3: 1 };
const SUB_HEIGHT_C: Record<number, number> = { 0: 1, 1: 2, 2: 1, 3: 1 };

const skipProfileTierLevel = (reader: BitReader, maxSubLayersMinus1: number): void => {
  // general_profile_space(2) + tier(1) + profile_idc(5) + compat(32) +
  // constraints(48) + level_idc(8) = 96 bits.
  reader.skipBits(96);
  if (maxSubLayersMinus1 === 0) {
    return;
  }
  const profilePresent: boolean[] = [];
  const levelPresent: boolean[] = [];
  for (let i = 0; i < maxSubLayersMinus1; i += 1) {
    profilePresent.push(reader.readBit() === 1);
    levelPresent.push(reader.readBit() === 1);
  }
  // reserved_zero_2bits for i = maxSubLayersMinus1 .. 7
  reader.skipBits(2 * (8 - maxSubLayersMinus1));
  for (let i = 0; i < maxSubLayersMinus1; i += 1) {
    if (profilePresent[i]) {
      reader.skipBits(88);
    }
    if (levelPresent[i]) {
      reader.skipBits(8);
    }
  }
};

/**
 * Parses an SPS NAL (length-prefixed payload from `hvcC`, including its
 * 2-byte NAL header) up to the conformance window.
 */
export const parseSps = (nal: Buffer): SpsInfo => {
  if (nal.length < 4) {
    throw new WalkerRefusalError('SPS too short');
  }
  const rbsp = stripEmulationPrevention(nal.subarray(2)); // drop NAL header
  const reader = new BitReader(rbsp);

  reader.skipBits(4); // sps_video_parameter_set_id
  const maxSubLayersMinus1 = reader.readBits(3);
  if (maxSubLayersMinus1 > 6) {
    throw new WalkerRefusalError('sps_max_sub_layers_minus1 out of range');
  }
  reader.skipBits(1); // sps_temporal_id_nesting_flag
  skipProfileTierLevel(reader, maxSubLayersMinus1);
  reader.readUe(); // sps_seq_parameter_set_id
  const chromaFormatIdc = reader.readUe();
  if (chromaFormatIdc > 3) {
    throw new WalkerRefusalError('chroma_format_idc out of range');
  }
  if (chromaFormatIdc === 3) {
    reader.skipBits(1); // separate_colour_plane_flag
  }
  const codedWidth = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
  const codedHeight = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
  if (codedWidth === 0 || codedHeight === 0) {
    throw new WalkerRefusalError('SPS declares a zero dimension');
  }
  let croppedWidth = codedWidth;
  let croppedHeight = codedHeight;
  if (reader.readBit() === 1) {
    const left = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
    const right = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
    const top = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
    const bottom = reader.readUe(MAX_SIZE_UE_LEADING_ZEROS);
    const subW = SUB_WIDTH_C[chromaFormatIdc];
    const subH = SUB_HEIGHT_C[chromaFormatIdc];
    croppedWidth = codedWidth - subW * (left + right);
    croppedHeight = codedHeight - subH * (top + bottom);
    if (croppedWidth <= 0 || croppedHeight <= 0) {
      throw new WalkerRefusalError('conformance window larger than the picture');
    }
  }
  return { codedWidth, codedHeight, croppedWidth, croppedHeight, chromaFormatIdc };
};
