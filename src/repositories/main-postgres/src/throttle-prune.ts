/**
 * Rate limit for the opportunistic prunes (throttle rows, expired
 * sessions): each kind runs at most once per `PRUNE_INTERVAL_MS` per
 * process, so a burst of sign-in attempts doesn't turn into a burst of
 * DELETEs. Several servers each prune on their own schedule; a prune that
 * runs twice is harmless.
 */

export const PRUNE_INTERVAL_MS = 60_000;

export type PruneKind = 'email-throttle' | 'source-throttle' | 'session';

const lastPrunedAt = new Map<PruneKind, number>();

/** True (and the clock restarts) when `kind` hasn't pruned in the interval. */
export const claimPrune = (kind: PruneKind, now = Date.now()): boolean => {
  const last = lastPrunedAt.get(kind);
  if (last !== undefined && now - last < PRUNE_INTERVAL_MS) {
    return false;
  }
  lastPrunedAt.set(kind, now);
  return true;
};

/** Test hook: the next claim of every kind succeeds. */
export const resetPruneSchedule = (): void => {
  lastPrunedAt.clear();
};
