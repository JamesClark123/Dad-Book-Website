import type { FormEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmSignOut, signOutQuestion } from '../confirm-sign-out.js';
import {
  getOrCreateUploadQueueStore,
  queueSnapshot,
  resetUploadQueueStore,
  setQueueTimingForTests,
} from '../upload-queue.js';

const submitEvent = () => {
  const event = { preventDefault: vi.fn() };
  return { event, asForm: event as unknown as FormEvent<HTMLFormElement> };
};

const waitUntil = async (predicate: () => boolean): Promise<void> => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > 3_000) {
      throw new Error('waitUntil timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const stubConfirm = (answer: boolean) => {
  const confirm = vi.fn(() => answer);
  vi.stubGlobal('window', { confirm });
  return confirm;
};

/** A store holding two unsent files (the slot check keeps saying 0 free). */
const storeWithTwoWaiting = async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ ok: true, code: 'ok', queueSlotsFree: 0 }),
  );
  getOrCreateUploadQueueStore().enqueue(
    [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')],
    'admin-a',
  );
  await waitUntil(() => queueSnapshot().busyWaiting);
};

beforeEach(() => {
  resetUploadQueueStore();
  setQueueTimingForTests({ slotCheckMs: 10, sleepStepMs: 2 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('confirmSignOut (T051)', () => {
  it('signs out without asking when nothing is waiting (no store at all)', () => {
    const confirm = stubConfirm(true);
    const { event, asForm } = submitEvent();
    confirmSignOut(asForm);
    expect(confirm).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('reads the queue at click time and cancels the sign-out on "no"', async () => {
    await storeWithTwoWaiting();
    const confirm = stubConfirm(false);
    const { event, asForm } = submitEvent();
    confirmSignOut(asForm);
    expect(confirm).toHaveBeenCalledWith(signOutQuestion(2, false));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(queueSnapshot().files.length).toBe(2);
  });

  it('clears the queue and lets the POST go on "yes"', async () => {
    await storeWithTwoWaiting();
    stubConfirm(true);
    const { event, asForm } = submitEvent();
    confirmSignOut(asForm);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(queueSnapshot().files).toEqual([]);
  });

  it('words the question for one file and for an upload in flight', () => {
    expect(signOutQuestion(1, false)).toBe(
      '1 photo hasn’t uploaded yet. Sign out and discard them?',
    );
    expect(signOutQuestion(3, true)).toBe(
      '3 photos haven’t uploaded yet. Sign out and discard them? (The photo uploading now may still appear in the library.)',
    );
  });
});
