/**
 * A refused upload over a REAL socket, through the production Express app
 * (`createApp`) and `@react-router/express`'s socket-backed body stream:
 * when the parser stops early it cancels the body, and the client must
 * still receive the refusal — not a connection reset (FR-016b).
 */

import { mkdtempSync, rmSync } from 'node:fs';
import {
  Agent,
  type ClientRequest,
  request as httpRequest,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ImagePool } from '@tms/images';
import { MAX_UPLOAD_BYTES } from '@tms/images/limits';
import type { DbClient } from '@tms/main-postgres';
import type { ServerBuild } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { UPLOAD_PATH } from '../request-limits.js';
import { askClientsToClose, closeServer } from '../shutdown.js';
import { receiveUploadBody } from '../upload-body.js';

// One react-router for the handler and this package (see app.int.test.ts).
vi.mock('react-router', async () => {
  const { createRequire } = await import('node:module');
  return createRequire(import.meta.url)('react-router');
});

const ORIGIN = 'http://localhost:3100';
const BOUNDARY = 'tms-socket-boundary';
const jobDir = mkdtempSync(join(tmpdir(), 'tms-upload-socket-'));

/** The upload route's body step alone: the parser's outcome as JSON. */
const uploadAction = async ({ request }: { request: Request }): Promise<Response> => {
  const outcome = await receiveUploadBody(request, join(jobDir, 'input'));
  return Response.json(outcome, { status: outcome.kind === 'refused' ? 422 : 200 });
};

const Page = () => null;

const assetRoute = (id: string, parentId?: string) => ({
  id,
  parentId,
  module: `/${id}.js`,
  hasAction: id === 'routes/upload',
  hasLoader: false,
  hasClientAction: false,
  hasClientLoader: false,
  hasClientMiddleware: false,
  hasErrorBoundary: false,
});

const stubBuild = {
  entry: { module: { default: () => new Response(null, { status: 500 }) } },
  routes: {
    root: { id: 'root', path: '', module: { default: Page } },
    'routes/upload': {
      id: 'routes/upload',
      parentId: 'root',
      path: UPLOAD_PATH.slice(1),
      module: { action: uploadAction },
    },
  },
  assets: {
    entry: { imports: [], module: '/entry.js' },
    routes: {
      root: assetRoute('root'),
      'routes/upload': assetRoute('routes/upload', 'root'),
    },
    url: '/manifest.js',
    version: 'test',
  },
  publicPath: '/',
  assetsBuildDirectory: 'dist/client',
  future: { v8_middleware: true },
  ssr: true,
  isSpaMode: false,
  prerender: [],
  routeDiscovery: { mode: 'lazy', manifestPath: '/__manifest' },
} as unknown as ServerBuild;

interface Listening {
  readonly server: Server;
  readonly port: number;
}

const startApp = async (): Promise<Listening> => {
  const app = createApp({
    build: stubBuild,
    client: null as unknown as DbClient,
    pool: null as unknown as ImagePool,
    clientDir: null,
    publicOrigin: ORIGIN,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  return { server, port: (server.address() as AddressInfo).port };
};

const stopApp = async ({ server }: Listening): Promise<void> => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
};

let app: Listening;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await stopApp(app);
  rmSync(jobDir, { recursive: true, force: true });
});

