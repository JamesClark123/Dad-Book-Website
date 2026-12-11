/**
 * `/admin/book` (T047): one save publishes details + retailer links
 * together (FR-012a), writing only changed fields (FR-013b) through the
 * shared content action; the loader snapshot and the action normalize
 * through the same field-kind table (form-specs.ts).
 */

import { readBook } from '@tms/main-postgres';
import { AdminBookPage } from '../pages/admin-book/index.js';
import { getAdmin, getServer } from '../server/app-context.js';
import { runContentAction } from '../server/content-action.js';
import { snapshotFromRecord } from '../server/edit-forms.js';
import { BOOK_FORM } from '../server/form-specs.js';
import { photoOptions } from '../server/photo-pickers.js';
import { useAdminEditForm } from '../hooks/use-admin-edit-form.js';
import { BOOK_FIELD_KINDS } from '../utils/edit-form-kinds.js';
import { withEditFormRefusals } from '../utils/edit-form-refusals.js';
import type { Route } from './+types/admin.book';

export const meta: Route.MetaFunction = () => [{ title: 'Edit book' }];

export const loader = async ({ context }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const bookRow = await readBook(client.db);
  return {
    snapshot: snapshotFromRecord(
      BOOK_FORM,
      bookRow as unknown as Record<string, unknown>,
    ),
    coverOptions: await photoOptions(client.db, 'cover'),
  };
};

export const action = ({ request, context }: Route.ActionArgs) =>
  runContentAction(context, request, BOOK_FORM, 'book');

/** Session-ended and store-unavailable refusals stay inline: the form keeps its values. */
export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  withEditFormRefusals(serverAction);

export default function AdminBookRoute({ loaderData }: Route.ComponentProps) {
  const form = useAdminEditForm(loaderData.snapshot, BOOK_FIELD_KINDS);
  return <AdminBookPage form={form} coverOptions={loaderData.coverOptions} />;
}
