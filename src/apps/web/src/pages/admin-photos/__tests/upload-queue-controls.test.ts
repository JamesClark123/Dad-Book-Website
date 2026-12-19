/**
 * The queue's controls and liveness (T051 review fixes): per-file Cancel,
 * the per-upload time limit, a clear() during a wait not stranding later
 * files, a slot check that never answers, no busy wait while paused, no
 * pause outliving the last unfinished file, module-level subscriptions that
 * work before the store exists, and own-property-only message lookups.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CANCELLED_MESSAGE,
  cancelUpload,
  enqueueUploads,
  getOrCreateUploadQueueStore,
  getUploadQueueStore,
  pauseVisibleFor,
  QUEUE_TIMING,
  queueSnapshot,
  resetUploadQueueStore,
  resumeUploads,
  setQueueTimingForTests,
  subscribeToUploadQueue,
  subscribeToUploadsSettled,
  TIMED_OUT_MESSAGE,
  UPLOAD_ERROR_MESSAGES,
  uploadErrorMessage,
  uploadTimeoutMs,
} from '../upload-queue.js';

const ADMIN = 'admin-a';
const DEFAULT_TIMING = { ...QUEUE_TIMING };

const smallFile = (name = 'photo.jpg'): File =>
  new File([new Uint8Array(16)], name, { type: 'image/jpeg' });

type FetchStep = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const slotFree = (free = 2): Response =>
  json({ ok: true, code: 'ok', queueSlotsFree: free });
const accepted = (): Response =>
  json({ ok: true, code: 'accepted', photo: { id: 'p1' }, queueSlotsFree: 3 });

/** A request that never answers until its signal aborts. */
const hangUntilAborted: FetchStep = (_input, init) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError')),
    );
  });

const scriptFetch = (
  steps: FetchStep[],
): { calls: { url: string; init?: RequestInit }[] } => {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const step = steps.length > 0 ? (steps.shift() as FetchStep) : null;
    return step === null ? Promise.resolve(slotFree()) : step(input, init);
  });
  return { calls };
};

const posts = (calls: { init?: RequestInit }[]): number =>
  calls.filter((call) => call.init?.method === 'POST').length;

const waitUntil = async (predicate: () => boolean, timeoutMs = 3_000): Promise<void> => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitUntil timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const stateOf = (name: string) =>
  queueSnapshot().files.find((entry) => entry.name === name)?.state;

beforeEach(() => {
  resetUploadQueueStore();
  setQueueTimingForTests({ slotCheckMs: 10, busyVisibleLimitMs: 100, sleepStepMs: 2 });
});

afterEach(() => {
  // Stop this test's loop so it can't consume the next test's fetch script.
  getUploadQueueStore()?.clear(null);
  setQueueTimingForTests(DEFAULT_TIMING);
  vi.unstubAllGlobals();
});

