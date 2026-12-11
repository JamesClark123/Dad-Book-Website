/**
 * Types shared by the ISOBMFF walker, its box parsers, and the HEIF checks
 * (research R8 step 2): what the walker collects from `meta`, and the
 * work counter every read is charged to.
 */

export interface WorkCounter {
  boxes: number;
  bytesRead: number;
}

export interface CountingReader {
  readonly size: number;
  read(offset: number, length: number): Promise<Buffer>;
}

export interface ItemLocation {
  readonly constructionMethod: number;
  readonly baseOffset: number;
  readonly extents: readonly { readonly offset: number; readonly length: number }[];
}

export interface PropertyBox {
  readonly type: string;
  readonly payloadStart: number;
  readonly payloadLength: number;
}

export interface ItemReference {
  readonly type: string;
  readonly from: number;
  readonly to: readonly number[];
}

export interface CollectedMeta {
  primaryItemId: number | null;
  readonly itemTypes: Map<number, string>;
  readonly locations: Map<number, ItemLocation>;
  readonly references: ItemReference[];
  readonly properties: PropertyBox[];
  readonly associations: Map<number, readonly number[]>;
  idat: { start: number; length: number } | null;
  readonly work: WorkCounter;
}
