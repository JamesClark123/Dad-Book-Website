import { describe, expect, it } from 'vitest';
import { normalizeEmail, validateEmail } from '../email.js';

describe('normalizeEmail', () => {
  it('lower-cases and trims (data-model.md conventions)', () => {
    expect(normalizeEmail('  Owner@Example.COM ')).toBe('owner@example.com');
  });
});

describe('validateEmail (FR-017b)', () => {
  it.each(['owner@example.com', 'a.b+c@sub.example.co.uk'])('accepts %s', (email) => {
    expect(validateEmail(email)).toEqual({ ok: true, email });
  });

  it('returns the normalized form', () => {
    expect(validateEmail(' Owner@Example.com ')).toEqual({
      ok: true,
      email: 'owner@example.com',
    });
  });

  it.each([
    '',
    '   ',
    'not-an-email',
    'missing@domain',
    '@example.com',
    'two words@example.com',
    'a@b@c.com',
    `long${'x'.repeat(260)}@example.com`,
  ])('refuses %j', (email) => {
    expect(validateEmail(email).ok).toBe(false);
  });
});
