/**
 * The `sizes` strings match the rendered widths (SC-007): at each viewport
 * width, the hero cover and the headshot render no wider than the slot
 * `sizes` declares (else the browser picks too small a rung) and at most a
 * few pixels narrower (else it downloads a bigger rung than it shows).
 */

import { page } from '@vitest/browser/context';
import { afterAll, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { AuthorSectionView } from '../../pages/home/views/author-section-view.js';
import { HeroView } from '../../pages/home/views/hero-view.js';
import { STORY_COVER, STORY_HEADSHOT } from '../../test-support/story-fixtures.js';
import { HEADSHOT_SIZES, HERO_COVER_SIZES } from '../image-sizes.js';

/** The slot width `sizes` resolves to at a viewport width (px/vw lengths). */
const slotWidth = (sizes: string, viewport: number): number => {
  for (const entry of sizes.split(',').map((part) => part.trim())) {
    const match = /^(?:\(min-width: (\d+)px\) )?(\d+)(px|vw)$/.exec(entry);
    if (match === null) {
      throw new Error(`unparsed sizes entry: ${entry}`);
    }
    const [, minWidth, length, unit] = match;
    if (minWidth === undefined || viewport >= Number(minWidth)) {
      return unit === 'px' ? Number(length) : (Number(length) * viewport) / 100;
    }
  }
  throw new Error('sizes has no default entry');
};

// The `sm` band renders the cover at half the row, a little under 320px.
const SLACK_PX = 24;

const WIDTHS = [320, 360, 390, 414, 600, 700, 900, 1024, 1440];

afterAll(async () => {
  await page.viewport(414, 896);
});

describe('srcset sizes mirror the CSS', () => {
  it('parses the declared strings', () => {
    expect(HERO_COVER_SIZES).toBe(
      '(min-width: 1024px) 420px, (min-width: 377px) 320px, 85vw',
    );
    expect(HEADSHOT_SIZES).toBe('(min-width: 400px) 240px, 60vw');
  });

  it.each(WIDTHS)(
    'at %ipx the cover and headshot fill their declared slot',
    async (width) => {
      await page.viewport(width, 900);
      const screen = await render(
        <>
          <HeroView
            title="T"
            subtitle={null}
            blurb={null}
            cover={{ ...STORY_COVER, sizes: HERO_COVER_SIZES }}
            retailerLinks={[]}
          />
          <AuthorSectionView
            name="Jane"
            headshot={{ ...STORY_HEADSHOT, sizes: HEADSHOT_SIZES }}
            shortBioHtml={null}
          />
        </>,
      );
      const [cover, headshot] = screen.container.querySelectorAll('img');
      const viewport = document.documentElement.clientWidth;
      for (const [img, sizes] of [
        [cover, HERO_COVER_SIZES],
        [headshot, HEADSHOT_SIZES],
      ] as const) {
        const rendered = (img as HTMLImageElement).getBoundingClientRect().width;
        const slot = slotWidth(sizes, viewport);
        expect(rendered, `${sizes} at ${viewport}px`).toBeLessThanOrEqual(slot + 1);
        expect(slot - rendered, `${sizes} at ${viewport}px`).toBeLessThanOrEqual(
          SLACK_PX,
        );
      }
    },
  );
});
