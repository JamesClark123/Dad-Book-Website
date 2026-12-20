/**
 * `/admin/photos/upload` (T051): the upload POST and the uploader's
 * free-slot GET. Under the admin layout's middleware (session + origin
 * checked before the body is read); `getAdmin` called here too.
 */

import { getAdmin, getServer } from '../server/app-context.js';
import { handlePhotoUpload, slotCheckResponse } from '../server/photo-upload.js';
import type { Route } from './+types/admin.photos.upload';

export const loader = ({ request, context }: Route.LoaderArgs) => {
  const admin = getAdmin(context);
  const { pool } = getServer(context);
  return slotCheckResponse(request, admin, pool);
};

export const action = ({ request, context }: Route.ActionArgs) => {
  const admin = getAdmin(context);
  const { client, pool } = getServer(context);
  return handlePhotoUpload(request, { db: client.db, pool, admin });
};
