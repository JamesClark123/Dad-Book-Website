import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BODIES_IN_FLIGHT, UploadGate, uploadGate } from '../upload-gate.js';

describe('UploadGate', () => {
  it('admits up to its limit, refuses the next, and re-admits after a release', () => {
    const gate = new UploadGate(2);
    const first = gate.tryAcquire();
    const second = gate.tryAcquire();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(gate.tryAcquire()).toBeNull();
    expect(gate.inFlight).toBe(2);
    first?.release();
    expect(gate.inFlight).toBe(1);
    expect(gate.tryAcquire()).not.toBeNull();
  });

  it('a permit released twice frees one slot only', () => {
    const gate = new UploadGate(1);
    const permit = gate.tryAcquire();
    permit?.release();
    permit?.release();
    expect(gate.inFlight).toBe(0);
    gate.tryAcquire();
    expect(gate.tryAcquire()).toBeNull();
  });

  it('the server gate uses the default limit', () => {
    expect(uploadGate.limit).toBe(MAX_UPLOAD_BODIES_IN_FLIGHT);
    expect(new UploadGate().limit).toBe(MAX_UPLOAD_BODIES_IN_FLIGHT);
  });
});
