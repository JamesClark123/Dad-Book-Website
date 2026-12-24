/**
 * The shared viewport catalogue (testing-discipline skill, Viewport coverage;
 * research R12). These are the ONLY viewports any package may render at:
 * packages declare `ALL_VIEWPORTS` or `WEB_VIEWPORTS`, never bespoke
 * width/height lists and never Storybook's own device catalogues. One
 * representative viewport per category; a viewport the design system needs
 * and this catalogue lacks is added here first.
 */

export type ViewportCategory = 'mobile' | 'tablet' | 'desktop';

export interface ViewportDefinition {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly category: ViewportCategory;
}

export const VIEWPORT_CATALOGUE: Record<ViewportCategory, ViewportDefinition> = {
  mobile: { name: 'Mobile', width: 390, height: 844, category: 'mobile' },
  tablet: { name: 'Tablet', width: 768, height: 1024, category: 'tablet' },
  desktop: { name: 'Desktop', width: 1440, height: 900, category: 'desktop' },
};

/** Code that may land on any surface: component libraries, features, phone-first apps. */
export const ALL_VIEWPORTS: readonly ViewportCategory[] = ['mobile', 'tablet', 'desktop'];

/** Packages that only ever render in a desktop-class browser. */
export const WEB_VIEWPORTS: readonly ViewportCategory[] = ['tablet', 'desktop'];

interface StorybookViewportOption {
  readonly name: string;
  readonly styles: { readonly width: string; readonly height: string };
}

export interface StorybookViewportParameters {
  readonly viewport: {
    readonly options: Record<string, StorybookViewportOption>;
  };
}

/**
 * The Storybook `parameters` fragment for a package's declared viewport set,
 * used in `.storybook/preview.tsx` so the workshop toolbar offers exactly
 * the catalogue's viewports (one of the two mandated declaration sites).
 */
export const viewportParameters = (
  set: readonly ViewportCategory[],
): StorybookViewportParameters => ({
  viewport: {
    options: Object.fromEntries(
      set.map((category) => {
        const { name, width, height } = VIEWPORT_CATALOGUE[category];
        return [
          category,
          { name, styles: { width: `${width}px`, height: `${height}px` } },
        ];
      }),
    ),
  },
});
