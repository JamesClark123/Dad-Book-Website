/**
 * Router context entries (research R17). The server entry's `getLoadContext`
 * populates `serverContext` on every request; route middleware populates the
 * others. `getAdmin`/`getFullViewGrant` are the defense-in-depth accessors
 * every guarded loader/action calls: they throw (or return null) when the
 * owning middleware didn't run, so "forgot the guard" cannot read anything.
 */

import type { ImagePool } from '@tms/images';
import type { DbClient, ValidatedSession } from '@tms/main-postgres';
import { createContext, type RouterContextProvider } from 'react-router';
import type { GateDecision } from './gate-decision.js';

/** Loaders/actions receive a read-only provider; get-only helpers accept both. */
export type ReadableContext = Pick<RouterContextProvider, 'get'>;

export interface ServerContext {
  /** The socket's remote address (never a header; research R7). */
  readonly remoteAddress: string;
  /** Per-request CSP nonce (contracts/http.md Headers). */
  readonly nonce: string;
  readonly client: DbClient;
  readonly pool: ImagePool;
  /**
   * True for a single-fetch `.data` request, recorded from the RAW path in
   * `getLoadContext`: React Router strips `.data` from `request.url` before
   * middleware runs, so middleware can't tell on its own. Absent = false.
   */
  readonly singleFetch?: boolean;
}

export const serverContext = createContext<ServerContext>();

/** Set by `requireAdmin` (fully set-up sessions only, FR-018d). */
export const adminContext = createContext<ValidatedSession>();

/**
 * Set by `requireSessionAllowingPasswordChange` on `/admin/change-password`:
 * a valid session that MAY still have `must_change_password = true`.
 */
export const passwordChangeSessionContext = createContext<ValidatedSession>();

export interface GateContext {
  readonly decision: GateDecision;
  /** True only pre-first-launch (selects noindex vs 503, FR-011c). */
  readonly preFirstLaunch: boolean;
  /** Present iff an admin session rendered this request (Cache-Control). */
  readonly adminRendered: boolean;
}

export const gateContext = createContext<GateContext>();

export const getServer = (context: ReadableContext): ServerContext =>
  context.get(serverContext);

export const getAdmin = (context: ReadableContext): ValidatedSession => {
  try {
    return context.get(adminContext);
  } catch {
    throw new Error(
      'getAdmin: requireAdmin middleware did not run for this route (research R17)',
    );
  }
};
