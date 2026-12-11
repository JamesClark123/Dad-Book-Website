/**
 * `/images/:photoId/:variant-:hash.:ext` (T029; research R9): public photo
 * variants, content-addressed. `original` is NEVER served here (FR-011a),
 * visibility is checked per request (FR-014a), hits are
 * `private, max-age=31536000, immutable` (no shared cache may keep a copy
 * nothing can purge), and every refusal is a `no-store` 404. Hits carry
 * `Content-Length` and a strong `ETag` (the content hash), and a matching
 * `If-None-Match` gets a bodiless 304. Only `is_public` rows are read. A
 * resource route declares its own store-health middleware (research R17).
 */

import { readPublicVariantBytes, VARIANTS, type Variant } from '@tms/main-postgres';
import { getServer } from '../server/app-context.js';
import { isUuid, parseVariantFile } from '../server/photo-urls.js';
import { variantResponse } from '../server/image-response.js';
import { publicPhotoVisibility } from '../server/public-content.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import type { Route } from './+types/images.$photoId.$file';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
];

const refusal = (): Response =>
  new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

const CACHE_CONTROL = 'private, max-age=31536000, immutable';

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const { client } = getServer(context);
  const parsed = parseVariantFile(params.file);
  if (parsed === null || !isUuid(params.photoId)) {
    return refusal();
  }
  const variant = parsed.variant as Variant;
  if (!VARIANTS.includes(variant) || variant === 'original') {
    return refusal();
  }
  if (!(await publicPhotoVisibility(client.db, params.photoId, variant))) {
    return refusal();
  }
  const blob = await readPublicVariantBytes(
    client.db,
    params.photoId,
    variant,
    parsed.contentHash,
  );
  if (blob === null) {
    return refusal();
  }
  return variantResponse(request, blob, parsed.contentHash, CACHE_CONTROL);
};
