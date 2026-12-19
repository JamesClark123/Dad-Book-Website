import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { EMPTY_QUEUE_SNAPSHOT, SESSION_PAUSE_MESSAGE } from '../upload-queue.js';
import { UploaderView } from '../uploader-view.js';

const meta = {
  title: 'Pages/Admin/UploaderView',
  component: UploaderView,
} satisfies Meta<typeof UploaderView>;

export default meta;
type Story = StoryObj<typeof meta>;

const ADMIN = 'admin-1';

const baseArgs = {
  snapshot: EMPTY_QUEUE_SNAPSHOT,
  adminId: ADMIN,
  onFilesChosen: fn(),
  onResume: fn(),
  onCancel: fn(),
  onNavigate: fn(),
  banner: null,
};

export const Default: Story = { args: baseArgs };

const pendingSnapshot = {
  ...EMPTY_QUEUE_SNAPSHOT,
  accountId: ADMIN,
  files: [
    { id: 1, name: 'a.heic', state: 'done', message: null },
    { id: 2, name: 'b.heic', state: 'uploading', message: null },
    { id: 3, name: 'c.heic', state: 'waiting', message: null },
    {
      id: 5,
      name: 'e.heic',
      state: 'maybe-uploaded',
      message: 'May already be uploaded. Check the library.',
    },
    {
      id: 4,
      name: 'd.png',
      state: 'refused',
      message:
        'That file isn’t an image type the site accepts: JPEG, PNG, WebP, AVIF, or HEIC (or .ico for the site icon).',
    },
  ],
} as const;

export const PendingList: Story = { args: { ...baseArgs, snapshot: pendingSnapshot } };

export const BusyWaiting: Story = {
  args: {
    ...baseArgs,
    snapshot: { ...pendingSnapshot, busyWaiting: true, showBusyMessage: true },
  },
};

export const UploadedBanner: Story = {
  args: { ...baseArgs, banner: { kind: 'uploaded', code: 'uploaded' } },
};

export const ErrorBanner: Story = {
  args: { ...baseArgs, banner: { kind: 'error', code: 'heic-single' } },
};

/** Unknown codes are never reflected: the banner renders nothing (T051). */
export const UnknownErrorCode: Story = {
  args: { ...baseArgs, banner: { kind: 'error', code: 'brand-new-code' } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('status')).toBeNull();
  },
};

/** An inherited property name is an unknown code too, never a function. */
export const InheritedPropertyCode: Story = {
  args: { ...baseArgs, banner: { kind: 'error', code: 'constructor' } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('status')).toBeNull();
  },
};

export const InteractionChooseFiles: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText(/Add photos/);
    const file = new File([new Uint8Array(8)], 'photo.jpg', { type: 'image/jpeg' });
    await userEvent.upload(input, file);
    await expect(args.onFilesChosen).toHaveBeenCalledOnce();
  },
};

export const Interaction: Story = {
  args: {
    ...baseArgs,
    snapshot: {
      ...pendingSnapshot,
      paused: true,
      pauseKind: 'session',
      pauseMessage: SESSION_PAUSE_MESSAGE,
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    // The session pause offers the client-side sign-in link and Resume.
    await expect(canvas.getByText(/session has ended/)).toBeVisible();
    const signIn = canvas.getByRole('link', { name: 'Sign in again' });
    await expect(signIn).toHaveAttribute('href', '/admin/sign-in');
    // A plain click is an in-app navigation intent (the queue survives it).
    await userEvent.click(signIn);
    await expect(args.onNavigate).toHaveBeenCalledWith('/admin/sign-in');
    await userEvent.click(canvas.getByRole('button', { name: 'Resume' }));
    await expect(args.onResume).toHaveBeenCalledOnce();
  },
};

/** Per-file Cancel: offered on unsent and uploading files only. */
export const InteractionCancel: Story = {
  args: { ...baseArgs, snapshot: pendingSnapshot },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel b.heic' }));
    await expect(args.onCancel).toHaveBeenCalledWith(2);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel c.heic' }));
    await expect(args.onCancel).toHaveBeenCalledWith(3);
    for (const settled of ['a.heic', 'd.png', 'e.heic']) {
      expect(canvas.queryByRole('button', { name: `Cancel ${settled}` })).toBeNull();
    }
  },
};

/** Note (a)/(f): a different admin never sees a drained queue's pause. */
export const PauseHiddenForOtherAdmin: Story = {
  args: {
    ...baseArgs,
    adminId: 'someone-else',
    snapshot: {
      ...EMPTY_QUEUE_SNAPSHOT,
      accountId: ADMIN,
      paused: true,
      pauseKind: 'session',
      pauseMessage: SESSION_PAUSE_MESSAGE,
      files: [{ id: 1, name: 'done.heic', state: 'done', message: null }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('button', { name: 'Resume' })).toBeNull();
  },
};

export const VisualMobileDark = {
  ...visual('mobile'),
  args: { ...baseArgs, snapshot: pendingSnapshot },
};
export const VisualTabletDark = {
  ...visual('tablet'),
  args: { ...baseArgs, snapshot: pendingSnapshot },
};
export const VisualDesktopDark = {
  ...visual('desktop'),
  args: { ...baseArgs, snapshot: pendingSnapshot },
};
