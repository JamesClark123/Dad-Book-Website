/**
 * The HTTP response for a stored photo variant: the bytes straight from the
 * row (no copy), `Content-Length`, and a strong `ETag` from the content
 * hash — free, because variant URLs are content-addressed — so a
 * revalidation with a matching `If-None-Match` gets a bodiless 304.
 */

import type { VariantBytes } from '@tms/main-postgres';

export const etagFor = (contentHash: string): string => `"${contentHash}"`;

/** RFC 9110 weak comparison over an `If-None-Match` list (or `*`). */
export const etagMatches = (request: Request, contentHash: string): boolean => {
  const header = request.headers.get('if-none-match');
  if (header === null) {
    return false;
  }
  const wanted = etagFor(contentHash);
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === wanted);
};

export const variantResponse = (
  request: Request,
  blob: VariantBytes,
  contentHash: string,
  cacheControl: string,
): Response => {
  const headers = {
    ETag: etagFor(contentHash),
    'Cache-Control': cacheControl,
  };
  if (etagMatches(request, contentHash)) {
    return new Response(null, { status: 304, headers });
  }
  // postgres.js returns bytea as a Buffer over a plain ArrayBuffer (never a
  // SharedArrayBuffer), so the narrowing cast is sound and copies nothing.
  return new Response(blob.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      ...headers,
      'Content-Type': blob.contentType,
      'Content-Length': String(blob.bytes.byteLength),
    },
  });
};