describe('per-file Cancel', () => {
  it('drops an unsent file without sending it', async () => {
    const { calls } = scriptFetch([async () => slotFree(0)]);
    enqueueUploads([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN);
    await waitUntil(() => queueSnapshot().busyWaiting);
    const b = queueSnapshot().files.find((entry) => entry.name === 'b.jpg');
    cancelUpload(b?.id ?? -1);
    expect(queueSnapshot().files.map((entry) => entry.name)).toEqual(['a.jpg']);
    expect(posts(calls)).toBe(0);
  });

  it('aborts the upload in flight, marks it "may already be uploaded", and moves on', async () => {
    const { calls } = scriptFetch([
      async () => slotFree(2),
      hangUntilAborted,
      async () => accepted(),
    ]);
    enqueueUploads([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN);
    await waitUntil(() => stateOf('a.jpg') === 'uploading');
    const a = queueSnapshot().files.find((entry) => entry.name === 'a.jpg');
    cancelUpload(a?.id ?? -1);
    await waitUntil(() => stateOf('b.jpg') === 'done');
    expect(queueSnapshot().files[0]).toMatchObject({
      state: 'maybe-uploaded',
      message: CANCELLED_MESSAGE,
    });
    expect(queueSnapshot().paused).toBe(false);
    expect(posts(calls)).toBe(2);
  });

  it('ignores settled files and unknown ids; does nothing before a store exists', async () => {
    cancelUpload(1);
    resumeUploads();
    scriptFetch([async () => slotFree(1), async () => accepted()]);
    enqueueUploads([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    const before = queueSnapshot();
    cancelUpload(queueSnapshot().files[0]?.id ?? -1);
    cancelUpload(999);
    expect(queueSnapshot()).toBe(before);
  });
});

describe('the per-upload time limit', () => {
  it('is a minute plus the file at a slow rate', () => {
    expect(uploadTimeoutMs(0)).toBe(60_000);
    expect(uploadTimeoutMs(20 * 1024 * 1024)).toBe(60_000 + 819_200);
  });

  it('stops a stalled upload, marks it "may already be uploaded", and moves on', async () => {
    setQueueTimingForTests({ uploadTimeoutBaseMs: 30 });
    scriptFetch([async () => slotFree(2), hangUntilAborted, async () => accepted()]);
    enqueueUploads([smallFile('stalled.jpg'), smallFile('next.jpg')], ADMIN);
    await waitUntil(() => stateOf('next.jpg') === 'done');
    expect(queueSnapshot().files[0]).toMatchObject({
      state: 'maybe-uploaded',
      message: TIMED_OUT_MESSAGE,
    });
    expect(queueSnapshot().paused).toBe(false);
  });
});

describe('liveness', () => {
  it('a clear() during a wait followed by a quick enqueue still sends the new files', async () => {
    setQueueTimingForTests({ slotCheckMs: 200 });
    scriptFetch([async () => slotFree(0)]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile('old.jpg')], ADMIN);
    await waitUntil(() => queueSnapshot().busyWaiting);
    store.clear(null);
    vi.unstubAllGlobals();
    scriptFetch([async () => slotFree(1), async () => accepted()]);
    store.enqueue([smallFile('new.jpg')], ADMIN);
    await waitUntil(() => stateOf('new.jpg') === 'done');
  });

  it('a pause wakes a sleeping loop, and Resume sends', async () => {
    setQueueTimingForTests({ slotCheckMs: 10_000 });
    let free = 0;
    scriptFetch([]);
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST' ? accepted() : slotFree(free),
    );
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().busyWaiting);
    store.pauseForSignIn();
    // The loop wakes from its 10 s sleep and ends (busyWaiting resets).
    await waitUntil(() => !queueSnapshot().busyWaiting, 1_000);
    free = 1;
    store.resume();
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
  });

  it('a busy answer while paused requeues without starting a wait (note (d))', async () => {
    let releaseUpload: (response: Response) => void = () => undefined;
    const { calls } = scriptFetch([
      async () => slotFree(1),
      () =>
        new Promise<Response>((resolve) => {
          releaseUpload = resolve;
        }),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'uploading');
    store.pauseForSignIn();
    releaseUpload(json({ ok: false, code: 'busy', retryAfterSeconds: 60 }, 503));
    await waitUntil(() => queueSnapshot().files[0]?.state === 'waiting');
    await waitUntil(() => !queueSnapshot().busyWaiting);
    const count = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls.length).toBe(count);
    expect(queueSnapshot().paused).toBe(true);
  });
});

/** One request held open until the test answers it. */
const heldRequest = (): { step: FetchStep; release: (response: Response) => void } => {
  let release: (response: Response) => void = () => undefined;
  const step: FetchStep = (_input, init) =>
    new Promise<Response>((resolve, reject) => {
      release = resolve;
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      );
    });
  return { step, release: (response) => release(response) };
};

