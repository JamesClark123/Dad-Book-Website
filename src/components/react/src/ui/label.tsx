/**
 * Label: the form-field caption primitive (vendored shadcn/ui, Radix Label).
 * - Clicking it focuses/activates the control it names (`htmlFor`, or
 *   wrapping), per the native label contract Radix preserves.
 * - Dims itself when its group or peer control is disabled
 *   (`group-data-[disabled=true]`/`peer-disabled` classes).
 */

import { Root as LabelRoot } from '@radix-ui/react-label';
import type { ComponentProps } from 'react';
import { cn } from '../utils/cn.js';

export const Label = ({ className, ...props }: ComponentProps<typeof LabelRoot>) => (
  <LabelRoot
    data-slot="label"
    className={cn(
      'flex select-none items-center gap-2 font-medium text-sm leading-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
      className,
    )}
    {...props}
  />
);
