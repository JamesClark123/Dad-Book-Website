/**
 * FR-008 on a phone: "Buy the Book" in the collapsed menu, chosen on `/`
 * itself (a same-document hash change), closes the menu and lands the buy
 * buttons visible and focused under the sticky header. Read-only, so it
 * runs unchanged against both targets.
 */

import { expect, test } from '@playwright/test';

const MOBILE = { width: 390, height: 844 };

test('mobile: Buy the Book from the menu on / closes it and focuses #buy (FR-008)', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  await menu.getByRole('link', { name: 'Buy the Book' }).click();
  await expect(menu).toBeHidden();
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

test('mobile: the menu’s About entry still navigates and closes the menu', async ({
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
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
});
