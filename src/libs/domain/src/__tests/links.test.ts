import { describe, expect, it } from 'vitest';
import {
  SAME_SITE_BIO_PATHS,
  validateAbsoluteHttpsUrl,
  validateBioLink,
} from '../links.js';

describe('validateAbsoluteHttpsUrl (retailer/social/newsletter, FR-017a)', () => {
  it.each([
    'https://example.com',
    'https://www.amazon.com/dp/B000?tag=x',
    'https://bookshop.org/a%20b#frag',
  ])('accepts %s', (url) => {
    expect(validateAbsoluteHttpsUrl(url)).toEqual({ ok: true, url });
  });

  it('trims surrounding whitespace', () => {
    expect(validateAbsoluteHttpsUrl('  https://example.com  ')).toEqual({
      ok: true,
      url: 'https://example.com',
    });
  });

  it('refuses http:// with the https suggestion', () => {
    const result = validateAbsoluteHttpsUrl('http://example.com/book');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('http');
      expect(result.message).toContain('https://');
    }
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['//evil.com', 'not-https'],
    ['/\\evil.com', 'not-https'],
    ['example.com', 'invalid-url'],
    ['ftp://example.com', 'not-https'],
    ['javascript:alert(1)', 'not-https'],
    ['mailto:a@b.co', 'not-https'],
    ['https://', 'invalid-url'],
  ])('refuses %s (%s)', (url, reason) => {
    const result = validateAbsoluteHttpsUrl(url);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe(reason);
    }
  });
});

describe('validateBioLink (bio link kinds, FR-017a)', () => {
  it('accepts absolute https links', () => {
    expect(validateBioLink('https://example.com/essay')).toEqual({
      ok: true,
      url: 'https://example.com/essay',
    });
  });

  it('accepts a single-address parameterless mailto', () => {
    expect(validateBioLink('mailto:author@example.com')).toEqual({
      ok: true,
      url: 'mailto:author@example.com',
    });
  });

  it.each([...SAME_SITE_BIO_PATHS])('accepts the same-site path %s', (path) => {
    expect(validateBioLink(path)).toEqual({ ok: true, url: path });
  });

  it.each([
    'mailto:author@example.com?subject=hi',
    'mailto:a@b.co,c@d.co',
    'mailto:not-an-email',
    'mailto:',
  ])('refuses the mailto form %s', (url) => {
    const result = validateBioLink(url);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('mailto-invalid');
    }
  });

  it.each(['/books', '/about/', '/#top', '/admin'])(
    'refuses the unknown same-site path %s naming the allowed ones',
    (path) => {
      const result = validateBioLink(path);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('unknown-path');
        expect(result.message).toContain('/#buy');
      }
    },
  );

  it.each(['//evil.com', '/\\evil.com'])(
    'refuses the protocol-relative form %s',
    (path) => {
      expect(validateBioLink(path).ok).toBe(false);
    },
  );

  it('refuses http:// with the https suggestion', () => {
    const result = validateBioLink('http://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('http');
      expect(result.message).toContain('https://');
    }
  });

  it('refuses empty links', () => {
    expect(validateBioLink('  ').ok).toBe(false);
  });
});
