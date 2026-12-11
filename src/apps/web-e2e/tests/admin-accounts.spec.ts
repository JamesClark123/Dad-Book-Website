/**
 * US5 E2E (T061) — LOCAL target only, ordered after admin-content: add an
 * admin (temporary password, forced change at first sign-in), set another
 * admin's password (their session ends), and the last-admin removal refusal
 * (FR-018c/d, FR-019).
 */

import { expect, type Page, test } from '@playwright/test';
import { SEED_EMAIL, sql } from '../fixtures/local-db.js';

const OWN_PASSWORD = 'owner-chosen-password-42'; // set by admin-content.spec
const SECOND_EMAIL = 'second@example.com';
const SECOND_TEMP = 'second-temp-password-11';
const SECOND_OWN = 'second-own-password-22';

test.describe.configure({ mode: 'serial' });

const signIn = async (page: Page, email: string, password: string): Promise<void> => {
  await page.goto('/admin/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The POST must land (cookie set) before the test navigates anywhere else.
  await page.waitForURL(/\/admin(\/change-password)?$/);
};

test('the last self-set admin cannot be removed (FR-019)', async ({ page }) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await page.getByRole('button', { name: 'Remove admin' }).click();
  await expect(page.getByText(/no admin who has set their own password/)).toBeVisible();
});

test('adding an admin forces their own password change at first sign-in (FR-018d)', async ({
  page,
  browser,
}) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  await page.getByLabel('Email', { exact: true }).fill(SECOND_EMAIL);
  await page.getByLabel(/Temporary password \(at least 12/).fill(SECOND_TEMP);
  await page.getByRole('button', { name: 'Add admin' }).click();
  await expect(page.getByText(`${SECOND_EMAIL} was added`)).toBeVisible();

  const second = await browser.newContext();
  const secondPage = await second.newPage();
  await signIn(secondPage, SECOND_EMAIL, SECOND_TEMP);
  await expect(secondPage).toHaveURL(/\/admin\/change-password$/);
  await secondPage.getByLabel('Temporary password').fill(SECOND_TEMP);
  await secondPage.getByLabel(/New password/).fill(SECOND_OWN);
  await secondPage.getByRole('button', { name: 'Set password' }).click();
  await expect(secondPage).toHaveURL(/\/admin$/);
  await second.close();
});

test("setting another admin's password ends their sessions (FR-018c)", async ({
  page,
  browser,
}) => {
  // The second admin signs in and keeps a session open.
  const second = await browser.newContext();
  const secondPage = await second.newPage();
  await signIn(secondPage, SECOND_EMAIL, SECOND_OWN);
  await expect(secondPage).toHaveURL(/\/admin$/);

  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  const row = page.locator('li', { hasText: SECOND_EMAIL });
  await row.getByLabel(/Set a temporary password/).fill('yet-another-temp-33');
  await row.getByRole('button', { name: 'Set password' }).click();
  await expect(page.getByText(/Their sessions have ended/)).toBeVisible();

  // The open session is gone on the next navigation.
  await secondPage.goto('/admin');
  await expect(secondPage).toHaveURL(/\/admin\/(sign-in|change-password)$/);
  await second.close();

  // The list reflects the state (FR-019 bookkeeping).
  const selfSet = sql(
    `SELECT count(*) FROM admin_account WHERE password_self_set = true;`,
  );
  expect(selfSet).toContain('1');
});

test('removal works when another self-set admin remains', async ({ page }) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  const row = page.locator('li', { hasText: SECOND_EMAIL });
  await row.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Remove admin' }).click();
  await expect(page.getByText('Admin removed; their sessions have ended.')).toBeVisible();
  await expect(page.locator('li', { hasText: SECOND_EMAIL })).toHaveCount(0);
});

test('your own row links to Change password instead of a temporary password', async ({
  page,
}) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  const own = page.locator('li', { hasText: `${SEED_EMAIL} (you)` });
  await expect(own.getByLabel(/Set a temporary password/)).toHaveCount(0);
  await own.getByRole('link', { name: /Change password/ }).click();
  await expect(page).toHaveURL(/\/admin\/change-password$/);
  // A voluntary change can go back, and can always sign out (FR-018d).
  await expect(page.getByRole('link', { name: 'Back to admin' })).toHaveAttribute(
    'href',
    '/admin',
  );
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/admin\/sign-in$/);
});

test('a session that ends mid-form shows the inline message and keeps the values', async ({
  page,
}) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/accounts');
  await page.getByLabel('Email', { exact: true }).fill('late@example.com');
  await page.getByLabel(/Temporary password \(at least 12/).fill('late-temp-password-44');
  sql('DELETE FROM session;'); // e.g. it expired, or another admin reset us
  await page.getByRole('button', { name: 'Add admin' }).click();
  await expect(page.getByText(/Your session has ended/)).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/accounts$/);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('late@example.com');
  expect(
    sql(`SELECT count(*) FROM admin_account WHERE email = 'late@example.com';`),
  ).toMatch(/\b0\b/);
});

test('a native (no-JS) POST after the session ended gets a page, not raw JSON', async ({
  request,
  baseURL,
}) => {
  const response = await request.post('/admin/accounts', {
    form: { intent: 'add', email: 'x@example.com', password: 'x-temp-password-55' },
    headers: { accept: 'text/html', origin: baseURL ?? '' },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(401);
  const body = await response.text();
  expect(body).toContain('Your session has ended');
  expect(body).not.toContain('{"sessionEnded"');
});
