/**
 * Graceful SIGTERM shutdown (T023a; research R8 step 10), in this order:
 * 0. From the first moment, every response whose request body has fully
 *    arrived carries `Connection: close`, so keep-alive clients (a reverse
 *    proxy's upstream pool, above all) let their sockets go instead of
 *    reusing them for the 65 s `keepAliveTimeout` (server-timeouts.ts). A
 *    response written while the body is still arriving (`busy`, a parser
 *    refusal, the early 413) stays keep-alive: `Connection: close` would
 *    end the socket as soon as the response finished, and the client's
 *    remaining writes would reset the connection before it read the
 *    refusal. Once that body has drained the socket is idle, and step 2's
 *    sweep closes it.
 * 1. `pool.close()` — new uploads answered "busy" from this moment; queued
 *    jobs fail as `interrupted` (their continuations mark rows
 *    `failed_upload`), the running child is killed at 20 s, and every live
 *    job's continuation settles — all WHILE HTTP is still served.
 * 2. `server.close()`, awaited, so in-flight requests finish. Idle
 *    keep-alive sockets are closed at once and then every 250 ms (a request
 *    in flight at close time finishes keep-alive and goes idle later), and
 *    whatever is still open at 21 s is closed outright, so the close
 *    completes before the hard exit and the database step still runs.
 * 3. The database pool (`sql.end()`) LAST, so draining jobs and in-flight
 *    requests can still write.
 * Each step runs even when an earlier one failed (the failure is logged),
 * and the process exits 0 only when all three succeeded. A hard exit fires
 * at 27 s over the whole sequence, whatever is open (compose gives 30 s,
 * `stop_grace_period`).
 */

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';

export const HARD_EXIT_MS = 27_000;
export const KILL_RUNNING_AFTER_MS = 20_000;
/** `sql.end`'s timeout, in seconds (postgres.js's unit). */
export const DB_END_TIMEOUT_S = 5;
/** Open connections are closed outright this long after shutdown starts:
 * the database step's 5 s then ends at 26 s, a second before the hard exit,
 * so a slow `sql.end` after the force-close still exits 0. */
export const FORCE_CLOSE_CONNECTIONS_MS = 21_000;
export const IDLE_SWEEP_MS = 250;

export interface ShutdownDeps {
  readonly pool: ImagePool;
  readonly server: Server;
  readonly client: DbClient;
  readonly log?: (message: string) => void;
  readonly exit?: (code: number) => void;
  readonly hardExitMs?: number;
  readonly forceCloseConnectionsMs?: number;
}

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Runs one step; true when it succeeded, false (logged) when it threw. */
export const runStep = async (
  name: string,
  step: () => Promise<void>,
  log: (message: string) => void,
): Promise<boolean> => {
  log(`shutdown: ${name}`);
  try {
    await step();
    return true;
  } catch (error) {
    log(`shutdown: ${name} failed: ${describeError(error)}`);
    return false;
  }
};

/** A request that declares no body (no `Transfer-Encoding`, no non-zero
 * `Content-Length`). Node marks one `complete` only after the 'request'
 * event, so a handler that answers synchronously would see it incomplete. */
const declaresNoBody = (req: IncomingMessage): boolean =>
  req.headers['transfer-encoding'] === undefined &&
  Number(req.headers['content-length'] ?? 0) === 0;

/** `Connection: close`, but only when the request body has fully arrived
 * (or there is none) by the time the response's headers are written. */
const closeIfBodyReceived = (req: IncomingMessage, res: ServerResponse): void => {
  if ((req.complete || declaresNoBody(req)) && !res.headersSent) {
    res.setHeader('Connection', 'close');
  }
};

/** Decides `Connection` when the headers are written (`writeHead`, which
 * Node's implicit-header path calls too), not when the request starts:
 * a body still arriving then keeps its socket until it has drained. */
const markConnectionClose = (req: IncomingMessage, res: ServerResponse): void => {
  const writeHead = res.writeHead;
  res.writeHead = ((...args: Parameters<typeof writeHead>) => {
    closeIfBodyReceived(req, res);
    return writeHead.apply(res, args);
  }) as typeof res.writeHead;
};

/** Every request from now on whose body has arrived is answered with
 * `Connection: close` (the listener runs before the app's own). */
export const askClientsToClose = (server: Server): void => {
  server.prependListener('request', markConnectionClose);
};

const unrefTimer = <T extends { unref: () => unknown }>(timer: T): T => {
  timer.unref();
  return timer;
};

/**
 * `server.close()` as a promise that rejects with close's error. Idle
 * sockets are closed now and every `IDLE_SWEEP_MS` until close completes;
 * after `forceAfterMs` every remaining connection is closed outright.
 */
export const closeServer = (
  server: Server,
  forceAfterMs: number = FORCE_CLOSE_CONNECTIONS_MS,
): Promise<void> => {
  const sweep = unrefTimer(
    setInterval(() => server.closeIdleConnections(), IDLE_SWEEP_MS),
  );
  const force = unrefTimer(setTimeout(() => server.closeAllConnections(), forceAfterMs));
  const closed = new Promise<void>((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
  server.closeIdleConnections();
  return closed.finally(() => {
    clearInterval(sweep);
    clearTimeout(force);
  });
};

/** What is left of a budget that started counting at `startedAt`. */
export const remainingMs = (budgetMs: number, startedAt: number): number =>
  Math.max(0, budgetMs - (Date.now() - startedAt));

export const gracefulShutdown = async (deps: ShutdownDeps): Promise<void> => {
  const startedAt = Date.now();
  const log = deps.log ?? ((message) => console.warn(message));
  const exit = deps.exit ?? ((code) => process.exit(code));
  const forceBudgetMs = deps.forceCloseConnectionsMs ?? FORCE_CLOSE_CONNECTIONS_MS;
  const hardExit = setTimeout(() => {
    log('shutdown: hard exit after deadline');
    exit(1);
  }, deps.hardExitMs ?? HARD_EXIT_MS);
  hardExit.unref();
  askClientsToClose(deps.server);
  const results = [
    await runStep(
      'draining image jobs',
      () => deps.pool.close({ killRunningAfterMs: KILL_RUNNING_AFTER_MS }),
      log,
    ),
    await runStep(
      'closing HTTP server',
      () => closeServer(deps.server, remainingMs(forceBudgetMs, startedAt)),
      log,
    ),
    await runStep(
      'ending database pool',
      () => deps.client.sql.end({ timeout: DB_END_TIMEOUT_S }),
      log,
    ),
  ];
  clearTimeout(hardExit);
  exit(results.every(Boolean) ? 0 : 1);
};
