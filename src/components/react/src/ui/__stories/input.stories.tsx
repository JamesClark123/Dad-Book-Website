import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { Input, Label } from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/Input',
  component: Input,
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderDefault = () => (
  <div className="flex w-72 flex-col gap-2 p-4">
    <Label htmlFor="input-email">Email</Label>
    <Input id="input-email" type="email" placeholder="you@example.com" />
  </div>
);

export const Default: Story = { render: renderDefault };

const renderDisabled = () => (
  <div className="flex w-72 flex-col gap-2 p-4">
    <Label htmlFor="input-disabled">Email</Label>
    <Input id="input-disabled" disabled defaultValue="locked@example.com" />
  </div>
);

export const Disabled: Story = { render: renderDisabled };

const renderInvalid = () => (
  <div className="flex w-72 flex-col gap-2 p-4">
    <Label htmlFor="input-invalid">Email</Label>
    <Input
      id="input-invalid"
      aria-invalid
      aria-describedby="input-invalid-error"
      defaultValue="not-an-email"
    />
    <p id="input-invalid-error" className="text-destructive text-sm">
      Enter a valid email address.
    </p>
  </div>
);

export const Invalid: Story = { render: renderInvalid };

export const Interaction: Story = {
  render: renderDefault,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText('Email');
    await userEvent.type(input, 'reader@example.com');
    await expect(input).toHaveValue('reader@example.com');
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
