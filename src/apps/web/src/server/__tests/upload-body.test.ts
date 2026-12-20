/**
 * The streaming upload body reader (contracts/http.md Request limits): the
 * file part goes to disk, and every parser limit is a fixed refusal code,
 * never a 500.
 */

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_UPLOAD_BYTES } from '@tms/images/limits';
import { describe, expect, it, vi } from 'vitest';
import {
  drainingOnCancel,
  drainThenCancel,
  MAX_UPLOAD_FIELD_BYTES,
  receiveUploadBody,
  refusalForParseError,
} from '../upload-body.js';

const BOUNDARY = 'tms-test-boundary';
const encoder = new TextEncoder();

interface Part {
  readonly name: string;
  readonly filename?: string;
  readonly body: Uint8Array | string;
  readonly extraHeader?: string;
}

const partBytes = (part: Part): Uint8Array[] => {
  const disposition =
    part.filename === undefined
      ? `form-data; name="${part.name}"`
      : `form-data; name="${part.name}"; filename="${part.filename}"`;
  const head =
    `--${BOUNDARY}\r\nContent-Disposition: ${disposition}\r\n` +
    (part.filename === undefined ? '' : 'Content-Type: image/jpeg\r\n') +
    (part.extraHeader ?? '') +
    '\r\n';
  const body = typeof part.body === 'string' ? encoder.encode(part.body) : part.body;
  return [encoder.encode(head), body, encoder.encode('\r\n')];
};

