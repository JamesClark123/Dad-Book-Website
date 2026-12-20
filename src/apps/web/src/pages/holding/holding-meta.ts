/**
 * The shared gated-head helper (research R17): every `_site` child's `meta`
 * calls this FIRST, because the leaf route's `meta` replaces its ancestors'.
 * On a gated request it returns the holding head — holding `<title>`,
 * `noindex` pre-first-launch, and none of the book/OG/Twitter tags — and on
 * a full request it returns null so the child emits its own head.
 */

import type { MetaDescriptor } from 'react-router';
import type { GateDecision } from '../../server/gate-decision.js';

export interface SiteLayoutHoldingData {
  readonly decision: GateDecision;
  readonly authorName?: string | null;
}

interface MatchLike {
  readonly id: string;
  readonly data: unknown;
}

const siteLayoutData = (
  matches: readonly (MatchLike | undefined)[],
): SiteLayoutHoldingData | null => {
  const match = matches.find((entry) => entry?.id === 'routes/_site');
  const data = match?.data as SiteLayoutHoldingData | undefined;
  return data === undefined || typeof data.decision !== 'string' ? null : data;
};

export const holdingMeta = (
  matches: readonly (MatchLike | undefined)[],
): MetaDescriptor[] | null => {
  const data = siteLayoutData(matches);
  // No layout data at all (e.g. an error boundary render) is treated as
  // gated: emit the neutral head rather than risking content tags.
  if (data !== null && data.decision === 'full') {
    return null;
  }
  if (data?.decision === 'unavailable') {
    // Post-launch switch-off: no noindex/removal signal (FR-011c).
    return [{ title: 'Temporarily unavailable' }];
  }
  const authorName = data?.authorName ?? null;
  return [
    { title: authorName === null ? 'Coming soon' : `${authorName} — Coming soon` },
    { name: 'robots', content: 'noindex' },
  ];
};
