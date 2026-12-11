import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { storyForm } from '../../../test-support/edit-form-fixtures.js';
import { visual } from '../../../test-support/visual-stories.js';
import { AdminSitePage } from '../index.js';

const meta = {
  title: 'Pages/Admin/AdminSitePage',
  component: AdminSitePage,
} satisfies Meta<typeof AdminSitePage>;

export default meta;
type Story = StoryObj<typeof meta>;

const option = (id: string, label: string) => ({
  id,
  label,
  width: 800,
  thumbnail: null,
});

const values = {
  logoPhotoId: null,
  copyrightLine: null,
  contactEmail: 'jane@example.com',
  socialLinks: [{ platform: 'instagram', url: 'https://instagram.com/jane' }],
  newsletterUrl: null,
  homeTitle: null,
  homeShareDescription: null,
  homeSharePhotoId: null,
  aboutTitle: null,
  aboutShareDescription: null,
  aboutSharePhotoId: null,
  siteIconPhotoId: 'icon-1',
};

const baseArgs = {
  form: storyForm(values),
  logoOptions: [option('logo-1', 'The logo')],
  shareOptions: [option('share-1', 'The cover art')],
  iconOptions: [option('icon-1', 'Icon upload')],
};

export const Default: Story = { args: baseArgs };

export const WithErrors: Story = {
  args: {
    ...baseArgs,
    form: storyForm(values, {
      errors: {
        contactEmail: 'Enter a valid email address, like name@example.com.',
        socialLinks: 'At most one link per platform.',
      },
    }),
  },
};

export const Interaction: Story = {
  args: baseArgs,
  play: async ({ args, canvasElement }) => {
    const { setValue, onSave } = args.form;
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText(/Copyright line/), '©');
    await expect(setValue).toHaveBeenCalledWith('copyrightLine', '©');
    // The platform column renders the fixed choice set (FR-017c).
    await userEvent.selectOptions(canvas.getByLabelText('Platform'), 'youtube');
    await expect(setValue).toHaveBeenCalledWith('socialLinks', [
      { platform: 'youtube', url: 'https://instagram.com/jane' },
    ]);
    await userEvent.selectOptions(canvas.getByLabelText(/Logo \(optional/), 'logo-1');
    await expect(setValue).toHaveBeenCalledWith('logoPhotoId', 'logo-1');
    for (const [label, field] of [
      [/Contact email/, 'contactEmail'],
      [/Newsletter link/, 'newsletterUrl'],
      [/Home page title/, 'homeTitle'],
      [/Home share description/, 'homeShareDescription'],
      [/About page title/, 'aboutTitle'],
      [/About share description/, 'aboutShareDescription'],
    ] as const) {
      await userEvent.type(canvas.getByLabelText(label), 'x');
      await expect(setValue).toHaveBeenCalledWith(field, expect.any(String));
    }
    for (const [label, field] of [
      [/Home share image/, 'homeSharePhotoId'],
      [/About share image/, 'aboutSharePhotoId'],
      [/Site icon/, 'siteIconPhotoId'],
    ] as const) {
      await userEvent.selectOptions(
        canvas.getByLabelText(label),
        canvas
          .getByLabelText(label)
          .querySelector('option:not([value=""])') as HTMLOptionElement,
      );
      await expect(setValue).toHaveBeenCalledWith(field, expect.any(String));
    }
    await userEvent.type(canvas.getByLabelText(/Link \(https/), 'y');
    await expect(setValue).toHaveBeenCalledWith('socialLinks', expect.anything());
    await userEvent.click(canvas.getByRole('button', { name: 'Remove' }));
    await expect(setValue).toHaveBeenCalledWith('socialLinks', []);
    await userEvent.click(canvas.getByRole('button', { name: 'Add social link' }));
    await userEvent.click(canvas.getByRole('button', { name: /^Save$/ }));
    await expect(onSave).toHaveBeenCalledOnce();
  },
};

export const VisualMobileDark = { ...visual('mobile'), args: baseArgs };
export const VisualTabletDark = { ...visual('tablet'), args: baseArgs };
export const VisualDesktopDark = { ...visual('desktop'), args: baseArgs };
