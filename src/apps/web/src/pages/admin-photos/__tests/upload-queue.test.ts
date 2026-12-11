import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_CHANGED_NOTICE,
  EMPTY_QUEUE_SNAPSHOT,
  getOrCreateUploadQueueStore,
  getServerSnapshot,
  getUploadQueueStore,
  pauseVisibleFor,
  queueSnapshot,
  resetUploadQueueStore,
  setQueueTimingForTests,
  UPLOAD_ERROR_MESSAGES,
} from '../upload-queue.js';

const ADMIN_A = 'admin-a';
const ADMIN_B = 'admin-b';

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

/** A scripted fetch: each call consumes the next step; extras repeat the last. */
const scriptFetch = (
  steps: FetchStep[],
): { calls: { url: string; init?: RequestInit }[] } => {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const step = steps.length > 0 ? (steps.shift() as FetchStep) : null;
    if (step === null) {
      return Promise.resolve(slotFree());
    }
    return step(input, init);
  });
  return { calls };
};

const waitUntil = async (predicate: () => boolean, timeoutMs = 3_000): Promise<void> => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitUntil timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

beforeEach(() => {
  resetUploadQueueStore();
  setQueueTimingForTests({ slotCheckMs: 10, busyVisibleLimitMs: 100, sleepStepMs: 2 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the upload queue store (T051)', () => {
  it('importing the module has no side effects; the server snapshot is empty', () => {
    expect(getUploadQueueStore()).toBeNull();
    expect(queueSnapshot()).toEqual(EMPTY_QUEUE_SNAPSHOT);
    expect(getServerSnapshot()).toEqual(EMPTY_QUEUE_SNAPSHOT);
  });

  it('refuses a > 20 MB file before any request is sent (FR-016b)', async () => {
    const { calls } = scriptFetch([]);
    const big = new File([new Uint8Array(1)], 'huge.jpg');
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
    getOrCreateUploadQueueStore().enqueue([big], ADMIN_A);
    await waitUntil(() => queueSnapshot().files.length === 1);
    expect(queueSnapshot().files[0]).toMatchObject({
      state: 'refused',
      message: UPLOAD_ERROR_MESSAGES['too-large'],
    });
    expect(calls.length).toBe(0);
  });

  it('checks for a slot, uploads with the enqueuing id, and settles done', async () => {
    const { calls } = scriptFetch([async () => slotFree(1), async () => accepted()]);
    const settled = vi.fn();
    const store = getOrCreateUploadQueueStore();
    store.onSettled(settled);
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    expect(settled).toHaveBeenCalled();
    const upload = calls.find((call) => call.init?.method === 'POST');
    const headers = upload?.init?.headers as Record<string, string>;
    expect(headers['X-Upload-Account']).toBe(ADMIN_A);
    expect(headers['X-Requested-With']).toBe('tms-uploader');
  });

  it('sends nothing while the freshest queueSlotsFree is 0, then sends on a free slot', async () => {
    const { calls } = scriptFetch([
      async () => slotFree(0),
      async () => slotFree(0),
      async () => slotFree(1),
      async () => accepted(),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    const posts = calls.filter((call) => call.init?.method === 'POST');
    expect(posts.length).toBe(1);
    expect(calls.length).toBeGreaterThanOrEqual(4);
  });

  it('a busy 503 waits and resends — no error, and the busy message only after the visible limit', async () => {
    const { calls } = scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'busy', retryAfterSeconds: 0.02 }, 503),
      async () => slotFree(1),
      async () => accepted(),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done', 5_000);
    expect(queueSnapshot().files[0]?.message).toBeNull();
    expect(calls.filter((call) => call.init?.method === 'POST').length).toBe(2);
  });

  it('a 401 upload pauses with the session message and Resume re-sends that file', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => new Response('denied', { status: 401 }),
      async () => slotFree(1),
      async () => accepted(),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('session');
    expect(queueSnapshot().files[0]?.state).toBe('waiting'); // back in Resume's set
    store.resume();
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
  });

  it('a network failure marks the file "may already be uploaded" and Resume does NOT resend it', async () => {
    const { calls } = scriptFetch([
      async () => slotFree(1),
      async () => Promise.reject(new TypeError('network down')),
      async () => slotFree(1),
      async () => accepted(),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile('a.jpg'), smallFile('b.jpg')], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('network');
    expect(queueSnapshot().files.map((entry) => entry.state)).toEqual([
      'maybe-uploaded',
      'waiting',
    ]);
    store.resume();
    // Resume sends b only: a's outcome is unknown, so it is never re-sent.
    await waitUntil(() => queueSnapshot().files[1]?.state === 'done');
    expect(calls.filter((call) => call.init?.method === 'POST').length).toBe(2);
    expect(queueSnapshot().files[0]?.state).toBe('maybe-uploaded');
    expect(queueSnapshot().paused).toBe(false);
  });

  it('a network failure on the last file leaves no pause: Resume would have nothing to send', async () => {
    const { calls } = scriptFetch([
      async () => slotFree(1),
      async () => Promise.reject(new TypeError('network down')),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'maybe-uploaded');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(queueSnapshot().paused).toBe(false);
    expect(pauseVisibleFor(queueSnapshot(), ADMIN_A)).toBe(false);
    expect(calls.length).toBe(2);
  });

  it('a non-JSON 502 pauses as network, never as busy or a size error', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => new Response('<html>bad gateway</html>', { status: 502 }),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile(), smallFile('b.jpg')], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('network');
    expect(queueSnapshot().files[0]?.state).toBe('maybe-uploaded');
  });

  it('account-changed clears the queue with the notice and sends nothing more', async () => {
    const { calls } = scriptFetch([
      async () => json({ ok: false, code: 'account-changed' }, 409),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile(), smallFile('b.jpg')], ADMIN_A);
    await waitUntil(() => queueSnapshot().notice !== null);
    expect(queueSnapshot().notice).toBe(ACCOUNT_CHANGED_NOTICE);
    expect(queueSnapshot().files).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls.filter((call) => call.init?.method === 'POST').length).toBe(0);
  });

  it('an unavailable 503 slot check pauses (parsed, not a crash) and does not auto-retry', async () => {
    const { calls } = scriptFetch([
      async () => json({ ok: false, code: 'unavailable' }, 503),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('unavailable');
    const count = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.length).toBe(count);
  });

  it('refusal codes map to their fixed messages', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'heic-single', queueSlotsFree: 3 }, 422),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'refused');
    expect(queueSnapshot().files[0]?.message).toBe(UPLOAD_ERROR_MESSAGES['heic-single']);
  });
});

