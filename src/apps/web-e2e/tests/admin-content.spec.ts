/**
 * US4 E2E (T056) — LOCAL target only, ordered after the public projects.
 * Resets the stack to the freshly-seeded, UNLAUNCHED state, then walks
 * quickstart §3–§4/§6–§7: guard behavior (SC-005, no redirect loops),
 * the forced password change, a real HEIC upload through the hydrated
 * library UI, the over-limit client refusal, per-field saves from two tabs
 * (FR-013b), pre-launch no-leak checks, the launch flow with the typed
 * take-offline phrase, and no CSP violations on admin pages. Leaves the
 * stack launched again for any later project.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  SEED_EMAIL,
  SEED_PASSWORD,
  seedAdmin,
  sql,
  truncateAll,
} from '../fixtures/local-db.js';

const OWN_PASSWORD = 'owner-chosen-password-42';
const HEIC_FIXTURE = join(
  import.meta.dirname,
  '../../../libs/images/src/__tests/fixtures/iphone-landscape.heic',
);

test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  truncateAll();
  seedAdmin();
});

const signIn = async (page: Page, email: string, password: string): Promise<void> => {
  await page.goto('/admin/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The POST must land (cookie set) before the test navigates anywhere else.
  await page.waitForURL(/\/admin(\/change-password)?$/);
};

test('guards: no loops, and unauthenticated requests reveal nothing (SC-005)', async ({
  page,
  request,
}) => {
  const signInPage = await request.get('/admin/sign-in');
  expect(signInPage.status()).toBe(200);
  // Single fetch encodes the redirect inside the .data payload; whatever the
  // transport status, the body must carry the sign-in redirect and no data.
  const data = await request.get('/admin/accounts.data?_routes=routes%2Fadmin.accounts', {
    maxRedirects: 0,
  });
  const dataBody = await data.text();
  expect(dataBody).toContain('/admin/sign-in');
  expect(dataBody).not.toContain('@');
  const action = await request.post('/admin/book', {
    form: { field_title: 'sneaky' },
    maxRedirects: 0,
  });
  expect([401, 403]).toContain(action.status());
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/sign-in$/);
});

test('the forced password change: seeded → own password → dashboard', async ({
  page,
}) => {
  await signIn(page, SEED_EMAIL, SEED_PASSWORD);
  await expect(page).toHaveURL(/\/admin\/change-password$/);
  // No loop: the page renders for the must-change session.
  await expect(
    page.getByRole('heading', { name: 'Choose a new password' }),
  ).toBeVisible();
  await page.getByLabel('Temporary password').fill(SEED_PASSWORD);
  await page.getByLabel(/New password/).fill(OWN_PASSWORD);
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
});

test('visitors see only the holding page before launch (FR-011c/FR-014a)', async ({
  browser,
}) => {
  const visitor = await browser.newContext();
  const page = await visitor.newPage();
  await page.goto('/');
  await expect(page.locator('body')).toContainText('coming soon');
  const html = await page.content();
  expect(html).not.toContain('Lighthouse');
  expect(html).toContain('noindex');
  await visitor.close();
});

test('a > 21 MB file shows the 20 MB message without any request (FR-016b)', async ({
  page,
}) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/photos');
  const bigPath = join(mkdtempSync(join(tmpdir(), 'tms-e2e-big-')), 'big.jpg');
  writeFileSync(bigPath, Buffer.alloc(22 * 1024 * 1024, 7));
  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') {
      uploads.push(request.url());
    }
  });
  await page.getByLabel(/Add photos/).setInputFiles(bigPath);
  await expect(page.getByText(/larger than 20 MB/)).toBeVisible();
  expect(uploads).toEqual([]);
});

test('real HEIC uploads travel the hydrated library UI and end ready (FR-016c)', async ({
  page,
}) => {
  test.setTimeout(10 * 60_000);
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/photos');
  await page
    .getByLabel(/Add photos/)
    .setInputFiles([HEIC_FIXTURE, HEIC_FIXTURE, HEIC_FIXTURE]);
  // Every file settles as uploaded, then processing turns them ready.
  await expect(page.getByText(/— uploaded/)).toHaveCount(3, { timeout: 120_000 });
  await expect(page.getByText('Ready', { exact: false }).first()).toBeVisible({
    timeout: 300_000,
  });
  await expect
    .poll(
      async () => {
        const out = sql("SELECT count(*) FROM photo WHERE status = 'ready';");
        return Number(out.trim().split('\n').at(-2)?.trim() ?? '0');
      },
      { timeout: 300_000 },
    )
    .toBe(3);
  // Give the first photo alt text so it can be used as content.
  await page.reload();
  await page
    .getByLabel(/Alt text/)
    .first()
    .fill('The cover art');
  await page.getByRole('button', { name: 'Save alt text' }).first().click();
  await expect
    .poll(async () => {
      const out = sql("SELECT count(*) FROM photo WHERE alt_text = 'The cover art';");
      return Number(out.trim().split('\n').at(-2)?.trim() ?? '0');
    })
    .toBe(1);
});

const saveBook = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
};

test('two tabs: per-field saves keep the other admin’s newer title (FR-013b)', async ({
  browser,
}) => {
  const makeTab = async (): Promise<{ context: BrowserContext; page: Page }> => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, SEED_EMAIL, OWN_PASSWORD);
    await page.goto('/admin/book');
    return { context, page };
  };
  const tabA = await makeTab();
  const tabB = await makeTab();
  // B saves a new title after A loaded.
  await tabB.page.getByLabel('Title', { exact: true }).fill('B’s title');
  await saveBook(tabB.page);
  // A saves the subtitle TWICE from its stale snapshot.
  await tabA.page.getByLabel(/Subtitle/).fill('A’s subtitle');
  await saveBook(tabA.page);
  await tabA.page.getByLabel(/Subtitle/).fill('A’s second subtitle');
  await saveBook(tabA.page);
  const title = sql('SELECT title FROM book;');
  expect(title).toContain('B’s title');
  expect(sql('SELECT subtitle FROM book;')).toContain('A’s second subtitle');
  // And the title round again: A writes title, B overwrites, A touches subtitle.
  await tabA.page.getByLabel('Title', { exact: true }).fill('A’s title');
  await saveBook(tabA.page);
  await tabB.page.getByLabel('Title', { exact: true }).fill('B’s final title');
  await saveBook(tabB.page);
  await tabA.page.getByLabel(/Subtitle/).fill('A’s third subtitle');
  await saveBook(tabA.page);
  expect(sql('SELECT title FROM book;')).toContain('B’s final title');
  await tabA.context.close();
  await tabB.context.close();
});

test('content entry, the launch gate, and the typed take-offline phrase (quickstart §3–§4)', async ({
  page,
  browser,
}) => {
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  // Finish the book (title/subtitle exist from the previous test).
  await page.goto('/admin/book');
  await page.getByLabel('Title', { exact: true }).fill('The Lighthouse Letters');
  await page.getByLabel(/Blurb/).fill('Letters from a keeper.');
  await page.getByLabel(/Cover photo/).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Add retailer link' }).click();
  await page.getByLabel('Retailer', { exact: true }).fill('Bookshop');
  await page.getByLabel(/Link \(https/).fill('https://bookshop.example/book');
  await saveBook(page);
  // Author content.
  await page.goto('/admin/author');
  await page.getByLabel(/Name \(shown/).fill('Jane Author');
  await page
    .locator('#author-short-bio-label ~ div .ProseMirror, .ProseMirror')
    .first()
    .fill('Jane writes about the sea.');
  await page.locator('.ProseMirror').nth(1).fill('Thirty years beside the Atlantic.');
  await page.getByLabel('Headshot', { exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  // Pre-launch: the visitor's HTML carries no book title (FR-014a).
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto('/');
  expect(await visitorPage.content()).not.toContain('Lighthouse');
  const aboutData = await visitor.request.get('/about.data?_routes=routes%2F_site.about');
  expect(await aboutData.text()).not.toContain('Atlantic');
  // Launch from the dashboard.
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Launch the site' }).click();
  await expect(page.getByText('The site is live.')).toBeVisible();
  // SC-003: the visitor sees it on the next load.
  await visitorPage.goto('/');
  await expect(visitorPage.getByRole('heading', { level: 1 })).toContainText(
    'The Lighthouse Letters',
  );
  // Un-launch demands the typed phrase (FR-011c; research R14).
  await page.getByRole('button', { name: 'Take the site offline' }).click();
  await page.getByLabel('Confirmation phrase').fill('wrong phrase');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Take the site offline' })
    .click();
  await expect(page.getByText(/didn’t match/)).toBeVisible();
  await page.getByRole('button', { name: 'Take the site offline' }).click();
  await page.getByLabel('Confirmation phrase').fill('take the site offline');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Take the site offline' })
    .click();
  await expect(page.getByText(/temporarily unavailable/)).toBeVisible();
  // The visitor gets the 503 holding page with no content or noindex signal.
  const offline = await visitor.request.get('/', { maxRedirects: 0 });
  expect(offline.status()).toBe(503);
  const offlineHtml = await offline.text();
  expect(offlineHtml).not.toContain('Lighthouse');
  expect(offlineHtml).not.toContain('noindex');
  await visitor.close();
  // Leave the stack launched for later projects.
  await page.getByRole('button', { name: 'Put the site back online' }).click();
  await expect(page.getByText('The site is live.')).toBeVisible();
});

test('no CSP violations across the admin pages', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(event.violatedDirective);
    });
  });
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  for (const path of [
    '/admin',
    '/admin/book',
    '/admin/author',
    '/admin/site',
    '/admin/photos',
    '/admin/accounts',
  ]) {
    await page.goto(path);
    expect(
      await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp),
    ).toEqual([]);
  }
});

test('the book form saves without JavaScript; a refusal keeps what was typed (R15)', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await signIn(page, SEED_EMAIL, OWN_PASSWORD);
  await page.goto('/admin/book');
  await page.getByLabel(/Subtitle/).fill('Saved without JavaScript');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  expect(sql('SELECT subtitle FROM book;')).toContain('Saved without JavaScript');
  // A refused native post re-renders the typed values next to the error.
  await page.getByLabel(/Subtitle/).fill('Not saved');
  await page
    .getByLabel(/Link \(https/)
    .first()
    .fill('http://insecure.example');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/use https:\/\/ instead/)).toBeVisible();
  await expect(page.getByLabel(/Subtitle/)).toHaveValue('Not saved');
  expect(sql('SELECT subtitle FROM book;')).toContain('Saved without JavaScript');
  await context.close();
});
