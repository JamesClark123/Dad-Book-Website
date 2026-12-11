import {
  Agent,
  createServer,
  get as httpGet,
  request as httpRequest,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';
import { describe, expect, it, vi } from 'vitest';
import { applyServerTimeouts } from '../server-timeouts.js';
import {
  DB_END_TIMEOUT_S,
  FORCE_CLOSE_CONNECTIONS_MS,
  gracefulShutdown,
  HARD_EXIT_MS,
  KILL_RUNNING_AFTER_MS,
} from '../shutdown.js';

interface Fakes {
  readonly order: string[];
  readonly pool: ImagePool;
  readonly server: Server;
  readonly client: DbClient;
}

const makeFakes = (
  overrides: { poolDelayMs?: number; poolError?: Error; closeError?: Error } = {},
): Fakes => {
  const order: string[] = [];
  const pool = {
    close: vi.fn(async (options: { killRunningAfterMs?: number }) => {
      order.push(`pool.close(${options.killRunningAfterMs})`);
      if (overrides.poolDelayMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, overrides.poolDelayMs));
      }
      if (overrides.poolError !== undefined) {
        throw overrides.poolError;
      }
    }),
  } as unknown as ImagePool;
  const server = {
    prependListener: vi.fn((event: string) => {
      order.push(`server.prependListener(${event})`);
    }),
    close: vi.fn((callback: (error?: Error) => void) => {
      order.push('server.close');
      setImmediate(() => callback(overrides.closeError));
    }),
    closeIdleConnections: vi.fn(() => {
      order.push('server.closeIdleConnections');
    }),
    closeAllConnections: vi.fn(() => {
      order.push('server.closeAllConnections');
    }),
  } as unknown as Server;
  const client = {
    sql: {
      end: vi.fn(async () => {
        order.push('sql.end');
      }),
    },
  } as unknown as DbClient;
  return { order, pool, server, client };
};

