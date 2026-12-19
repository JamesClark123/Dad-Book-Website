/**
 * The upload queue survives the navigations it was built for (T056; T051;
 * research R8) — LOCAL target only, its own project ordered after the
 * other stateful ones. Starts from a freshly-seeded store whose admin has
 * already set their own password, then:
 * - selects 8 photos (the HEIC fixture repeated); the session row is
 *   deleted mid-batch (local-DB helper); the admin lands on sign-in with
 *   the "N photos are waiting" notice, signs in again IN THE SAME
 *   DOCUMENT, follows the chrome's status line to the library, presses
 *   Resume, and the batch ends with every photo `ready`, each listed
 *   exactly once, and no error;
 * - clicks "Book" mid-batch and the queue keeps sending from there.
 * A marker on `window` proves no step reloaded the document.
 */

import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  SEED_EMAIL,
  SEED_PASSWORD,
  seedAdmin,
  sql,
  truncateAll,
} from '../fixtures/local-db.js';

const HEIC_FIXTURE = join(
  import.meta.dirname,
  '../../../libs/images/src/__tests/fixtures/iphone-landscape.heic',
);
const BATCH = 8;

test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  truncateAll();
  seedAdmin();
  // Skip the forced password change (covered by admin-content.spec).
  sql('UPDATE admin_account SET must_change_password = false, password_self_set = true;');
});

/** `SELECT count(*) …` through psql's aligned output. */
const countOf = (query: string): number =>
  Number(sql(query).trim().split('\n').at(-2)?.trim() ?? '0');

const markDocument = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    (window as unknown as { __sameDocument?: boolean }).__sameDocument = true;
  });
};

const sameDocument = async (page: Page): Promise<boolean> =>
  page.evaluate(
    () => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true,
  );

const fillSignIn = async (page: Page): Promise<void> => {
  await page.getByLabel('Email').fill(SEED_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(SEED_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
};

const openLibraryFromNav = async (page: Page): Promise<void> => {
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Photos' })
    .click();
  await expect(page.getByRole('heading', { name: 'Photo library' })).toBeVisible();
};

test('a session deleted mid-batch: sign in again, Resume, every photo once (T056)', async ({
  page,
}) => {
  test.setTimeout(20 * 60_000);
  await page.goto('/admin/sign-in');
  await fillSignIn(page);
  await page.waitForURL(/\/admin$/);
  await openLibraryFromNav(page);

  // Hold the SECOND upload until the session is gone, so the batch is
  // reliably mid-flight when it ends.
  let releaseSecond: () => void = () => undefined;
  const sessionDeleted = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  let uploadPosts = 0;
  await page.route('**/admin/photos/upload', async (route) => {
    if (route.request().method() === 'POST') {
      uploadPosts += 1;
      if (uploadPosts === 2) {
        await sessionDeleted;
      }
    }
    await route.continue();
  });

  await markDocument(page);
  await page.getByLabel(/Add photos/).setInputFiles(Array(BATCH).fill(HEIC_FIXTURE));
  await expect(page.getByText(/— uploaded$/)).toHaveCount(1, { timeout: 120_000 });
  sql('DELETE FROM session;');
  releaseSecond();

  // Either the held upload's 401 pauses the queue (its "Sign in again" link
  // is client-side), or the library's poll is redirected to sign-in first.
  const signInAgain = page.getByRole('link', { name: 'Sign in again' });
  const signInHeading = page.getByRole('heading', { name: 'Admin sign-in' });
  await expect(signInAgain.or(signInHeading)).toBeVisible({ timeout: 60_000 });
  if (await signInAgain.isVisible()) {
    // The poll's redirect can unmount the link between the check and the
    // click; a bounded click then gives way to the heading assertion below
    // instead of waiting out the test's 20-minute timeout.
    await signInAgain.click({ timeout: 5_000 }).catch(() => undefined);
  }
  await expect(signInHeading).toBeVisible();
  await expect(page.getByText(`${BATCH - 1} photos are waiting to upload`)).toBeVisible();

  // Sign in again in the same document: the store survives.
  await fillSignIn(page);
  await page.waitForURL(/\/admin$/);
  expect(await sameDocument(page)).toBe(true);
  await expect(
    page.getByText(`${BATCH - 1} photos waiting to upload (paused)`),
  ).toBeVisible();
  await page.getByRole('link', { name: 'open the photo library' }).click();
  await expect(page).toHaveURL(/\/admin\/photos$/);
  await page.getByRole('button', { name: 'Resume' }).click();

  await expect(page.getByText(/— uploaded$/)).toHaveCount(BATCH, { timeout: 600_000 });
  await expect
    .poll(() => countOf("SELECT count(*) FROM photo WHERE status = 'ready';"), {
      timeout: 900_000,
      intervals: [5_000],
    })
    .toBe(BATCH);
  // Each photo exactly once: the 401'd file was re-sent, never duplicated.
  expect(countOf('SELECT count(*) FROM photo;')).toBe(BATCH);
  await expect(
    page.getByRole('list', { name: 'Photos' }).getByRole('listitem'),
  ).toHaveCount(BATCH, { timeout: 30_000 });
  await expect(page.getByText(/Upload failed|May already be uploaded/)).toHaveCount(0);
  expect(await sameDocument(page)).toBe(true);
});

test('navigating away mid-batch keeps the queue sending (T051)', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const before = countOf('SELECT count(*) FROM photo;');
  await page.goto('/admin/sign-in');
  await fillSignIn(page);
  await page.waitForURL(/\/admin$/);
  await openLibraryFromNav(page);
  await markDocument(page);
  await page
    .getByLabel(/Add photos/)
    .setInputFiles([HEIC_FIXTURE, HEIC_FIXTURE, HEIC_FIXTURE]);
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Book' })
    .click();
  await expect(page).toHaveURL(/\/admin\/book$/);
  // The chrome's line counts down to nothing as the queue drains.
  await expect(page.getByText(/waiting to upload/)).toHaveCount(0, { timeout: 300_000 });
  await expect
    .poll(() => countOf('SELECT count(*) FROM photo;'), { timeout: 60_000 })
    .toBe(before + 3);
  await openLibraryFromNav(page);
  await expect(page.getByText(/— uploaded$/)).toHaveCount(3);
  expect(await sameDocument(page)).toBe(true);
});
