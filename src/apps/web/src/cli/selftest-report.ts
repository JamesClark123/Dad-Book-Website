/**
 * The images self-test's failure line (images-selftest.ts). An
 * `ImageJobError`'s message is the fixed admin-facing copy, so CI would
 * learn nothing from it; the line carries its `kind` and `detail` (the
 * libvips/libheif text or the child's exit) instead.
 */

import { ImageJobError } from '@tms/images';

const failureCause = (error: unknown): string => {
  if (error instanceof ImageJobError) {
    return `${error.kind}: ${error.detail}`;
  }
  return error instanceof Error ? error.message : String(error);
};

export const selftestFailureLine = (name: string, error: unknown): string =>
  `${name}: failed — ${failureCause(error)}`;
