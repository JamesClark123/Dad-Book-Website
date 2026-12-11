/**
 * The decode backstop's size rule (the real decodes are in worker.test.ts):
 * the primary may come out rotated or cropped relative to what the
 * pre-flight accepted, never larger.
 */

import { describe, expect, it } from 'vitest';
import { fitsAcceptedSize } from '../heif-decode.js';

describe('fitsAcceptedSize', () => {
  const accepted = { width: 4032, height: 3024 };

  it.each([
    [4032, 3024, true],
    [3024, 4032, true], // irot 90°
    [4000, 3000, true], // clap crop
    [4033, 3024, false],
    [4032, 3025, false],
    [3025, 4032, false],
    [10_240, 10_240, false],
  ])('%d×%d → %s', (width, height, fits) => {
    expect(fitsAcceptedSize(width, height, accepted)).toBe(fits);
  });
});
