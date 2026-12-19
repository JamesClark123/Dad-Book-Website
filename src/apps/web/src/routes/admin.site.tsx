/**
 * `/admin/site` (T049): footer content, page titles/share meta, logo and
 * site icon — per-field saves through the shared content action, which also
 * prepares the lazy `icon` variant before the transaction (FR-016c).
 */

import { readSiteSettings } from '@tms/main-postgres';
import { AdminSitePage } from '../pages/admin-site/index.js';
import { getAdmin, getServer } from '../server/app-context.js';
import { runContentAction } from '../server/content-action.js';
import { snapshotFromRecord } from '../server/edit-forms.js';
import { SITE_FORM } from '../server/form-specs.js';
import { photoOptions } from '../server/photo-pickers.js';
import { useAdminEditForm } from '../hooks/use-admin-edit-form.js';
import { SITE_FIELD_KINDS } from '../utils/edit-form-kinds.js';
import { withEditFormRefusals } from '../utils/edit-form-refusals.js';
import type { Route } from './+types/admin.site';

export const meta: Route.MetaFunction = () => [{ title: 'Site settings' }];

export const loader = async ({ context }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const settings = await readSiteSettings(client.db);
  return {
    snapshot: snapshotFromRecord(
      SITE_FORM,
      settings as unknown as Record<string, unknown>,
    ),
    logoOptions: await photoOptions(client.db, 'logo'),
    shareOptions: await photoOptions(client.db, 'share'),
    iconOptions: await photoOptions(client.db, 'site-icon'),
  };
};

export const action = ({ request, context }: Route.ActionArgs) =>
  runContentAction(context, request, SITE_FORM, 'site');

/** Session-ended and store-unavailable refusals stay inline: the form keeps its values. */
export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  withEditFormRefusals(serverAction);

export default function AdminSiteRoute({ loaderData }: Route.ComponentProps) {
  const form = useAdminEditForm(loaderData.snapshot, SITE_FIELD_KINDS);
  return (
    <AdminSitePage
      form={form}
      logoOptions={loaderData.logoOptions}
      shareOptions={loaderData.shareOptions}
      iconOptions={loaderData.iconOptions}
    />
  );
}
