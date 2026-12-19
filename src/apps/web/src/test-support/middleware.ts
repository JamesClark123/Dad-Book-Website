/**
 * Runs a route middleware array the way React Router does — in order, each
 * wrapping the next, the innermost call producing the handler's response —
 * so guard/gate tests exercise the real composition from source.
 */

import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';
import type { MiddlewareFunction } from 'react-router';
import { RouterContextProvider } from 'react-router';
import { serverContext } from '../server/app-context.js';

export const contextFor = (
  client: DbClient,
  options: { readonly remoteAddress?: string; readonly nonce?: string } = {},
): RouterContextProvider => {
  const provider = new RouterContextProvider();
  provider.set(serverContext, {
    remoteAddress: options.remoteAddress ?? '203.0.113.9',
    nonce: options.nonce ?? 'test-nonce',
    client,
    // The pool is only touched by the upload routes, which build their own.
    pool: null as unknown as ImagePool,
  });
  return provider;
};

export const runMiddleware = async (
  fns: readonly MiddlewareFunction<Response>[],
  args: { readonly request: Request; readonly context: RouterContextProvider },
  handler: () => Promise<Response> | Response = () => new Response('handler', {}),
): Promise<Response> => {
  const run = async (index: number): Promise<Response> => {
    const fn = fns[index];
    if (fn === undefined) {
      return handler();
    }
    const result = await fn(
      {
        request: args.request,
        context: args.context,
        params: {},
        url: new URL(args.request.url),
        pattern: '',
      },
      () => run(index + 1),
    );
    return result instanceof Response ? result : run(index + 1);
  };
  return run(0);
};