describe('a slot check that never answers', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('times out into a network pause, and Resume then sends', async () => {
    expect(QUEUE_TIMING.slotCheckTimeoutMs).toBe(15_000);
    const { calls } = scriptFetch([hangUntilAborted]);
    enqueueUploads([smallFile('a.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(QUEUE_TIMING.slotCheckTimeoutMs - 1);
    expect(queueSnapshot()).toMatchObject({ busyWaiting: true, paused: false });
    await vi.advanceTimersByTimeAsync(1);
    expect(calls[0]?.init?.signal?.aborted).toBe(true);
    expect(queueSnapshot()).toMatchObject({
      busyWaiting: false,
      paused: true,
      pauseKind: 'network',
    });
    resumeUploads();
    await vi.advanceTimersByTimeAsync(100);
    expect(stateOf('a.jpg')).toBe('done');
  });

  it('cancelling every file and clearing frees the queue for a fresh enqueue', async () => {
    const { calls } = scriptFetch([hangUntilAborted]);
    enqueueUploads([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    for (const entry of queueSnapshot().files) {
      cancelUpload(entry.id);
    }
    getUploadQueueStore()?.clear(null);
    expect(calls[0]?.init?.signal?.aborted).toBe(true);
    enqueueUploads([smallFile('new.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    expect(stateOf('new.jpg')).toBe('done');
    expect(queueSnapshot().paused).toBe(false);
  });

  it('clear() alone aborts it, and a fresh enqueue sends', async () => {
    scriptFetch([hangUntilAborted]);
    enqueueUploads([smallFile('old.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    getUploadQueueStore()?.clear(null);
    enqueueUploads([smallFile('new.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    expect(queueSnapshot().files.map((entry) => entry.state)).toEqual(['done']);
  });

  it('cancelling the last unsent file aborts it without a pause; a fresh enqueue sends', async () => {
    const { calls } = scriptFetch([hangUntilAborted]);
    enqueueUploads([smallFile('a.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    cancelUpload(queueSnapshot().files[0]?.id ?? -1);
    await vi.advanceTimersByTimeAsync(10);
    expect(calls[0]?.init?.signal?.aborted).toBe(true);
    expect(queueSnapshot()).toMatchObject({
      files: [],
      busyWaiting: false,
      paused: false,
    });
    enqueueUploads([smallFile('new.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    expect(stateOf('new.jpg')).toBe('done');
  });

  it('cancelling one of two unsent files leaves the slot check running', async () => {
    const { calls } = scriptFetch([hangUntilAborted]);
    enqueueUploads([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN);
    await vi.advanceTimersByTimeAsync(100);
    cancelUpload(queueSnapshot().files[1]?.id ?? -1);
    expect(calls[0]?.init?.signal?.aborted).toBe(false);
    expect(queueSnapshot().busyWaiting).toBe(true);
  });
});

describe('a pause never outlives the last unfinished file', () => {
  it('a session pause drops when the last in-flight upload settles done', async () => {
    const held = heldRequest();
    scriptFetch([async () => slotFree(1), held.step]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'uploading');
    // The library's poll redirected to sign-in while the POST was in flight.
    store.pauseForSignIn();
    expect(queueSnapshot().paused).toBe(true);
    held.release(accepted());
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    expect(queueSnapshot()).toMatchObject({ paused: false, pauseMessage: null });
    expect(pauseVisibleFor(queueSnapshot(), ADMIN)).toBe(false);
  });

  it('a pause stays while another file is still unsent', async () => {
    const held = heldRequest();
    scriptFetch([async () => slotFree(1), held.step]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN);
    await waitUntil(() => stateOf('a.jpg') === 'uploading');
    store.pauseForSignIn();
    held.release(accepted());
    await waitUntil(() => stateOf('a.jpg') === 'done');
    expect(queueSnapshot().paused).toBe(true);
    expect(stateOf('b.jpg')).toBe('waiting');
  });

  it('cancelling the last waiting file while paused drops the pause', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => new Response('denied', { status: 401 }),
    ]);
    enqueueUploads([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().files[0]?.state).toBe('waiting');
    cancelUpload(queueSnapshot().files[0]?.id ?? -1);
    expect(queueSnapshot()).toMatchObject({ files: [], paused: false, pauseKind: null });
  });

  it('cancelling the last in-flight file while paused drops the pause', async () => {
    scriptFetch([async () => slotFree(1), hangUntilAborted]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'uploading');
    store.pauseForSignIn();
    cancelUpload(queueSnapshot().files[0]?.id ?? -1);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'maybe-uploaded');
    expect(queueSnapshot().paused).toBe(false);
  });
});

describe('module-level subscriptions', () => {
  it('a subscriber from before the store existed hears its creation and every change', async () => {
    const changed = vi.fn();
    const settled = vi.fn();
    const unsubscribe = subscribeToUploadQueue(changed);
    const unsubscribeSettled = subscribeToUploadsSettled(settled);
    scriptFetch([async () => slotFree(1), async () => accepted()]);
    enqueueUploads([smallFile()], ADMIN);
    expect(changed).toHaveBeenCalled();
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    expect(settled).toHaveBeenCalledOnce();
    unsubscribe();
    unsubscribeSettled();
    const calls = changed.mock.calls.length;
    resetUploadQueueStore();
    expect(changed.mock.calls.length).toBe(calls);
  });
});

describe('message lookups take own properties only', () => {
  it('inherited names are unknown codes', () => {
    for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(uploadErrorMessage(code)).toBeNull();
    }
    expect(uploadErrorMessage('heic-single')).toBe(UPLOAD_ERROR_MESSAGES['heic-single']);
  });

  it('a too-tall refusal gets the crop copy, not the invalid fallback', () => {
    expect(uploadErrorMessage('too-tall')).toBe(
      'This photo is too tall and narrow for the site. Crop it and upload it again.',
    );
  });

  it('a server-supplied inherited code falls back to the invalid message', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'constructor', queueSlotsFree: 2 }, 422),
    ]);
    enqueueUploads([smallFile()], ADMIN);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'refused');
    expect(queueSnapshot().files[0]?.message).toBe(UPLOAD_ERROR_MESSAGES.invalid);
  });
});
