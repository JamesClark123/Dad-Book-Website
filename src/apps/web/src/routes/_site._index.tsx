/**
 * `/` — Home (T031, US1), nested under `_site.tsx`'s gating layout. The
 * loader demands the gate's grant before reading anything, so a gated
 * request's payload is `{ gated: true }` and nothing more (FR-014a). The
 * head is server-rendered with the FR-011b fallback chain, starts with
 * `holdingMeta(matches)` (the leaf's meta replaces its ancestors'), and
 * preloads the hero cover for SC-007.
 */

import type { MetaDescriptor } from 'react-router';
import { holdingMeta } from '../pages/holding/index.js';
import { HomePage } from '../pages/home/index.js';
import { getServer } from '../server/app-context.js';
import { env } from '../env.js';
import { getFullViewGrant, getGate } from '../server/gate.js';
import { readHomeView } from '../server/public-content.js';
import { requestSingletons } from '../server/request-singletons.js';
import type { Route } from './+types/_site._index';

export const loader = async ({ context }: Route.LoaderArgs) => {
  const grant = getFullViewGrant(context);
  if (grant === null) {
    return { gated: true as const };
  }
  const { client } = getServer(context);
  const adminPreview = getGate(context).adminRendered;
  return {
    gated: false as const,
    adminPreview,
    home: await readHomeView(
      grant,
      {
        db: client.db,
        singletons: await requestSingletons(context, client.db),
        adminPreview,
      },
      env.PUBLIC_ORIGIN,
    ),
  };
};

export const meta: Route.MetaFunction = ({ matches, data }) => {
  const gatedHead = holdingMeta(matches);
  if (gatedHead !== null || data === undefined || data.gated) {
    return gatedHead ?? [];
  }
  const { home } = data;
  const title = home.meta.title ?? 'Home';
  const descriptors: MetaDescriptor[] = [
    { title },
    { property: 'og:title', content: title },
    { property: 'og:type', content: 'website' },
  ];
  if (home.meta.description !== null) {
    descriptors.push(
      { name: 'description', content: home.meta.description },
      { property: 'og:description', content: home.meta.description },
    );
  }
  if (home.meta.shareImage !== null) {
    descriptors.push(
      { property: 'og:image', content: home.meta.shareImage.url },
      { property: 'og:image:width', content: String(home.meta.shareImage.width) },
      { property: 'og:image:height', content: String(home.meta.shareImage.height) },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:image', content: home.meta.shareImage.url },
    );
  } else {
    descriptors.push({ name: 'twitter:card', content: 'summary' });
  }
  if (home.cover !== null) {
    // The SSR head preload that makes the hero the LCP (SC-007).
    descriptors.push({
      tagName: 'link',
      rel: 'preload',
      as: 'image',
      href: home.cover.src,
      imageSrcSet: home.cover.srcSet,
      imageSizes: home.cover.sizes,
      fetchPriority: 'high',
    });
  }
  return descriptors;
};

export default function HomeRoute({ loaderData }: Route.ComponentProps) {
  if (loaderData.gated) {
    return null;
  }
  return <HomePage home={loaderData.home} adminPreview={loaderData.adminPreview} />;
}
