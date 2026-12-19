import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { storyForm } from '../../../test-support/edit-form-fixtures.js';
import { visual } from '../../../test-support/visual-stories.js';
import { encodeEditForm } from '../../../utils/edit-form-encoding.js';
import { AdminBookPage } from '../index.js';

const meta = {
  title: 'Pages/Admin/AdminBookPage',
  component: AdminBookPage,
} satisfies Meta<typeof AdminBookPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const values = {
  title: 'The Lighthouse Letters',
  subtitle: null,
  blurb: 'Letters from a keeper.',
  coverPhotoId: 'photo-1',
  retailerLinks: [{ name: 'Bookshop', url: 'https://bookshop.example' }],
};

const baseArgs = {
  form: storyForm(values),
  coverOptions: [
    {
      id: 'photo-1',
      label: 'The cover art (800px wide)',
      width: 800,
      thumbnail:
        'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2248%22 height=%2248%22%3E%3Crect width=%2248%22 height=%2248%22 fill=%22%23223%22/%3E%3C/svg%3E',
    },
  ],
};

export const Default: Story = { args: baseArgs };

export const Saved: Story = {
  args: { ...baseArgs, form: storyForm(values, { saved: true }) },
};

export const FieldErrors: Story = {
  args: {
    ...baseArgs,
    form: storyForm(values, {
      errors: { retailerLinks: '“Bookshop”: Links must be https:// addresses.' },
    }),
  },
};

/** Research R17: a 401 keeps every field value and says so inline. */
export const SessionEnded: Story = {
  args: { ...baseArgs, form: storyForm(values, { sessionEnded: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('session has ended');
    await expect(canvas.getByLabelText('Title')).toHaveValue('The Lighthouse Letters');
  },
};

export const FormError: Story = {
  args: {
    ...baseArgs,
    form: storyForm(values, {
      formError: 'While the site is live you can’t clear the book title.',
    }),
  },
};

/** R15: the rendered form posts natively (before hydration, or without
 * JavaScript) exactly the fields the JavaScript save sends. */
export const NativeSubmission: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const form = canvasElement.querySelector('form') as HTMLFormElement;
    await expect(form.getAttribute('method')).toBe('post');
    const native = [...new FormData(form).entries()].sort();
    const scripted = [
      ...encodeEditForm(args.form.values, args.form.origHashes).entries(),
    ].sort();
    await expect(native).toEqual(scripted);
  },
};

export const Interaction: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const { setValue, onSave } = args.form;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Title', { exact: true }), '!');
    await expect(setValue).toHaveBeenCalledWith('title', 'The Lighthouse Letters!');
    await userEvent.type(canvas.getByLabelText(/Subtitle/), 'A');
    await expect(setValue).toHaveBeenCalledWith('subtitle', 'A');
    await userEvent.type(canvas.getByLabelText(/Blurb/), '!');
    await expect(setValue).toHaveBeenCalledWith('blurb', 'Letters from a keeper.!');
    await canvas.getByLabelText('Cover photo').focus();
    await userEvent.selectOptions(canvas.getByLabelText('Cover photo'), '');
    await expect(setValue).toHaveBeenCalledWith('coverPhotoId', null);
    await userEvent.type(canvas.getByLabelText('Retailer', { exact: true }), 's');
    await expect(setValue).toHaveBeenCalledWith('retailerLinks', [
      { name: 'Bookshops', url: 'https://bookshop.example' },
    ]);
    await userEvent.click(canvas.getByRole('button', { name: 'Remove' }));
    await expect(setValue).toHaveBeenCalledWith('retailerLinks', []);
    await userEvent.click(canvas.getByRole('button', { name: 'Add retailer link' }));
    await expect(setValue).toHaveBeenCalledWith('retailerLinks', [
      { name: 'Bookshop', url: 'https://bookshop.example' },
      { name: null, url: null },
    ]);
    await userEvent.click(canvas.getByRole('button', { name: /^Save$/ }));
    await expect(onSave).toHaveBeenCalledOnce();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: baseArgs };
export const VisualTabletDark = { ...visual('tablet'), args: baseArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: baseArgs };
