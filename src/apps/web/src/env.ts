/**
 * Rule VIII env schema for `@tms/web` (T022). `TRUST_PROXY` is a REQUIRED
 * non-negative hop count with no default (research R7): 0 means "trust the
 * socket address", N means "take the N-th `X-Forwarded-For` entry from the
 * right". `PUBLIC_ORIGIN` anchors the CSRF origin check and the session
 * cookie's `Secure` attribute (contracts/http.md). Sessions use unkeyed-hash
 * opaque tokens (research R5), so no session secret exists. The seed/recover
 * variables are deliberately NOT here: the server never reads them
 * (FR-018a; research R13).
 */

import { z } from 'zod';

const origin = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      return new URL(value).origin === value;
    } catch {
      return false;
    }
  }, 'must be a bare origin such as https://example.com (no path, no trailing slash)');

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  TRUST_PROXY: z.coerce.number().int().nonnegative(),
  PUBLIC_ORIGIN: origin,
});

export type Env = z.infer<typeof schema>;

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const keys = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`@tms/web environment is invalid — ${keys} (see .env.example)`);
}

export const env: Env = parsed.data;

/** The schema's key set, introspected by the workspace env:check (Rule V). */
export const ENV_KEYS = Object.keys(schema.shape) as readonly (keyof Env)[];
