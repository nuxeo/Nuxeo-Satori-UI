import { type APIRequestContext, type Page } from '@playwright/test';

import { aWorkspacePath, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * A file opens in the full-screen viewer from every list in the application, not on its document
 * page (the old viewer): Search, a collection, the Dashboard and the nav drawer's Clipboard
 * (NXSAT-867). Browse is covered by `viewer.spec.ts`. The drawer's Favorites, Recently viewed and
 * Expired lists open their entries the same way, which `nav-drawer-open-in-viewer.spec.ts` covers.
 *
 * The spec makes its own folder in the account's personal workspace with two PDFs and a Note,
 * named with one unique term, and a collection holding the PDFs. Everything it made is deleted at
 * the end, and the clipboard is put back as it was.
 *
 * Load-bearing checks: the viewer's dialog opens with the file's name in its title bar, and the
 * address stays on the page the file was opened from. Previous file / Next file show the list's
 * other file. Negative: a Note still opens on its document page.
 */

let api: APIRequestContext;
let folder: { uid: string; path: string };
let collection: string;
const made: string[] = [];
const term = `nxsat867open${Date.now().toString(36)}`;
const FIRST = `${term} alpha.pdf`;
const SECOND = `${term} beta.pdf`;
const NOTE = `${term} gamma note`;
const docs: Record<string, string> = {};

/** A one-page text PDF. */
function pdf(text: string): Buffer {
  const stream = `BT /F1 36 Tf 72 700 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, n) => {
    offsets.push(out.length);
    out += `${n + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function create(parentPath: string, type: string, title: string, properties = {}) {
  const response = await api.post(`/nuxeo/api/v1/path${encodeURI(parentPath)}`, {
    data: {
      'entity-type': 'document',
      type,
      name: title,
      properties: { 'dc:title': title, ...properties },
    },
  });
  expect(response.status(), `creating ${title} should succeed`).toBe(201);
  const body = await response.json();
  made.push(body.uid);
  return { uid: body.uid as string, path: body.path as string };
}

async function createPdf(title: string) {
  const batch = (await (await api.post('/nuxeo/api/v1/upload/')).json()).batchId as string;
  const uploaded = await api.post(`/nuxeo/api/v1/upload/${batch}/0`, {
    headers: {
      'X-File-Name': title,
      'X-File-Type': 'application/pdf',
      'Content-Type': 'application/octet-stream',
    },
    data: pdf(title.split(' ').pop() ?? title),
  });
  expect(uploaded.ok(), `uploading ${title} should succeed`).toBe(true);
  const doc = await create(folder.path, 'File', title, {
    'file:content': { 'upload-batch': batch, 'upload-fileId': '0' },
  });
  docs[title] = doc.uid;
}

async function automation(operation: string, input: string, params: Record<string, unknown> = {}) {
  const response = await api.post(`/nuxeo/api/v1/automation/${operation}`, {
    data: { input, params, context: {} },
  });
  expect(response.ok(), `${operation} should succeed`).toBe(true);
  return response;
}

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
  folder = await create(await aWorkspacePath(api), 'Folder', uniqueTitle('NXSAT-867 open'));
  await createPdf(FIRST);
  await createPdf(SECOND);
  docs[NOTE] = (await create(folder.path, 'Note', NOTE, { 'note:note': 'Agenda' })).uid;

  const created = await api.post('/nuxeo/api/v1/automation/Collection.Create', {
    data: { params: { name: uniqueTitle('NXSAT-867 collection') }, context: {} },
  });
  expect(created.status(), 'Collection.Create should succeed').toBe(200);
  collection = (await created.json()).uid;
  made.push(collection);
  await automation('Document.AddToCollection', `docs:${docs[FIRST]},${docs[SECOND]}`, {
    collection,
  });
});

test.afterAll(async () => {
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

const viewer = (page: Page) => page.locator('nxs-viewer [role="dialog"]');
const fileName = (page: Page) => page.locator('nxs-viewer-title-bar h2');

/** The viewer is open on `title`, and the address is still the page it was opened from. */
async function expectViewerOn(page: Page, title: string, from: RegExp): Promise<void> {
  await expect(viewer(page)).toBeVisible();
  await expect(fileName(page)).toHaveText(title);
  expect(page.url()).not.toContain('/doc/');
  expect(page.url()).toMatch(from);
}

async function closeViewer(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Close preview' }).click();
  await expect(viewer(page)).toHaveCount(0);
}

test.describe('a file opens in the full-screen viewer from every list', () => {
  test('Search: a result opens in the viewer and steps to the next result; a Note opens its page', async ({
    signedIn: page,
  }) => {
    test.setTimeout(180_000);
    await page.goto('/#/search', { waitUntil: 'networkidle' });
    const input = page.locator('#global-header-search-input');
    const result = page.locator('lib-search .row-name-text', { hasText: SECOND });
    // Indexing is asynchronous: search again until the new documents are found.
    await expect(async () => {
      await input.fill(term);
      await input.press('Enter');
      await expect(result).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });

    await result.click();
    await expectViewerOn(page, SECOND, /#\/search/);
    // Among the results, in their order: the other PDF is one step away. The Note is not among
    // them (it has no file), nor the folder.
    const previous = page.getByRole('button', { name: 'Previous file' });
    const next = page.getByRole('button', { name: 'Next file' });
    await expect(async () => {
      expect((await previous.isEnabled()) || (await next.isEnabled())).toBe(true);
    }).toPass();
    await ((await next.isEnabled()) ? next : previous).click();
    await expect(fileName(page)).toHaveText(FIRST);
    await closeViewer(page);

    await page.locator('lib-search .row-name-text', { hasText: NOTE }).click();
    await expect(page).toHaveURL(new RegExp(`/doc/${docs[NOTE]}`));
    await expect(viewer(page)).toHaveCount(0);
  });

  test('a collection: a member opens in the viewer among the members', async ({
    signedIn: page,
  }) => {
    await page.goto(`/#/collections/${collection}`, { waitUntil: 'networkidle' });
    await page
      .locator('lib-collection-detail .nxs-document-list__open', { hasText: FIRST })
      .click();
    await expectViewerOn(page, FIRST, new RegExp(`#/collections/${collection}`));
    await page.getByRole('button', { name: 'Next file' }).click();
    await expect(fileName(page)).toHaveText(SECOND);
    await closeViewer(page);
  });

  test('the Dashboard: a recently edited file opens in the viewer', async ({ signedIn: page }) => {
    await page.goto('/#/dashboard', { waitUntil: 'networkidle' });
    const row = page.locator('tr.widget-row', { hasText: SECOND }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    await expectViewerOn(page, SECOND, /#\/dashboard/);
    await closeViewer(page);
  });

  test('the nav drawer: a clipboard file opens in the viewer; a clipboard Note on its page', async ({
    signedIn: page,
  }) => {
    await page.goto('/#/browse', { waitUntil: 'networkidle' });
    const before = await page.evaluate(() => localStorage.getItem('nuxeo_clipboard'));
    await page.evaluate(
      (entries) => localStorage.setItem('nuxeo_clipboard', JSON.stringify(entries)),
      [
        { uid: docs[SECOND], title: SECOND, type: 'File' },
        { uid: docs[NOTE], title: NOTE, type: 'Note' },
      ],
    );
    await page.reload({ waitUntil: 'networkidle' });

    await page.locator('a[sat-platform-nav-menu-item][data-nav-id="app.navbar.clipboard"]').click();
    await page.locator('button.clipboard-card-main', { hasText: SECOND }).click();
    await expectViewerOn(page, SECOND, /#\/browse/);
    await closeViewer(page);

    // The Note on the clipboard has nothing to view: its document page.
    await page.locator('button.clipboard-card-main', { hasText: NOTE }).click();
    await expect(page).toHaveURL(new RegExp(`/doc/${docs[NOTE]}`));
    await page.evaluate((saved) => {
      if (saved === null) localStorage.removeItem('nuxeo_clipboard');
      else localStorage.setItem('nuxeo_clipboard', saved);
    }, before);
  });
});
