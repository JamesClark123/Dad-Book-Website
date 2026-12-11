import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { AdminAccountsPage } from '../index.js';

const meta = {
  title: 'Pages/Admin/AdminAccountsPage',
  component: AdminAccountsPage,
} satisfies Meta<typeof AdminAccountsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const SELF_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const TEMP_ID = '33333333-3333-4333-8333-333333333333';

const baseArgs = {
  admins: [
    {
      id: SELF_ID,
      email: 'owner@example.com',
      passwordSelfSet: true,
      mustChangePassword: false,
      isSelf: true,
    },
    {
      id: OTHER_ID,
      email: 'editor@example.com',
      passwordSelfSet: true,
      mustChangePassword: false,
      isSelf: false,
    },
    {
      id: TEMP_ID,
      email: 'new@example.com',
      passwordSelfSet: false,
      mustChangePassword: true,
      isSelf: false,
    },
  ],
  result: null,
  changePasswordHref: '/admin/change-password',
};

export const Default: Story = { args: baseArgs };

export const Added: Story = {
  args: {
    ...baseArgs,
    result: {
      ok: true,
      message:
        'new@example.com was added. They must sign in and choose their own password within 72 hours.',
    },
  },
};

export const Refused: Story = {
  args: {
    ...baseArgs,
    result: {
      ok: false,
      message:
        'That would leave no admin who has set their own password — have the other admin sign in and choose a password first (FR-019).',
    },
  },
};

export const SessionEnded: Story = {
  args: { ...baseArgs, result: { sessionEnded: true } },
};

// The shared runner hands `play` only the canvas, so the spies live here.
const preventSubmit = (event: { preventDefault: () => void }) => event.preventDefault();
const onSubmit = fn(preventSubmit);
const onNavigate = fn();

export const InteractionOwnRow: Story = {
  args: { ...baseArgs, onSubmit, onNavigate },
  play: async ({ canvasElement }) => {
    onNavigate.mockClear();
    const canvas = within(canvasElement);
    const own = within(
      canvas.getByText(/owner@example\.com/).closest('li') as HTMLElement,
    );
    // Your own row: no temporary-password form, a link to Change password.
    await expect(own.queryByLabelText(/Set a temporary password/)).toBeNull();
    await expect(own.getByRole('link', { name: /Change password/ })).toHaveAttribute(
      'href',
      '/admin/change-password',
    );
    // Another admin's row keeps the form.
    const other = within(
      canvas.getByText('editor@example.com').closest('li') as HTMLElement,
    );
    await expect(other.getByLabelText(/Set a temporary password/)).toBeVisible();
    await expect(other.queryByRole('link', { name: /Change password/ })).toBeNull();
    // The link is a client-side navigation, so the upload queue survives it.
    await userEvent.click(own.getByRole('link', { name: /Change password/ }));
    await expect(onNavigate).toHaveBeenCalledTimes(1);
    await expect(onNavigate).toHaveBeenCalledWith('/admin/change-password');
  },
};

/** A pending submission can't be sent a second time from any form. */
export const Submitting: Story = {
  args: { ...baseArgs, onSubmit, submitting: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Add admin' })).toBeDisabled();
    for (const button of canvas.getAllByRole('button', { name: 'Set password' })) {
      await expect(button).toBeDisabled();
    }
    const other = within(
      canvas.getByText('editor@example.com').closest('li') as HTMLElement,
    );
    await userEvent.click(other.getByRole('button', { name: 'Remove' }));
    const dialog = within(canvasElement.ownerDocument.body);
    await expect(
      await dialog.findByRole('button', { name: 'Remove admin' }),
    ).toBeDisabled();
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  },
};

export const InteractionSubmit: Story = {
  args: { ...baseArgs, onSubmit },
  play: async ({ canvasElement }) => {
    onSubmit.mockClear();
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Email'), 'third@example.com');
    await userEvent.type(
      canvas.getByLabelText(/Temporary password \(at least 12/),
      'temp-pass-12345',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Add admin' }));
    await expect(onSubmit).toHaveBeenCalledTimes(1);
  },
};

export const InteractionSessionEnded: Story = {
  args: { ...baseArgs, result: { sessionEnded: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(/session has ended/i);
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: baseArgs };
export const VisualTabletDark = { ...visual('tablet'), args: baseArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: baseArgs };
