/**
 * Input: the single-line text field primitive (vendored shadcn/ui).
 * - Pure pass-through of native `<input>` props; controlled or uncontrolled
 *   per the caller's choice.
 * - Styles itself for focus (ring token), disabled, and invalid
 *   (`aria-invalid` turns the border/ring destructive) — callers set the
 *   aria attribute, never the colors.
 * - Always pair with a `Label` (or `aria-label`); the input provides no
 *   accessible name of its own.
 */

import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const Input = ({ className, type, ...props }: ComponentProps<'input'>) => (
  <input
    type={type}
    data-slot="input"
    className={cn(
      'flex h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none transition-colors selection:bg-primary selection:text-primary-foreground file:border-0 file:bg-transparent file:font-medium file:text-foreground file:text-sm placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
      'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50',
      'aria-invalid:border-destructive aria-invalid:ring-destructive/40',
      className,
    )}
    {...props}
  />
);
