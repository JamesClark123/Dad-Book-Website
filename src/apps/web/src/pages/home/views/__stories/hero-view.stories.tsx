import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { STORY_COVER } from '../../../../test-support/story-fixtures.js';
import { visual } from '../../../../test-support/visual-stories.js';
import { HeroView } from '../hero-view.js';

const meta = {
  title: 'Pages/Home/HeroView',
  component: HeroView,
} satisfies Meta<typeof HeroView>;

export default meta;
type Story = StoryObj<typeof meta>;

const retailerLinks = [
  { name: 'Bookshop', url: 'https://bookshop.example/lighthouse' },
  { name: 'Amazon', url: 'https://amazon.example/lighthouse' },
];

const fullArgs = {
  title: 'The Lighthouse Letters',
  subtitle: 'A novel',
  blurb: 'Letters from a lighthouse keeper to the daughter he never met.',
  cover: STORY_COVER,
  retailerLinks,
};

export const Default: Story = { args: fullArgs };

/** FR-011e: unset optional content renders nothing, not empty elements. */
export const NoSubtitleNoCover: Story = {
  args: { ...fullArgs, subtitle: null, cover: null },
};

/** FR-002a: zero retailer links → no buy area at all. */
export const NoRetailerLinks: Story = {
  args: { ...fullArgs, retailerLinks: [] },
};

/** T052: a signed-in admin's pre-launch preview shows "not set" markers. */
export const AdminPreviewEmpty: Story = {
  args: {
    title: null,
    subtitle: null,
    blurb: null,
    cover: null,
    retailerLinks: [],
    adminPreview: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of ['Book title', 'Blurb', 'Cover photo', 'Retailer buy links']) {
      await expect(
        canvas.getByText(`${label} not set — add it in the admin panel.`),
      ).toBeVisible();
    }
  },
};

export const Interaction: Story = {
  args: fullArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // FR-008: the buy area is the #buy anchor target and focusable.
    const buyArea = canvasElement.querySelector('#buy');
    await expect(buyArea).not.toBeNull();
    expect((buyArea as HTMLElement).tabIndex).toBe(-1);
    // FR-010b: buy buttons open separately and say so to screen readers.
    for (const link of retailerLinks) {
      const anchor = canvas.getByRole('link', {
        name: `${link.name} (opens in a new tab)`,
      });
      await expect(anchor).toHaveAttribute('target', '_blank');
      await expect(anchor).toHaveAttribute('href', link.url);
      expect(anchor.getAttribute('rel')).toContain('noopener');
    }
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: fullArgs };
export const VisualTabletDark = { ...visual('tablet'), args: fullArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: fullArgs };
