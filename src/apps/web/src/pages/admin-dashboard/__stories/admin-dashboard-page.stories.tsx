import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { AdminDashboardPage } from '../index.js';

const meta = {
  title: 'Pages/Admin/AdminDashboardPage',
  component: AdminDashboardPage,
} satisfies Meta<typeof AdminDashboardPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const incomplete = [
  { field: 'bookTitle', label: 'the book title', set: true },
  { field: 'bookBlurb', label: 'the blurb', set: false },
  { field: 'coverPhoto', label: 'the cover photo', set: false },
] as const;

const complete = incomplete.map((item) => ({ ...item, set: true }));

export const Unlaunched: Story = {
  args: {
    launched: false,
    launchedOnce: false,
    checklist: incomplete,
    launchError: null,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // FR-011d: launching is disabled until the checklist is complete.
    await expect(canvas.getByRole('button', { name: 'Launch the site' })).toBeDisabled();
    await expect(canvas.getByText(/the blurb — not set/)).toBeVisible();
  },
};

export const ReadyToLaunch: Story = {
  args: { launched: false, launchedOnce: false, checklist: complete, launchError: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Launch the site' })).toBeEnabled();
  },
};

export const OfflineAfterLaunch: Story = {
  args: { launched: false, launchedOnce: true, checklist: complete, launchError: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Put the site back online' }),
    ).toBeEnabled();
  },
};

export const GateRefused: Story = {
  args: {
    launched: false,
    launchedOnce: false,
    checklist: incomplete,
    launchError: 'gate',
  },
};

export const PhraseRefused: Story = {
  args: {
    launched: true,
    launchedOnce: true,
    checklist: complete,
    launchError: 'phrase',
  },
};

export const Interaction: Story = {
  args: { launched: true, launchedOnce: true, checklist: complete, launchError: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    // FR-011c: taking a launched site offline opens the typed-phrase dialog.
    await userEvent.click(canvas.getByRole('button', { name: 'Take the site offline' }));
    const dialog = await body.findByRole('alertdialog', {
      name: 'Take the site offline?',
    });
    await expect(dialog).toBeVisible();
    await expect(body.getByLabelText('Confirmation phrase')).toBeVisible();
    await expect(dialog).toHaveTextContent('day or two');
    await userEvent.click(body.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(
        body.queryByRole('alertdialog', { name: 'Take the site offline?' }),
      ).toBeNull(),
    );
  },
};

const visualArgs = {
  launched: false,
  launchedOnce: false,
  checklist: incomplete,
  launchError: null,
} as const;

export const VisualMobileDark = { ...visual('mobile'), args: visualArgs };
export const VisualTabletDark = { ...visual('tablet'), args: visualArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: visualArgs };
