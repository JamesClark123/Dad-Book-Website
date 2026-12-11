import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { visual } from '../../test-support/visual-stories.js';
import { SiteFooterView } from '../site-footer-view.js';

const meta = {
  title: 'Views/SiteFooterView',
  component: SiteFooterView,
} satisfies Meta<typeof SiteFooterView>;

export default meta;
type Story = StoryObj<typeof meta>;

const fullChrome = {
  authorName: 'Jane Author',
  hasRetailerLinks: true,
  logo: null,
  copyrightLine: null,
  contactEmail: 'jane@example.com',
  socialLinks: [
    { platform: 'instagram', url: 'https://instagram.com/jane' },
    { platform: 'youtube', url: 'https://youtube.com/@jane' },
    { platform: 'goodreads', url: 'https://goodreads.com/jane' },
  ],
  newsletterUrl: 'https://newsletter.example',
};

const fullArgs = { chrome: fullChrome, year: 2026 };

export const Default: Story = { args: fullArgs };

/** FR-011e: unconfigured items are omitted; FR-002a hides the buy item. */
export const Minimal: Story = {
  args: {
    chrome: {
      ...fullChrome,
      hasRetailerLinks: false,
      contactEmail: null,
      socialLinks: [],
      newsletterUrl: null,
      copyrightLine: '© Jane Author, all rights reserved',
    },
    year: 2026,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('link', { name: 'Buy the Book' })).toBeNull();
    expect(canvas.queryByRole('link', { name: /newsletter/i })).toBeNull();
    await expect(canvas.getByText('© Jane Author, all rights reserved')).toBeVisible();
  },
};

export const Interaction: Story = {
  args: fullArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // FR-009: the mailto link's visible text IS the address.
    const contact = canvas.getByRole('link', { name: 'jane@example.com' });
    await expect(contact).toHaveAttribute('href', 'mailto:jane@example.com');
    // FR-010b: separate-tab links say so to screen readers.
    for (const name of [
      'Instagram (opens in a new tab)',
      'YouTube (opens in a new tab)',
      'Goodreads (opens in a new tab)',
      'Join the newsletter (opens in a new tab)',
    ]) {
      const link = canvas.getByRole('link', { name });
      await expect(link).toHaveAttribute('target', '_blank');
    }
    // Copyright falls back to `© <year> <author name>` when unset.
    await expect(canvas.getByText('© 2026 Jane Author')).toBeVisible();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: fullArgs };
export const VisualTabletDark = { ...visual('tablet'), args: fullArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: fullArgs };
