import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  buttonVariants,
} from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/AlertDialog',
  component: AlertDialog,
} satisfies Meta<typeof AlertDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderAlertDialog = (defaultOpen: boolean) => (
  <AlertDialog defaultOpen={defaultOpen}>
    <AlertDialogTrigger asChild>
      <Button variant="destructive">Remove photo</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
        <AlertDialogDescription>
          Every stored version of the photo is deleted. This cannot be undone.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction className={buttonVariants({ variant: 'destructive' })}>
          Remove
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const renderClosed = () => renderAlertDialog(false);
const renderOpen = () => renderAlertDialog(true);

export const Default: Story = { render: renderClosed };

export const Interaction: Story = {
  render: renderClosed,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Remove photo' }));
    const dialog = await body.findByRole('alertdialog', { name: 'Remove this photo?' });
    await expect(dialog).toBeVisible();
    await userEvent.click(body.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(body.queryByRole('alertdialog', { name: 'Remove this photo?' })).toBeNull(),
    );
  },
};

export const VisualMobileDark = { ...visual('mobile'), render: renderOpen };
export const VisualTabletDark = { ...visual('tablet'), render: renderOpen };
export const VisualDesktopDark = { ...visual('desktop'), render: renderOpen };
