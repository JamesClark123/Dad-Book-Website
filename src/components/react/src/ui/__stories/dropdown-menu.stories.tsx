import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../index.js';
import { visual } from '../../test-support/visual-stories.js';

const meta = {
  title: 'Components/DropdownMenu',
  component: DropdownMenu,
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderMenu = (defaultOpen: boolean) => (
  <div className="flex justify-center p-6">
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Photo actions</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Photo</DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem>Use as cover</DropdownMenuItem>
          <DropdownMenuItem inset>Use as headshot</DropdownMenuItem>
          <DropdownMenuItem disabled>Download original</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked>Show on About page</DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value="newest">
          <DropdownMenuRadioItem value="newest">Newest first</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="oldest">Oldest first</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Remove photo</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
);

const renderClosed = () => renderMenu(false);
const renderOpen = () => renderMenu(true);

export const Default: Story = { render: renderClosed };

export const Interaction: Story = {
  render: renderClosed,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Photo actions' }));
    const menu = await body.findByRole('menu');
    await expect(menu).toBeVisible();
    await expect(
      body.getByRole('menuitemcheckbox', { name: 'Show on About page' }),
    ).toBeVisible();
    await userEvent.click(body.getByRole('menuitem', { name: 'Use as cover' }));
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
  },
};

export const VisualMobileDark = { ...visual('mobile'), render: renderOpen };
export const VisualTabletDark = { ...visual('tablet'), render: renderOpen };
export const VisualDesktopDark = { ...visual('desktop'), render: renderOpen };