/** A multipart body with one `photo` file part of `fileBytes` bytes. */
const multipartBody = (fileBytes: number): Buffer =>
  Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="photo"; filename="big.jpg"\r\n` +
        'Content-Type: image/jpeg\r\n\r\n',
    ),
    Buffer.alloc(fileBytes, 0xab),
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]);

interface SocketReply {
  readonly status: number | undefined;
  readonly body: string;
  readonly connection: string | undefined;
  /** The client socket's local port: equal ports mean a reused socket. */
  readonly localPort: number | undefined;
}

interface PostOptions {
  readonly port?: number;
  readonly contentType?: string;
  readonly agent?: Agent;
  /** Bytes at the end of the body sent only once the response has started,
   * as a slow uploader's still are: the body is incomplete when the server
   * writes its refusal. */
  readonly holdBack?: number;
}

const writeInChunks = (req: ClientRequest, body: Buffer): void => {
  for (let offset = 0; offset < body.length; offset += CHUNK) {
    req.write(body.subarray(offset, offset + CHUNK));
  }
};

const CHUNK = 64 * 1024;

/** POSTs `body` over a real socket in 64 KB writes; rejects on a reset,
 * and resolves only once the response has ended AND the whole body was
 * written (so a body the server never read can't pass). */
const postOverSocket = (body: Buffer, options: PostOptions = {}): Promise<SocketReply> =>
  new Promise((resolve, reject) => {
    const sentAtOnce = body.length - (options.holdBack ?? 0);
    const held = body.subarray(sentAtOnce);
    let reply: SocketReply | null = null;
    let written = false;
    const settle = (): void => {
      if (reply !== null && written) {
        resolve(reply);
      }
    };
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: options.port ?? app.port,
        agent: options.agent,
        method: 'POST',
        path: UPLOAD_PATH,
        headers: {
          Origin: ORIGIN,
          'Content-Type':
            options.contentType ?? `multipart/form-data; boundary=${BOUNDARY}`,
          'Content-Length': String(body.length),
        },
      },
      (res) => {
        if (held.length > 0) {
          writeInChunks(req, held);
          req.end();
        }
        // Read now: by 'end' a keep-alive agent may already have detached
        // the socket from the response.
        const localPort = res.socket?.localPort;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          reply = {
            status: res.statusCode,
            body: Buffer.concat(chunks).toString(),
            connection: res.headers.connection,
            localPort,
          };
          settle();
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.on('finish', () => {
      written = true;
      settle();
    });
    writeInChunks(req, body.subarray(0, sentAtOnce));
    if (held.length === 0) {
      req.end();
    }
  });

describe('a parser refusal over a real socket (createApp)', () => {
  it('a file just over 20 MB (under the 21 MB body cap) gets its 422, not ECONNRESET', async () => {
    const reply = await postOverSocket(multipartBody(MAX_UPLOAD_BYTES + 300 * 1024));
    expect(reply.status).toBe(422);
    expect(JSON.parse(reply.body)).toEqual({ kind: 'refused', code: 'too-large' });
  }, 30_000);

  it('the server keeps serving: a small upload after the refusal is received', async () => {
    await postOverSocket(multipartBody(MAX_UPLOAD_BYTES + 300 * 1024));
    const reply = await postOverSocket(multipartBody(1024));
    expect(reply.status).toBe(200);
    expect(JSON.parse(reply.body)).toEqual({ kind: 'received' });
  }, 30_000);
});

describe('a body the parser refuses before reading it is drained (PR #3 third review)', () => {
  // Without the drain nobody reads the body: the server resets the socket
  // at its keep-alive timeout, and the next request needs a new socket.
  it.each([
    ['not multipart', 'text/plain'],
    ['multipart without a boundary', 'multipart/form-data'],
  ])(
    '%s: 422, then the same socket serves the next request',
    async (_name, contentType) => {
      const agent = new Agent({ keepAlive: true, maxSockets: 1 });
      try {
        const refused = await postOverSocket(Buffer.alloc(3 * 1024 * 1024, 0x61), {
          contentType,
          agent,
        });
        expect(refused.status).toBe(422);
        expect(JSON.parse(refused.body)).toEqual({ kind: 'refused', code: 'invalid' });
        const next = await postOverSocket(multipartBody(1024), { agent });
        expect(next.status).toBe(200);
        expect(next.localPort).toBe(refused.localPort);
      } finally {
        agent.destroy();
      }
    },
    30_000,
  );
});

describe('during shutdown (askClientsToClose; PR #3 third review)', () => {
  let closing: Listening;

  beforeAll(async () => {
    closing = await startApp();
    askClientsToClose(closing.server);
  });

  afterAll(async () => {
    await stopApp(closing);
  });

  it('a refusal written while the body is still arriving gets its 422, not EPIPE/ECONNRESET', async () => {
    const reply = await postOverSocket(multipartBody(MAX_UPLOAD_BYTES + 300 * 1024), {
      port: closing.port,
      holdBack: 200 * 1024,
    });
    expect(reply.status).toBe(422);
    expect(JSON.parse(reply.body)).toEqual({ kind: 'refused', code: 'too-large' });
    // Closing the socket here is what reset the client mid-body.
    expect(reply.connection).toBe('keep-alive');
  }, 30_000);

  it('a response written after the whole body arrived still asks the client to close', async () => {
    const reply = await postOverSocket(multipartBody(1024), { port: closing.port });
    expect(reply.status).toBe(200);
    expect(reply.connection).toBe('close');
  }, 30_000);

  it('server close completes once that refused body has drained (the idle sweep)', async () => {
    const arrived = new Promise<void>((resolve) => {
      closing.server.once('request', () => resolve());
    });
    const posted = postOverSocket(multipartBody(MAX_UPLOAD_BYTES + 300 * 1024), {
      port: closing.port,
      holdBack: 200 * 1024,
    });
    await arrived;
    const closed = closeServer(closing.server, 20_000);
    expect((await posted).status).toBe(422);
    const drainedAt = Date.now();
    await closed;
    // Well before the 20 s force-close: the sweep closed the drained socket.
    expect(Date.now() - drainedAt).toBeLessThan(2_000);
  }, 30_000);
});
