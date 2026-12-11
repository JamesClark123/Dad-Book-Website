import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { Input, Label } from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/Label',
  component: Label,
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderDefault = () => (
  <div className="flex w-72 flex-col gap-2 p-4">
    <Label htmlFor="label-name">Author name</Label>
    <Input id="label-name" placeholder="Jane Author" />
  </div>
);

export const Default: Story = { render: renderDefault };

const renderDisabledPeer = () => (
  <div className="flex w-72 flex-col gap-2 p-4">
    <Label htmlFor="label-disabled">Author name</Label>
    <Input id="label-disabled" className="peer" disabled />
  </div>
);

export const WithDisabledControl: Story = { render: renderDisabledPeer };

export const Interaction: Story = {
  render: renderDefault,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('Author name'));
    await expect(canvas.getByLabelText('Author name')).toHaveFocus();
  },
};

export const VisualMobileDark = { ...visual('mobile'), render: renderDefault };
export const VisualTabletDark = { ...visual('tablet'), render: renderDefault };
export const VisualDesktopDark = { ...visual('desktop'), render: renderDefault };
