/**
 * The positional-read interface the ISOBMFF walker and ICO checks read
 * through (research R8): backed by the upload's temp file in production and
 * by a Buffer in tests, so header checks never load the whole 20 MB file.
 */

import { close as fsClose, open as fsOpen, read as fsRead } from 'node:fs';
import { promisify } from 'node:util';

const open = promisify(fsOpen);
const read = promisify(fsRead);
const close = promisify(fsClose);

export interface PositionalReader {
  readonly size: number;
  /**
   * Reads exactly `length` bytes at `offset`. Throws a RangeError when the
   * range is outside the file — callers validate ranges first, so an
   * out-of-range read is a parsing bug surfaced loudly.
   */
  read(offset: number, length: number): Promise<Buffer>;
}

export const bufferReader = (buffer: Buffer): PositionalReader => ({
  size: buffer.length,
  read: async (offset, length) => {
    if (offset < 0 || length < 0 || offset + length > buffer.length) {
      throw new RangeError(
        `read of ${length} bytes at ${offset} is outside the ${buffer.length}-byte input`,
      );
    }
    return buffer.subarray(offset, offset + length);
  },
});

export interface FileReader extends PositionalReader {
  dispose(): Promise<void>;
}

export const fileReader = async (path: string, size: number): Promise<FileReader> => {
  const fd = await open(path, 'r');
  return {
    size,
    read: async (offset, length) => {
      if (offset < 0 || length < 0 || offset + length > size) {
        throw new RangeError(
          `read of ${length} bytes at ${offset} is outside the ${size}-byte file`,
        );
      }
      const buffer = Buffer.alloc(length);
      let done = 0;
      while (done < length) {
        const { bytesRead } = await read(fd, buffer, done, length - done, offset + done);
        if (bytesRead === 0) {
          throw new RangeError(`file truncated at ${offset + done}`);
        }
        done += bytesRead;
      }
      return buffer;
    },
    dispose: () => close(fd),
  };
};
