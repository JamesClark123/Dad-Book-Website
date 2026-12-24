import { describe, expect, it } from 'vitest';
import {
  baselineName,
  isVisualStoryName,
  THEMES,
  visualExportName,
  visualRegression,
} from '../visual/visual-regression.js';
import { ALL_VIEWPORTS, WEB_VIEWPORTS } from '../viewports.js';

describe('naming (testing-discipline skill)', () => {
  it('baselines are <subject>-<category>-<theme>', () => {
    expect(baselineName('sign-in-form', 'mobile')).toBe('sign-in-form-mobile-dark');
    expect(baselineName('hero', 'desktop', 'dark')).toBe('hero-desktop-dark');
  });

  it('export identifiers are Visual<Category><Theme>', () => {
    expect(visualExportName('mobile')).toBe('VisualMobileDark');
    expect(visualExportName('tablet')).toBe('VisualTabletDark');
    expect(visualExportName('desktop', 'dark')).toBe('VisualDesktopDark');
  });

  it('classifies visual story exports by name', () => {
    expect(isVisualStoryName('VisualMobileDark')).toBe(true);
    expect(isVisualStoryName('VisualDesktopDark')).toBe(true);
    expect(isVisualStoryName('Default')).toBe(false);
    expect(isVisualStoryName('Interaction')).toBe(false);
    expect(isVisualStoryName('Visualize')).toBe(false);
  });

  it('defines exactly one theme (Amendment B)', () => {
    expect(THEMES).toEqual(['dark']);
  });
});

describe('visualRegression', () => {
  it('builds a story annotation pinned to the catalogue viewport', () => {
    const { visual } = visualRegression(ALL_VIEWPORTS);
    const story = visual('mobile');
    expect(story.globals.viewport.value).toBe('mobile');
    expect(story.parameters.visual).toEqual({ category: 'mobile', theme: 'dark' });
    expect(story.tags).toEqual(['visual']);
    expect(story.args).toBeUndefined();
  });

  it('passes args and setup through', async () => {
    const { visual } = visualRegression(ALL_VIEWPORTS);
    const setupCalls: HTMLElement[] = [];
    const setup = (context: { canvasElement: HTMLElement }) => {
      setupCalls.push(context.canvasElement);
    };
    const story = visual('desktop', { args: { open: true }, setup });
    expect(story.args).toEqual({ open: true });
    const canvasElement = {} as HTMLElement;
    await story.parameters.visual.setup?.({ canvasElement });
    expect(setupCalls).toEqual([canvasElement]);
  });

  it('refuses a category outside the declared set', () => {
    const { visual, set } = visualRegression(WEB_VIEWPORTS);
    expect(set).toEqual(WEB_VIEWPORTS);
    expect(() => visual('mobile')).toThrowError(/not in this package's declared set/);
  });
});
