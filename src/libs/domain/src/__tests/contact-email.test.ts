import { describe, expect, it } from 'vitest';
import { normalizeField } from '../changed-fields.js';
import { validateContactEmail } from '../email.js';

describe('validateContactEmail (FR-017b; a footer mailto: target)', () => {
  it('accepts and normalizes a plain address', () => {
    expect(validateContactEmail(' Jane@Example.COM ')).toEqual({
      ok: true,
      email: 'jane@example.com',
    });
  });

  it.each([
    'a@b.co?subject=hi',
    'a@b.co&body=x',
    'a@b.co,c@d.co',
    'a@b.co;c@d.co',
    'a@b.co#x',
  ])('refuses %j — it would change the mailto: link', (email) => {
    const result = validateContactEmail(email);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('just one email address');
  });

  it('refuses an invalid address with the shared message', () => {
    expect(validateContactEmail('not-an-email')).toEqual({
      ok: false,
      message: 'Enter a valid email address, like name@example.com.',
    });
  });
});

describe("normalizeField('email')", () => {
  it('trims, lower-cases, and maps empty to null', () => {
    expect(normalizeField({ kind: 'email' }, '  Jane@Example.COM ')).toBe(
      'jane@example.com',
    );
    expect(normalizeField({ kind: 'email' }, '   ')).toBeNull();
    expect(normalizeField({ kind: 'email' }, null)).toBeNull();
  });
});
