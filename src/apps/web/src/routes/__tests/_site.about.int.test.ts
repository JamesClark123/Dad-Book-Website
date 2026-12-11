import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import { gateContext } from '../../server/app-context.js';
import AboutRoute, { loader as aboutLoader, meta as aboutMeta } from '../_site.about.js';

let client: DbClient;

beforeAll(() => {
  client = testClient();
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

type LoaderArgs = Parameters<typeof aboutLoader>[0];

const gated = (decision: 'holding' | 'full') => {
  const context = contextFor(client);
  context.set(gateContext, {
    decision,
    preFirstLaunch: decision === 'holding',
    adminRendered: false,
  });
  return {
    request: new Request('http://x/about'),
    context,
    params: {},
    url: new URL('http://x/about'),
    pattern: '/about',
  } as unknown as LoaderArgs;
};

const FULL_BIO = JSON.stringify({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Thirty years by the sea. ' },
        {
          type: 'text',
          text: 'The archive',
          marks: [{ type: 'link', attrs: { href: 'https://archive.example' } }],
        },
        { type: 'text', text: ' and ' },
        {
          type: 'text',
          text: 'write to me',
          marks: [{ type: 'link', attrs: { href: 'mailto:jane@example.com' } }],
        },
        { type: 'text', text: ' and ' },
        {
          type: 'text',
          text: 'buy the book',
          marks: [{ type: 'link', attrs: { href: '/#buy' } }],
        },
        { type: 'text', text: '.' },
      ],
    },
  ],
});

describe('/about (T036, US2)', () => {
  it('returns { gated: true } and reads nothing without the grant (FR-014a)', async () => {
    const data = await aboutLoader(gated('holding'));
    expect(data).toEqual({ gated: true });
  });

  it('reads the biography, photos, and FR-011b fallbacks with the grant', async () => {
    await client.sql`UPDATE author_profile SET name = 'Jane Author',
      full_bio = ${FULL_BIO}::jsonb,
      short_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Writes about the sea."}]}]}'::jsonb
      WHERE id = 1`;
    const photoId = await readyCoverPhoto(client, 'At the lighthouse');
    await client.sql`UPDATE author_profile SET
      about_photos = ${JSON.stringify([{ photoId, caption: ' By the shore ' }])}::jsonb
      WHERE id = 1`;
    const data = await aboutLoader(gated('full'));
    if (data.gated) {
      throw new Error('expected a full about view');
    }
    // FR-017a: only the three allowed link kinds, https external-marked.
    expect(data.about.fullBioHtml).toContain(
      '<a href="https://archive.example" target="_blank" rel="noopener noreferrer">',
    );
    expect(data.about.fullBioHtml).toContain('<a href="mailto:jane@example.com">');
    expect(data.about.fullBioHtml).toContain('<a href="/#buy">');
    expect(data.about.photos).toHaveLength(1);
    expect(data.about.photos[0]).toMatchObject({ caption: 'By the shore' });
    // FR-011b fallbacks: About title → name, description → short bio text.
    expect(data.about.meta.title).toBe('Jane Author');
    expect(data.about.meta.description).toBe('Writes about the sea.');
  });

  it('meta: gated head is the holding head; full head carries OG tags', () => {
    const metaFn = aboutMeta as (args: {
      matches: unknown;
      data: unknown;
    }) => Record<string, string>[];
    const gatedHead = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'holding', authorName: null } }],
      data: { gated: true },
    });
    expect(JSON.stringify(gatedHead)).not.toContain('og:');
    const about = {
      name: 'Jane',
      fullBioHtml: '<p>x</p>',
      photos: [],
      meta: { title: 'Jane', description: 'Sea.', shareImage: null },
    };
    const fullHead = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'full', chrome: {} } }],
      data: { gated: false, about },
    });
    expect(fullHead).toContainEqual({ property: 'og:title', content: 'Jane' });
    expect(fullHead).toContainEqual({ name: 'twitter:card', content: 'summary' });
  });

  it('renders nothing gated; renders the bio and a clean no-photo layout full', () => {
    expect(
      renderToStaticMarkup(
        createElement(AboutRoute as never, { loaderData: { gated: true } } as never),
      ),
    ).toBe('');
    const about = {
      name: 'Jane',
      fullBioHtml: '<p>Thirty years by the sea.</p>',
      photos: [],
      meta: { title: 'Jane', description: null, shareImage: null },
    };
    const html = renderToStaticMarkup(
      createElement(
        AboutRoute as never,
        {
          loaderData: { gated: false, about },
        } as never,
      ),
    );
    expect(html).toContain('About Jane');
    expect(html).toContain('Thirty years by the sea.');
    expect(html).not.toContain('<aside');
  });
});
