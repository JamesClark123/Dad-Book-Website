import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { SignInPage } from '../index.js';

const meta = {
  title: 'Pages/Admin/SignInPage',
  component: SignInPage,
} satisfies Meta<typeof SignInPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { error: null } };

export const Refused: Story = {
  args: {
    error:
      'That email and password were not accepted. Check both and try again in a moment.',
  },
};

/** T051: the waiting-uploads notice while the queue holds files. */
export const WithWaitingUploads: Story = {
  args: { error: null, waitingUploads: 3 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/3 photos are waiting to upload/)).toBeVisible();
  },
};

export const WithOneWaitingUpload: Story = {
  args: { error: null, waitingUploads: 1 },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/1 photo is waiting to upload/),
    ).toBeVisible();
  },
};

export const Interaction: Story = {
  args: { error: 'Refused.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Refused.');
    await expect(canvas.getByLabelText('Email')).toHaveAttribute('type', 'email');
    await expect(canvas.getByLabelText('Password')).toHaveAttribute('type', 'password');
  },
};

/** Hydrated: submitting raises `onSubmit(form)` (a client-side submission,
 * so the upload queue survives) instead of a document POST. */
export const InteractionSubmit: Story = {
  args: { error: null, onSubmit: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Email'), 'owner@example.com');
    await userEvent.type(canvas.getByLabelText('Password'), 'a-long-password-123');
    await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
    const form = (args.onSubmit as ReturnType<typeof fn>).mock.calls[0]?.[0] as
      | HTMLFormElement
      | undefined;
    expect(form?.getAttribute('method')).toBe('post');
  },
};

export const Submitting: Story = {
  args: { error: null, onSubmit: fn(), submitting: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Sign in' }),
    ).toBeDisabled();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: { error: null } };
export const VisualTabletDark = { ...visual('tablet'), args: { error: null } };
export const VisualDesktopDark = { ...visual('desktop'), args: { error: null } };
