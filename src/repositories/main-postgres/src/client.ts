/**
 * Connection factory and migration journal. The web app (and this package's
 * own tools) create a client from their own configuration; repository
 * functions take the client, never the environment.
 */

import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

export type Schema = typeof schema;
export type Db = PostgresJsDatabase<Schema>;

export interface DbClient {
  readonly sql: postgres.Sql;
  readonly db: Db;
}

export interface CreateClientOptions {
  readonly max?: number;
  /** Test hook: observes every query string (the no-blob-read assertions). */
  readonly onQuery?: (query: string) => void;
}

export const createClient = (
  databaseUrl: string,
  options: CreateClientOptions = {},
): DbClient => {
  const sql = postgres(databaseUrl, {
    max: options.max ?? 10,
    onnotice: () => undefined,
    ...(options.onQuery === undefined
      ? {}
      : {
          debug: (_connection: number, query: string) => {
            options.onQuery?.(query);
          },
        }),
  });
  return { sql, db: drizzle(sql, { schema }) };
};

/**
 * The migration names this build expects (kept in sync with
 * `migrations/meta/_journal.json` by an integration test). `/healthz` is 200
 * only when every one is recorded in `_migrations` (contracts/http.md).
 */
export const MIGRATIONS = ['0000_initial', '0001_session_throttle_indexes'] as const;

export const migrationsApplied = async (client: DbClient): Promise<boolean> => {
  try {
    const rows = await client.sql<{ name: string }[]>`SELECT name FROM _migrations`;
    const applied = new Set(rows.map((row) => row.name));
    return MIGRATIONS.every((name) => applied.has(name));
  } catch {
    return false; // table missing or store unreachable
  }
};
