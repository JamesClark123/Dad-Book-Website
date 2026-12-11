/**
 * `/admin/author` (T048): name, the two rich-text bios (normalized through
 * the schema before hashing and before storage), headshot, and the
 * About-photos list — per-field saves through the shared content action.
 */

import { readAuthorProfile } from '@tms/main-postgres';
import { AdminAuthorPage } from '../pages/admin-author/index.js';
import { getAdmin, getServer } from '../server/app-context.js';
import { runContentAction } from '../server/content-action.js';
import { snapshotFromRecord } from '../server/edit-forms.js';
import { AUTHOR_FORM } from '../server/form-specs.js';
import { photoOptions } from '../server/photo-pickers.js';
import { useAdminEditForm } from '../hooks/use-admin-edit-form.js';
import { AUTHOR_FIELD_KINDS } from '../utils/edit-form-kinds.js';
import { withEditFormRefusals } from '../utils/edit-form-refusals.js';
import type { Route } from './+types/admin.author';

export const meta: Route.MetaFunction = () => [{ title: 'Edit author' }];

export const loader = async ({ context }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const profile = await readAuthorProfile(client.db);
  return {
    snapshot: snapshotFromRecord(
      AUTHOR_FORM,
      profile as unknown as Record<string, unknown>,
    ),
    headshotOptions: await photoOptions(client.db, 'headshot'),
    aboutPhotoOptions: await photoOptions(client.db, 'about'),
  };
};

export const action = ({ request, context }: Route.ActionArgs) =>
  runContentAction(context, request, AUTHOR_FORM, 'author');

/** Session-ended and store-unavailable refusals stay inline: the form keeps its values. */
export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  withEditFormRefusals(serverAction);

export default function AdminAuthorRoute({ loaderData }: Route.ComponentProps) {
  const form = useAdminEditForm(loaderData.snapshot, AUTHOR_FIELD_KINDS);
  return (
    <AdminAuthorPage
      form={form}
      headshotOptions={loaderData.headshotOptions}
      aboutPhotoOptions={loaderData.aboutPhotoOptions}
    />
  );
}
