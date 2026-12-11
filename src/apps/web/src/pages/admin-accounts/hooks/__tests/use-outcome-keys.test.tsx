import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useOutcomeKeys } from '../use-outcome-keys.js';

interface Props {
  readonly result: unknown;
  readonly succeeded: boolean;
}

const useKeys = (props?: Props) =>
  useOutcomeKeys(props?.result ?? null, props?.succeeded ?? false);

describe('useOutcomeKeys', () => {
  it('a success clears forms and closes dialogs; a refusal only closes dialogs', () => {
    const hook = renderHook(useKeys, {
      initialProps: { result: null, succeeded: false } as Props,
    });
    expect(hook.result.current).toEqual({ formsKey: 0, dialogsKey: 0 });

    const success = { ok: true };
    hook.rerender({ result: success, succeeded: true });
    expect(hook.result.current).toEqual({ formsKey: 1, dialogsKey: 1 });

    // Re-renders with the same result object change nothing.
    hook.rerender({ result: success, succeeded: true });
    expect(hook.result.current).toEqual({ formsKey: 1, dialogsKey: 1 });

    // A refusal (or session-ended) keeps the typed values.
    hook.rerender({ result: { sessionEnded: true }, succeeded: false });
    expect(hook.result.current).toEqual({ formsKey: 1, dialogsKey: 2 });

    // An identical-looking second success is still a new submission.
    hook.rerender({ result: { ok: true }, succeeded: true });
    expect(hook.result.current).toEqual({ formsKey: 2, dialogsKey: 3 });
  });
});
