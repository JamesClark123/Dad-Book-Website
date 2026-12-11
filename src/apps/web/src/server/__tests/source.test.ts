import { normalizeAddress } from '@tms/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSource, resetSourceWarnings } from '../source.js';

const socket = '198.51.100.7';

describe('source derivation (research R7)', () => {
  beforeEach(() => {
    resetSourceWarnings();
  });

  it('TRUST_PROXY=0 uses the socket and ignores every X-Forwarded-For', () => {
    const result = deriveSource({
      socketAddress: socket,
      forwardedFor: ['6.6.6.6, 7.7.7.7'],
      trustProxy: 0,
    });
    expect(result).toEqual(normalizeAddress(socket));
  });

  it('hop count 1 takes the right-most entry; client-written entries are ignored', () => {
    const result = deriveSource({
      socketAddress: socket,
      forwardedFor: ['6.6.6.6, 203.0.113.50'],
      trustProxy: 1,
    });
    expect(result).toEqual(normalizeAddress('203.0.113.50'));
  });

  it('hop count 2 takes the second from the right across joined headers', () => {
    const result = deriveSource({
      socketAddress: socket,
      forwardedFor: ['6.6.6.6, 203.0.113.50', '10.0.0.1'],
      trustProxy: 2,
    });
    expect(result).toEqual(normalizeAddress('203.0.113.50'));
  });

  it('fewer entries than hops falls back to the socket and warns', () => {
    const log = vi.fn();
    const result = deriveSource({
      socketAddress: socket,
      forwardedFor: ['203.0.113.50'],
      trustProxy: 2,
      log,
    });
    expect(result).toEqual(normalizeAddress(socket));
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toContain('TRUST_PROXY=2');
    expect(log.mock.calls[0]?.[0]).toContain('1 entries');
  });

  it('an N-th entry that is not an IP falls back to the socket (never a raw bucket key)', () => {
    const log = vi.fn();
    const result = deriveSource({
      socketAddress: socket,
      forwardedFor: ['unknown-host, 10.0.0.1'],
      trustProxy: 2,
      log,
    });
    expect(result).toEqual(normalizeAddress(socket));
    expect(log).toHaveBeenCalledOnce();
  });

  it('rate-limits the misconfiguration warning to one a minute', () => {
    const log = vi.fn();
    const base = 1_000_000;
    for (const offset of [0, 1_000, 59_000, 61_000]) {
      deriveSource({
        socketAddress: socket,
        forwardedFor: [],
        trustProxy: 1,
        log,
        now: base + offset,
      });
    }
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('normalizes an IPv4-mapped IPv6 socket to an ip4 bucket source', () => {
    const result = deriveSource({
      socketAddress: '::ffff:198.51.100.7',
      forwardedFor: [],
      trustProxy: 0,
    });
    expect(result).toEqual(normalizeAddress('198.51.100.7'));
  });

  it('returns null when even the socket address does not parse', () => {
    const result = deriveSource({
      socketAddress: 'not-an-address',
      forwardedFor: [],
      trustProxy: 0,
    });
    expect(result).toBeNull();
  });
});

describe('default warning sink', () => {
  it('writes the misconfiguration warning to console.warn when no log is given', () => {
    resetSourceWarnings();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      deriveSource({ socketAddress: socket, forwardedFor: [], trustProxy: 1 });
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });
});
