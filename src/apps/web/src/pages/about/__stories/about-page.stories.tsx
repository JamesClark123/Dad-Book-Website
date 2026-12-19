import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { STORY_HEADSHOT } from '../../../test-support/story-fixtures.js';
import { visual } from '../../../test-support/visual-stories.js';
import { AboutPage } from '../about-page.js';

const meta = {
  title: 'Pages/About/AboutPage',
  component: AboutPage,
} satisfies Meta<typeof AboutPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const fullBioHtml =
  '<p>Jane Author has spent thirty years beside the Atlantic.</p>' +
  '<h2>The letters</h2>' +
  '<p>Her correspondence informs <em>every</em> book, including ' +
  '<a href="https://archive.example" target="_blank" rel="noopener noreferrer">the archive</a>.</p>';

const fullArgs = {
  name: 'Jane Author',
  fullBioHtml,
  photos: [
    { image: STORY_HEADSHOT, caption: 'At the lighthouse' },
    { image: { ...STORY_HEADSHOT, src: `${STORY_HEADSHOT.src}#2` }, caption: null },
  ],
};

export const Default: Story = { args: fullArgs };

/** FR-011e: a photo-less biography renders a clean text-only layout. */
export const NoPhotos: Story = { args: { ...fullArgs, photos: [] } };

/** T052: the admin preview shows the biography marker when unset. */
export const AdminPreviewEmpty: Story = {
  args: { name: null, fullBioHtml: null, photos: [], adminPreview: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('Full biography not set — add it in the admin panel.'),
    ).toBeVisible();
  },
};

export const Interaction: Story = {
  args: fullArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { level: 1, name: 'About Jane Author' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('heading', { level: 2, name: 'The letters' }),
    ).toBeVisible();
    // FR-005: caption shown with its photo; FR-016d alt on every photo.
    await expect(canvas.getByText('At the lighthouse')).toBeVisible();
    for (const img of canvasElement.querySelectorAll('img')) {
      expect(img.getAttribute('alt')).toBeTruthy();
    }
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: fullArgs };
export const VisualTabletDark = { ...visual('tablet'), args: fullArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: fullArgs };
