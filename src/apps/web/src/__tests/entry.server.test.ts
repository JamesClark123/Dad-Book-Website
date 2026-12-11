import { describe, expect, it, vi } from 'vitest';
import { bodyThatSignalsEnd } from '../entry.server.js';

describe('the SSR abort backstop (entry.server)', () => {
  it('is disarmed only when the body has been fully written, not at shell-ready', async () => {
    const onFinished = vi.fn();
    const body = bodyThatSignalsEnd(onFinished);
    body.resume();
    body.write('<html><body>shell');
    await new Promise((resolve) => setImmediate(resolve));
    // A stall after the shell: the timer must still be armed.
    expect(onFinished).not.toHaveBeenCalled();
    body.end('</body></html>');
    await new Promise((resolve) => body.on('finish', resolve));
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});
