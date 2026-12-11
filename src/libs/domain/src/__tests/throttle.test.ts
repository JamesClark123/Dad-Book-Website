import { describe, expect, it } from 'vitest';
import {
  bucketsForAddress,
  capForBucket,
  DELAY_CAP_SECONDS,
  delaySecondsAfterFailures,
  HOURLY_SOURCE_CAPS,
  normalizeAddress,
  SOURCE_WINDOW_MS,
  sourceBuckets,
} from '../throttle.js';

describe('per-email delay schedule (FR-021)', () => {
  it('doubles 1 → 2 → 4 → 8 and caps at 10 s', () => {
    expect(delaySecondsAfterFailures(0)).toBe(0);
    expect(delaySecondsAfterFailures(1)).toBe(1);
    expect(delaySecondsAfterFailures(2)).toBe(2);
    expect(delaySecondsAfterFailures(3)).toBe(4);
    expect(delaySecondsAfterFailures(4)).toBe(8);
    expect(delaySecondsAfterFailures(5)).toBe(10);
    expect(delaySecondsAfterFailures(50)).toBe(10);
    expect(DELAY_CAP_SECONDS).toBe(10);
  });

  it('never delays before the first failure', () => {
    expect(delaySecondsAfterFailures(-3)).toBe(0);
  });
});

describe('hourly source caps (FR-021)', () => {
  it('uses the spec-fixed caps per bucket kind', () => {
    expect(HOURLY_SOURCE_CAPS).toEqual({
      ip4: 100,
      'ip6-64': 100,
      'ip6-56': 150,
      'ip6-48': 250,
    });
    expect(SOURCE_WINDOW_MS).toBe(3_600_000);
  });

  it('resolves the cap from a bucket key', () => {
    expect(capForBucket('ip4:203.0.113.7')).toBe(100);
    expect(capForBucket('ip6-64:2001:0db8:0000:0001')).toBe(100);
    expect(capForBucket('ip6-56:2001:0db8:0000:00')).toBe(150);
    expect(capForBucket('ip6-48:2001:0db8:0000')).toBe(250);
    expect(() => capForBucket('bogus:1')).toThrowError(/Unknown throttle bucket/);
  });

  it('tolerates FR-021 manual retrying: ~36 attempts stay under half the /64 cap', () => {
    const manualRetryAttempts = Math.floor((3 * 60) / 5); // one per 5 s for 3 min
    expect(manualRetryAttempts).toBe(36);
    expect(manualRetryAttempts).toBeLessThan(HOURLY_SOURCE_CAPS['ip6-64'] / 2);
    expect(manualRetryAttempts).toBeLessThan(HOURLY_SOURCE_CAPS.ip4 / 2);
  });

  it('keeps every per-source cap well below the ~360/h needed to hold an account locked', () => {
    for (const cap of Object.values(HOURLY_SOURCE_CAPS)) {
      expect(cap).toBeLessThan(360);
    }
  });
});

describe('address normalization (research R7)', () => {
  it('parses plain IPv4 and strips a port', () => {
    expect(normalizeAddress('203.0.113.7')).toEqual({
      kind: 'ip4',
      address: '203.0.113.7',
    });
    expect(normalizeAddress('203.0.113.7:51234')).toEqual({
      kind: 'ip4',
      address: '203.0.113.7',
    });
  });

  it('strips brackets and ports from IPv6', () => {
    expect(normalizeAddress('[2001:db8::1]:443')).toEqual(
      normalizeAddress('2001:db8::1'),
    );
  });

  it('collapses IPv4-mapped IPv6 to the IPv4 address', () => {
    expect(normalizeAddress('::ffff:203.0.113.7')).toEqual({
      kind: 'ip4',
      address: '203.0.113.7',
    });
    expect(normalizeAddress('::ffff:cb00:7107')).toEqual({
      kind: 'ip4',
      address: '203.0.113.7',
    });
  });

  it('collapses the IPv4-translated form too', () => {
    expect(normalizeAddress('::ffff:0:203.0.113.7')).toEqual({
      kind: 'ip4',
      address: '203.0.113.7',
    });
  });

  it('expands zero-compressed IPv6 to full groups', () => {
    expect(normalizeAddress('2001:db8::1')).toEqual({
      kind: 'ip6',
      groups: ['2001', '0db8', '0000', '0000', '0000', '0000', '0000', '0001'],
    });
  });

  it('ignores a zone index', () => {
    expect(normalizeAddress('fe80::1%eth0')?.kind).toBe('ip6');
  });

  it.each([
    '',
    '   ',
    'not-an-ip',
    '300.1.2.3',
    '1.2.3',
    '2001:db8:::1',
    '2001:db8::zzzz',
    '1:2:3:4:5:6:7:8:9',
    '::ffff:1.2.3.999',
    'unknown, 203.0.113.7',
  ])('returns null for %j (never a raw-string bucket)', (raw) => {
    expect(normalizeAddress(raw)).toBeNull();
    expect(bucketsForAddress(raw)).toBeNull();
  });
});

describe('source buckets (FR-021)', () => {
  it('IPv4 gets a single address bucket', () => {
    expect(bucketsForAddress('203.0.113.7:9999')).toEqual(['ip4:203.0.113.7']);
  });

  it('mapped IPv6 forms land in the SAME ip4 bucket as the dotted address', () => {
    const direct = bucketsForAddress('203.0.113.7');
    expect(bucketsForAddress('::ffff:203.0.113.7')).toEqual(direct);
    expect(bucketsForAddress('::ffff:0:203.0.113.7')).toEqual(direct);
    expect(direct).toEqual(['ip4:203.0.113.7']);
  });

  it('IPv6 gets /64, /56, and /48 buckets from the expanded form', () => {
    const normalized = normalizeAddress('2001:db8:abcd:1234::42');
    expect(normalized).not.toBeNull();
    if (normalized !== null) {
      expect(sourceBuckets(normalized)).toEqual([
        'ip6-64:2001:0db8:abcd:1234',
        'ip6-56:2001:0db8:abcd:12',
        'ip6-48:2001:0db8:abcd',
      ]);
    }
  });

  it('two /64s in one /56 share the /56 and /48 buckets only', () => {
    const a = bucketsForAddress('2001:db8:abcd:1200::1');
    const b = bucketsForAddress('2001:db8:abcd:12ff::1');
    expect(a?.[0]).not.toBe(b?.[0]);
    expect(a?.[1]).toBe(b?.[1]);
    expect(a?.[2]).toBe(b?.[2]);
  });
});
