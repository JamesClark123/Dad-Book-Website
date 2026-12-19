/**
 * Server entry for document requests only (research R17): streams the SSR
 * render with the per-request nonce on every framework-emitted inline
 * script, and sets ONLY the CSP header — the other security headers come
 * from the Express middleware in `server/main.ts`, so no header is set
 * twice. A hung render is aborted just past `streamTimeout`; the backstop
 * stays armed until the BODY finishes (or the shell fails), not merely
 * until the shell is ready, so a stall after the shell is still aborted.
 */

import { PassThrough } from 'node:stream';
import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import type { RenderToPipeableStreamOptions } from 'react-dom/server';
import { renderToPipeableStream } from 'react-dom/server';
import type { EntryContext, RouterContextProvider } from 'react-router';
import { ServerRouter } from 'react-router';
import { NonceContext } from './nonce-context.js';
import { getServer } from './server/app-context.js';
import { cspFor } from './server/csp.js';

// dist/main.js is bundled SEPARATELY from this vite server build, so a
// context key it created would be a different instance from the one the
// route middleware reads. The runtime entry therefore uses THIS build's
// instance, re-exported here (server/main.ts).
export { serverContext } from './server/app-context.js';

export const streamTimeout = 10_000;

/** The response body; `onFinished` runs once everything was written. */
export const bodyThatSignalsEnd = (onFinished: () => void): PassThrough =>
  new PassThrough({
    final(callback) {
      onFinished();
      callback();
    },
  });

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const { nonce } = getServer(loadContext);
    responseHeaders.set('Content-Security-Policy', cspFor(nonce));
    let statusCode = responseStatusCode;
    let shellRendered = false;
    const userAgent = request.headers.get('user-agent');
    const readyOption: keyof RenderToPipeableStreamOptions =
      userAgent !== null && isbot(userAgent) ? 'onAllReady' : 'onShellReady';
    let abortTimer: ReturnType<typeof setTimeout> | undefined;
    const { pipe, abort } = renderToPipeableStream(
      <NonceContext.Provider value={nonce}>
        <ServerRouter context={routerContext} url={request.url} nonce={nonce} />
      </NonceContext.Provider>,
      {
        nonce,
        [readyOption]() {
          shellRendered = true;
          const body = bodyThatSignalsEnd(() => clearTimeout(abortTimer));
          const stream = createReadableStreamFromReadable(body);
          responseHeaders.set('Content-Type', 'text/html');
          resolve(new Response(stream, { headers: responseHeaders, status: statusCode }));
          pipe(body);
        },
        onShellError(error: unknown) {
          clearTimeout(abortTimer);
          reject(error);
        },
        onError(error: unknown) {
          statusCode = 500;
          // Errors after the shell rendered stream a client-side boundary;
          // log them so they are not silent.
          if (shellRendered) {
            console.error(error);
          }
        },
      },
    );
    // Abort hung renders just past the streaming timeout.
    abortTimer = setTimeout(abort, streamTimeout + 1_000);
  });
}
