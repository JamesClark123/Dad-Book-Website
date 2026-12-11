/**
 * `/admin/photos/:id` (T051): alt-text editing (clear-protected while the
 * photo is in a page use, FR-016d) and removal — one transaction, refused
 * with the usage list when in use, `remove_failed` + retry otherwise
 * (FR-016, FR-016a). Under the admin layout's middleware.
 */

import { removePhoto, updateAltText } from '@tms/main-postgres';
import { isUuid } from '../server/photo-urls.js';
import { getAdmin, getServer } from '../server/app-context.js';
import type { Route } from './+types/admin.photos.$id';

export interface PhotoActionResult {
  readonly ok: boolean;
  readonly message?: string;
}

const removalMessage = (
  result: Awaited<ReturnType<typeof removePhoto>>,
): PhotoActionResult => {
  if (result.ok) {
    return { ok: true };
  }
  switch (result.reason) {
    case 'in-use':
      return {
        ok: false,
        message: `This photo is in use as ${result.uses.join(', ')} — remove it there first.`,
      };
    case 'missing':
      return { ok: false, message: 'That photo no longer exists.' };
    default:
      return {
        ok: false,
        message: result.marked
          ? 'Removing the photo failed; it is marked so you can retry.'
          : `Removing the photo failed: ${result.message}`,
      };
  }
};

export const action = async ({ request, context, params }: Route.ActionArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  if (!isUuid(params.id)) {
    return { ok: false, message: 'That photo no longer exists.' };
  }
  const form = await request.formData();
  const intent = String(form.get('intent') ?? '');
  if (intent === 'alt-text') {
    const altText = String(form.get('altText') ?? '').trim();
    const result = await updateAltText(client.db, {
      photoId: params.id,
      altText: altText === '' ? null : altText,
    });
    return result.ok ? { ok: true } : { ok: false, message: result.message };
  }
  if (intent === 'remove' || intent === 'retry-remove') {
    return removalMessage(await removePhoto(client.db, params.id));
  }
  return { ok: false, message: 'Unknown photo action.' };
};
