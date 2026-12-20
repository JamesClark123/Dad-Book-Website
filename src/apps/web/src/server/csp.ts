/**
 * The Content-Security-Policy header (contracts/http.md Headers), set in
 * `entry.server.tsx` only — document requests are the only responses that
 * carry inline scripts. `style-src 'unsafe-inline'` is the accepted
 * carve-out for Radix's portal-positioning inline styles; `base-uri`,
 * `form-action`, and `frame-ancestors` don't fall back to `default-src`,
 * so they are stated explicitly.
 */

export const cspFor = (nonce: string): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
