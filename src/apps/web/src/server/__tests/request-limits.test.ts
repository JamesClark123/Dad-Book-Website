import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { securityHeaders } from '../app.js';
import {
  bodyLimitFor,
  bodyLimitMiddleware,
  DEFAULT_BODY_LIMIT,
  drainRefusedBody,
  normalizePath,
  send413,
  UPLOAD_BODY_LIMIT,
  UPLOAD_PATH,
} from '../request-limits.js';

describe('normalizePath', () => {
  it.each([
    ['/admin/photos/upload', UPLOAD_PATH],
    ['/admin/photos/upload?x=1', UPLOAD_PATH],
    ['/Admin/Photos/Upload?x=1', UPLOAD_PATH],
    ['/admin/photos/upload.data', UPLOAD_PATH],
    ['/admin/photos/upload/', UPLOAD_PATH],
    ['/admin/photos/upload///', UPLOAD_PATH],
    ['/admin/photos/%75pload', UPLOAD_PATH],
    ['/admin/book', '/admin/book'],
    ['/', '/'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizePath(raw)).toBe(expected);
  });

  it('a malformed percent-escape fails safe as no match, not a URIError', () => {
    expect(normalizePath('/admin/photos/%E0%A4%A')).toBeNull();
  });
});

describe('bodyLimitFor', () => {
  it('grants 21 MB only to a POST whose normalized path is the upload path', () => {
    expect(bodyLimitFor('POST', '/admin/photos/upload.data')).toBe(UPLOAD_BODY_LIMIT);
    expect(bodyLimitFor('POST', '/Admin/Photos/Upload/?x=1')).toBe(UPLOAD_BODY_LIMIT);
    expect(bodyLimitFor('GET', '/admin/photos/upload')).toBe(DEFAULT_BODY_LIMIT);
    expect(bodyLimitFor('POST', '/admin/book')).toBe(DEFAULT_BODY_LIMIT);
    expect(bodyLimitFor('POST', '/admin/photos/%E0%A4%A')).toBe(DEFAULT_BODY_LIMIT);
  });
});

const miniApp = () => {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(bodyLimitMiddleware);
  app.use((req, res) => {
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
    });
    req.on('end', () => {
      if (!res.headersSent) {
        res.status(200).send(`got ${bytes}`);
      }
    });
  });
  return app;
};

describe('bodyLimitMiddleware', () => {
  it('refuses an oversize declared Content-Length with 413 before reading', async () => {
    const response = await request(miniApp())
      .post('/admin/book')
      .set('Content-Length', String(DEFAULT_BODY_LIMIT + 1))
      .set('Content-Type', 'application/octet-stream');
    expect(response.status).toBe(413);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.text).toBe('Payload Too Large');
  });

  it("the upload path's 413 is an HTML page stating the 20 MB limit", async () => {
    const response = await request(miniApp())
      .post('/admin/photos/upload')
      .set('Content-Length', String(UPLOAD_BODY_LIMIT + 1))
      .set('Content-Type', 'application/octet-stream');
    expect(response.status).toBe(413);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('20 MB');
    expect(response.text).toContain('/admin/photos');
  });

  it('allows an upload-path body over 256 KB and under 21 MB', async () => {
    const body = Buffer.alloc(300 * 1024, 7);
    const response = await request(miniApp())
      .post('/admin/photos/upload.data')
      .set('Content-Type', 'application/octet-stream')
      .send(body);
    expect(response.status).toBe(200);
    expect(response.text).toBe(`got ${body.length}`);
  });

  it('caps any other path at 256 KB', async () => {
    const body = Buffer.alloc(300 * 1024, 7);
    const response = await request(miniApp())
      .post('/admin/book')
      .set('Content-Type', 'application/octet-stream')
      .send(body);
    expect(response.status).toBe(413);
  });

  it('a malformed escape gets the small cap and no 500', async () => {
    const body = Buffer.alloc(300 * 1024, 7);
    const response = await request(miniApp())
      .post('/admin/photos/%E0%A4%A')
      .set('Content-Type', 'application/octet-stream')
      .send(body);
    expect(response.status).toBe(413);
  });

  it('aborts a chunked body the moment the cap is crossed', async () => {
    const app = miniApp();
    const server = app.listen(0);
    try {
      const { port } = server.address() as { port: number };
      const chunk = Buffer.alloc(64 * 1024, 1);
      const result = await new Promise<{ status: number | null; failed: boolean }>(
        (resolve) => {
          void (async () => {
            const { request: httpRequest } = await import('node:http');
            const req = httpRequest(
              {
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: '/admin/book',
                headers: { 'Transfer-Encoding': 'chunked' },
              },
              (res) => resolve({ status: res.statusCode ?? null, failed: false }),
            );
            req.on('error', () => resolve({ status: null, failed: true }));
            // 6 × 64 KB = 384 KB > 256 KB: the write side is aborted mid-stream.
            for (let i = 0; i < 6; i += 1) {
              req.write(chunk);
            }
            req.end();
          })();
        },
      );
      // Either the 413 arrives or the server reset the connection mid-send;
      // both prove the body stopped being read at the cap.
      expect(result.failed || result.status === 413).toBe(true);
    } finally {
      server.close();
    }
  });

  it('under-cap chunked bodies pass through untouched', async () => {
    const body = Buffer.alloc(16 * 1024, 2);
    const response = await request(miniApp())
      .post('/anything')
      .set('Content-Type', 'application/octet-stream')
      .send(body);
    expect(response.status).toBe(200);
    expect(response.text).toBe(`got ${body.length}`);
  });
});

