/**
 * Test-support: the PR review's crafted cap-bypass HEICs, rebuilt from a
 * REAL tile lifted out of `__tests/fixtures/iphone-portrait.heic` (its
 * `hvcC` and slice data, unchanged), so libheif decodes them exactly as it
 * would an attacker's file:
 * - `twoPrimariesHeic`: two `pitm` boxes, the first (libheif's choice)
 *   naming an N×N grid of the tile, the second naming one 512×512 tile.
 * - `unreferencedGridHeic`: the primary is one 512×512 tile, and an
 *   unreferenced N×N grid of the same tile has the lowest item id, so it is
 *   the decoder's `images[0]`.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { walkHeif } from '../bmff/walker.js';
import { bufferReader } from '../reader.js';
import { type BuildItem, buildHeif, fullBox, gridPayload, ispe } from './heif-builder.js';

const FIXTURE = join(
  import.meta.dirname,
  '..',
  '__tests',
  'fixtures',
  'iphone-portrait.heic',
);

export interface FixtureTile {
  /** The tile's whole `hvcC` box, byte for byte. */
  readonly hvcC: Buffer;
  /** The tile's slice data (its `iloc` extents, concatenated). */
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
}

let cached: Promise<FixtureTile> | undefined;

const extractTile = async (): Promise<FixtureTile> => {
  const file = await readFile(FIXTURE);
  const meta = await walkHeif(bufferReader(file));
  const dimg = meta.references.find(
    (reference) => reference.type === 'dimg' && reference.from === meta.primaryItemId,
  );
  const tileId = dimg?.to[0];
  const location = tileId === undefined ? undefined : meta.locations.get(tileId);
  if (tileId === undefined || location === undefined) {
    throw new Error('fixture has no grid tile');
  }
  const properties = (meta.associations.get(tileId) ?? []).map(
    (index) => meta.properties[index - 1],
  );
  const hvcC = properties.find((property) => property?.type === 'hvcC');
  const size = properties.find((property) => property?.type === 'ispe');
  if (hvcC === undefined || size === undefined) {
    throw new Error('fixture tile lacks hvcC or ispe');
  }
  const ispePayload = file.subarray(size.payloadStart, size.payloadStart + 12);
  return {
    hvcC: file.subarray(hvcC.payloadStart - 8, hvcC.payloadStart + hvcC.payloadLength),
    data: Buffer.concat(
      location.extents.map((extent) =>
        file.subarray(extent.offset, extent.offset + extent.length),
      ),
    ),
    width: ispePayload.readUInt32BE(4),
    height: ispePayload.readUInt32BE(8),
  };
};

export const fixtureTile = (): Promise<FixtureTile> => {
  cached ??= extractTile();
  return cached;
};

const GRID_ID = 1;
const SINGLE_ID = 2;

/** Item 1: an N×N grid of the tile (tiles 10…); item 2: the tile alone. */
const gridAndSingleItems = (
  tile: FixtureTile,
  gridSide: number,
): { items: BuildItem[]; tileIds: number[] } => {
  const tileIspe = ispe(tile.width, tile.height);
  const tileProperties = [{ box: tile.hvcC }, { box: tileIspe }];
  const tileIds = Array.from({ length: gridSide * gridSide }, (_, i) => 10 + i);
  const items: BuildItem[] = [
    {
      id: GRID_ID,
      type: 'grid',
      data: gridPayload(
        gridSide,
        gridSide,
        gridSide * tile.width,
        gridSide * tile.height,
      ),
      storage: 'idat',
      properties: [{ box: ispe(gridSide * tile.width, gridSide * tile.height) }],
    },
    { id: SINGLE_ID, type: 'hvc1', data: tile.data, properties: tileProperties },
    ...tileIds.map((id) => ({
      id,
      type: 'hvc1',
      data: tile.data,
      properties: tileProperties,
    })),
  ];
  return { items, tileIds };
};

const pitmBox = (itemId: number): Buffer => {
  const id = Buffer.alloc(2);
  id.writeUInt16BE(itemId);
  return fullBox('pitm', 0, 0, id);
};

export const twoPrimariesHeic = async (gridSide: number): Promise<Buffer> => {
  const { items, tileIds } = gridAndSingleItems(await fixtureTile(), gridSide);
  return buildHeif({
    primary: GRID_ID, // the first pitm: what libheif uses
    items,
    references: [{ type: 'dimg', from: GRID_ID, to: tileIds }],
    extraMetaBoxes: [pitmBox(SINGLE_ID)], // the second: what a last-wins parser used
  });
};

export const unreferencedGridHeic = async (gridSide: number): Promise<Buffer> => {
  const { items, tileIds } = gridAndSingleItems(await fixtureTile(), gridSide);
  return buildHeif({
    primary: SINGLE_ID,
    items,
    references: [{ type: 'dimg', from: GRID_ID, to: tileIds }],
  });
};
