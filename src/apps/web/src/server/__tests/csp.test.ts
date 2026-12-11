import { describe, expect, it } from 'vitest';
import { cspFor } from '../csp.js';

describe('cspFor (contracts/http.md Headers)', () => {
  const csp = cspFor('abc123');

  it('carries the per-request nonce on script-src', () => {
    expect(csp).toContain("script-src 'self' 'nonce-abc123'");
  });

  it.each([
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ])('states %s explicitly', (directive) => {
    expect(csp.split('; ')).toContain(directive);
  });
});
