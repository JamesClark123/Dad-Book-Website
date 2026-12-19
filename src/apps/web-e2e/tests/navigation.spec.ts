/**
 * US3 E2E (T044): site-wide navigation on any device — the collapsed menu's
 * keyboard contract (FR-007, FR-010b), the buy anchor landing visible and
 * focused under the sticky header (FR-008), zero WCAG 2.2 AA axe violations
 * on `/` and `/about` (SC-008), and no broken layout at the three viewport
 * widths (SC-004). Read-only on both targets.
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const MOBILE = { width: 390, height: 844 };

test('the collapsed menu opens, traps focus, closes on Escape, and returns focus', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE);
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Open menu' });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  // Focus stays inside the open menu while tabbing through it.
  for (let presses = 0; presses < 6; presses += 1) {
    await page.keyboard.press('Tab');
    const inside = await menu.evaluate((element) =>
      element.contains(element.ownerDocument.activeElement),
    );
    expect(inside).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('menu entries navigate: About is reachable from the collapsed menu', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page
    .getByRole('dialog', { name: 'Menu' })
    .getByRole('link', { name: 'About' })
    .click();
  await expect(page).toHaveURL(/\/about$/);
});

test('Buy the Book lands the buttons fully visible under the sticky header, focused (FR-008)', async ({
  page,
}) => {
  await page.goto('/about');
  await page
    .getByRole('navigation', { name: 'Site' })
    .getByRole('link', { name: 'Buy the Book' })
    .click();
  await expect(page).toHaveURL(/\/#buy$/);
  const buy = page.locator('#buy');
  await expect(buy).toBeFocused();
  await expect(buy).toBeInViewport({ ratio: 1 });
  const headerBottom = await page
    .locator('header')
    .evaluate((element) => element.getBoundingClientRect().bottom);
  const buyTop = await buy.evaluate((element) => element.getBoundingClientRect().top);
  expect(buyTop).toBeGreaterThanOrEqual(headerBottom);
});

for (const path of ['/', '/about']) {
  test(`axe: zero WCAG 2.2 AA violations on ${path} (SC-008)`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      results.violations.map((violation) => `${violation.id}: ${violation.help}`),
    ).toEqual([]);
  });
}

for (const width of [390, 768, 1440]) {
  test(`SC-004: no broken layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/about']) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () =>
          (document.scrollingElement?.scrollWidth ?? 0) -
          document.documentElement.clientWidth,
      );
      expect(
        overflow,
        `${path} overflows horizontally at ${width}px`,
      ).toBeLessThanOrEqual(0);
      await expect(page.locator('header')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
    }
  });
}
