// Rule VIII loader order: dotenv before env.ts parses process.env; the
// non-DB variables get inert test defaults so env.ts parses without a .env.
import 'dotenv/config';

process.env.TRUST_PROXY ??= '0';
process.env.PUBLIC_ORIGIN ??= 'http://localhost:3100';
process.env.PORT ??= '3100';
