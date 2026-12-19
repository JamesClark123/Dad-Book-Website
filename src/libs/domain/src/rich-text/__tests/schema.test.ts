import { describe, expect, it } from 'vitest';
import {
  bioSchema,
  FULL_BIO_HEADING_LEVELS,
  fullBioSchema,
  shortBioSchema,
} from '../schema.js';

describe('bio schemas (research R10)', () => {
  it('selects the schema by kind', () => {
    expect(bioSchema('short-bio')).toBe(shortBioSchema);
    expect(bioSchema('full-bio')).toBe(fullBioSchema);
  });

  it('short bio allows exactly one paragraph and the three marks', () => {
    expect(Object.keys(shortBioSchema.nodes).sort()).toEqual([
      'doc',
      'hardBreak',
      'paragraph',
      'text',
    ]);
    expect(Object.keys(shortBioSchema.marks).sort()).toEqual(['bold', 'italic', 'link']);
    expect(shortBioSchema.nodes.doc?.spec.content).toBe('paragraph');
  });

  it('full bio allows paragraphs, limited headings, and lists', () => {
    expect(Object.keys(fullBioSchema.nodes).sort()).toEqual([
      'bulletList',
      'doc',
      'hardBreak',
      'heading',
      'listItem',
      'orderedList',
      'paragraph',
      'text',
    ]);
    expect(FULL_BIO_HEADING_LEVELS).toEqual([2, 3]);
  });
});
