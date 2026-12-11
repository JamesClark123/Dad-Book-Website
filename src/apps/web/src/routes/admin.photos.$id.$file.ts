/**
 * `/admin/photos/:id/:variant-:hash.:ext` (T051; FR-014a): the ADMIN-ONLY
 * image address for photos visitors can't currently see. Sits under the
 * admin layout's middleware AND calls `getAdmin(context)` itself (a
 * resource route must never rely on a parent alone). Never serves
 * `original`; always `private, no-store`.
 */

import { readVariantBytes, VARIANTS, type Variant } from '@tms/main-postgres';
import { getAdmin, getServer } from '../server/app-context.js';
import { variantResponse } from '../server/image-response.js';
import { isUuid, parseVariantFile } from '../server/photo-urls.js';
import type { Route } from './+types/admin.photos.$id.$file';

const refusal = (): Response =>
  new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const parsed = parseVariantFile(params.file);
  if (parsed === null || !isUuid(params.id)) {
    return refusal();
  }
  const variant = parsed.variant as Variant;
  if (!VARIANTS.includes(variant) || variant === 'original') {
    return refusal();
  }
  const blob = await readVariantBytes(client.db, params.id, variant, parsed.contentHash);
  if (blob === null) {
    return refusal();
  }
  return variantResponse(request, blob, parsed.contentHash, 'private, no-store');
};