describe('pauseVisibleFor ↔ observeAdmin (T051 notes (a)/(f))', () => {
  it('no store: nothing is visible', () => {
    expect(pauseVisibleFor(EMPTY_QUEUE_SNAPSHOT, ADMIN_A)).toBe(false);
  });

  const pausedStore = async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => new Response('denied', { status: 401 }),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    return store;
  };

  /** A's only file failed on the network: settled, so nothing is paused. */
  const drainedStore = async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => Promise.reject(new TypeError('down')),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'maybe-uploaded');
    return store;
  };

  /** The table: pauseVisibleFor(snapshot, id) must equal "still paused
   * after observeAdmin(id)", so a predicate that hides the pause whenever
   * the id differs fails. */
  it('recorded id: visible, and observeAdmin keeps the pause', async () => {
    const store = await pausedStore();
    expect(pauseVisibleFor(queueSnapshot(), ADMIN_A)).toBe(true);
    store.observeAdmin(ADMIN_A);
    expect(queueSnapshot().paused).toBe(true);
  });

  it("a different id with A's file in Resume's set: visible, observeAdmin a no-op", async () => {
    const store = await pausedStore();
    expect(pauseVisibleFor(queueSnapshot(), ADMIN_B)).toBe(true);
    store.observeAdmin(ADMIN_B);
    expect(queueSnapshot().paused).toBe(true);
    expect(queueSnapshot().accountId).toBe(ADMIN_A);
  });

  it("a different id with the batch drained: nothing shown, and observeAdmin drops A's entries", async () => {
    const store = await drainedStore();
    expect(pauseVisibleFor(queueSnapshot(), ADMIN_B)).toBe(false);
    store.observeAdmin(ADMIN_B);
    expect(queueSnapshot().paused).toBe(false);
    expect(queueSnapshot().accountId).toBe(ADMIN_B);
    expect(queueSnapshot().files).toEqual([]);
  });

  it("an enqueue by B into a drained store drops A's entries and sends; A again changes nothing", async () => {
    const store = await drainedStore();
    // A again: settled entries and their messages stay.
    store.enqueue([], ADMIN_A);
    expect(queueSnapshot().files.length).toBe(1);
    // B: A's entries go; B's file sends from the slot check.
    vi.unstubAllGlobals();
    scriptFetch([async () => slotFree(1), async () => accepted()]);
    store.enqueue([smallFile('b.jpg')], ADMIN_B);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    expect(queueSnapshot().files.length).toBe(1);
    expect(queueSnapshot().accountId).toBe(ADMIN_B);
  });

  it('Resume on a store that is not paused sends no request', async () => {
    const store = await drainedStore();
    vi.unstubAllGlobals();
    const { calls } = scriptFetch([]);
    const before = queueSnapshot();
    store.resume();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(queueSnapshot()).toBe(before);
    expect(calls.length).toBe(0);
  });

  it('the sign-in page pause stops the next send and keeps the in-flight result rules', async () => {
    let releaseUpload: (response: Response) => void = () => undefined;
    const { calls } = scriptFetch([
      async () => slotFree(1),
      () =>
        new Promise<Response>((resolve) => {
          releaseUpload = resolve;
        }),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile(), smallFile('b.jpg')], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'uploading');
    store.pauseForSignIn();
    expect(queueSnapshot().paused).toBe(true);
    expect(queueSnapshot().pauseKind).toBe('session');
    // The in-flight result still applies; the next file is not sent.
    releaseUpload(accepted());
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls.filter((call) => call.init?.method === 'POST').length).toBe(1);
    expect(queueSnapshot().files[1]?.state).toBe('waiting');
  });

  it('the sign-in page does not pause a store with nothing left to send', async () => {
    scriptFetch([async () => slotFree(1), async () => accepted()]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
    store.pauseForSignIn();
    expect(queueSnapshot().paused).toBe(false);
  });
});

