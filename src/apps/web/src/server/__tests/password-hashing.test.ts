import { verify } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';
import { ARGON2_OPTIONS, hashPassword } from '../password-hashing.js';

describe('the one set of Argon2id parameters (FR-020 timing)', () => {
  it('hashes as Argon2id v19 with m=19456, t=2, p=1 and verifies', async () => {
    const encoded = await hashPassword('a-long-enough-password-42');
    expect(encoded.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(await verify(encoded, 'a-long-enough-password-42')).toBe(true);
    expect(ARGON2_OPTIONS).toEqual({
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
      outputLen: 32,
    });
  });
});
