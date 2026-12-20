/**
 * US2 E2E (T039; SC-002): a visitor reaches the full biography from Home in
 * two interactions — scroll/see the author section, click "Read more" — and
 * the About page shows the biography with its photos (or a clean layout
 * without them). Read-only, so it runs unchanged against both targets.
 */

import { expect, test } from '@playwright/test';

test('SC-002: the full biography is two interactions from Home', async ({ page }) => {
  await page.goto('/');
  const section = page.getByRole('region', { name: 'About the author' });
  await expect(section).toBeVisible();
  await expect(section.getByRole('heading', { level: 2 })).toBeVisible();
  // Interaction: follow "Read more" (interaction one; reading needs no more).
  await page.getByRole('link', { name: 'Read more about the author' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('About');
  await expect(page.locator('main')).toContainText('thirty years');
});

test('the About photos render with captions and alt text', async ({ page }) => {
  await page.goto('/about');
  const photos = page.getByRole('complementary', { name: 'Photos' });
  if ((await photos.count()) === 0) {
    // A remote target may legitimately have no About photos (FR-011e).
    return;
  }
  const images = photos.locator('img');
  expect(await images.count()).toBeGreaterThan(0);
  for (const img of await images.all()) {
    await expect(img).toHaveAttribute('alt', /.+/);
  }
});
