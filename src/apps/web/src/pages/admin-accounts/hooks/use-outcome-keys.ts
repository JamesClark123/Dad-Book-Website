/**
 * useOutcomeKeys: remount keys for the accounts page's forms and dialogs,
 * which are submitted without a page reload. Every new action result
 * closes any open dialog (`dialogsKey`); only a successful one clears the
 * forms (`formsKey`), so a refusal — including "session ended" — keeps
 * what the admin typed.
 */

import { useState } from 'react';

export interface OutcomeKeys {
  readonly formsKey: number;
  readonly dialogsKey: number;
}

interface KeyState extends OutcomeKeys {
  readonly result: unknown;
}

const advance = (state: KeyState, result: unknown, succeeded: boolean): KeyState => ({
  result,
  formsKey: succeeded ? state.formsKey + 1 : state.formsKey,
  dialogsKey: state.dialogsKey + 1,
});

/**
 * `result` is the action's result object (a new identity per submission);
 * `succeeded` says whether it was a success.
 */
export const useOutcomeKeys = (result: unknown, succeeded: boolean): OutcomeKeys => {
  const [state, setState] = useState<KeyState>({ result, formsKey: 0, dialogsKey: 0 });
  // Derived from the previous render's result (React's "adjust state when a
  // prop changes" pattern): no effect, so no flash of stale form values.
  const current = result === state.result ? state : advance(state, result, succeeded);
  if (current !== state) {
    setState(current);
  }
  return { formsKey: current.formsKey, dialogsKey: current.dialogsKey };
};
