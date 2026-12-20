import { describe, expect, it } from 'vitest';
import { holdingMeta } from '../index.js';

const matchesFor = (data: unknown) => [
  { id: 'root', data: undefined },
  { id: 'routes/_site', data },
  { id: 'routes/_site._index', data: undefined },
];

describe('holdingMeta (research R17)', () => {
  it('returns null for a full view so the child emits its own head', () => {
    expect(holdingMeta(matchesFor({ decision: 'full', chrome: {} }))).toBeNull();
  });

  it('pre-first-launch holding: coming-soon title with the author name + noindex', () => {
    expect(
      holdingMeta(matchesFor({ decision: 'holding', authorName: 'Jane Author' })),
    ).toEqual([
      { title: 'Jane Author — Coming soon' },
      { name: 'robots', content: 'noindex' },
    ]);
  });

  it('holding without an author name still gets a neutral title', () => {
    expect(holdingMeta(matchesFor({ decision: 'holding', authorName: null }))).toEqual([
      { title: 'Coming soon' },
      { name: 'robots', content: 'noindex' },
    ]);
  });

  it('post-launch unavailable: no noindex or removal signal (FR-011c)', () => {
    expect(
      holdingMeta(matchesFor({ decision: 'unavailable', authorName: 'Jane' })),
    ).toEqual([{ title: 'Temporarily unavailable' }]);
  });

  it('treats missing layout data as gated rather than risking content tags', () => {
    expect(holdingMeta([{ id: 'root', data: undefined }])).toEqual([
      { title: 'Coming soon' },
      { name: 'robots', content: 'noindex' },
    ]);
    expect(holdingMeta(matchesFor(undefined))).toEqual([
      { title: 'Coming soon' },
      { name: 'robots', content: 'noindex' },
    ]);
  });
});
