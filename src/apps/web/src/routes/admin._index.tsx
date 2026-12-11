/**
 * `/admin` — the dashboard (T046): launch state + content checklist. Under
 * the admin layout's middleware; the loader also calls `getAdmin` itself.
 */

import { launchChecklist } from '@tms/domain';
import {
  launchStateOf,
  readAuthorProfile,
  readBook,
  readSiteSettings,
} from '@tms/main-postgres';
import {
  AdminDashboardPage,
  type LaunchErrorCode,
} from '../pages/admin-dashboard/index.js';
import { getAdmin, getServer } from '../server/app-context.js';
import type { Route } from './+types/admin._index';

export const meta: Route.MetaFunction = () => [{ title: 'Admin dashboard' }];

export const loader = async ({ request, context }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const [bookRow, authorRow, settings] = await Promise.all([
    readBook(client.db),
    readAuthorProfile(client.db),
    readSiteSettings(client.db),
  ]);
  const error = new URL(request.url).searchParams.get('launchError');
  return {
    launched: settings.launched,
    launchedOnce: settings.launchedOnce,
    checklist: launchChecklist(launchStateOf(bookRow, authorRow)),
    launchError: (error === 'gate' || error === 'phrase'
      ? error
      : null) as LaunchErrorCode,
  };
};

export default function AdminDashboardRoute({ loaderData }: Route.ComponentProps) {
  return (
    <AdminDashboardPage
      launched={loaderData.launched}
      launchedOnce={loaderData.launchedOnce}
      checklist={loaderData.checklist}
      launchError={loaderData.launchError}
    />
  );
}
