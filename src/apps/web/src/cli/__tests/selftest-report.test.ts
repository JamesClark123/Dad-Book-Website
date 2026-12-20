import { IMAGE_JOB_FAILURE_MESSAGES, ImageJobError } from '@tms/images';
import { describe, expect, it } from 'vitest';
import { selftestFailureLine } from '../selftest-report.js';

describe('selftestFailureLine', () => {
  it('prints an ImageJobError’s kind and detail, not its fixed admin copy', () => {
    const error = new ImageJobError(
      'decode-failed',
      'VipsJpeg: Premature end of input file',
    );
    const line = selftestFailureLine('jpeg', error);
    expect(line).toBe(
      'jpeg: failed — decode-failed: VipsJpeg: Premature end of input file',
    );
    expect(line).not.toContain(IMAGE_JOB_FAILURE_MESSAGES['decode-failed']);
  });

  it('prints a crash’s exit detail', () => {
    const error = new ImageJobError(
      'crashed',
      'image worker exited unexpectedly (code 1, signal null)',
    );
    expect(selftestFailureLine('heic', error)).toBe(
      'heic: failed — crashed: image worker exited unexpectedly (code 1, signal null)',
    );
  });

  it('prints any other error’s message, and a non-Error as a string', () => {
    expect(selftestFailureLine('jpeg', new Error('ENOENT: images-worker.js'))).toBe(
      'jpeg: failed — ENOENT: images-worker.js',
    );
    expect(selftestFailureLine('jpeg', 'boom')).toBe('jpeg: failed — boom');
  });
});
