/**
 * usePhotoAction: one library row's action state — `busy` while an alt-text
 * save or removal runs, and the refusal `message` it returned (cleared when
 * the next action starts). A rejected action shows the generic failure.
 */

import { useCallback, useState } from 'react';
import type { PhotoActionOutcome } from './admin-photos-page.js';
import { ACTION_FAILED_MESSAGE } from './utils/photo-action-request.js';

export interface PhotoAction {
  readonly busy: boolean;
  readonly message: string | null;
  readonly run: (action: () => Promise<PhotoActionOutcome>) => void;
}

const messageOf = async (
  action: () => Promise<PhotoActionOutcome>,
): Promise<string | null> => {
  try {
    const outcome = await action();
    return outcome.ok ? null : (outcome.message ?? null);
  } catch {
    return ACTION_FAILED_MESSAGE;
  }
};

const runAction = async (
  action: () => Promise<PhotoActionOutcome>,
  setMessage: (message: string | null) => void,
  setBusy: (busy: boolean) => void,
): Promise<void> => {
  setBusy(true);
  setMessage(null);
  setMessage(await messageOf(action));
  setBusy(false);
};

export const usePhotoAction = (): PhotoAction => {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    (action: () => Promise<PhotoActionOutcome>) =>
      void runAction(action, setMessage, setBusy),
    [],
  );
  return { busy, message, run };
};
