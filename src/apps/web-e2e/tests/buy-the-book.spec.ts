/**
 * US1 E2E (T034; SC-001): the hero sells the book — visible cover/title,
 * every configured retailer button (and no other) opens its destination
 * separately in one click, no dead buttons, and no CSP violations on `/`.
 * Read-only, so it runs unchanged against both targets.
 */

import { expect, type Page, test } from '@playwright/test';

declare global {
  interface Window {
    __cspViolations: string[];
  }
}

const collectCspViolations = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });
};

test('the hero is visible and sells the book', async ({ page }) => {
  await collectCspViolations(page);
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const cover = page.locator('img[fetchpriority="high"]');
  await expect(cover).toBeVisible();
  await expect(cover).toHaveAttribute('alt', /.+/);

  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('SC-001: each configured retailer button opens its destination separately in one click', async ({
  page,
  context,
}) => {
  // External retailer hosts are stubbed: nothing leaves the test run, but
  // the popup still commits its URL so it can be asserted.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stub</title>' }),
  );
  await page.goto('/');

  const buyArea = page.locator('#buy');
  await expect(buyArea).toBeVisible();
  const buttons = buyArea.getByRole('link');
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);

  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const href = await button.getAttribute('href');
    // No dead buttons: every button carries an absolute https destination.
    expect(href).toMatch(/^https:\/\//);
    await expect(button).toHaveAttribute('target', '_blank');
    // One click opens it separately: the original page never navigates.
    const [popup] = await Promise.all([context.waitForEvent('page'), button.click()]);
    await popup.waitForURL(href as string);
    await popup.close();
    expect(new URL(page.url()).pathname).toBe('/');
  }
});

test('the buy anchor lands the buttons visible and focused (FR-008)', async ({
  page,
}) => {
  await page.goto('/#buy');
  const buyArea = page.locator('#buy');
  await expect(buyArea).toBeInViewport();
  await expect(buyArea).toBeFocused();
});
