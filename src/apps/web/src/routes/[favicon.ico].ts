/**
 * `/favicon.ico` (contracts/http.md): the configured site icon's `icon`
 * variant when one is set (served like a public variant — the holding page
 * may use it), else the bundled default. A resource route, never a file in
 * `public/` (research R17). Declares its own store-health middleware: a
 * resource route has no UI parent to inherit from.
 */

import {
  listVersions,
  readPublicVariantBytes,
  readSiteSettings,
} from '@tms/main-postgres';
import {
  DEFAULT_FAVICON_BYTES,
  DEFAULT_FAVICON_CONTENT_TYPE,
} from '../assets/default-favicon.js';
import { getServer } from '../server/app-context.js';
import { variantResponse } from '../server/image-response.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import type { Route } from './+types/[favicon.ico]';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
];

const defaultIcon = (): Response =>
  new Response(DEFAULT_FAVICON_BYTES.slice().buffer, {
    headers: {
      'Content-Type': DEFAULT_FAVICON_CONTENT_TYPE,
      'Cache-Control': 'public, max-age=3600',
    },
  });

export const loader = async ({ context, request }: Route.LoaderArgs) => {
  const { client } = getServer(context);
  const settings = await readSiteSettings(client.db);
  if (settings.siteIconPhotoId === null) {
    return defaultIcon();
  }
  const versions = await listVersions(client.db, settings.siteIconPhotoId);
  const icon = versions.find((version) => version.variant === 'icon');
  if (icon === undefined) {
    return defaultIcon();
  }
  const blob = await readPublicVariantBytes(
    client.db,
    settings.siteIconPhotoId,
    'icon',
    icon.contentHash,
  );
  if (blob === null) {
    return defaultIcon();
  }
  // Unlike /images/* this URL is FIXED, so it must revalidate: an immutable
  // year here would pin a replaced icon in browsers (the ETag makes the
  // hourly revalidation a 304).
  return variantResponse(request, blob, icon.contentHash, 'private, max-age=3600');
};
