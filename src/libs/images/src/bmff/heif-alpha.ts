/**
 * Alpha checks for the HEIC/HEIF and AVIF pre-flight (research R8 step 2;
 * PR review). libheif treats an `auxl` item as alpha when its `auxC` URN is
 * one of `ALPHA_AUX_TYPES`, and it decodes the alpha of every item it
 * decodes for the primary: the primary, each grid tile while it assembles
 * the grid, the primary's alpha item, and that alpha's tiles. Every
 * alpha-URN `auxl` that touches one of those items (from either end) is
 * examined. One that references anything but the primary alone (a tile,
 * another alpha, itself, or the primary plus anything else) is refused,
 * because the pre-flight could not size what libheif would decode there.
 * An alpha that touches none of them (a `thmb` thumbnail's own alpha, an
 * alpha on a depth map) is never decoded, so it is ignored like the other
 * auxiliary images.
 * The primary's one alpha item is then sized: an `hvc1` alpha by the
 * single-picture cap, an `av01` alpha to exactly the primary's size (as
 * libavif requires), and a grid alpha checked like the primary's grid with
 * the primary's output size. Each alpha item's `auxC` is read once however
 * many references name it.
 */

import { MAX_HEIF_SINGLE_PIXELS } from '../limits.js';
import type { PreflightRefusal } from '../types.js';
import { checkCodedItem, checkGrid } from './heif-grid.js';
import { auxTypeOf, type Ctx } from './heif-items.js';
import {
  HEIC_ALPHA_MESSAGE,
  HEIC_SINGLE_MESSAGE,
  INVALID_FORMAT_MESSAGE,
  refuse,
} from './heif-messages.js';
import type { ItemReference } from './meta-types.js';

/** The `auxC` URNs libheif 1.23 composites as alpha. */
export const ALPHA_AUX_TYPES: ReadonlySet<string> = new Set([
  'urn:mpeg:avc:2015:auxid:1',
  'urn:mpeg:hevc:2015:auxid:1',
  'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha',
]);

export interface PrimaryShape {
  readonly width: number;
  readonly height: number;
  readonly isGrid: boolean;
  readonly firstTile: number | null;
}

/** Whether the primary has an alpha plane libheif will composite. */
export interface AlphaCheck {
  readonly hasAlpha: boolean;
}

type AlphaResult = AlphaCheck | PreflightRefusal;

const isAlphaItem = async (
  ctx: Ctx,
  itemId: number,
  verdicts: Map<number, boolean>,
): Promise<boolean> => {
  const known = verdicts.get(itemId);
  if (known !== undefined) {
    return known;
  }
  const auxType = await auxTypeOf(ctx, itemId);
  // Gain maps, depth, mattes: libheif never decodes them here.
  const verdict = auxType !== null && ALPHA_AUX_TYPES.has(auxType);
  verdicts.set(itemId, verdict);
  return verdict;
};

/** Every `auxl` reference whose source item is an alpha plane. */
const alphaReferencesOf = async (ctx: Ctx): Promise<ItemReference[]> => {
  const verdicts = new Map<number, boolean>();
  const alphaReferences: ItemReference[] = [];
  for (const reference of ctx.meta.references) {
    if (reference.type === 'auxl' && (await isAlphaItem(ctx, reference.from, verdicts))) {
      alphaReferences.push(reference);
    }
  }
  return alphaReferences;
};

/** The `dimg` targets of `itemId` (a grid's tiles), or none. */
const derivedFrom = (ctx: Ctx, itemId: number): readonly number[] =>
  ctx.meta.references
    .filter((reference) => reference.type === 'dimg' && reference.from === itemId)
    .flatMap((reference) => reference.to);

/**
 * What libheif decodes to display the primary: the primary, every alpha
 * attached to it (even one also attached elsewhere, which is refused
 * below), and the grid tiles of each.
 */
const decodedForPrimary = (
  ctx: Ctx,
  alphaReferences: readonly ItemReference[],
  primaryId: number,
): ReadonlySet<number> => {
  const roots = [
    primaryId,
    ...alphaReferences
      .filter((reference) => reference.to.includes(primaryId))
      .map((reference) => reference.from),
  ];
  return new Set([...roots, ...roots.flatMap((itemId) => derivedFrom(ctx, itemId))]);
};

/** Whether an alpha reference touches an item decoded for the primary. */
const touchesDecoded = (
  reference: ItemReference,
  decoded: ReadonlySet<number>,
): boolean =>
  decoded.has(reference.from) || reference.to.some((itemId) => decoded.has(itemId));

