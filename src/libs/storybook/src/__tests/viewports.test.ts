import { describe, expect, it } from 'vitest';
import {
  ALL_VIEWPORTS,
  VIEWPORT_CATALOGUE,
  viewportParameters,
  WEB_VIEWPORTS,
} from '../viewports.js';

describe('viewport catalogue (research R12)', () => {
  it('defines the three representative viewports', () => {
    expect(VIEWPORT_CATALOGUE.mobile).toEqual({
      name: 'Mobile',
      width: 390,
      height: 844,
      category: 'mobile',
    });
    expect(VIEWPORT_CATALOGUE.tablet).toEqual({
      name: 'Tablet',
      width: 768,
      height: 1024,
      category: 'tablet',
    });
    expect(VIEWPORT_CATALOGUE.desktop).toEqual({
      name: 'Desktop',
      width: 1440,
      height: 900,
      category: 'desktop',
    });
  });

  it('declares the two package-level sets', () => {
    expect(ALL_VIEWPORTS).toEqual(['mobile', 'tablet', 'desktop']);
    expect(WEB_VIEWPORTS).toEqual(['tablet', 'desktop']);
  });
});

describe('viewportParameters', () => {
  it('builds Storybook options for the declared set only', () => {
    const parameters = viewportParameters(WEB_VIEWPORTS);
    expect(Object.keys(parameters.viewport.options)).toEqual(['tablet', 'desktop']);
    expect(parameters.viewport.options.tablet).toEqual({
      name: 'Tablet',
      styles: { width: '768px', height: '1024px' },
    });
  });

  it('covers all three categories for ALL_VIEWPORTS', () => {
    const parameters = viewportParameters(ALL_VIEWPORTS);
    expect(Object.keys(parameters.viewport.options)).toEqual([
      'mobile',
      'tablet',
      'desktop',
    ]);
    expect(parameters.viewport.options.mobile?.styles.width).toBe('390px');
  });
});
