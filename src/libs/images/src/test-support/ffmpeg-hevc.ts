/**
 * Test-support HEVC encoding via ffmpeg-static's libx265: produces the raw
 * parameter sets and slice NALs the HEIF builder assembles into fixture
 * files. Lossless, with explicit VUI colour signalling, so swatch fixtures
 * round-trip within the tests' ΔE tolerance.
 */

import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

const runFfmpeg = (args: readonly string[], input?: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    if (ffmpegPath === null) {
      reject(new Error('ffmpeg-static provides no binary on this platform'));
      return;
    }
    const child = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'inherit'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(`ffmpeg exited with code ${code ?? 'null'}`));
      }
    });
    child.stdin.end(input);
  });

export interface HevcEncoding {
  readonly vps: Buffer;
  readonly sps: Buffer;
  readonly pps: Buffer;
  readonly slices: readonly Buffer[];
  readonly chromaFormatIdc: 0 | 1 | 2 | 3;
}

export type PixelFormat = 'yuv420p' | 'yuv422p' | 'yuv444p' | 'gray';

const CHROMA_BY_FORMAT: Record<PixelFormat, 0 | 1 | 2 | 3> = {
  gray: 0,
  yuv420p: 1,
  yuv422p: 2,
  yuv444p: 3,
};

export interface EncodeOptions {
  readonly width: number;
  readonly height: number;
  readonly pixelFormat?: PixelFormat;
  /** Solid fill (hex like `#80ff40`); ignored when `pngInput` is given. */
  readonly fill?: string;
  /** Encode this PNG's pixels instead of a solid fill. */
  readonly pngInput?: Buffer;
  /** x265 VUI colour signalling (defaults to bt709 matrix, sRGB-ish). */
  readonly colorprim?: string;
  readonly transfer?: string;
}

const splitAnnexB = (stream: Buffer): Buffer[] => {
  const nals: Buffer[] = [];
  let i = 0;
  const findStart = (from: number): number => {
    for (let k = from; k + 3 <= stream.length; k += 1) {
      if (stream[k] === 0 && stream[k + 1] === 0) {
        if (stream[k + 2] === 1) {
          return k;
        }
        if (stream[k + 2] === 0 && stream[k + 3] === 1) {
          return k;
        }
      }
    }
    return -1;
  };
  i = findStart(0);
  while (i !== -1) {
    const codeLength = stream[i + 2] === 1 ? 3 : 4;
    const payloadStart = i + codeLength;
    const next = findStart(payloadStart);
    const end = next === -1 ? stream.length : next;
    nals.push(stream.subarray(payloadStart, end));
    i = next;
  }
  return nals;
};

const nalType = (nal: Buffer): number => ((nal[0] ?? 0) >> 1) & 0x3f;

export const encodeHevc = async (options: EncodeOptions): Promise<HevcEncoding> => {
  const pixelFormat = options.pixelFormat ?? 'yuv420p';
  const input = options.pngInput
    ? ['-f', 'png_pipe', '-i', 'pipe:0']
    : [
        '-f',
        'lavfi',
        '-i',
        `color=c=${options.fill ?? '#808080'}:s=${options.width}x${options.height}`,
      ];
  const x265Params = [
    'log-level=error',
    'lossless=1',
    `colorprim=${options.colorprim ?? 'bt709'}`,
    `transfer=${options.transfer ?? 'iec61966-2-1'}`,
    'colormatrix=bt709',
    'range=full',
  ].join(':');
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    ...input,
    '-vf',
    'scale=out_color_matrix=bt709:out_range=full:flags=accurate_rnd+full_chroma_int',
    '-frames:v',
    '1',
    '-pix_fmt',
    pixelFormat,
    '-c:v',
    'libx265',
    '-x265-params',
    x265Params,
    '-f',
    'hevc',
    'pipe:1',
  ];
  const stdout = await runFfmpeg(args, options.pngInput);
  const nals = splitAnnexB(stdout);
  let vps: Buffer | null = null;
  let sps: Buffer | null = null;
  let pps: Buffer | null = null;
  const slices: Buffer[] = [];
  for (const nal of nals) {
    const type = nalType(nal);
    if (type === 32) {
      vps = nal;
    } else if (type === 33) {
      sps = nal;
    } else if (type === 34) {
      pps = nal;
    } else if (type <= 31) {
      slices.push(nal);
    }
  }
  if (vps === null || sps === null || pps === null || slices.length === 0) {
    throw new Error('x265 output missing parameter sets or slices');
  }
  return { vps, sps, pps, slices, chromaFormatIdc: CHROMA_BY_FORMAT[pixelFormat] };
};
