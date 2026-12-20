/**
 * `/admin/launch` (T050; FR-011c/d; research R14): POST-only. Turning the
 * site on runs the launch gate inside `setLaunched`'s transaction; turning
 * it off after the first launch requires the typed `take the site offline`
 * phrase, compared SERVER-side inside the same locked transaction — missing
 * or wrong refuses with nothing changed. Refusals land back on the
 * dashboard as fixed codes, never free text.
 */

import { setLaunched } from '@tms/main-postgres';
import { redirect } from 'react-router';
import { getAdmin, getServer } from '../server/app-context.js';
import type { Route } from './+types/admin.launch';

export const loader = () => redirect('/admin');

export const action = async ({ request, context }: Route.ActionArgs) => {
  getAdmin(context);
  const { client } = getServer(context);
  const form = await request.formData();
  const turnOn = form.get('launched') === 'true';
  const phrase = form.get('confirm_phrase');
  const result = await setLaunched(
    client.db,
    turnOn,
    typeof phrase === 'string' ? phrase : null,
  );
  if (!result.ok) {
    throw redirect(`/admin?launchError=${result.reason}`);
  }
  throw redirect('/admin');
};
