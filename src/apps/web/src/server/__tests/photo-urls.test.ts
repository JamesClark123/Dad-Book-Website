import type { VersionListing } from '@tms/main-postgres';
import { describe, expect, it } from 'vitest';
import {
  adminPhotoPath,
  extensionFor,
  parseVariantFile,
  publicPhotoPath,
} from '../photo-urls.js';

const version: VersionListing = {
  variant: 'w640',
  contentType: 'image/webp',
  width: 640,
  height: 480,
  contentHash: 'abc123',
  isPublic: true,
};

describe('content-addressed photo URLs (research R9)', () => {
  it('builds the public and admin forms', () => {
    expect(publicPhotoPath('p1', version)).toBe('/images/p1/w640-abc123.webp');
    expect(adminPhotoPath('p1', version)).toBe('/admin/photos/p1/w640-abc123.webp');
  });

  it('maps content types to extensions, with a safe fallback', () => {
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('image/png')).toBe('png');
    expect(extensionFor('image/avif')).toBe('avif');
    expect(extensionFor('application/x-weird')).toBe('bin');
  });

  it('parses :variant-:hash.:ext and rejects other shapes', () => {
    expect(parseVariantFile('w640-abc123.webp')).toEqual({
      variant: 'w640',
      contentHash: 'abc123',
      extension: 'webp',
    });
    expect(parseVariantFile('original-abc.webp')).toEqual({
      variant: 'original',
      contentHash: 'abc',
      extension: 'webp',
    });
    expect(parseVariantFile('no-extension')).toBeNull();
    expect(parseVariantFile('UPPER-abc.webp')).toBeNull();
    expect(parseVariantFile('w640-xyz!.webp')).toBeNull();
    expect(parseVariantFile('')).toBeNull();
  });
});
