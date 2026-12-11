import { describe, expect, it } from 'vitest';
import {
  MAX_CONCURRENT_VERIFIES,
  releaseVerifySlot,
  tryAcquireVerifySlot,
} from '../verify-slots.js';

describe('verify slots', () => {
  it('admits up to the cap, refuses beyond it, and frees on release', () => {
    for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
      expect(tryAcquireVerifySlot()).toBe(true);
    }
    expect(tryAcquireVerifySlot()).toBe(false);
    releaseVerifySlot();
    expect(tryAcquireVerifySlot()).toBe(true);
    for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
      releaseVerifySlot();
    }
    // An extra release never goes negative (it can't mint a slot).
    releaseVerifySlot();
    for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
      expect(tryAcquireVerifySlot()).toBe(true);
    }
    expect(tryAcquireVerifySlot()).toBe(false);
    for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
      releaseVerifySlot();
    }
  });
});
