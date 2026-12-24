/**
 * HomePage: the Home screen — the hero (US1) and the author section (US2).
 * Routing-agnostic (react-routing skill §2): everything arrives as props and
 * the page renders Views. `adminPreview` (T052) turns on the admin-only
 * "not set" placeholder markers; it is true only for admin-rendered
 * requests, so visitors never see them (FR-011c/e).
 */

import type { HomeView } from '../../server/public-content.js';
import { AuthorSectionView } from './views/author-section-view.js';
import { HeroView } from './views/hero-view.js';

export interface HomePageProps {
  readonly home: Pick<
    HomeView,
    'title' | 'subtitle' | 'blurb' | 'cover' | 'retailerLinks' | 'author'
  >;
  readonly adminPreview?: boolean;
}

export const HomePage = ({ home, adminPreview = false }: HomePageProps) => (
  <main>
    <HeroView
      title={home.title}
      subtitle={home.subtitle}
      blurb={home.blurb}
      cover={home.cover}
      retailerLinks={home.retailerLinks}
      adminPreview={adminPreview}
    />
    <AuthorSectionView
      name={home.author.name}
      headshot={home.author.headshot}
      shortBioHtml={home.author.shortBioHtml}
      adminPreview={adminPreview}
    />
  </main>
);
