import { mkdirSync } from 'node:fs';

import { type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { aWorkspacePath, isTrashed, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * The full-screen viewer's More actions is Browse's menu from every page that opens it, not only
 * from Browse (NXSAT-867). Before, a file opened from the Dashboard, Search, a drawer or a
 * collection offered only Add to Clipboard and Information, because the other entries' handlers
 * are Browse's and are registered only while Browse is mounted.
 *
 * The spec makes its own folder in the account's personal workspace with two PDFs, named with one
 * unique term, and deletes everything it made at the end.
 *
 * Load-bearing checks:
 * - opened from the Dashboard and from Search, the menu lists Browse's document actions;
 * - Rename from the Dashboard renames the file in Nuxeo, the viewer's title follows at once, and the
 *   dashboard's Recently edited row shows the new name once the viewer is closed;
 * - Delete from the Dashboard moves the file to the trash in Nuxeo, the viewer steps past it, and
 *   the dashboard no longer lists it.
 * Negative: Download, Copy link, Preview, Add to collection and Show details stay out of the menu.
 */

const EVIDENCE = `${process.env['HOME'] ?? '.'}/Desktop/agentic-ui-evidence/NXSAT-867/viewer-actions-any-page`;

let api: APIRequestContext;
let folder: { uid: string; path: string };
const made: string[] = [];
const term = `nxsat867menu${Date.now().toString(36)}`;
const FIRST = `${term} alpha.pdf`;
const SECOND = `${term} beta.pdf`;
const RENAMED = `${term} beta renamed.pdf`;
const docs: Record<string, string> = {};

/** The document actions Browse's More actions has for a file the account may change. */
const DOCUMENT_ACTIONS = [
  'startProcess',
  'favorite',
  'edit',
  'rename',
  'lock',
  'move',
  'copy',
  'export',
  'delete',
  'manageVersions',
  'permissions',
  'share',
  'subscribe',
].map((id) => `app.headerActions.${id}`);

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

async function createPdf(title: string): Promise<void> {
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

test.beforeAll(async () => {
  mkdirSync(EVIDENCE, { recursive: true });
  api = await newNuxeoApiContext();
  folder = await create(await aWorkspacePath(api), 'Folder', uniqueTitle('NXSAT-867 menu'));
  await createPdf(FIRST);
  // Last, so it is the dashboard's most recently edited file.
  await createPdf(SECOND);
});

test.afterAll(async () => {
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

const viewer = (page: Page): Locator => page.locator('nxs-viewer [role="dialog"]');
const titleBar = (page: Page): Locator => page.locator('nxs-viewer-title-bar');
const fileName = (page: Page): Locator => titleBar(page).locator('h2');
const more = (page: Page): Locator => titleBar(page).locator('.nxs-document-toolbar__more');
const menuItem = (page: Page, id: string): Locator =>
  page.locator(`.mat-mdc-menu-panel [data-action-id="${id}"]`);

/** Opens More actions and gives the IDs of its entries, in order. */
async function menuIds(page: Page): Promise<string[]> {
  await more(page).click();
  const items = page
    .locator('.mat-mdc-menu-panel')
    .locator('[role="menuitem"], [role="menuitemcheckbox"]');
  await expect(items.first()).toBeVisible();
  await expect(page.locator('.mat-mdc-menu-panel')).toHaveCSS('opacity', '1');
  return items.evaluateAll((entries) =>
    entries.map((entry) => entry.getAttribute('data-action-id') ?? ''),
  );
}

/** The menu lists Browse's document actions, and none of what the viewer leaves out. */
function expectBrowseMenu(ids: readonly string[]): void {
  for (const id of DOCUMENT_ACTIONS) expect(ids, id).toContain(id);
  expect(ids).toContain('app.headerActions.information');
  for (const id of ['download', 'copyLink', 'preview', 'addToCollection', 'showDetails']) {
    expect(ids, id).not.toContain(`app.headerActions.${id}`);
  }
}

/** The dashboard's Recently edited row for `title`. */
const editedRow = (page: Page, title: string): Locator =>
  page.locator('tr.widget-row', { hasText: title }).first();

test.describe('More actions in the viewer from any page (NXSAT-867)', () => {
  test('from the Dashboard: Browse’s menu, and Rename then Delete work and show at once', async ({
    signedIn: page,
    browserName,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/#/dashboard', { waitUntil: 'networkidle' });
    // The dashboard's widgets are read once: load it again until the new file is listed.
    await expect(async () => {
      await page.reload({ waitUntil: 'networkidle' });
      await expect(editedRow(page, SECOND)).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });

    await editedRow(page, SECOND).click();
    await expect(viewer(page)).toBeVisible();
    await expect(fileName(page)).toHaveText(SECOND);
    expectBrowseMenu(await menuIds(page));
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-01-dashboard-more-actions.png` });

    // Rename.
    await menuItem(page, 'app.headerActions.rename').click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    await dialog.locator('input').fill(RENAMED);
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(dialog).toHaveCount(0);
    // Load-bearing: the viewer's title follows at once, and Nuxeo has the new title.
    await expect(fileName(page)).toHaveText(RENAMED);
    const renamed = await (await api.get(`/nuxeo/api/v1/id/${docs[SECOND]}`)).json();
    expect(renamed.title).toBe(RENAMED);
    // Load-bearing: the list behind it was read again, without reloading the page.
    await expect(editedRow(page, RENAMED)).toHaveCount(1);
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-02-dashboard-renamed.png` });

    // Delete.
    await more(page).click();
    await menuItem(page, 'app.headerActions.delete').click();
    const confirm = page.locator('mat-dialog-container');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(confirm).toHaveCount(0);
    // Load-bearing: Nuxeo has it in the trash, and the viewer no longer shows it.
    await expect.poll(() => isTrashed(api, docs[SECOND])).toBe(true);
    await expect(fileName(page)).not.toHaveText(RENAMED);
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-03-dashboard-after-delete.png` });
    if (await viewer(page).count()) {
      await page.getByRole('button', { name: 'Close preview' }).click();
    }
    await expect(viewer(page)).toHaveCount(0);
    // Load-bearing: the dashboard no longer lists the trashed file, without a reload.
    await expect(editedRow(page, RENAMED)).toHaveCount(0);
    expect(page.url()).toMatch(/#\/dashboard/);
  });

  test('from Search: the same menu for a result', async ({ signedIn: page, browserName }) => {
    test.setTimeout(180_000);
    await page.goto('/#/search', { waitUntil: 'networkidle' });
    const input = page.locator('#global-header-search-input');
    const result = page.locator('lib-search .row-name-text', { hasText: FIRST });
    // Indexing is asynchronous: search again until the new document is found.
    await expect(async () => {
      await input.fill(term);
      await input.press('Enter');
      await expect(result).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });

    await result.click();
    await expect(viewer(page)).toBeVisible();
    await expect(fileName(page)).toHaveText(FIRST);
    expectBrowseMenu(await menuIds(page));
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-04-search-more-actions.png` });
    await page.keyboard.press('Escape');
  });
});
