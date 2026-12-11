/**
 * useSessionEndedKey: a remount key for the change-password page's
 * current-password field, which is submitted without a page reload. Each
 * new session-ended result gets a new key, so the field is cleared: the
 * session most likely ended because another admin reset this password, so
 * the password the admin typed is stale. Any other result keeps the key,
 * and with it what was typed.
 */

import { useState } from 'react';

interface KeyState {
  readonly result: unknown;
  readonly key: number;
}

const advance = (state: KeyState, result: unknown, sessionEnded: boolean): KeyState => ({
  result,
  key: sessionEnded ? state.key + 1 : state.key,
});

/**
 * `result` is the action's result object (a new identity per submission);
 * `sessionEnded` says whether it was the session-ended refusal.
 */
export const useSessionEndedKey = (result: unknown, sessionEnded: boolean): number => {
  const [state, setState] = useState<KeyState>({ result, key: 0 });
  // Derived from the previous render's result (React's "adjust state when a
  // prop changes" pattern): no effect, so no flash of the stale value.
  const current = result === state.result ? state : advance(state, result, sessionEnded);
  if (current !== state) {
    setState(current);
  }
  return current.key;
};
