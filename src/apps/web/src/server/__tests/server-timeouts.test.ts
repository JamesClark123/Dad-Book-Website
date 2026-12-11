import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  applyServerTimeouts,
  HEADERS_TIMEOUT_MS,
  KEEP_ALIVE_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
} from '../server-timeouts.js';

describe('server timeouts behind a reverse proxy', () => {
  it('keep-alive outlasts a 60 s proxy idle timeout, headers outlast keep-alive', () => {
    const server = createServer();
    applyServerTimeouts(server);
    expect(server.keepAliveTimeout).toBe(KEEP_ALIVE_TIMEOUT_MS);
    expect(server.keepAliveTimeout).toBeGreaterThan(60_000);
    expect(server.headersTimeout).toBe(HEADERS_TIMEOUT_MS);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
    expect(server.requestTimeout).toBe(REQUEST_TIMEOUT_MS);
  });

  it('the request timeout allows 21 MB at a slow ~36 KB/s', () => {
    const seconds = (21 * 1024 * 1024) / (36 * 1024);
    expect(REQUEST_TIMEOUT_MS / 1000).toBeGreaterThan(seconds);
  });
});
