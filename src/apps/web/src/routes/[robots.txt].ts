/**
 * `/robots.txt` ALWAYS allows crawling (contracts/http.md): pre-first-launch
 * de-indexing is the holding page's `noindex` (a disallow would hide the
 * noindex and let bare URLs be indexed from external links), and a
 * post-launch switch-off stays crawlable so the 503 + Retry-After preserves
 * rankings (FR-011c). Nothing admin-specific is revealed.
 */

export const loader = () =>
  new Response('User-agent: *\nAllow: /\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
