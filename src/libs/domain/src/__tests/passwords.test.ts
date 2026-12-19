import { describe, expect, it } from 'vitest';
import { checkPassword, isBreachedPassword, MIN_PASSWORD_LENGTH } from '../passwords.js';

describe('password policy (FR-018d, research R6)', () => {
  it('requires at least 12 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    const result = checkPassword('short1234');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('too-short');
      expect(result.message).toContain('12');
    }
  });

  it('refuses exactly-11-character passwords and accepts 12 uncommon ones', () => {
    expect(checkPassword('q7#Lm2@x9Pz').ok).toBe(false); // 11 chars
    expect(checkPassword('q7#Lm2@x9Pz!')).toEqual({ ok: true }); // 12 chars
  });

  it("quickstart §2's example: password1234 is 12 chars AND on the bundled list", () => {
    expect('password1234').toHaveLength(12);
    expect(isBreachedPassword('password1234')).toBe(true);
    const result = checkPassword('password1234');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('breached');
      expect(result.message).toContain('commonly used');
    }
  });

  it('accepts a long passphrase that is not on the list', () => {
    expect(checkPassword('plum-ladder-quartz-93')).toEqual({ ok: true });
  });

  it('checks the list by exact string', () => {
    expect(isBreachedPassword('plum-ladder-quartz-93')).toBe(false);
  });
});
