import type { Meta, StoryObj } from '@storybook/react';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { visual } from '../../test-support/visual-stories.js';
import { AdminChromeView } from '../admin-chrome-view.js';

const meta = {
  title: 'Views/AdminChromeView',
  component: AdminChromeView,
} satisfies Meta<typeof AdminChromeView>;

export default meta;
type Story = StoryObj<typeof meta>;

const fullArgs = {
  email: 'owner@example.com',
  children: <p>Panel content</p>,
};

export const Default: Story = { args: fullArgs };

export const WithQueueLine: Story = {
  args: {
    ...fullArgs,
    queueLine: (
      <p className="mx-auto w-full max-w-5xl px-4 pb-2 text-muted-foreground text-sm">
        2 photos waiting to upload —{' '}
        <a className="text-primary underline underline-offset-4" href="/admin/photos">
          open the photo library
        </a>
      </p>
    ),
  },
};

export const Interaction: Story = {
  args: fullArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of [
      'Dashboard',
      'Book',
      'Author',
      'Site',
      'Photos',
      'Accounts',
      'Change password',
    ]) {
      await expect(canvas.getByRole('link', { name: label })).toBeVisible();
    }
    await expect(canvas.getByRole('link', { name: 'Change password' })).toHaveAttribute(
      'href',
      '/admin/change-password',
    );
    const signOut = canvas.getByRole('button', { name: 'Sign out' });
    await expect(signOut).toBeVisible();
    expect(signOut.closest('form')?.getAttribute('action')).toBe('/admin/sign-out');
  },
};

const preventNavigation = (event: Event): void => event.preventDefault();

/** Plain clicks become in-app navigation intents (the upload queue survives
 * them); a modified click is left to the browser (new tab/window). */
export const InteractionNavigate: Story = {
  args: { ...fullArgs, onNavigate: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const photos = canvas.getByRole('link', { name: 'Photos' });
    // Keep the modified click from opening a real tab in the test browser
    // (a document listener runs after React's root listener has decided).
    document.addEventListener('click', preventNavigation);
    fireEvent.click(photos, { ctrlKey: true });
    fireEvent.click(photos, { button: 1 });
    document.removeEventListener('click', preventNavigation);
    await expect(args.onNavigate).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole('link', { name: 'Book' }));
    await expect(args.onNavigate).toHaveBeenCalledWith('/admin/book');
    await userEvent.click(canvas.getByRole('link', { name: 'Change password' }));
    await expect(args.onNavigate).toHaveBeenLastCalledWith('/admin/change-password');
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: fullArgs };
export const VisualTabletDark = { ...visual('tablet'), args: fullArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: fullArgs };