describe('remaining contract edges', () => {
  it('a 413 maps to the 20 MB message (handled by status, not JSON)', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => new Response('<html>too large</html>', { status: 413 }),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'refused');
    expect(queueSnapshot().files[0]?.message).toBe(UPLOAD_ERROR_MESSAGES['too-large']);
    expect(queueSnapshot().paused).toBe(false);
  });

  it('a refusal without a known code falls back to the invalid message', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'something-new', queueSlotsFree: 2 }, 422),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'refused');
    expect(queueSnapshot().files[0]?.message).toBe(UPLOAD_ERROR_MESSAGES.invalid);
  });

  it('a 401 slot check pauses with the session message', async () => {
    scriptFetch([async () => new Response('denied', { status: 401 })]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('session');
    expect(queueSnapshot().files[0]?.state).toBe('waiting');
  });

  it('a slot-check network failure pauses as network', async () => {
    scriptFetch([async () => Promise.reject(new TypeError('down'))]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('network');
  });

  it('a non-JSON slot check pauses as network', async () => {
    scriptFetch([async () => new Response('<html>proxy</html>', { status: 200 })]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('network');
  });

  it('clearing (sign-out) aborts the in-flight upload and a late response changes nothing', async () => {
    let releaseUpload: (response: Response) => void = () => undefined;
    scriptFetch([
      async () => slotFree(1),
      (_input, init) =>
        new Promise<Response>((resolve, reject) => {
          releaseUpload = resolve;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().files[0]?.state === 'uploading');
    store.clear(null);
    expect(queueSnapshot().files).toEqual([]);
    releaseUpload(accepted());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(queueSnapshot().files).toEqual([]);
    expect(queueSnapshot().paused).toBe(false);
  });

  it('waitingCount counts unsent and in-flight files only', async () => {
    scriptFetch([async () => slotFree(0)]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile(), smallFile('b.jpg')], ADMIN_A);
    await waitUntil(() => queueSnapshot().busyWaiting);
    expect(store.waitingCount()).toBe(2);
  });
});

describe('account-changed on the upload POST itself', () => {
  it('clears the queue with the notice even mid-send', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'account-changed' }, 409),
    ]);
    getOrCreateUploadQueueStore().enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().notice !== null);
    expect(queueSnapshot().files).toEqual([]);
  });
});

describe('unavailable on the upload POST itself', () => {
  it('pauses for Resume and the in-flight file is re-sent (refused before the body)', async () => {
    scriptFetch([
      async () => slotFree(1),
      async () => json({ ok: false, code: 'unavailable' }, 503),
      async () => slotFree(1),
      async () => accepted(),
    ]);
    const store = getOrCreateUploadQueueStore();
    store.enqueue([smallFile()], ADMIN_A);
    await waitUntil(() => queueSnapshot().paused);
    expect(queueSnapshot().pauseKind).toBe('unavailable');
    expect(queueSnapshot().files[0]?.state).toBe('waiting');
    store.resume();
    await waitUntil(() => queueSnapshot().files[0]?.state === 'done');
  });
});