interface RawResult {
  status: number | null;
  body: string;
  /** Every client-side error, writes included (a reset shows up here). */
  readonly errors: string[];
}

/**
 * POSTs `total` bytes with a declared Content-Length, in 64 KB writes, and
 * settles once the whole exchange closed — so a reset while the body was
 * still being written is recorded even after the 413 arrived.
 */
const rawPost = (
  app: express.Express,
  path: string,
  total: number,
): Promise<RawResult> => {
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const result: RawResult = { status: null, body: '', errors: [] };
  const record = (error: Error) => result.errors.push(error.message);
  return new Promise<RawResult>((resolve) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path,
        headers: { 'Content-Length': String(total) },
      },
      (res) => {
        result.status = res.statusCode ?? null;
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          result.body += chunk;
        });
        res.on('error', record);
      },
    );
    req.on('error', record);
    req.on('socket', (socket) => socket.on('error', record));
    req.on('close', () => resolve(result));
    const chunk = Buffer.alloc(64 * 1024, 3);
    for (let sent = 0; sent < total; sent += chunk.length) {
      req.write(chunk.subarray(0, Math.min(chunk.length, total - sent)));
    }
    req.end();
  }).finally(() => server.close());
};

describe('delivering the 413 page (FR-016b)', () => {
  it('drains an oversize declared body so the browser gets the page, not a reset', async () => {
    const result = await rawPost(
      miniApp(),
      '/admin/photos/upload',
      UPLOAD_BODY_LIMIT + 1,
    );
    expect(result.errors).toEqual([]);
    expect(result.status).toBe(413);
    expect(result.body).toContain('20 MB');
  });

  it('gives up past the byte budget by destroying the request', async () => {
    const app = express();
    app.use((req, res) => {
      res.status(413).send('too big');
      drainRefusedBody(req, 128 * 1024, 5_000);
    });
    const result = await rawPost(app, '/x', 4 * 1024 * 1024);
    // Past the budget the server resets the connection mid-body.
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('gives up past the time budget', async () => {
    const app = express();
    let closed = false;
    app.use((req, res) => {
      req.on('close', () => {
        closed = true;
      });
      res.status(413).send('too big');
      drainRefusedBody(req, Number.MAX_SAFE_INTEGER, 50);
    });
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    try {
      // Declare a body but never send it: only the timer can end this.
      const req = httpRequest({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/x',
        headers: { 'Content-Length': '1000' },
      });
      req.on('error', () => undefined);
      req.flushHeaders();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(closed).toBe(true);
      req.destroy();
    } finally {
      server.close();
    }
  });
});

describe('send413 after headers were sent', () => {
  it('destroys the response instead of writing a second status', () => {
    let destroyed = false;
    send413(
      {
        headersSent: true,
        destroy: () => {
          destroyed = true;
        },
      } as unknown as Parameters<typeof send413>[0],
      false,
    );
    expect(destroyed).toBe(true);
  });
});
