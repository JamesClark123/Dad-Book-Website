import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  Button,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/Sheet',
  component: Sheet,
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderSheet = (defaultOpen: boolean, side: 'right' | 'left') => (
  <Sheet defaultOpen={defaultOpen}>
    <SheetTrigger asChild>
      <Button variant="outline">Open menu</Button>
    </SheetTrigger>
    <SheetContent side={side}>
      <SheetHeader>
        <SheetTitle>Menu</SheetTitle>
        <SheetDescription>Site navigation</SheetDescription>
      </SheetHeader>
      <nav aria-label="Site" className="flex flex-col gap-3">
        <a className="text-foreground text-sm hover:text-primary" href="/">
          Home
        </a>
        <a className="text-foreground text-sm hover:text-primary" href="/about">
          About the author
        </a>
        <a className="text-foreground text-sm hover:text-primary" href="/#buy">
          Buy the book
        </a>
      </nav>
      <SheetFooter>
        <SheetClose asChild>
          <Button variant="outline">Close</Button>
        </SheetClose>
      </SheetFooter>
    </SheetContent>
  </Sheet>
);

const renderClosed = () => renderSheet(false, 'right');
const renderOpenRight = () => renderSheet(true, 'right');
const renderOpenLeft = () => renderSheet(true, 'left');

export const Default: Story = { render: renderClosed };

export const Interaction: Story = {
  render: renderClosed,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Open menu' }));
    const sheet = await body.findByRole('dialog', { name: 'Menu' });
    await expect(sheet).toBeVisible();
    await expect(body.getByRole('link', { name: 'Buy the book' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog', { name: 'Menu' })).toBeNull());
  },
};

export const VisualMobileDark = { ...visual('mobile'), render: renderOpenRight };
export const VisualTabletDark = { ...visual('tablet'), render: renderOpenLeft };
export const VisualDesktopDark = { ...visual('desktop'), render: renderOpenRight };
