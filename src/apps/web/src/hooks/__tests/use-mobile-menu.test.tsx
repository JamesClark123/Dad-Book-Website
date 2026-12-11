/**
 * useMobileMenu, through the header's collapsed menu (FR-008 on mobile):
 * "Buy the Book" on the page that holds `#buy` closes the menu and lands
 * focus on the buy area instead of doing nothing behind the open sheet.
 */

import { userEvent } from '@vitest/browser/context';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { SiteHeaderView } from '../../views/site-header-view.js';
import { revealTarget, samePageTargetId } from '../use-mobile-menu.js';

describe('samePageTargetId (the mobile menu’s in-page entries)', () => {
  const home = { pathname: '/', origin: 'https://site.example' };

  it('finds the section an entry points at on the page already showing', () => {
    expect(samePageTargetId('/#buy', home)).toBe('buy');
  });

  it('is null for another page, no hash, or another origin', () => {
    expect(samePageTargetId('/#buy', { ...home, pathname: '/about' })).toBeNull();
    expect(samePageTargetId('/about', home)).toBeNull();
    expect(samePageTargetId('/', home)).toBeNull();
    expect(samePageTargetId('https://other.example/#buy', home)).toBeNull();
  });
});

const chrome = { authorName: 'Jane Author', logo: null, hasRetailerLinks: true };

const HomeLike = () => (
  <>
    <SiteHeaderView chrome={chrome} />
    <div style={{ height: '1500px' }} />
    <section id="buy" tabIndex={-1} aria-label="Buy the book">
      Buy buttons
    </section>
  </>
);

describe('the collapsed menu on the page that holds #buy', () => {
  let originalUrl = '';

  beforeEach(() => {
    originalUrl = window.location.href;
    // The menu compares entries with the page showing; pretend it is Home.
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalUrl);
  });

  it('"Buy the Book" closes the menu, then scrolls to and focuses #buy', async () => {
    const screen = await render(<HomeLike />);
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    await expect.element(menu).toBeVisible();
    await userEvent.click(menu.getByRole('link', { name: 'Buy the Book' }));
    await expect.element(menu).not.toBeInTheDocument();
    const buy = document.getElementById('buy') as HTMLElement;
    await expect.poll(() => document.activeElement).toBe(buy);
    expect(window.location.pathname).toBe('/');
    expect(window.location.hash).toBe('#buy');
    // The theme scrolls smoothly, so the scroll lands over a few frames.
    await expect
      .poll(() => buy.getBoundingClientRect().top)
      .toBeLessThan(window.innerHeight);
  });

  it('every menu entry closes the sheet (SheetClose)', async () => {
    const screen = await render(<HomeLike />);
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const links = screen
      .getByRole('dialog', { name: 'Menu' })
      .getByRole('link')
      .elements();
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.getAttribute('data-slot')).toBe('sheet-close');
    }
  });

  it('closing the menu any other way returns focus to the menu button', async () => {
    const screen = await render(<HomeLike />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
  });

  it('revealTarget reports a missing target', () => {
    expect(revealTarget('nowhere')).toBe(false);
  });
});
