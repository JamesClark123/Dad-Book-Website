import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_FAILED_MESSAGE,
  NETWORK_ACTION_MESSAGE,
  photoActionOutcome,
  postPhotoAction,
  SESSION_ENDED_ACTION_MESSAGE,
  STORE_UNAVAILABLE_ACTION_MESSAGE,
} from '../photo-action-request.js';

const html = (status: number): Response =>
  new Response('<!doctype html><p>nope</p>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('photoActionOutcome', () => {
  it('passes the action’s own JSON through', async () => {
    expect(await photoActionOutcome(Response.json({ ok: true }))).toEqual({ ok: true });
    expect(
      await photoActionOutcome(
        Response.json({ ok: false, message: 'In use as the cover.' }),
      ),
    ).toEqual({ ok: false, message: 'In use as the cover.' });
  });

  it('only a 401/403 JSON sessionEnded is the session message', async () => {
    for (const status of [401, 403]) {
      expect(
        await photoActionOutcome(Response.json({ sessionEnded: true }, { status })),
      ).toEqual({ ok: false, message: SESSION_ENDED_ACTION_MESSAGE });
    }
    // The CSRF origin refusal is an HTML 403: not a session problem.
    expect(await photoActionOutcome(html(403))).toEqual({
      ok: false,
      message: ACTION_FAILED_MESSAGE,
    });
  });

  it('a 503 is the store being unavailable, whatever its body', async () => {
    expect(await photoActionOutcome(html(503))).toEqual({
      ok: false,
      message: STORE_UNAVAILABLE_ACTION_MESSAGE,
    });
  });

  it('anything else outside the contract is the generic failure', async () => {
    for (const response of [
      html(500),
      html(200),
      Response.json({ unexpected: true }),
      Response.json({ ok: true }, { status: 500 }),
      new Response(null, { status: 302 }),
    ]) {
      expect(await photoActionOutcome(response)).toEqual({
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
    }
  });
});

describe('postPhotoAction', () => {
  it('posts the fields as a form, without following redirects', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await postPhotoAction('p-1', { intent: 'alt-text', altText: 'Hi' })).toEqual({
      ok: true,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/admin/photos/p-1');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect((init.body as FormData).get('altText')).toBe('Hi');
  });

  it('a network failure says the server could not be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    expect(await postPhotoAction('p-1', { intent: 'remove' })).toEqual({
      ok: false,
      message: NETWORK_ACTION_MESSAGE,
    });
  });
});
