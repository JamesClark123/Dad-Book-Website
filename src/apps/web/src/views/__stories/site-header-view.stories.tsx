import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { STORY_COVER } from '../../test-support/story-fixtures.js';
import { visual } from '../../test-support/visual-stories.js';
import { SiteHeaderView } from '../site-header-view.js';

const meta = {
  title: 'Views/SiteHeaderView',
  component: SiteHeaderView,
} satisfies Meta<typeof SiteHeaderView>;

export default meta;
type Story = StoryObj<typeof meta>;

const nameChrome = {
  authorName: 'Jane Author',
  logo: null,
  hasRetailerLinks: true,
};

export const Default: Story = { args: { chrome: nameChrome } };

export const WithLogo: Story = {
  args: {
    chrome: {
      ...nameChrome,
      logo: { src: STORY_COVER.src, alt: 'Jane Author', width: 320, height: 480 },
    },
  },
};

/** FR-002a: no retailer links → no "Buy the Book" nav item anywhere. */
export const NoRetailerLinks: Story = {
  args: { chrome: { ...nameChrome, hasRetailerLinks: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('link', { name: 'Buy the Book' })).toBeNull();
  },
};

/** FR-007/FR-010b: the collapsed menu opens, traps focus, closes on Escape,
 * and returns focus to the menu button. Runs at the default (mobile-width)
 * test viewport, where the menu button is visible. */
export const InteractionMenu: Story = {
  args: { chrome: nameChrome },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole('button', { name: 'Open menu' });
    await userEvent.click(trigger);
    const menu = await body.findByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await expect(body.getByRole('link', { name: 'Buy the Book' })).toBeVisible();
    // Focus is trapped inside the sheet while it is open.
    expect(menu.contains(canvasElement.ownerDocument.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog', { name: 'Menu' })).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: { chrome: nameChrome } };
export const VisualTabletDark = { ...visual('tablet'), args: { chrome: nameChrome } };
export const VisualDesktopDark = { ...visual('desktop'), args: { chrome: nameChrome } };
