import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SAVE_FAILED_MESSAGE } from '../../utils/edit-form-refusals.js';
import { clientAction as authorClientAction } from '../admin.author.js';
import { clientAction as bookClientAction } from '../admin.book.js';
import { clientAction as siteClientAction } from '../admin.site.js';

type ClientActionArgs = Parameters<typeof bookClientAction>[0];

const withServerAction = (serverAction: () => Promise<unknown>): ClientActionArgs =>
  ({ serverAction }) as unknown as ClientActionArgs;

const routes = [
  ['book', bookClientAction],
  ['author', authorClientAction],
  ['site', siteClientAction],
] as const;

describe('content edit routes: session-ended and store-unavailable refusals stay inline', () => {
  for (const [name, clientAction] of routes) {
    it(`${name}: a 401 { sessionEnded } and a 503 { storeUnavailable } become action data; other results pass through`, async () => {
      const refusal = new ErrorResponseImpl(401, 'Unauthorized', '{"sessionEnded":true}');
      const ended = await clientAction(withServerAction(() => Promise.reject(refusal)));
      expect(ended).toMatchObject({
        data: { sessionEnded: true },
        init: { status: 401 },
      });

      const saved = { errors: {}, savedHashes: {} };
      expect(await clientAction(withServerAction(() => Promise.resolve(saved)))).toBe(
        saved,
      );

      // storeHealthMiddleware's 503 for the action: nothing was written, and
      // the form shows the save error instead of the temporary-error page.
      const unavailable = new ErrorResponseImpl(503, 'Service Unavailable', {
        storeUnavailable: true,
      });
      const down = await clientAction(
        withServerAction(() => Promise.reject(unavailable)),
      );
      expect(down).toMatchObject({
        data: { errors: { form: SAVE_FAILED_MESSAGE } },
        init: { status: 503 },
      });

      const crash = new Error('boom');
      await expect(
        clientAction(withServerAction(() => Promise.reject(crash))),
      ).rejects.toBe(crash);
    });
  }
});