/** The alpha references libheif acts on when it decodes the primary. */
const primaryAlphaReferences = async (
  ctx: Ctx,
  primaryId: number,
): Promise<ItemReference[]> => {
  const alphaReferences = await alphaReferencesOf(ctx);
  const decoded = decodedForPrimary(ctx, alphaReferences, primaryId);
  return alphaReferences.filter((reference) => touchesDecoded(reference, decoded));
};

/** Why an alpha reference points somewhere the pre-flight can't size, or null. */
const misplacedAlpha = (reference: ItemReference, primaryId: number): string | null => {
  if (reference.from === primaryId) {
    return 'the primary is itself an alpha auxiliary';
  }
  if (reference.to.length !== 1 || reference.to[0] !== primaryId) {
    return `alpha item ${reference.from} is attached to item ${reference.to.join(', ')}, not the primary alone`;
  }
  return null;
};

const sizeHevcAlpha = async (ctx: Ctx, alphaId: number): Promise<AlphaResult> => {
  const coded = await checkCodedItem(ctx, alphaId);
  if ('ok' in coded) {
    return coded;
  }
  if (coded.codedWidth * coded.codedHeight > MAX_HEIF_SINGLE_PIXELS) {
    return refuse('heic-single', HEIC_SINGLE_MESSAGE, {
      detail: 'alpha picture above the single-picture cap',
    });
  }
  return { hasAlpha: true };
};

const sizeAv1Alpha = async (
  ctx: Ctx,
  alphaId: number,
  primary: PrimaryShape,
): Promise<AlphaResult> => {
  const coded = await checkCodedItem(ctx, alphaId);
  if ('ok' in coded) {
    return coded;
  }
  if (coded.codedWidth !== primary.width || coded.codedHeight !== primary.height) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `alpha ${coded.codedWidth}×${coded.codedHeight} differs from the primary ${primary.width}×${primary.height}`,
    });
  }
  return { hasAlpha: true };
};

const sizeGridAlpha = async (
  ctx: Ctx,
  alphaId: number,
  primary: PrimaryShape,
): Promise<AlphaResult> => {
  const grid = await checkGrid(ctx, alphaId);
  if ('ok' in grid) {
    return grid;
  }
  if (grid.outputWidth !== primary.width || grid.outputHeight !== primary.height) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: 'alpha grid size differs from the primary',
    });
  }
  return { hasAlpha: true };
};

const sizeAlpha = (
  ctx: Ctx,
  alphaId: number,
  primary: PrimaryShape,
): Promise<AlphaResult> => {
  const alphaType = ctx.meta.itemTypes.get(alphaId);
  if (alphaType === 'grid') {
    return sizeGridAlpha(ctx, alphaId, primary);
  }
  if (alphaType === 'av01' && ctx.codec === 'av01') {
    return sizeAv1Alpha(ctx, alphaId, primary);
  }
  if (alphaType === 'hvc1' && ctx.codec === 'hvc1') {
    return sizeHevcAlpha(ctx, alphaId);
  }
  return Promise.resolve(
    refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: `alpha item type ${alphaType ?? 'missing'}`,
    }),
  );
};

/**
 * Research R8's alpha fallback: a HEIC grid above MaxLumaPs with an alpha
 * exceeds the WASM decode's measured budget. AVIF decodes natively through
 * libvips, which that measurement doesn't describe, so it isn't applied.
 */
const exceedsAlphaFallback = (ctx: Ctx, primary: PrimaryShape): boolean =>
  ctx.codec === 'hvc1' &&
  primary.isGrid &&
  primary.width * primary.height > MAX_HEIF_SINGLE_PIXELS;

/** Refuses misplaced or oversized alpha; reports whether the primary has one. */
export const checkAlpha = async (
  ctx: Ctx,
  primaryId: number,
  primary: PrimaryShape,
): Promise<AlphaResult> => {
  const references = await primaryAlphaReferences(ctx, primaryId);
  for (const reference of references) {
    const problem = misplacedAlpha(reference, primaryId);
    if (problem !== null) {
      return refuse('invalid', INVALID_FORMAT_MESSAGE, { detail: problem });
    }
  }
  const alphaIds = [...new Set(references.map((reference) => reference.from))];
  const alphaId = alphaIds[0];
  if (alphaId === undefined) {
    return { hasAlpha: false };
  }
  if (alphaIds.length > 1) {
    return refuse('invalid', INVALID_FORMAT_MESSAGE, {
      detail: 'primary has more than one alpha item',
    });
  }
  if (exceedsAlphaFallback(ctx, primary)) {
    return refuse('heic-alpha', HEIC_ALPHA_MESSAGE);
  }
  return sizeAlpha(ctx, alphaId, primary);
};
