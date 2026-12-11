import { describe, expect, it } from 'vitest';
import { copyrightFallback, socialLabel } from '../site-footer-view.js';

describe('footer helpers', () => {
  it('falls back to the raw platform key for unknown platforms', () => {
    expect(socialLabel('instagram')).toBe('Instagram');
    expect(socialLabel('myspace')).toBe('myspace');
  });

  it('builds the copyright fallback from the server-provided year', () => {
    expect(copyrightFallback('Jane', 2026)).toBe('© 2026 Jane');
    expect(copyrightFallback(null, 2026)).toBe('© 2026');
  });
});
