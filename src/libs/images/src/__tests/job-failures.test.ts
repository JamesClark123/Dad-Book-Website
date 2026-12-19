/**
 * Failure classification on both sides of the worker boundary, and the
 * child's environment allowlist (PR review: SIGABRT and WASM OOM are
 * memory failures; admins see fixed copy, never library text; the child
 * gets no server secrets).
 */

import { describe, expect, it } from 'vitest';
import { TooTallForLadderError } from '../derivatives.js';
import { childEnv, exitFailure, failureReply, replyOutcome } from '../job-failures.js';
import { IMAGE_JOB_FAILURE_MESSAGES, ImageJobError } from '../types.js';

describe('failureReply (child side)', () => {
  it.each([
    'Aborted(OOM)',
    'Cannot enlarge memory arrays to size 2147483648 bytes',
    'WebAssembly.Memory.grow(): Maximum memory size exceeded',
    'Array buffer allocation failed',
    'libheif failed to decode the image: Memory allocation error',
    'JavaScript heap out of memory',
  ])('classifies "%s" as out-of-memory', (message) => {
    expect(failureReply(new Error(message))).toEqual({
      ok: false,
      error: { kind: 'out-of-memory', message },
    });
  });

  it('classifies anything else as decode-failed, including non-Error throws', () => {
    expect(
      failureReply(new Error('Input buffer contains unsupported image format')),
    ).toMatchObject({
      error: { kind: 'decode-failed' },
    });
    expect(failureReply('a string')).toEqual({
      ok: false,
      error: { kind: 'decode-failed', message: 'a string' },
    });
  });
});

describe('a source too tall for the derivative ladder', () => {
  it('is classified too-tall in the child and shows the crop copy, not the JPEG copy', () => {
    const reply = failureReply(new TooTallForLadderError(1000, 40_000));
    expect(reply).toMatchObject({ ok: false, error: { kind: 'too-tall' } });
    const outcome = replyOutcome(reply);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.kind).toBe('too-tall');
      expect(outcome.error.message).toBe(IMAGE_JOB_FAILURE_MESSAGES['too-tall']);
      expect(outcome.error.message).toMatch(/too tall and narrow.*Crop it/);
      expect(outcome.error.detail).toContain('1000×40000');
    }
  });
});

describe('replyOutcome (pool side)', () => {
  it('keeps the library text out of the message and in the detail', () => {
    const outcome = replyOutcome({
      ok: false,
      error: { kind: 'decode-failed', message: 'vips: /tmp/job-abc/input: bad seek' },
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.message).toBe(IMAGE_JOB_FAILURE_MESSAGES['decode-failed']);
      expect(outcome.error.message).not.toContain('/tmp');
      expect(outcome.error.detail).toBe('vips: /tmp/job-abc/input: bad seek');
    }
  });

  it('passes a success through', () => {
    const result = {
      derivatives: [],
      width: 1,
      height: 1,
      peakRssBytes: 1,
      oomScoreAdjSet: true,
    };
    expect(replyOutcome({ ok: true, result })).toEqual({ ok: true, result });
  });
});

describe('exitFailure', () => {
  it.each([
    ['watchdog', 0, null, 'timeout'],
    ['close', null, 'SIGKILL', 'interrupted'],
    [null, null, 'SIGKILL', 'out-of-memory'],
    [null, null, 'SIGABRT', 'out-of-memory'],
    [null, 3, null, 'crashed'],
    [null, null, 'SIGSEGV', 'crashed'],
  ] as const)('killedBy %s, code %s, signal %s → %s', (killedBy, code, signal, kind) => {
    const error = exitFailure(killedBy, code, signal, 180_000);
    expect(error).toBeInstanceOf(ImageJobError);
    expect(error.kind).toBe(kind);
    expect(error.message).toBe(IMAGE_JOB_FAILURE_MESSAGES[kind]);
  });

  it('keeps the exit details for the log', () => {
    expect(exitFailure(null, 3, null, 1000).detail).toContain('code 3, signal null');
    expect(exitFailure('watchdog', null, 'SIGKILL', 1000).detail).toContain('1 s');
  });
});

describe('childEnv', () => {
  it('passes only PATH, temp dirs, NODE_* and VIPS_* (minus coverage), plus the worker guard', () => {
    expect(
      childEnv({
        PATH: '/usr/bin',
        TMPDIR: '/tmp',
        NODE_ENV: 'production',
        NODE_OPTIONS: '--enable-source-maps',
        NODE_V8_COVERAGE: '/cov',
        VIPS_CONCURRENCY: '1',
        DATABASE_URL: 'postgres://secret',
        SESSION_SECRET: 'x',
        HOME: '/root',
        UNSET: undefined,
      }),
    ).toEqual({
      TMS_IMAGE_WORKER: '1',
      PATH: '/usr/bin',
      TMPDIR: '/tmp',
      NODE_ENV: 'production',
      NODE_OPTIONS: '--enable-source-maps',
      VIPS_CONCURRENCY: '1',
    });
  });
});
