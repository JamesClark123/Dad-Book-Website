import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useSessionEndedKey } from '../use-session-ended-key.js';

interface Props {
  readonly result: unknown;
  readonly sessionEnded: boolean;
}

const useKey = (props?: Props) =>
  useSessionEndedKey(props?.result ?? null, props?.sessionEnded ?? false);

describe('useSessionEndedKey', () => {
  it('advances once per new session-ended result, never for other results', () => {
    const hook = renderHook(useKey, {
      initialProps: { result: null, sessionEnded: false } as Props,
    });
    expect(hook.result.current).toBe(0);

    hook.rerender({ result: { field: 'currentPassword' }, sessionEnded: false });
    expect(hook.result.current).toBe(0);

    const ended = { sessionEnded: true };
    hook.rerender({ result: ended, sessionEnded: true });
    expect(hook.result.current).toBe(1);

    // Re-renders with the same result object change nothing.
    hook.rerender({ result: ended, sessionEnded: true });
    expect(hook.result.current).toBe(1);

    // An identical-looking second session-ended result is a new submission.
    hook.rerender({ result: { sessionEnded: true }, sessionEnded: true });
    expect(hook.result.current).toBe(2);
  });
});
