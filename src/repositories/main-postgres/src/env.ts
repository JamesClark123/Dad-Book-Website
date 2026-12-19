/**
 * Rule VIII env schema for this package's own tooling: drizzle-kit, the
 * migration generator, and the integration tests (the web app passes its own
 * DATABASE_URL into `createClient` and never reads this file). The dotenv
 * loader runs in each entrypoint (drizzle.config.ts, the Vitest setup)
 * before this module parses `process.env`.
 */

import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
});

export type Env = z.infer<typeof schema>;

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const keys = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
  throw new Error(
    `@tms/main-postgres environment is invalid — check ${keys} against .env.example`,
  );
}

export const env: Env = parsed.data;

/** The schema's key set, introspected by the workspace env:check (Rule V). */
export const ENV_KEYS = Object.keys(schema.shape) as readonly (keyof Env)[];
