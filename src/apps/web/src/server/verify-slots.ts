/**
 * In-process cap on concurrent sign-in password verifications. Argon2 runs
 * on libuv's thread pool (4 threads by default), which `fs` and `crypto`
 * share; a burst of sign-ins spread over many sources would otherwise
 * occupy all of it and stall static files and upload I/O. An attempt that
 * finds every slot busy is refused at once (FR-021: never kept waiting),
 * before its email slot is claimed.
 */

export const MAX_CONCURRENT_VERIFIES = 2;

let inUse = 0;

/** Takes a slot; false when all are busy. Pair a true with `releaseVerifySlot`. */
export const tryAcquireVerifySlot = (): boolean => {
  if (inUse >= MAX_CONCURRENT_VERIFIES) {
    return false;
  }
  inUse += 1;
  return true;
};

export const releaseVerifySlot = (): void => {
  inUse = Math.max(0, inUse - 1);
};
