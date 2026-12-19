/**
 * `/about` (T036, US2), nested under `_site.tsx`'s gating layout: the
 * loader demands the gate's grant and returns `{ gated: true }` without
 * reading anything otherwise (FR-014a); `meta` starts with `holdingMeta`
 * and otherwise carries the FR-011b About fallback chain.
 */

import type { MetaDescriptor } from 'react-router';
import { env } from '../env.js';
import { holdingMeta } from '../pages/holding/index.js';
import { AboutPage } from '../pages/about/index.js';
import { getServer } from '../server/app-context.js';
import { getFullViewGrant, getGate } from '../server/gate.js';
import { readAboutView } from '../server/public-content.js';
import { requestSingletons } from '../server/request-singletons.js';
import type { Route } from './+types/_site.about';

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
    about: await readAboutView(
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
  const { about } = data;
  const title = about.meta.title ?? 'About the author';
  const descriptors: MetaDescriptor[] = [
    { title },
    { property: 'og:title', content: title },
    { property: 'og:type', content: 'profile' },
  ];
  if (about.meta.description !== null) {
    descriptors.push(
      { name: 'description', content: about.meta.description },
      { property: 'og:description', content: about.meta.description },
    );
  }
  if (about.meta.shareImage !== null) {
    descriptors.push(
      { property: 'og:image', content: about.meta.shareImage.url },
      { property: 'og:image:width', content: String(about.meta.shareImage.width) },
      { property: 'og:image:height', content: String(about.meta.shareImage.height) },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:image', content: about.meta.shareImage.url },
    );
  } else {
    descriptors.push({ name: 'twitter:card', content: 'summary' });
  }
  return descriptors;
};

export default function AboutRoute({ loaderData }: Route.ComponentProps) {
  if (loaderData.gated) {
    return null;
  }
  return (
    <AboutPage
      name={loaderData.about.name}
      fullBioHtml={loaderData.about.fullBioHtml}
      photos={loaderData.about.photos}
      adminPreview={loaderData.adminPreview}
    />
  );
}