const multipartRequest = (parts: readonly Part[]): Request => {
  const chunks = [...parts.flatMap(partBytes), encoder.encode(`--${BOUNDARY}--\r\n`)];
  return new Request('http://x/admin/photos/upload', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${BOUNDARY}` },
    body: new Blob(chunks as BlobPart[]),
  });
};

const tempPath = (): string =>
  join(mkdtempSync(join(tmpdir(), 'tms-upload-body-')), 'input');

const photo = (bytes: Uint8Array): Part => ({
  name: 'photo',
  filename: 'p.jpg',
  body: bytes,
});

describe('receiveUploadBody', () => {
  it('streams the photo part to the file and drops small fields', async () => {
    const path = tempPath();
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const outcome = await receiveUploadBody(
      multipartRequest([{ name: 'note', body: 'hello' }, photo(bytes)]),
      path,
    );
    expect(outcome).toEqual({ kind: 'received' });
    expect(new Uint8Array(readFileSync(path))).toEqual(bytes);
  });

  it('no photo part, a photo that is not a file, or a file in another field → invalid', async () => {
    for (const parts of [
      [{ name: 'note', body: 'hello' }],
      [{ name: 'photo', body: 'not a file' }],
      [{ name: 'other', filename: 'x.jpg', body: 'x' }],
    ]) {
      expect(await receiveUploadBody(multipartRequest(parts), tempPath())).toEqual({
        kind: 'refused',
        code: 'invalid',
      });
    }
  });

  it('a second file (maxFiles 1) → invalid', async () => {
    const two = multipartRequest([photo(new Uint8Array(4)), photo(new Uint8Array(4))]);
    expect(await receiveUploadBody(two, tempPath())).toEqual({
      kind: 'refused',
      code: 'invalid',
    });
  });

  it('a file over 20 MB → too-large', async () => {
    const big = multipartRequest([photo(new Uint8Array(MAX_UPLOAD_BYTES + 1))]);
    expect(await receiveUploadBody(big, tempPath())).toEqual({
      kind: 'refused',
      code: 'too-large',
    });
  });

  it('more than 8 parts (MaxPartsExceeded) → invalid', async () => {
    const fields = Array.from({ length: 9 }, (_, index) => ({
      name: `f${index}`,
      body: 'x',
    }));
    expect(await receiveUploadBody(multipartRequest(fields), tempPath())).toEqual({
      kind: 'refused',
      code: 'invalid',
    });
  });

  it('a non-file field over 16 KB → invalid', async () => {
    const field = { name: 'note', body: 'x'.repeat(MAX_UPLOAD_FIELD_BYTES + 1) };
    expect(
      await receiveUploadBody(
        multipartRequest([field, photo(new Uint8Array(4))]),
        tempPath(),
      ),
    ).toEqual({ kind: 'refused', code: 'invalid' });
  });

  it('a 20 MB photo plus fields over the total (MaxTotalSizeExceeded) → invalid', async () => {
    const fields = Array.from({ length: 5 }, (_, index) => ({
      name: `f${index}`,
      body: 'x'.repeat(MAX_UPLOAD_FIELD_BYTES),
    }));
    const request = multipartRequest([
      ...fields,
      photo(new Uint8Array(MAX_UPLOAD_BYTES)),
    ]);
    expect(await receiveUploadBody(request, tempPath())).toEqual({
      kind: 'refused',
      code: 'invalid',
    });
  });

  it('a part header over 8 KB (MaxHeaderSizeExceeded) → invalid', async () => {
    const part = {
      ...photo(new Uint8Array(4)),
      extraHeader: `X-Padding: ${'y'.repeat(9 * 1024)}\r\n`,
    };
    expect(await receiveUploadBody(multipartRequest([part]), tempPath())).toEqual({
      kind: 'refused',
      code: 'invalid',
    });
  });

  it('a body that is not multipart → invalid', async () => {
    const request = new Request('http://x/admin/photos/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'photo=x',
    });
    expect(await receiveUploadBody(request, tempPath())).toEqual({
      kind: 'refused',
      code: 'invalid',
    });
  });

  it('a failure that is not a parse error (e.g. the disk) is not a refusal', async () => {
    const missingDir = join(tmpdir(), 'tms-no-such-dir', 'nested', 'input');
    await expect(
      receiveUploadBody(multipartRequest([photo(new Uint8Array(4))]), missingDir),
    ).rejects.toThrow();
    expect(refusalForParseError(new Error('disk full'))).toBeNull();
  });
});

interface Source {
  readonly stream: ReadableStream<Uint8Array>;
  readonly pulled: () => number;
  readonly cancelled: () => boolean;
}

/** A source of `chunks` 1 KB chunks; then it ends, errors, or stalls. */
const source = (chunks: number, then: 'end' | 'error' | 'stall'): Source => {
  let pulled = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        if (pulled < chunks) {
          pulled += 1;
          controller.enqueue(new Uint8Array(1024));
        } else if (then === 'end') {
          controller.close();
        } else if (then === 'error') {
          controller.error(new Error('client went away'));
        } else {
          return new Promise<void>(() => undefined);
        }
        return undefined;
      },
      cancel: () => {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, pulled: () => pulled, cancelled: () => cancelled };
};

describe('drainingOnCancel: a cancelled body is drained, not destroyed', () => {
  it('passes the body through unchanged when read to the end', async () => {
    const body = source(3, 'end');
    const bytes = await new Response(drainingOnCancel(body.stream)).arrayBuffer();
    expect(bytes.byteLength).toBe(3 * 1024);
    expect(body.cancelled()).toBe(false);
  });

  it('cancel reads the rest and discards it; the source is never cancelled', async () => {
    const body = source(10, 'end');
    await drainingOnCancel(body.stream).cancel();
    await vi.waitFor(() => expect(body.pulled()).toBe(10));
    expect(body.cancelled()).toBe(false);
  });

  it('past the byte budget the source is cancelled', async () => {
    const body = source(100, 'end');
    await drainingOnCancel(body.stream, 4 * 1024, 5_000).cancel();
    await vi.waitFor(() => expect(body.cancelled()).toBe(true));
    expect(body.pulled()).toBeLessThan(100);
  });

  it('past the time budget the source is cancelled', async () => {
    const body = source(1, 'stall');
    await drainingOnCancel(body.stream, 1024 * 1024, 20).cancel();
    await vi.waitFor(() => expect(body.cancelled()).toBe(true));
  });

  it('a source that errors (client gone) just ends the drain', async () => {
    const body = source(1, 'error');
    const reader = body.stream.getReader();
    await expect(drainThenCancel(reader, 1024 * 1024, 5_000)).resolves.toBeUndefined();
    expect(body.cancelled()).toBe(false);
  });
});
