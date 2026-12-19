import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/Dialog',
  component: Dialog,
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderDialog = (defaultOpen: boolean) => (
  <Dialog defaultOpen={defaultOpen}>
    <DialogTrigger asChild>
      <Button variant="outline">Edit title</Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Edit page title</DialogTitle>
        <DialogDescription>
          Shown in the browser tab and in link previews.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="dialog-title-input">Page title</Label>
        <Input id="dialog-title-input" defaultValue="The Lighthouse Letters" />
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button>Save</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const renderClosed = () => renderDialog(false);
const renderOpen = () => renderDialog(true);

export const Default: Story = { render: renderClosed };

export const Interaction: Story = {
  render: renderClosed,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Edit title' }));
    const dialog = await body.findByRole('dialog', { name: 'Edit page title' });
    await expect(dialog).toBeVisible();
    await userEvent.click(body.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(body.queryByRole('dialog', { name: 'Edit page title' })).toBeNull(),
    );
  },
};

export const VisualMobileDark = { ...visual('mobile'), render: renderOpen };
export const VisualTabletDark = { ...visual('tablet'), render: renderOpen };
export const VisualDesktopDark = { ...visual('desktop'), render: renderOpen };
