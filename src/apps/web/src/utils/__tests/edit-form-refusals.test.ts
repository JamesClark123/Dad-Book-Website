import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from 'react-router';
import { describe, expect, it } from 'vitest';
import {
  isStoreUnavailableError,
  SAVE_FAILED_MESSAGE,
  withEditFormRefusals,
} from '../edit-form-refusals.js';

const unavailable = (body: unknown, status = 503) =>
  new ErrorResponseImpl(status, 'Service Unavailable', body);

describe('isStoreUnavailableError', () => {
  it('recognizes the store-health 503, decoded or as raw JSON text', () => {
    expect(isStoreUnavailableError(unavailable({ storeUnavailable: true }))).toBe(true);
    expect(isStoreUnavailableError(unavailable('{"storeUnavailable":true}'))).toBe(true);
  });

  it('ignores other statuses, other bodies and plain errors', () => {
    expect(isStoreUnavailableError(unavailable({ storeUnavailable: true }, 500))).toBe(
      false,
    );
    expect(isStoreUnavailableError(unavailable({ other: true }))).toBe(false);
    expect(isStoreUnavailableError(unavailable('<h1>down</h1>'))).toBe(false);
    expect(isStoreUnavailableError(unavailable(null))).toBe(false);
    expect(isStoreUnavailableError(new Error('boom'))).toBe(false);
  });
});

describe('withEditFormRefusals', () => {
  it('passes the server action’s data through', async () => {
    const saved = { savedHashes: {} };
    await expect(withEditFormRefusals(() => Promise.resolve(saved))).resolves.toBe(saved);
  });

  it('turns the store-unavailable 503 into the form error with status 503', async () => {
    const result = await withEditFormRefusals(() =>
      Promise.reject(unavailable({ storeUnavailable: true })),
    );
    expect(result).toMatchObject({
      data: { errors: { form: SAVE_FAILED_MESSAGE } },
      init: { status: 503 },
    });
  });

  it('turns the session-ended refusal into 401 data', async () => {
    const refusal = new ErrorResponseImpl(401, 'Unauthorized', '{"sessionEnded":true}');
    const result = await withEditFormRefusals(() => Promise.reject(refusal));
    expect(result).toMatchObject({ data: { sessionEnded: true }, init: { status: 401 } });
  });

  it('rethrows anything else to the error boundary', async () => {
    const error = new ErrorResponseImpl(500, 'Internal', 'boom');
    await expect(withEditFormRefusals(() => Promise.reject(error))).rejects.toBe(error);
  });
});
