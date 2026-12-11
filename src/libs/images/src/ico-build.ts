/**
 * The ICO container writer (research R8 step 7): assembles a fresh icon from
 * re-encoded PNG frames, so nothing from the uploaded container survives.
 */

/** Assembles a fresh ICO container from re-encoded PNG frames (step 7). */
export const buildIco = (
  frames: readonly {
    readonly png: Buffer;
    readonly width: number;
    readonly height: number;
  }[],
): Buffer => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const directory = Buffer.alloc(frames.length * 16);
  let offset = 6 + directory.length;
  frames.forEach((frame, i) => {
    const base = i * 16;
    directory.writeUInt8(frame.width >= 256 ? 0 : frame.width, base);
    directory.writeUInt8(frame.height >= 256 ? 0 : frame.height, base + 1);
    directory.writeUInt8(0, base + 2);
    directory.writeUInt8(0, base + 3);
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(frame.png.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += frame.png.length;
  });
  return Buffer.concat([header, directory, ...frames.map((frame) => frame.png)]);
};
