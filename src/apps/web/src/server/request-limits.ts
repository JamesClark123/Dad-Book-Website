/**
 * Request-body limits (T023a; contracts/http.md Request limits), enforced
 * before React Router sees the request. The 21 MB upload allowance is keyed
 * on the NORMALIZED path (lower-cased, percent-decoded, query dropped, one
 * trailing `.data` and trailing slashes stripped); everything the
 * normalization misses fails safe with the 256 KB cap, including a path
 * whose percent-escapes don't decode. A declared `Content-Length` over the
 * cap gets 413 at once, and the body is then drained and discarded (up to
 * `DRAIN_MAX_BYTES` / `DRAIN_MAX_MS`) so the connection ends cleanly and
 * the browser can show the 413 page: closing a socket with unread data
 * sends a TCP RST, which browsers report as "connection reset" (FR-016b).
 * Chunked bodies are counted as they stream and aborted the moment the cap
 * is crossed (React Router is already reading them, so they can't linger).
 */

import type { NextFunction, Request as ExpressRequest, Response } from 'express';

export const UPLOAD_BODY_LIMIT = 21 * 1024 * 1024;
export const DEFAULT_BODY_LIMIT = 256 * 1024;
export const UPLOAD_PATH = '/admin/photos/upload';
/** How much of a refused body is read and discarded before giving up. */
export const DRAIN_MAX_BYTES = 32 * 1024 * 1024;
export const DRAIN_MAX_MS = 30_000;

/** Lower-case, percent-decode, drop query, strip one `.data`, strip
 * trailing slashes; null when the escapes don't decode (fails safe). */
export const normalizePath = (rawUrl: string): string | null => {
  const withoutQuery = rawUrl.split('?', 1)[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    return null;
  }
  let path = decoded.toLowerCase();
  if (path.endsWith('.data')) {
    path = path.slice(0, -'.data'.length);
  }
  while (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  return path;
};

export const bodyLimitFor = (method: string, rawUrl: string): number =>
  method === 'POST' && normalizePath(rawUrl) === UPLOAD_PATH
    ? UPLOAD_BODY_LIMIT
    : DEFAULT_BODY_LIMIT;

/** The upload path's 413 is a small HTML page stating the 20 MB limit
 * (FR-016b); other paths get plain text. */
export const send413 = (res: Response, isUploadPath: boolean): void => {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (isUploadPath) {
    res
      .status(413)
      .type('html')
      .send(
        '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
          '<title>Photo too large</title></head><body>' +
          '<h1>Photo too large</h1>' +
          '<p>This photo is larger than 20 MB, which is the maximum the site accepts. ' +
          'Export a smaller copy and upload that instead.</p>' +
          '<p><a href="/admin/photos">Back to the photo library</a></p>' +
          '</body></html>',
      );
    return;
  }
  res.status(413).type('text').send('Payload Too Large');
};

/**
 * After an early 413: read and discard the rest of the body so the socket
 * has no unread data when it closes, within a byte and time budget. Past
 * the budget the request is destroyed (an RST, but only for huge or very
 * slow bodies).
 */
export const drainRefusedBody = (
  req: ExpressRequest,
  maxBytes: number = DRAIN_MAX_BYTES,
  maxMs: number = DRAIN_MAX_MS,
): void => {
  let drained = 0;
  const timer = setTimeout(() => req.destroy(), maxMs);
  timer.unref();
  req.on('data', (chunk: Buffer) => {
    drained += chunk.length;
    if (drained > maxBytes) {
      req.destroy();
    }
  });
  req.once('end', () => clearTimeout(timer));
  req.once('close', () => clearTimeout(timer));
  req.resume();
};

/**
 * Express middleware: refuses oversize declared lengths at once and aborts
 * chunked bodies at the cap by observing the request's own 'data' events
 * through an emit tap (the stream is not consumed — React Router still
 * reads it downstream).
 */
export const bodyLimitMiddleware = (
  req: ExpressRequest,
  res: Response,
  next: NextFunction,
): void => {
  const cap = bodyLimitFor(req.method, req.url);
  const isUploadPath = cap === UPLOAD_BODY_LIMIT;
  const declared = req.headers['content-length'];
  if (declared !== undefined) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > cap) {
      send413(res, isUploadPath);
      drainRefusedBody(req);
      return;
    }
  }
  let seen = 0;
  let aborted = false;
  const originalEmit = req.emit.bind(req) as (...args: unknown[]) => boolean;
  req.emit = ((event: string | symbol, ...args: unknown[]): boolean => {
    if (event === 'data' && !aborted) {
      const chunk = args[0] as { length?: number };
      seen += typeof chunk?.length === 'number' ? chunk.length : 0;
      if (seen > cap) {
        aborted = true;
        send413(res, isUploadPath);
        req.destroy();
        return false;
      }
    }
    return originalEmit(event, ...args);
  }) as typeof req.emit;
  next();
};
