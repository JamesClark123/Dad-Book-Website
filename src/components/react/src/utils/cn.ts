/**
 * cn: merges class values with `clsx` and resolves Tailwind conflicts with
 * `tailwind-merge`, so a caller's `className` can override a primitive's
 * defaults (`cn('px-4', className)`). The shadcn/ui convention every
 * primitive in this package styles itself through.
 */

import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
