import type { Config } from '@react-router/dev/config';

/**
 * `ssr: true` is Constitution Amendment A (`.claude/rules/server-rendering.md`):
 * FR-011b share tags, FR-011c/FR-014a per-request gating, and SC-007 all
 * need server-rendered HTML. Everything else in the react-routing skill applies
 * unchanged. `future.v8_middleware` turns on route middleware (research
 * R17), which the gating and admin guards are built on.
 */
export default {
  appDirectory: 'src',
  buildDirectory: 'dist',
  ssr: true,
  future: {
    v8_middleware: true,
  },
} satisfies Config;
