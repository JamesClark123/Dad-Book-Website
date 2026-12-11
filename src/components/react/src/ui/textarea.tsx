/**
 * Textarea: the multi-line text field primitive (vendored shadcn/ui).
 * - Pure pass-through of native `<textarea>` props; controlled or
 *   uncontrolled per the caller's choice.
 * - Styles itself for focus (ring token), disabled, and invalid
 *   (`aria-invalid`), exactly like `Input`.
 * - Always pair with a `Label` (or `aria-label`); the textarea provides no
 *   accessible name of its own.
 */

import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
  <textarea
    data-slot="textarea"
    className={cn(
      'flex min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
      'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50',
      'aria-invalid:border-destructive aria-invalid:ring-destructive/40',
      className,
    )}
    {...props}
  />
);
