/**
 * The launch/session gate's decision vocabulary (FR-011c, FR-014a) and the
 * `FullViewGrant` branded type: public-content readers demand a grant, and
 * only `gate.ts` constructs one (only for `full`), so a loader that "forgot
 * to check" is a type error, not a leak (research R17). Client-safe: the
 * holding page's meta helper reads the decision from loader data.
 */

export type GateDecision = 'full' | 'holding' | 'unavailable';

declare const FULL_VIEW_GRANT: unique symbol;

/** Proof that the gate decided `full` for this request. Never construct one
 * outside `gate.ts`. */
export interface FullViewGrant {
  readonly [FULL_VIEW_GRANT]: 'full-view';
}
