import { describe, expect, it } from 'vitest';
import {
  canLaunch,
  checkClearProtection,
  checkLaunch,
  checkTakeOfflinePhrase,
  launchChecklist,
  type LaunchGateInput,
  missingLaunchFields,
  TAKE_OFFLINE_PHRASE,
} from '../launch.js';

const complete: LaunchGateInput = {
  bookTitle: 'The Book',
  bookBlurb: 'A blurb.',
  coverPhotoId: 'c0ffee00-0000-4000-8000-000000000001',
  retailerLinkCount: 1,
  authorName: 'Dad',
  headshotPhotoId: 'c0ffee00-0000-4000-8000-000000000002',
  shortBioEmpty: false,
  fullBioEmpty: false,
};

describe('launch gate (FR-011d)', () => {
  it('passes when every requirement is met', () => {
    expect(canLaunch(complete)).toBe(true);
    expect(checkLaunch(complete)).toEqual({ ok: true });
    expect(missingLaunchFields(complete)).toEqual([]);
  });

  it('lists every requirement in the checklist', () => {
    expect(launchChecklist(complete).map((status) => status.field)).toEqual([
      'bookTitle',
      'bookBlurb',
      'coverPhoto',
      'retailerLinks',
      'authorName',
      'headshot',
      'shortBio',
      'fullBio',
    ]);
  });

  it('treats whitespace-only text as not set (FR-011d)', () => {
    const missing = missingLaunchFields({ ...complete, bookTitle: '   ' });
    expect(missing.map((status) => status.field)).toEqual(['bookTitle']);
  });

  it('requires at least one retailer link', () => {
    const result = checkLaunch({ ...complete, retailerLinkCount: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('retailer link');
    }
  });

  it('names every missing field in the refusal', () => {
    const result = checkLaunch({
      ...complete,
      bookTitle: null,
      headshotPhotoId: null,
      shortBioEmpty: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('title');
      expect(result.message).toContain('headshot');
      expect(result.message).toContain('short bio');
    }
  });
});

describe('clear-protection (FR-011d while live)', () => {
  it('allows any save while not launched', () => {
    expect(checkClearProtection(false, { ...complete, bookTitle: null })).toEqual({
      ok: true,
    });
  });

  it('allows a live save that keeps every requirement', () => {
    expect(checkClearProtection(true, complete)).toEqual({ ok: true });
  });

  it('refuses clearing a required field while live, naming it', () => {
    const result = checkClearProtection(true, { ...complete, bookBlurb: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('blurb');
      expect(result.message).toContain('live');
    }
  });

  it('refuses removing the last retailer link while live', () => {
    const result = checkClearProtection(true, {
      ...complete,
      retailerLinkCount: 0,
    });
    expect(result.ok).toBe(false);
  });
});

describe('take-offline phrase (FR-011c, research R14)', () => {
  it('is the documented phrase', () => {
    expect(TAKE_OFFLINE_PHRASE).toBe('take the site offline');
  });

  it.each([
    'take the site offline',
    '  take the site offline  ',
    'Take The Site Offline',
    'TAKE THE SITE OFFLINE',
  ])('accepts %j', (phrase) => {
    expect(checkTakeOfflinePhrase(phrase)).toBe(true);
  });

  it.each(['', 'take the site off line', 'take site offline', undefined, null])(
    'refuses %j',
    (phrase) => {
      expect(checkTakeOfflinePhrase(phrase)).toBe(false);
    },
  );
});
