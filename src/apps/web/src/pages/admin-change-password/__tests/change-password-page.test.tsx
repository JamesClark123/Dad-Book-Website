import { userEvent } from '@vitest/browser/context';
import { testStories } from '@tms/storybook/visual';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import * as stories from '../__stories/change-password-page.stories.js';
import { ChangePasswordPage, type ChangePasswordPageProps } from '../index.js';

testStories('change-password-page', stories);

const props: ChangePasswordPageProps = {
  email: 'owner@example.com',
  forced: false,
  errorField: null,
  errorMessage: null,
  signOutAction: '/admin/sign-out',
  backHref: '/admin',
};

const fieldValue = (id: string): string =>
  (document.getElementById(id) as HTMLInputElement).value;

describe('ChangePasswordPage after the session ended', () => {
  it('clears the stale current password on each session-ended result and keeps the new one', async () => {
    const screen = await render(<ChangePasswordPage {...props} result={null} />);
    await userEvent.fill(
      screen.getByLabelText('Current password').element() as HTMLInputElement,
      'old-password-123',
    );
    await userEvent.fill(
      screen.getByLabelText(/New password/).element() as HTMLInputElement,
      'a-brand-new-password-2',
    );

    // A refusal keeps what was typed.
    await screen.rerender(
      <ChangePasswordPage
        {...props}
        errorField="newPassword"
        errorMessage="Too common."
        result={{ field: 'newPassword', message: 'Too common.' }}
      />,
    );
    expect(fieldValue('current-password')).toBe('old-password-123');

    // Session ended (e.g. another admin reset this password): the current
    // password is stale, so it goes; the new password stays.
    await screen.rerender(
      <ChangePasswordPage {...props} sessionEnded result={{ sessionEnded: true }} />,
    );
    expect(fieldValue('current-password')).toBe('');
    expect(fieldValue('new-password')).toBe('a-brand-new-password-2');

    // A second session-ended result clears what was typed since.
    await userEvent.fill(
      screen.getByLabelText('Current password').element() as HTMLInputElement,
      'retyped-password-4',
    );
    await screen.rerender(
      <ChangePasswordPage {...props} sessionEnded result={{ sessionEnded: true }} />,
    );
    expect(fieldValue('current-password')).toBe('');
  });
});
