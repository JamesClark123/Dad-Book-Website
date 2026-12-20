/**
 * Sheet: the slide-over panel primitive (vendored shadcn/ui over Radix
 * Dialog), used for the mobile navigation drawer.
 * - `side` picks the edge the panel is attached to: right (default), left,
 *   top, bottom.
 * - `SheetContent` portals the panel over a dimmed overlay and renders its
 *   own top-right close button.
 * - Radix handles the modal contract: focus trap, focus return, Escape and
 *   overlay-click close, scroll lock — callers never reimplement these.
 * - Every `SheetContent` MUST contain a `SheetTitle` and SHOULD contain a
 *   `SheetDescription` (screen readers announce them).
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
import { cva, type VariantProps } from 'class-variance-authority';
import { XIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const Sheet = (props: ComponentProps<typeof Root>) => (
  <Root data-slot="sheet" {...props} />
);

export const SheetTrigger = (props: ComponentProps<typeof Trigger>) => (
  <Trigger data-slot="sheet-trigger" {...props} />
);

export const SheetClose = (props: ComponentProps<typeof Close>) => (
  <Close data-slot="sheet-close" {...props} />
);

const sheetVariants = cva(
  'fixed z-50 flex flex-col gap-4 bg-card p-6 text-card-foreground shadow-lg',
  {
    variants: {
      side: {
        right: 'inset-y-0 right-0 h-full w-3/4 max-w-sm border-border border-l',
        left: 'inset-y-0 left-0 h-full w-3/4 max-w-sm border-border border-r',
        top: 'inset-x-0 top-0 h-auto border-border border-b',
        bottom: 'inset-x-0 bottom-0 h-auto border-border border-t',
      },
    },
    defaultVariants: { side: 'right' },
  },
);

export interface SheetContentProps
  extends ComponentProps<typeof Content>,
    VariantProps<typeof sheetVariants> {}

export const SheetContent = ({
  className,
  children,
  side = 'right',
  ...props
}: SheetContentProps) => (
  <Portal data-slot="sheet-portal">
    <Overlay data-slot="sheet-overlay" className="fixed inset-0 z-50 bg-black/70" />
    <Content
      data-slot="sheet-content"
      className={cn(sheetVariants({ side }), className)}
      {...props}
    >
      {children}
      <Close className="absolute top-4 right-4 rounded-sm opacity-70 outline-none transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none">
        <XIcon className="size-4" />
        <span className="sr-only">Close</span>
      </Close>
    </Content>
  </Portal>
);

export const SheetHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="sheet-header"
    className={cn('flex flex-col gap-1.5', className)}
    {...props}
  />
);

export const SheetFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="sheet-footer"
    className={cn('mt-auto flex flex-col gap-2', className)}
    {...props}
  />
);

export const SheetTitle = ({ className, ...props }: ComponentProps<typeof Title>) => (
  <Title
    data-slot="sheet-title"
    className={cn('font-semibold text-foreground text-lg', className)}
    {...props}
  />
);

export const SheetDescription = ({
  className,
  ...props
}: ComponentProps<typeof Description>) => (
  <Description
    data-slot="sheet-description"
    className={cn('text-muted-foreground text-sm', className)}
    {...props}
  />
);
