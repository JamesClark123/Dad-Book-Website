import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from 'react-router';
import { describe, expect, it } from 'vitest';
import { isSessionEndedError, withSessionEnded } from '../session-ended.js';

// What the single-fetch client throws for a non-encoded 4xx: the raw body text.
const thrown = (status: number, body: string) =>
  new ErrorResponseImpl(status, 'Unauthorized', body);

describe('isSessionEndedError', () => {
  it('recognizes the guards’ 401 and 403 JSON refusals', () => {
    expect(isSessionEndedError(thrown(401, '{"sessionEnded":true}'))).toBe(true);
    expect(isSessionEndedError(thrown(403, '{"sessionEnded":true}'))).toBe(true);
    expect(
      isSessionEndedError(new ErrorResponseImpl(401, 'x', { sessionEnded: true })),
    ).toBe(true);
  });

  it('ignores everything else', () => {
    expect(
      isSessionEndedError(thrown(403, '<!doctype html><h1>Request refused</h1>')),
    ).toBe(false);
    expect(isSessionEndedError(thrown(500, '{"sessionEnded":true}'))).toBe(false);
    expect(isSessionEndedError(thrown(401, '{"other":true}'))).toBe(false);
    expect(isSessionEndedError(thrown(401, 'null'))).toBe(false);
    expect(isSessionEndedError(new Error('boom'))).toBe(false);
  });
});

describe('withSessionEnded', () => {
  it('passes the server action’s data through', async () => {
    await expect(withSessionEnded(() => Promise.resolve({ ok: true }))).resolves.toEqual({
      ok: true,
    });
  });

  it('turns the session-ended refusal into 401 data (no revalidation)', async () => {
    const refusal = thrown(401, '{"sessionEnded":true}');
    const result = await withSessionEnded(() => Promise.reject(refusal));
    expect(result).toMatchObject({ data: { sessionEnded: true }, init: { status: 401 } });
  });

  it('rethrows anything else to the error boundary', async () => {
    const error = thrown(500, 'boom');
    await expect(withSessionEnded(() => Promise.reject(error))).rejects.toBe(error);
  });
});
