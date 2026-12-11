import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HoldingPage, TemporaryErrorPage } from '../index.js';

describe('HoldingPage (FR-011c, FR-014a)', () => {
  it('shows the author name and coming-soon line pre-first-launch', () => {
    const html = renderToStaticMarkup(
      <HoldingPage authorName="Jane Author" unavailable={false} />,
    );
    expect(html).toContain('Jane Author');
    expect(html).toContain('coming soon');
  });

  it('omits the heading entirely when no author name is set', () => {
    const html = renderToStaticMarkup(
      <HoldingPage authorName={null} unavailable={false} />,
    );
    expect(html).not.toContain('<h1');
  });

  it('shows the temporarily-unavailable line after a switch-off', () => {
    const html = renderToStaticMarkup(
      <HoldingPage authorName="Jane Author" unavailable={true} />,
    );
    expect(html).toContain('temporarily unavailable');
    expect(html).not.toContain('coming soon');
  });

  it('shows nothing else: no mail links, no social links, no nav', () => {
    const html = renderToStaticMarkup(
      <HoldingPage authorName="Jane Author" unavailable={false} />,
    );
    expect(html).not.toContain('mailto:');
    expect(html).not.toContain('<nav');
    expect(html).not.toContain('href');
  });
});

describe('TemporaryErrorPage (FR-018f)', () => {
  it('is detail-free', () => {
    const html = renderToStaticMarkup(<TemporaryErrorPage />);
    expect(html).toContain('temporarily unavailable');
    expect(html).not.toContain('postgres');
    expect(html).not.toContain('admin');
  });
});
