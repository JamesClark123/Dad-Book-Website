import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { visual } from '../../../test-support/visual-stories.js';
import { CHANGE_PASSWORD_SESSION_ENDED_MESSAGE, ChangePasswordPage } from '../index.js';

const meta = {
  title: 'Pages/Admin/ChangePasswordPage',
  component: ChangePasswordPage,
} satisfies Meta<typeof ChangePasswordPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const forcedArgs = {
  email: 'owner@example.com',
  forced: true,
  errorField: null,
  errorMessage: null,
  signOutAction: '/admin/sign-out',
  backHref: '/admin',
};

export const Forced: Story = { args: forcedArgs };

export const Voluntary: Story = { args: { ...forcedArgs, forced: false } };

export const ExpiredTemporary: Story = {
  args: {
    ...forcedArgs,
    errorField: 'currentPassword',
    errorMessage:
      'This temporary password has expired. Ask another admin to set a new one, or ask the site operator to run recovery.',
  },
};

export const SessionEnded: Story = { args: { ...forcedArgs, sessionEnded: true } };

export const Interaction: Story = {
  args: {
    ...forcedArgs,
    errorField: 'newPassword',
    errorMessage: 'Passwords must be at least 12 characters long.',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The forced variant names the temporary password explicitly.
    await expect(canvas.getByLabelText('Temporary password')).toBeVisible();
    const newPassword = canvas.getByLabelText(/New password/);
    await expect(newPassword).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas.getByRole('alert')).toHaveTextContent('12 characters');
    // FR-018d: a temporary-password holder can always sign out; there is no
    // way into the admin panel until the change is done.
    const signOut = canvas.getByRole('button', { name: 'Sign out' });
    await expect(signOut.closest('form')).toHaveAttribute('action', '/admin/sign-out');
    await expect(signOut.closest('form')).toHaveAttribute('method', 'post');
    await expect(canvas.queryByRole('link', { name: 'Back to admin' })).toBeNull();
  },
};

// The shared runner hands `play` only the canvas, so the spies live here.
const preventSubmit = (event: { preventDefault: () => void }) => event.preventDefault();
const onSubmit = fn(preventSubmit);
const onSignOutSubmit = fn(preventSubmit);
const onNavigate = fn();

export const InteractionVoluntary: Story = {
  args: { ...forcedArgs, forced: false, onSubmit },
  play: async ({ canvasElement }) => {
    onSubmit.mockClear();
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Back to admin' })).toHaveAttribute(
      'href',
      '/admin',
    );
    await expect(canvas.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await userEvent.type(canvas.getByLabelText('Current password'), 'current-password-1');
    await userEvent.type(canvas.getByLabelText(/New password/), 'a-brand-new-password-2');
    await userEvent.click(canvas.getByRole('button', { name: 'Set password' }));
    await expect(onSubmit).toHaveBeenCalledTimes(1);
  },
};

/** The upload queue survives leaving this page: "Back to admin" is a
 * client-side navigation, and Sign out goes through the unsent-uploads
 * confirmation first (T051). */
export const InteractionLeaving: Story = {
  args: { ...forcedArgs, forced: false, onNavigate, onSignOutSubmit },
  play: async ({ canvasElement }) => {
    onNavigate.mockClear();
    onSignOutSubmit.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('link', { name: 'Back to admin' }));
    await expect(onNavigate).toHaveBeenCalledTimes(1);
    await expect(onNavigate).toHaveBeenCalledWith('/admin');
    await userEvent.click(canvas.getByRole('button', { name: 'Sign out' }));
    await expect(onSignOutSubmit).toHaveBeenCalledTimes(1);
  },
};

/** A pending submission can't be sent a second time. */
export const Submitting: Story = {
  args: { ...forcedArgs, forced: false, onSubmit, submitting: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Set password' }),
    ).toBeDisabled();
  },
};

export const InteractionSessionEnded: Story = {
  args: { ...forcedArgs, forced: false, sessionEnded: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      CHANGE_PASSWORD_SESSION_ENDED_MESSAGE,
    );
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: forcedArgs };
export const VisualTabletDark = { ...visual('tablet'), args: forcedArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: forcedArgs };
