/**
 * Sign-in throttle policy math (FR-021; T012; research R7). Pure policy:
 * the delay schedule for the per-email limit, the hourly caps per source
 * bucket, and bucket derivation from a normalized address. Persistence and
 * the claim-then-verify upsert live in `@tms/main-postgres`; socket/header
 * selection lives in the app's `source.ts`.
 */

/** Per-email consecutive-failure delay: 1 → 2 → 4 → 8 s, capped at 10 s. */
export const DELAY_CAP_SECONDS = 10;

export const delaySecondsAfterFailures = (consecutiveFailures: number): number => {
  if (consecutiveFailures <= 0) {
    return 0;
  }
  return Math.min(2 ** (consecutiveFailures - 1), DELAY_CAP_SECONDS);
};

/** Fixed one-hour windows for the per-source counters. */
export const SOURCE_WINDOW_MS = 60 * 60 * 1000;

export type BucketKind = 'ip4' | 'ip6-64' | 'ip6-56' | 'ip6-48';

/** Hourly caps per bucket kind (FR-021). */
export const HOURLY_SOURCE_CAPS: Record<BucketKind, number> = {
  ip4: 100,
  'ip6-64': 100,
  'ip6-56': 150,
  'ip6-48': 250,
};

export const capForBucket = (bucket: string): number => {
  const kind = bucket.split(':', 1)[0] as BucketKind;
  const cap = HOURLY_SOURCE_CAPS[kind];
  if (cap === undefined) {
    throw new Error(`Unknown throttle bucket kind in "${bucket}"`);
  }
  return cap;
};

export type NormalizedAddress =
  | { readonly kind: 'ip4'; readonly address: string }
  | { readonly kind: 'ip6'; readonly groups: readonly string[] };

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

const parseIpv4 = (value: string): string | null => {
  const match = IPV4_PATTERN.exec(value);
  if (match === null) {
    return null;
  }
  const octets = match.slice(1).map(Number);
  if (octets.some((octet) => octet > 255)) {
    return null;
  }
  return octets.join('.');
};

const ipv4ToGroups = (address: string): readonly [string, string] => {
  const octets = address.split('.').map(Number);
  const toHex = (hi: number | undefined, lo: number | undefined) =>
    (((hi ?? 0) << 8) | (lo ?? 0)).toString(16).padStart(4, '0');
  return [toHex(octets[0], octets[1]), toHex(octets[2], octets[3])];
};

const parseIpv6Groups = (value: string): readonly string[] | null => {
  let input = value;
  // Zone index (fe80::1%eth0) is irrelevant to bucketing.
  const zoneIndex = input.indexOf('%');
  if (zoneIndex !== -1) {
    input = input.slice(0, zoneIndex);
  }

  // An embedded dotted-quad tail becomes the final two groups.
  let tailGroups: readonly string[] = [];
  const lastColon = input.lastIndexOf(':');
  if (lastColon !== -1 && input.includes('.')) {
    const tail = input.slice(lastColon + 1);
    const ipv4 = parseIpv4(tail);
    if (ipv4 === null) {
      return null;
    }
    tailGroups = ipv4ToGroups(ipv4);
    input = input.slice(0, lastColon + 1);
    if (input.endsWith('::')) {
      // keep the compression marker
    } else {
      input = input.slice(0, -1); // drop the trailing ':' before the tail
    }
  }

  const parts = input.split('::');
  if (parts.length > 2) {
    return null;
  }
  const splitGroups = (section: string): string[] | null => {
    if (section === '') {
      return [];
    }
    const groups = section.split(':');
    for (const group of groups) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
        return null;
      }
    }
    return groups;
  };

  const head = splitGroups(parts[0] ?? '');
  const tail = parts.length === 2 ? splitGroups(parts[1] ?? '') : [];
  if (head === null || tail === null) {
    return null;
  }
  const given = [...head, ...tail, ...tailGroups];
  if (parts.length === 2) {
    const missing = 8 - given.length;
    if (missing < 1) {
      return null;
    }
    const expanded = [
      ...head,
      ...Array.from({ length: missing }, () => '0'),
      ...tail,
      ...tailGroups,
    ];
    return expanded.map((group) => group.toLowerCase().padStart(4, '0'));
  }
  if (given.length !== 8) {
    return null;
  }
  return given.map((group) => group.toLowerCase().padStart(4, '0'));
};

const ZERO = '0000';

const mappedIpv4 = (groups: readonly string[]): string | null => {
  const prefixZero =
    groups[0] === ZERO && groups[1] === ZERO && groups[2] === ZERO && groups[3] === ZERO;
  if (!prefixZero) {
    return null;
  }
  const mapped = groups[4] === ZERO && groups[5] === 'ffff';
  const translated = groups[4] === 'ffff' && groups[5] === ZERO;
  if (!mapped && !translated) {
    return null;
  }
  const hi = Number.parseInt(groups[6] ?? ZERO, 16);
  const lo = Number.parseInt(groups[7] ?? ZERO, 16);
  return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
};

/**
 * Normalizes a raw address (research R7): port and brackets stripped,
 * IPv4-mapped/compatible IPv6 collapsed to the IPv4 address, IPv6 expanded
 * to its full eight lower-case groups. Returns null for anything that does
 * not parse as an IP address — callers fall back to the socket address and
 * log, never bucket a raw string.
 */
export const normalizeAddress = (raw: string): NormalizedAddress | null => {
  let value = raw.trim();
  if (value === '') {
    return null;
  }

  const bracketMatch = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketMatch?.[1] !== undefined) {
    value = bracketMatch[1];
  } else {
    const ipv4WithPort = /^((?:\d{1,3}\.){3}\d{1,3}):\d+$/.exec(value);
    if (ipv4WithPort?.[1] !== undefined) {
      value = ipv4WithPort[1];
    }
  }

  const ipv4 = parseIpv4(value);
  if (ipv4 !== null) {
    return { kind: 'ip4', address: ipv4 };
  }
  if (!value.includes(':')) {
    return null;
  }
  const groups = parseIpv6Groups(value);
  if (groups === null) {
    return null;
  }
  const mapped = mappedIpv4(groups);
  if (mapped !== null) {
    return { kind: 'ip4', address: mapped };
  }
  return { kind: 'ip6', groups };
};

/**
 * The source buckets an attempt counts against: one for IPv4; the /64, /56,
 * and /48 buckets for IPv6 (an IPv6 source is its /64; the enclosing /56
 * and /48 carry their own, higher caps).
 */
export const sourceBuckets = (address: NormalizedAddress): readonly string[] => {
  if (address.kind === 'ip4') {
    return [`ip4:${address.address}`];
  }
  const [g0, g1, g2, g3] = address.groups;
  return [
    `ip6-64:${g0}:${g1}:${g2}:${g3}`,
    `ip6-56:${g0}:${g1}:${g2}:${(g3 ?? ZERO).slice(0, 2)}`,
    `ip6-48:${g0}:${g1}:${g2}`,
  ];
};

/** Convenience: buckets straight from a raw address, or null if unparseable. */
export const bucketsForAddress = (raw: string): readonly string[] | null => {
  const normalized = normalizeAddress(raw);
  return normalized === null ? null : sourceBuckets(normalized);
};
