import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { AdminPhotosPage, type LibraryPhoto } from '../admin-photos-page.js';
import { EMPTY_QUEUE_SNAPSHOT } from '../upload-queue.js';

const meta = {
  title: 'Pages/Admin/AdminPhotosPage',
  component: AdminPhotosPage,
} satisfies Meta<typeof AdminPhotosPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const READY_ID = '00000000-0000-4000-8000-000000000001';
const PROCESSING_ID = '00000000-0000-4000-8000-000000000002';
const FAILED_ID = '00000000-0000-4000-8000-000000000003';
const REMOVE_FAILED_ID = '00000000-0000-4000-8000-000000000004';

const photos: readonly LibraryPhoto[] = [
  {
    id: READY_ID,
    status: 'ready',
    altText: 'The cover art',
    width: 1200,
    error: null,
    thumbnail: null,
    uses: ['the book cover'],
  },
  {
    id: PROCESSING_ID,
    status: 'processing',
    altText: null,
    width: null,
    error: null,
    thumbnail: null,
    uses: [],
  },
  {
    id: FAILED_ID,
    status: 'failed_upload',
    altText: null,
    width: null,
    error: 'The photo could not be decoded.',
    thumbnail: null,
    uses: [],
  },
  {
    id: REMOVE_FAILED_ID,
    status: 'remove_failed',
    altText: 'An old photo',
    width: 800,
    error: 'Removing the photo failed.',
    thumbnail: null,
    uses: [],
  },
];

const baseArgs = {
  photos,
  pollWhileProcessing: true,
  snapshot: EMPTY_QUEUE_SNAPSHOT,
  adminId: 'admin-1',
  banner: null,
  onFilesChosen: fn(),
  onResume: fn(),
  onCancelUpload: fn(),
  onNavigate: fn(),
  onAltText: fn(async () => ({ ok: true })),
  onRemove: fn(async () => ({ ok: true })),
};

export const Default: Story = { args: baseArgs };

export const Empty: Story = {
  args: { ...baseArgs, photos: [], pollWhileProcessing: false },
};

/** Removing a ready photo asks first; Cancel sends nothing, confirming does. */
export const InteractionRemoveConfirms: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(document.body);
    const [readyRemove] = canvas.getAllByRole('button', { name: 'Remove' });
    await userEvent.click(readyRemove as HTMLElement);
    await expect(page.getByRole('alertdialog')).toHaveTextContent(/can’t be undone/);
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(page.queryByRole('alertdialog')).toBeNull());
    await expect(args.onRemove).not.toHaveBeenCalled();
    await userEvent.click(readyRemove as HTMLElement);
    await userEvent.click(page.getByRole('button', { name: 'Remove photo' }));
    await expect(args.onRemove).toHaveBeenCalledWith(READY_ID);
  },
};

/** "Retry removal" stays one click (the photo is already failing to go). */
export const InteractionRetryRemovalOneClick: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Retry removal' }));
    await expect(args.onRemove).toHaveBeenCalledWith(REMOVE_FAILED_ID);
    expect(within(document.body).queryByRole('alertdialog')).toBeNull();
  },
};

/** A refused action shows its message on the row. */
export const InteractionRefusalMessage: Story = {
  args: {
    ...baseArgs,
    onAltText: fn(async () => ({
      ok: false,
      message: 'Alt text is needed while in use.',
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Save alt text' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Alt text is needed while in use.',
    );
  },
};

/** An action that throws shows the generic failure, never hangs busy. */
export const InteractionActionThrows: Story = {
  args: {
    ...baseArgs,
    onAltText: fn(async () => {
      throw new Error('boom');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Save alt text' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Couldn’t save');
    await expect(canvas.getByRole('button', { name: 'Save alt text' })).toBeEnabled();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: baseArgs };
export const VisualTabletDark = { ...visual('tablet'), args: baseArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: baseArgs };
