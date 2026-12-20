/**
 * Dialog: the modal dialog primitive (vendored shadcn/ui, Radix Dialog).
 * - `DialogTrigger` opens it; `DialogContent` portals a centered panel over
 *   a dimmed overlay and renders its own top-right close button
 *   (`showCloseButton` opts out).
 * - Radix handles the modal contract: focus trap, focus return to the
 *   trigger, Escape-to-close, overlay-click-to-close, and scroll lock —
 *   callers never reimplement these.
 * - Every `DialogContent` MUST contain a `DialogTitle` and SHOULD contain a
 *   `DialogDescription` (or pass `aria-describedby={undefined}`); Radix
 *   wires the labelling ids.
 * - Controlled (`open`/`onOpenChange`) or uncontrolled (`defaultOpen`).
 */

import {
  Close,
  Content,
  Description,
  Overlay,
  Portal,
  Root,
  Title,
  Trigger,
} from '@radix-ui/react-dialog';
import { XIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const Dialog = (props: ComponentProps<typeof Root>) => (
  <Root data-slot="dialog" {...props} />
);

export const DialogTrigger = (props: ComponentProps<typeof Trigger>) => (
  <Trigger data-slot="dialog-trigger" {...props} />
);

export const DialogPortal = (props: ComponentProps<typeof Portal>) => (
  <Portal data-slot="dialog-portal" {...props} />
);

export const DialogClose = (props: ComponentProps<typeof Close>) => (
  <Close data-slot="dialog-close" {...props} />
);

export const DialogOverlay = ({
  className,
  ...props
}: ComponentProps<typeof Overlay>) => (
  <Overlay
    data-slot="dialog-overlay"
    className={cn('fixed inset-0 z-50 bg-black/70', className)}
    {...props}
  />
);

export interface DialogContentProps extends ComponentProps<typeof Content> {
  /** Render the top-right close button (default true). */
  readonly showCloseButton?: boolean;
}

export const DialogContent = ({
  className,
  children,
  showCloseButton = true,
  ...props
}: DialogContentProps) => (
  <DialogPortal>
    <DialogOverlay />
    <Content
      data-slot="dialog-content"
      className={cn(
        'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-border bg-popover p-6 text-popover-foreground shadow-lg sm:max-w-lg',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <Close
          data-slot="dialog-close-button"
          className="absolute top-4 right-4 rounded-sm opacity-70 outline-none transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
        >
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </Close>
      )}
    </Content>
  </DialogPortal>
);

export const DialogHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="dialog-header"
    className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
    {...props}
  />
);

export const DialogFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="dialog-footer"
    className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
    {...props}
  />
);

export const DialogTitle = ({ className, ...props }: ComponentProps<typeof Title>) => (
  <Title
    data-slot="dialog-title"
    className={cn('font-semibold text-lg leading-none', className)}
    {...props}
  />
);

export const DialogDescription = ({
  className,
  ...props
}: ComponentProps<typeof Description>) => (
  <Description
    data-slot="dialog-description"
    className={cn('text-muted-foreground text-sm', className)}
    {...props}
  />
);
