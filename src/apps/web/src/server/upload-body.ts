/**
 * The upload body reader (T051; contracts/http.md Request limits): parses
 * the multipart body with `@remix-run/multipart-parser`'s streaming API, so
 * the `photo` file part is piped chunk by chunk to the per-upload temp file
 * and is never held in memory. Non-file fields are counted and discarded
 * (16 KB each). Every parser limit maps to a fixed refusal code instead of
 * escaping as a 500. When the parser stops early it cancels the body; the
 * body is wrapped so that cancel drains the rest instead of destroying the
 * request, so the client receives the refusal rather than a reset. A body
 * the parser refuses without touching (not multipart, no boundary) is
 * cancelled, and so drained, the same way.
 *
 * The streaming API lives on the package's `/future` entry point, which may
 * change between releases; the dependency is pinned to an exact version.
 */

import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import {
  MaxFileSizeExceededError,
  MultipartParseError,
  type MultipartPart,
  parseMultipartRequest,
} from '@remix-run/multipart-parser/future';
import { MAX_UPLOAD_BYTES } from '@tms/images/limits';
import { DRAIN_MAX_BYTES, DRAIN_MAX_MS } from './request-limits.js';

/** contracts/http.md: 16 KB per non-file field. */
export const MAX_UPLOAD_FIELD_BYTES = 16 * 1024;

export const UPLOAD_PARSER_LIMITS = {
  maxFileSize: MAX_UPLOAD_BYTES,
  // One file plus a few small fields; anything more is not our uploader.
  maxParts: 8,
  // The file can't trip this before `maxFileSize` does (the parser checks
  // the part's size first), so crossing it means oversized non-file content.
  maxTotalSize: MAX_UPLOAD_BYTES + 64 * 1024,
  maxHeaderSize: 8 * 1024,
} as const;

export type UploadBodyOutcome =
  | { readonly kind: 'received' }
  | { readonly kind: 'refused'; readonly code: 'too-large' | 'invalid' };

const RECEIVED: UploadBodyOutcome = { kind: 'received' };
const INVALID: UploadBodyOutcome = { kind: 'refused', code: 'invalid' };
const TOO_LARGE: UploadBodyOutcome = { kind: 'refused', code: 'too-large' };

class FieldTooLargeError extends MultipartParseError {}

const writePartToFile = async (part: MultipartPart, path: string): Promise<void> => {
  await pipeline(
    Readable.fromWeb(part.body as NodeReadableStream<Uint8Array>),
    createWriteStream(path, { mode: 0o600 }),
  );
};

/** Reads (and drops) a non-file field, refusing one over the field cap. */
const discardField = async (part: MultipartPart): Promise<void> => {
  let size = 0;
  for await (const chunk of part) {
    size += chunk.length;
    if (size > MAX_UPLOAD_FIELD_BYTES) {
      throw new FieldTooLargeError('a non-file field exceeds 16 KB');
    }
  }
};

/** Parser limits and malformed bodies → a fixed code; anything else (a
 * client disconnect, a disk error) is not a refusal and propagates. */
export const refusalForParseError = (error: unknown): UploadBodyOutcome | null => {
  if (error instanceof MaxFileSizeExceededError) {
    return TOO_LARGE;
  }
  // MaxParts / MaxTotalSize / MaxHeaderSize, a field over its cap, a bad
  // boundary, a non-multipart body: the request isn't a readable upload.
  if (error instanceof MultipartParseError) {
    return INVALID;
  }
  return null;
};

type BodyReader = ReadableStreamDefaultReader<Uint8Array>;

/** One read, or null once `deadline` (epoch ms) has passed without one. */
const readBefore = async (
  reader: BodyReader,
  deadline: number,
): Promise<ReadableStreamReadResult<Uint8Array> | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([reader.read(), timedOut]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Reads and discards the rest of a refused body within the byte and time
 * budget, as `drainRefusedBody` does for an early 413; only past the
 * budget is the source cancelled. A source error (the client went away)
 * just ends the drain.
 */
export const drainThenCancel = async (
  reader: BodyReader,
  maxBytes: number,
  maxMs: number,
): Promise<void> => {
  const deadline = Date.now() + maxMs;
  let drained = 0;
  try {
    while (drained <= maxBytes) {
      const result = await readBefore(reader, deadline);
      if (result?.done === true) {
        return;
      }
      if (result === null) {
        break;
      }
      drained += result.value.byteLength;
    }
  } catch {
    return;
  }
  await reader.cancel().catch(() => undefined);
};

const pullInto = async (
  reader: BodyReader,
  controller: ReadableStreamDefaultController<Uint8Array>,
): Promise<void> => {
  const { done, value } = await reader.read();
  if (done) {
    controller.close();
    return;
  }
  controller.enqueue(value);
};

/**
 * `source` behind a stream whose `cancel` DRAINS the source (in the
 * background, within the budget) instead of cancelling it. The parser
 * cancels the body whenever it stops early (a file over 20 MB, a second
 * file, a malformed part), and cancelling `@react-router/express`'s body
 * stream calls `req.destroy()`: the socket would die with unread data
 * (an RST) before the 422/303 refusal is written.
 */
export const drainingOnCancel = (
  source: ReadableStream<Uint8Array>,
  maxBytes: number = DRAIN_MAX_BYTES,
  maxMs: number = DRAIN_MAX_MS,
): ReadableStream<Uint8Array> => {
  const reader = source.getReader();
  return new ReadableStream<Uint8Array>(
    {
      pull: (controller) => pullInto(reader, controller),
      cancel: () => {
        void drainThenCancel(reader, maxBytes, maxMs);
      },
    },
    { highWaterMark: 0 },
  );
};

/** `request` with its body behind `drainingOnCancel`. */
const withDrainingBody = (request: Request): Request =>
  request.body === null
    ? request
    : new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: drainingOnCancel(request.body),
        duplex: 'half',
      } as RequestInit);

const readPartsOf = async (request: Request, inputPath: string): Promise<boolean> => {
  let received = false;
  const parts = parseMultipartRequest(request, UPLOAD_PARSER_LIMITS);
  for await (const part of parts) {
    if (!part.isFile) {
      await discardField(part);
      continue;
    }
    if (received || part.name !== 'photo') {
      return false; // one file, and only in the `photo` field (maxFiles 1)
    }
    received = true;
    await writePartToFile(part, inputPath);
  }
  return received;
};

/**
 * Drains a body the parser never touched. It refuses a non-multipart
 * `Content-Type` or a missing boundary before reading or cancelling the
 * body, so no drain would start and the socket would sit with unread data
 * until the keep-alive timeout reset it. Cancelling the (unlocked) wrapper
 * starts `drainingOnCancel`'s drain; a body the parser read or cancelled
 * is locked or closed, and this does nothing.
 */
const drainIfUntouched = (wrapped: Request): void => {
  if (wrapped.body !== null && !wrapped.body.locked) {
    void wrapped.body.cancel().catch(() => undefined);
  }
};

const readParts = async (request: Request, inputPath: string): Promise<boolean> => {
  const wrapped = withDrainingBody(request);
  try {
    return await readPartsOf(wrapped, inputPath);
  } finally {
    drainIfUntouched(wrapped);
  }
};

/** Streams the upload's `photo` part to `inputPath`. */
export const receiveUploadBody = async (
  request: Request,
  inputPath: string,
): Promise<UploadBodyOutcome> => {
  try {
    return (await readParts(request, inputPath)) ? RECEIVED : INVALID;
  } catch (error) {
    const refusal = refusalForParseError(error);
    if (refusal === null) {
      throw error;
    }
    return refusal;
  }
};
