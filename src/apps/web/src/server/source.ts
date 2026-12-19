/**
 * Source-address derivation for sign-in throttling (T024; research R7).
 * `TRUST_PROXY = 0` → the socket address, every `X-Forwarded-For` ignored.
 * `N ≥ 1` → all `X-Forwarded-For` headers joined and the entry N from the
 * right taken (entries further left are client-written and ignored). Fewer
 * than N entries, or an N-th entry that isn't an IP address, mean a
 * misconfigured proxy chain: fall back to the socket address (never a raw
 * string as a bucket key) and log a rate-limited warning.
 */

import { type NormalizedAddress, normalizeAddress } from '@tms/domain';

const WARNING_WINDOW_MS = 60_000;

let lastWarningAt = 0;

/** Test hook: resets the warning rate limiter. */
export const resetSourceWarnings = (): void => {
  lastWarningAt = 0;
};

const warnOnce = (
  log: (message: string) => void,
  entryCount: number,
  trustProxy: number,
  now: number,
): void => {
  if (now - lastWarningAt < WARNING_WINDOW_MS) {
    return;
  }
  lastWarningAt = now;
  log(
    `source derivation fell back to the socket address: X-Forwarded-For carried ` +
      `${entryCount} entries but TRUST_PROXY=${trustProxy} — check the proxy chain`,
  );
};

export interface SourceInput {
  readonly socketAddress: string;
  /** Every X-Forwarded-For header value, in order (joined like one header). */
  readonly forwardedFor: readonly string[];
  readonly trustProxy: number;
  readonly log?: (message: string) => void;
  readonly now?: number;
}

/**
 * The throttle source for a request, normalized per T012 (IPv4-mapped IPv6
 * collapsed to `ip4:`), or null when even the socket address doesn't parse.
 */
export const deriveSource = (input: SourceInput): NormalizedAddress | null => {
  const log = input.log ?? ((message) => console.warn(message));
  const socket = normalizeAddress(input.socketAddress);
  if (input.trustProxy === 0) {
    return socket;
  }
  const entries = input.forwardedFor
    .join(',')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const fromRight = entries[entries.length - input.trustProxy];
  const normalized = fromRight === undefined ? null : normalizeAddress(fromRight);
  if (normalized === null) {
    warnOnce(log, entries.length, input.trustProxy, input.now ?? Date.now());
    return socket;
  }
  return normalized;
};
