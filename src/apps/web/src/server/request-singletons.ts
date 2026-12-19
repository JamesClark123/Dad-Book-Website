/**
 * The three content singletons (site settings, author profile, book), read
 * ONCE per public request. The gate primes them in one parallel round trip
 * (it needs the settings anyway) and the layout and page loaders of the
 * same request reuse that read instead of each querying again. A caller
 * with nothing primed (a resource route, a test that sets the gate by hand)
 * reads fresh. Raw rows carry no grant: the public-content readers that
 * turn them into page data still demand the gate's `FullViewGrant`.
 */

import {
  type AuthorProfileRow,
  type BookRow,
  type Db,
  readAuthorProfile,
  readBook,
  readSiteSettings,
  type SiteSettingsRow,
} from '@tms/main-postgres';
import { createContext, type RouterContextProvider } from 'react-router';
import type { ReadableContext } from './app-context.js';

export interface Singletons {
  readonly settings: SiteSettingsRow;
  readonly profile: AuthorProfileRow;
  readonly book: BookRow;
}

const singletonsContext = createContext<Promise<Singletons> | null>(null);

export const readSingletons = async (db: Db): Promise<Singletons> => {
  const [settings, profile, book] = await Promise.all([
    readSiteSettings(db),
    readAuthorProfile(db),
    readBook(db),
  ]);
  return { settings, profile, book };
};

/** The gate's read, shared with this request's loaders. */
export const primeSingletons = (
  context: Pick<RouterContextProvider, 'set'>,
  db: Db,
): Promise<Singletons> => {
  const read = readSingletons(db);
  context.set(singletonsContext, read);
  return read;
};

/** This request's primed read, or a fresh one when nothing primed it. */
export const requestSingletons = (
  context: ReadableContext,
  db: Db,
): Promise<Singletons> => context.get(singletonsContext) ?? readSingletons(db);
