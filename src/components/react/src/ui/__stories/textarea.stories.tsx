import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { Label, Textarea } from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/Textarea',
  component: Textarea,
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderDefault = () => (
  <div className="flex w-80 flex-col gap-2 p-4">
    <Label htmlFor="textarea-bio">Short biography</Label>
    <Textarea id="textarea-bio" placeholder="A few sentences about the author…" />
  </div>
);

export const Default: Story = { render: renderDefault };

const renderDisabled = () => (
  <div className="flex w-80 flex-col gap-2 p-4">
    <Label htmlFor="textarea-disabled">Short biography</Label>
    <Textarea id="textarea-disabled" disabled defaultValue="Read-only while saving." />
  </div>
);

export const Disabled: Story = { render: renderDisabled };

const renderInvalid = () => (
  <div className="flex w-80 flex-col gap-2 p-4">
    <Label htmlFor="textarea-invalid">Short biography</Label>
    <Textarea
      id="textarea-invalid"
      aria-invalid
      aria-describedby="textarea-invalid-error"
    />
    <p id="textarea-invalid-error" className="text-destructive text-sm">
      The biography cannot be empty.
    </p>
  </div>
);

export const Invalid: Story = { render: renderInvalid };

export const Interaction: Story = {
  render: renderDefault,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const textarea = canvas.getByLabelText('Short biography');
    await userEvent.type(textarea, 'Writes about the sea.');
    await expect(textarea).toHaveValue('Writes about the sea.');
  },
};

const renderGallery = () => (
  <div className="flex w-full max-w-sm flex-col gap-6 p-6">
    {renderDefault()}
    {renderDisabled()}
    {renderInvalid()}
  </div>
);

export const VisualMobileDark = { ...visual('mobile'), render: renderGallery };
export const VisualTabletDark = { ...visual('tablet'), render: renderGallery };
export const VisualDesktopDark = { ...visual('desktop'), render: renderGallery };
