/**
 * AlertDialog: the confirmation dialog primitive (vendored shadcn/ui, Radix
 * AlertDialog) for actions that need an explicit decision (e.g. removals).
 * - Unlike `Dialog`, it does NOT close on overlay click or render a close
 *   button: the user must pick `AlertDialogAction` or `AlertDialogCancel`
 *   (Escape still cancels, per Radix).
 * - `AlertDialogAction`/`AlertDialogCancel` close the dialog themselves
 *   after the caller's `onClick`; don't also toggle `onOpenChange`.
 * - Buttons carry the shared `buttonVariants` styling: action = default,
 *   cancel = outline. Pass `className={buttonVariants({ variant:
 *   'destructive' })}` on the action for destructive confirms.
 * - Every `AlertDialogContent` MUST contain an `AlertDialogTitle` and
 *   SHOULD contain an `AlertDialogDescription`.
 */

import {
  Action,
  Cancel,
  Content,
  Description,
  Overlay,
  Portal,
  Root,
  Title,
  Trigger,
} from '@radix-ui/react-alert-dialog';
import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';
import { buttonVariants } from './button.js';

export const AlertDialog = (props: ComponentProps<typeof Root>) => (
  <Root data-slot="alert-dialog" {...props} />
);

export const AlertDialogTrigger = (props: ComponentProps<typeof Trigger>) => (
  <Trigger data-slot="alert-dialog-trigger" {...props} />
);

export const AlertDialogPortal = (props: ComponentProps<typeof Portal>) => (
  <Portal data-slot="alert-dialog-portal" {...props} />
);

export const AlertDialogOverlay = ({
  className,
  ...props
}: ComponentProps<typeof Overlay>) => (
  <Overlay
    data-slot="alert-dialog-overlay"
    className={cn('fixed inset-0 z-50 bg-black/70', className)}
    {...props}
  />
);

export const AlertDialogContent = ({
  className,
  ...props
}: ComponentProps<typeof Content>) => (
  <AlertDialogPortal>
    <AlertDialogOverlay />
    <Content
      data-slot="alert-dialog-content"
      className={cn(
        'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-border bg-popover p-6 text-popover-foreground shadow-lg sm:max-w-lg',
        className,
      )}
      {...props}
    />
  </AlertDialogPortal>
);

export const AlertDialogHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="alert-dialog-header"
    className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
    {...props}
  />
);

export const AlertDialogFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="alert-dialog-footer"
    className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
    {...props}
  />
);

export const AlertDialogTitle = ({
  className,
  ...props
}: ComponentProps<typeof Title>) => (
  <Title
    data-slot="alert-dialog-title"
    className={cn('font-semibold text-lg leading-none', className)}
    {...props}
  />
);

export const AlertDialogDescription = ({
  className,
  ...props
}: ComponentProps<typeof Description>) => (
  <Description
    data-slot="alert-dialog-description"
    className={cn('text-muted-foreground text-sm', className)}
    {...props}
  />
);

export const AlertDialogAction = ({
  className,
  ...props
}: ComponentProps<typeof Action>) => (
  <Action
    data-slot="alert-dialog-action"
    className={cn(buttonVariants(), className)}
    {...props}
  />
);

export const AlertDialogCancel = ({
  className,
  ...props
}: ComponentProps<typeof Cancel>) => (
  <Cancel
    data-slot="alert-dialog-cancel"
    className={cn(buttonVariants({ variant: 'outline' }), className)}
    {...props}
  />
);
