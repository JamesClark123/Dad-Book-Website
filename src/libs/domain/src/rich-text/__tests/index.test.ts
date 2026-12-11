import { describe, expect, it } from 'vitest';
import * as root from '../../index.js';
import * as richText from '../index.js';

describe('@tms/domain/rich-text', () => {
  it('exposes the same bio rules as the package root, without the Node-only modules', () => {
    expect(richText.parseBio).toBe(root.parseBio);
    expect(richText.renderBioHtml).toBe(root.renderBioHtml);
    expect(richText.shortBioSchema).toBe(root.shortBioSchema);
    expect(Object.keys(richText)).not.toContain('changedFields');
  });
});
