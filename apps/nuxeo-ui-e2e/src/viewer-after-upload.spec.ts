import { type APIRequestContext, type Page } from '@playwright/test';

import { aWorkspacePath, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * A file uploaded in Browse opens in the full-screen viewer, among the folder it went into, as its
 * row would: not on its document page (the old viewer), where every upload used to land
 * (NXSAT-867).
 *
 * The spec makes a folder in the account's personal workspace holding one PDF, uploads a second
 * through Create / Import, and deletes everything at the end.
 *
 * Load-bearing checks: after the upload the viewer's dialog is open on the uploaded file, the
 * address is still the folder's, and Previous file shows the PDF that was already there. Negative:
 * a Note created with New still opens on its document page, where its editor takes focus.
 */

let api: APIRequestContext;
let folder: { uid: string; path: string };
const term = `nxsat867upload${Date.now().toString(36)}`;
const EXISTING = `${term} alpha.pdf`;
const UPLOADED = `${term} beta.pdf`;
const NOTE = `${term} gamma note`;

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
    data: pdf('alpha'),
  });
  expect(uploaded.ok(), `uploading ${title} should succeed`).toBe(true);
  await create(folder.path, 'File', title, {
    'file:content': { 'upload-batch': batch, 'upload-fileId': '0' },
  });
}

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
  folder = await create(await aWorkspacePath(api), 'Folder', uniqueTitle('NXSAT-867 upload'));
  await createPdf(EXISTING);
});

test.afterAll(async () => {
  // The folder holds everything the spec made, the upload and the Note included.
  if (folder) await removeDoc(api, folder.uid);
  await api?.dispose();
});

const viewer = (page: Page) => page.locator('nxs-viewer [role="dialog"]');
const fileName = (page: Page) => page.locator('nxs-viewer-title-bar h2');

async function openCreateImport(page: Page, menu: 'Upload' | 'Create' = 'Upload'): Promise<void> {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  await expect(page.getByText(EXISTING)).toBeVisible();
  // The design's two menus in the app header (NXSAT-913) replaced the one Create / Import button.
  await page.getByRole('button', { name: new RegExp(`^${menu}`) }).click();
  await page
    .getByRole('menuitem', { name: menu === 'Upload' ? 'Upload File' : 'Create Document…' })
    .click();
  await expect(createImport(page)).toBeVisible();
}

/** The New / Import dialog, known by its tabs: the dialog itself has no name. */
function createImport(page: Page) {
  return page
    .getByRole('dialog')
    .filter({ has: page.getByRole('tablist', { name: 'Create or import' }) });
}

test.describe('after an upload in Browse', () => {
  test('the uploaded file opens in the full-screen viewer, among the folder', async ({
    signedIn: page,
  }) => {
    await openCreateImport(page);
    const dialog = createImport(page);
    await dialog.getByRole('tab', { name: 'Import' }).click();
    await dialog.locator('input.nxs-dropzone__input').setInputFiles({
      name: UPLOADED,
      mimeType: 'application/pdf',
      buffer: pdf('beta'),
    });
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();

    await expect(viewer(page)).toBeVisible();
    // Import titles the document with the file's name, without its extension.
    await expect(fileName(page)).toHaveText(UPLOADED.replace(/\.pdf$/, ''));
    expect(page.url(), 'the address stays on the folder').not.toContain('/doc/');
    expect(page.url()).toContain('/browse');

    // Among the folder's files: the PDF that was already there is the previous one.
    await page.getByRole('button', { name: 'Previous file' }).click();
    await expect(fileName(page)).toHaveText(EXISTING);
  });

  test('a Note created with New still opens its document page', async ({ signedIn: page }) => {
    await openCreateImport(page, 'Create');
    const dialog = createImport(page);
    await dialog.getByRole('tab', { name: 'Create' }).click();
    await dialog
      .getByRole('listitem')
      .filter({ hasText: /^\s*Note\s*$/ })
      .click();
    await dialog.getByLabel('Title').fill(NOTE);
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();

    await expect(page).toHaveURL(/\/doc\//);
    await expect(viewer(page)).toHaveCount(0);
  });
});
