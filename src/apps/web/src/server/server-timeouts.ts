/**
 * HTTP server timeouts for running behind a reverse proxy (README
 * "Deployment notes"):
 * - `keepAliveTimeout` sits above the common 60 s upstream idle timeout, so
 *   the proxy closes an idle upstream socket before Node does (otherwise
 *   the proxy occasionally reuses a socket Node just closed → sporadic 502).
 * - `headersTimeout` must exceed `keepAliveTimeout` (Node's own rule).
 * - `requestTimeout` allows a 21 MB upload at ~36 KB/s even when the proxy
 *   streams request bodies instead of buffering them (nginx buffers by
 *   default, `proxy_request_buffering on`).
 */

import type { Server } from 'node:http';

export const KEEP_ALIVE_TIMEOUT_MS = 65_000;
export const HEADERS_TIMEOUT_MS = 66_000;
export const REQUEST_TIMEOUT_MS = 600_000;

export const applyServerTimeouts = (server: Server): void => {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;
};
