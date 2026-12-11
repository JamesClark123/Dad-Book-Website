import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { STORY_HEADSHOT } from '../../../../test-support/story-fixtures.js';
import { visual } from '../../../../test-support/visual-stories.js';
import { AuthorSectionView } from '../author-section-view.js';

const meta = {
  title: 'Pages/Home/AuthorSectionView',
  component: AuthorSectionView,
} satisfies Meta<typeof AuthorSectionView>;

export default meta;
type Story = StoryObj<typeof meta>;

const fullArgs = {
  name: 'Jane Author',
  headshot: STORY_HEADSHOT,
  shortBioHtml:
    '<p>Jane Author writes about the sea, with <strong>thirty years</strong> of letters behind her.</p>',
};

export const Default: Story = { args: fullArgs };

/** FR-011e: a photo-less section still lays out cleanly. */
export const NoHeadshot: Story = { args: { ...fullArgs, headshot: null } };

/** T052: the empty section renders markers for admins, nothing for visitors. */
export const AdminPreviewEmpty: Story = {
  args: { name: null, headshot: null, shortBioHtml: null, adminPreview: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of ['Author name', 'Short bio', 'Headshot']) {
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
    const readMore = canvas.getByRole('link', { name: 'Read more about the author' });
    await expect(readMore).toHaveAttribute('href', '/about');
    // Same-tab navigation: no target, unlike the buy buttons.
    expect(readMore.getAttribute('target')).toBeNull();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: fullArgs };
export const VisualTabletDark = { ...visual('tablet'), args: fullArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: fullArgs };