describe('graceful shutdown (T023a; research R8 step 10)', () => {
  it('drains the pool, then closes HTTP, then ends the DB pool last, then exits 0', async () => {
    const fakes = makeFakes();
    const exit = vi.fn();
    await gracefulShutdown({ ...fakes, log: () => undefined, exit });
    expect(fakes.order).toEqual([
      'server.prependListener(request)',
      `pool.close(${KILL_RUNNING_AFTER_MS})`,
      'server.close',
      'server.closeIdleConnections',
      'sql.end',
    ]);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('hard-exits 1 at the deadline while a drain hangs', async () => {
    const fakes = makeFakes({ poolDelayMs: 5_000 });
    const exit = vi.fn();
    const done = gracefulShutdown({
      ...fakes,
      log: () => undefined,
      exit,
      hardExitMs: 20,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(exit).toHaveBeenCalledWith(1);
    expect(fakes.order).not.toContain('sql.end');
    // Let the hanging drain finish so the test leaves nothing behind.
    await done;
  }, 10_000);
});

/** A server whose close completes only when its connections are force-closed,
 * and a database whose `sql.end` takes its whole timeout. */
const slowestFakes = (): Fakes => {
  const fakes = makeFakes();
  let finishClose = (): void => undefined;
  const server = {
    prependListener: vi.fn(),
    close: vi.fn((callback: (error?: Error) => void) => {
      finishClose = () => callback();
    }),
    closeIdleConnections: vi.fn(),
    closeAllConnections: vi.fn(() => finishClose()),
  } as unknown as Server;
  const client = {
    sql: {
      end: vi.fn(
        ({ timeout }: { timeout: number }) =>
          new Promise<void>((resolve) => setTimeout(resolve, timeout * 1_000)),
      ),
    },
  } as unknown as DbClient;
  return { ...fakes, server, client };
};

describe('the deadlines (PR #3 third review)', () => {
  it('the database step after the force-close ends before the hard exit', () => {
    expect(FORCE_CLOSE_CONNECTIONS_MS + DB_END_TIMEOUT_S * 1_000).toBeLessThan(
      HARD_EXIT_MS,
    );
  });

  it('a slow sql.end after the force-close still exits 0, not a hard exit', async () => {
    vi.useFakeTimers();
    try {
      const fakes = slowestFakes();
      const exit = vi.fn();
      const log = vi.fn();
      const done = gracefulShutdown({ ...fakes, log, exit });
      await vi.advanceTimersByTimeAsync(HARD_EXIT_MS + 1_000);
      await done;
      expect(fakes.server.closeAllConnections).toHaveBeenCalled();
      expect(log).not.toHaveBeenCalledWith('shutdown: hard exit after deadline');
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a failing step', () => {
  it('a rejected pool drain still closes HTTP and ends the DB pool, then exits 1', async () => {
    const fakes = makeFakes({ poolError: new Error('rm failed') });
    const exit = vi.fn();
    const log = vi.fn();
    await gracefulShutdown({ ...fakes, log, exit });
    expect(fakes.order).toEqual([
      'server.prependListener(request)',
      `pool.close(${KILL_RUNNING_AFTER_MS})`,
      'server.close',
      'server.closeIdleConnections',
      'sql.end',
    ]);
    expect(log).toHaveBeenCalledWith('shutdown: draining image jobs failed: rm failed');
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("server.close's error is not ignored: logged, DB still ended, exit 1", async () => {
    const fakes = makeFakes({ closeError: new Error('not running') });
    const exit = vi.fn();
    const log = vi.fn();
    await gracefulShutdown({ ...fakes, log, exit });
    expect(fakes.order).toContain('sql.end');
    expect(log).toHaveBeenCalledWith('shutdown: closing HTTP server failed: not running');
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('a non-Error rejection is logged as text', async () => {
    const fakes = makeFakes();
    (fakes.client.sql.end as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      'boom',
    );
    const exit = vi.fn();
    const log = vi.fn();
    await gracefulShutdown({ ...fakes, log, exit });
    expect(log).toHaveBeenCalledWith('shutdown: ending database pool failed: boom');
    expect(exit).toHaveBeenCalledWith(1);
  });
});

describe('default log and exit wiring', () => {
  it('uses console.warn and process.exit when no overrides are given', async () => {
    const fakes = makeFakes();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      await gracefulShutdown({
        pool: fakes.pool,
        server: fakes.server,
        client: fakes.client,
      });
      expect(warn).toHaveBeenCalled();
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      warn.mockRestore();
      exit.mockRestore();
    }
  });
});

// --- Against a real `http.Server` with the production 65 s keep-alive ---

interface Reply {
  readonly status: number | undefined;
  readonly connection: string | undefined;
}

interface RealServer {
  readonly server: Server;
  readonly port: number;
  /** Resolves when the server has received a request for `/slow`. */
  readonly slowArrived: Promise<void>;
}

const respondSlowly = (res: ServerResponse): void => {
  setTimeout(() => res.end('slow'), 500);
};

/** `/slow` answers after 500 ms, `/hang` never answers, anything else at once. */
const startRealServer = async (): Promise<RealServer> => {
  let markSlowArrived = (): void => undefined;
  const slowArrived = new Promise<void>((resolve) => {
    markSlowArrived = resolve;
  });
  const server = createServer((req, res) => {
    if (req.url === '/slow') {
      markSlowArrived();
      respondSlowly(res);
    } else if (req.url !== '/hang') {
      res.end('ok');
    }
  });
  applyServerTimeouts(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: (server.address() as AddressInfo).port, slowArrived };
};

const get = (port: number, path: string, agent: Agent): Promise<Reply> =>
  new Promise((resolve, reject) => {
    httpGet({ host: '127.0.0.1', port, path, agent }, (res) => {
      res.resume();
      res.on('end', () =>
        resolve({ status: res.statusCode, connection: res.headers.connection }),
      );
    }).on('error', reject);
  });

/** A chunked POST whose last chunk is sent only after the response starts:
 * the server answers while the body is still arriving. */
const postHoldingBack = (port: number, agent: Agent): Promise<Reply> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path: '/', method: 'POST', agent },
      (res) => {
        req.end('last chunk');
        res.resume();
        res.on('end', () =>
          resolve({ status: res.statusCode, connection: res.headers.connection }),
        );
      },
    );
    req.on('error', reject);
    req.write('first chunk');
  });

const realDeps = (
  server: Server,
  poolClose: () => Promise<void> = async () => undefined,
) => ({
  server,
  pool: { close: poolClose } as unknown as ImagePool,
  client: { sql: { end: async () => undefined } } as unknown as DbClient,
  log: () => undefined,
});

describe('graceful shutdown against a real http.Server (keep-alive 65 s)', () => {
  it('a request in flight at close finishes, its idle socket is swept, close completes promptly', async () => {
    const { server, port, slowArrived } = await startRealServer();
    const agent = new Agent({ keepAlive: true });
    try {
      await get(port, '/', agent); // a second, idle keep-alive socket
      const inFlight = get(port, '/slow', agent);
      await slowArrived;
      const exit = vi.fn();
      const started = Date.now();
      await gracefulShutdown({ ...realDeps(server), exit });
      // A single closeIdleConnections() at close time leaves the in-flight
      // socket open for the 65 s keep-alive: the hard exit, code 1.
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(exit).toHaveBeenCalledWith(0);
      expect((await inFlight).status).toBe(200);
      expect(server.listening).toBe(false);
    } finally {
      agent.destroy();
      server.close();
    }
  }, 10_000);

  it('a request that arrives while the pool drains is answered with Connection: close', async () => {
    const { server, port } = await startRealServer();
    const agent = new Agent({ keepAlive: true });
    let finishDrain = (): void => undefined;
    const drained = new Promise<void>((resolve) => {
      finishDrain = resolve;
    });
    try {
      const before = await get(port, '/', agent);
      expect(before.connection).toBe('keep-alive');
      const exit = vi.fn();
      const done = gracefulShutdown({ ...realDeps(server, () => drained), exit });
      const during = await get(port, '/', agent);
      expect(during).toEqual({ status: 200, connection: 'close' });
      finishDrain();
      await done;
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      agent.destroy();
      server.close();
    }
  }, 10_000);

  it('a response written while the request body is still arriving stays keep-alive', async () => {
    const { server, port } = await startRealServer();
    const agent = new Agent({ keepAlive: true });
    let finishDrain = (): void => undefined;
    const drained = new Promise<void>((resolve) => {
      finishDrain = resolve;
    });
    try {
      const done = gracefulShutdown({
        ...realDeps(server, () => drained),
        exit: vi.fn(),
      });
      // Connection: close here would end the socket under the client's
      // remaining writes (PR #3 third review).
      expect(await postHoldingBack(port, agent)).toEqual({
        status: 200,
        connection: 'keep-alive',
      });
      finishDrain();
      await done;
    } finally {
      agent.destroy();
      server.close();
    }
  }, 10_000);

  it('a request that never finishes is cut at the force-close deadline, before the hard exit', async () => {
    const { server, port } = await startRealServer();
    const agent = new Agent({ keepAlive: true });
    try {
      const hung = get(port, '/hang', agent).catch((error: Error) => error);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const exit = vi.fn();
      const started = Date.now();
      await gracefulShutdown({
        ...realDeps(server),
        exit,
        forceCloseConnectionsMs: 300,
        hardExitMs: 5_000,
      });
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
      expect(await hung).toBeInstanceOf(Error);
    } finally {
      agent.destroy();
      server.close();
    }
  }, 10_000);
});
