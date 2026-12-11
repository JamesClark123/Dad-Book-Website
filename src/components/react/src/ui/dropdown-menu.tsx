/**
 * DropdownMenu: the action-menu primitive (vendored shadcn/ui, Radix
 * DropdownMenu).
 * - `DropdownMenuTrigger` opens it; the menu portals next to the trigger
 *   and closes itself on item selection, Escape, or outside click.
 * - Radix handles the menu contract: roving focus, typeahead, arrow-key
 *   navigation, and focus return to the trigger.
 * - Items style their own hover/focus (highlighted) and disabled states;
 *   `variant="destructive"` marks dangerous items.
 * - `inset` pads an item to align with items that carry a leading icon.
 */

import {
  CheckboxItem,
  Content,
  Group,
  Item,
  ItemIndicator,
  Label as MenuLabel,
  Portal,
  RadioGroup,
  RadioItem,
  Root,
  Separator,
  Trigger,
} from '@radix-ui/react-dropdown-menu';
import { CheckIcon, CircleIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const DropdownMenu = (props: ComponentProps<typeof Root>) => (
  <Root data-slot="dropdown-menu" {...props} />
);

export const DropdownMenuTrigger = (props: ComponentProps<typeof Trigger>) => (
  <Trigger data-slot="dropdown-menu-trigger" {...props} />
);

export const DropdownMenuGroup = (props: ComponentProps<typeof Group>) => (
  <Group data-slot="dropdown-menu-group" {...props} />
);

export const DropdownMenuContent = ({
  className,
  sideOffset = 4,
  ...props
}: ComponentProps<typeof Content>) => (
  <Portal>
    <Content
      data-slot="dropdown-menu-content"
      sideOffset={sideOffset}
      className={cn(
        'z-50 min-w-32 overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md',
        className,
      )}
      {...props}
    />
  </Portal>
);

export interface DropdownMenuItemProps extends ComponentProps<typeof Item> {
  /** Pad the item to align with icon-carrying siblings. */
  readonly inset?: boolean;
  /** Visual intent: destructive items render in the destructive color. */
  readonly variant?: 'default' | 'destructive';
}

export const DropdownMenuItem = ({
  className,
  inset,
  variant = 'default',
  ...props
}: DropdownMenuItemProps) => (
  <Item
    data-slot="dropdown-menu-item"
    data-inset={inset}
    data-variant={variant}
    className={cn(
      'relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[inset]:pl-8 data-[disabled]:opacity-50 [&_svg:not([class*="size-"])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0',
      variant === 'destructive' &&
        'text-destructive data-[highlighted]:bg-destructive/15 data-[highlighted]:text-destructive',
      className,
    )}
    {...props}
  />
);

export const DropdownMenuCheckboxItem = ({
  className,
  children,
  checked,
  ...props
}: ComponentProps<typeof CheckboxItem>) => (
  <CheckboxItem
    data-slot="dropdown-menu-checkbox-item"
    className={cn(
      'relative flex cursor-default select-none items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50',
      className,
    )}
    checked={checked}
    {...props}
  >
    <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
      <ItemIndicator>
        <CheckIcon className="size-4" />
      </ItemIndicator>
    </span>
    {children}
  </CheckboxItem>
);

export const DropdownMenuRadioGroup = (props: ComponentProps<typeof RadioGroup>) => (
  <RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
);

export const DropdownMenuRadioItem = ({
  className,
  children,
  ...props
}: ComponentProps<typeof RadioItem>) => (
  <RadioItem
    data-slot="dropdown-menu-radio-item"
    className={cn(
      'relative flex cursor-default select-none items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50',
      className,
    )}
    {...props}
  >
    <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
      <ItemIndicator>
        <CircleIcon className="size-2 fill-current" />
      </ItemIndicator>
    </span>
    {children}
  </RadioItem>
);

export interface DropdownMenuLabelProps extends ComponentProps<typeof MenuLabel> {
  /** Pad the label to align with icon-carrying items. */
  readonly inset?: boolean;
}

export const DropdownMenuLabel = ({
  className,
  inset,
  ...props
}: DropdownMenuLabelProps) => (
  <MenuLabel
    data-slot="dropdown-menu-label"
    data-inset={inset}
    className={cn('px-2 py-1.5 font-medium text-sm data-[inset]:pl-8', className)}
    {...props}
  />
);

export const DropdownMenuSeparator = ({
  className,
  ...props
}: ComponentProps<typeof Separator>) => (
  <Separator
    data-slot="dropdown-menu-separator"
    className={cn('-mx-1 my-1 h-px bg-border', className)}
    {...props}
  />
);
