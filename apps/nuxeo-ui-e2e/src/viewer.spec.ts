import { type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { aWorkspacePath, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * The full-screen viewer opened from Browse (NXSAT-871), against a live Nuxeo.
 *
 * The spec makes its own folder in the account's personal workspace: a three-page PDF, a PNG
 * picture, a second PDF, a subfolder and a Note, in that order by title, so the files the viewer
 * steps through are known. Everything it made is deleted at the end, even when a test fails.
 *
 * Load-bearing checks: the PDF's pages are drawn (a canvas with pixels on it) and counted; the
 * picture's bottom edge is above the controls bar's top edge; zoom and rotate change the picture
 * and go back on the next file; focus returns to the name that opened the viewer. The negative
 * checks are that a folder and a Note do not open the viewer from their names. The viewer still
 * steps onto the Note from a neighbouring file, as the listing's files are every non-folder row.
 */

let api: APIRequestContext;
let folder: { uid: string; path: string; title: string };
const made: string[] = [];

const PDF_TITLE = 'A three-page report.pdf';
const PICTURE_TITLE = 'B gradient picture.png';
const SECOND_TITLE = 'C second report.pdf';
const SUBFOLDER_TITLE = 'D subfolder';
const NOTE_TITLE = 'E meeting note';

/** A text-only PDF of `pages` Letter pages, each saying its number. */
function pdf(pages: number): Buffer {
  const objects: (string | Buffer)[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`,
  ];
  const font = 3 + pages * 2;
  for (let i = 0; i < pages; i += 1) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    );
    const stream = `BT /F1 48 Tf 72 700 Td (Page ${i + 1}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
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

async function upload(name: string, type: string, bytes: Buffer): Promise<{ batch: string }> {
  const batch = (await (await api.post('/nuxeo/api/v1/upload/')).json()).batchId as string;
  const response = await api.post(`/nuxeo/api/v1/upload/${batch}/0`, {
    headers: {
      'X-File-Name': name,
      'X-File-Type': type,
      'Content-Type': 'application/octet-stream',
    },
    data: bytes,
  });
  expect(response.ok(), `uploading ${name} should succeed`).toBe(true);
  return { batch };
}

async function create(
  parentPath: string,
  type: string,
  title: string,
  properties: Record<string, unknown> = {},
): Promise<{ uid: string; path: string }> {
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
  return { uid: body.uid, path: body.path };
}

async function createFile(type: string, title: string, mime: string, bytes: Buffer) {
  const { batch } = await upload(title, mime, bytes);
  return create(folder.path, type, title, {
    'file:content': { 'upload-batch': batch, 'upload-fileId': '0' },
  });
}

test.beforeAll(async ({ browser }) => {
  api = await newNuxeoApiContext();
  const workspace = await aWorkspacePath(api);
  const title = uniqueTitle('NXSAT-871 viewer');
  const created = await create(workspace, 'Folder', title);
  folder = { ...created, title };

  // The picture's bytes: 1600x1200, taller than the file area leaves at 900px, so the fit decides
  // its size. Drawn and encoded by the browser, which has a PNG encoder Node does not.
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1200;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    const gradient = context.createLinearGradient(0, 0, 1600, 1200);
    gradient.addColorStop(0, 'rgb(20, 60, 160)');
    gradient.addColorStop(1, 'rgb(220, 120, 40)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 1600, 1200);
    return canvas.toDataURL('image/png');
  });
  await page.close();
  const picture = Buffer.from(dataUrl.split(',')[1], 'base64');
  expect(picture.length, 'the picture should have bytes').toBeGreaterThan(1000);

  await createFile('File', PDF_TITLE, 'application/pdf', pdf(3));
  await createFile('Picture', PICTURE_TITLE, 'image/png', picture);
  await createFile('File', SECOND_TITLE, 'application/pdf', pdf(2));
  await create(folder.path, 'Folder', SUBFOLDER_TITLE);
  await create(folder.path, 'Note', NOTE_TITLE, { 'note:note': 'Agenda' });
});

test.afterAll(async () => {
  // The folder last, so a failed child delete still leaves nothing half-made in the workspace.
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

async function openFolder(page: Page): Promise<void> {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  await expect(page.locator('lib-browse tbody tr').filter({ hasText: PDF_TITLE })).toBeVisible();
}

const nameOf = (page: Page, title: string): Locator =>
  page
    .locator('lib-browse tbody tr')
    .filter({ hasText: title })
    .locator('.nxs-document-list__open');
const viewer = (page: Page): Locator => page.locator('nxs-viewer [role="dialog"]');
const titleBar = (page: Page): Locator => page.locator('nxs-viewer-title-bar');
const controls = (page: Page): Locator => page.locator('nxs-viewer-controls');

/** Whether a canvas has drawn anything but its blank background. */
async function canvasHasInk(canvas: Locator): Promise<boolean> {
  return canvas.evaluate((node) => {
    const element = node as HTMLCanvasElement;
    if (element.width === 0 || element.height === 0) return false;
    const context = element.getContext('2d');
    if (!context) return false;
    const { data } = context.getImageData(0, 0, element.width, element.height);
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3] > 0 && (data[at] < 200 || data[at + 1] < 200 || data[at + 2] < 200)) {
        return true;
      }
    }
    return false;
  });
}

test.describe('full-screen viewer from Browse', () => {
  test('a PDF’s name opens it: pages drawn and counted, Properties open, Next file steps', async ({
    signedIn: page,
  }, testInfo) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();

    await expect(viewer(page)).toBeVisible();
    await expect(titleBar(page).locator('h2')).toHaveText(PDF_TITLE);
    // Load-bearing: three page boxes, and the first one's canvas has ink on it.
    await expect(page.locator('[data-nxs-viewer-page]')).toHaveCount(3);
    const firstCanvas = page.locator('[data-nxs-viewer-page="1"] canvas').first();
    await expect.poll(() => canvasHasInk(firstCanvas), { timeout: 15_000 }).toBe(true);
    await expect(controls(page)).toContainText('of 3');
    await expect(page.locator('nxs-viewer nxs-properties-panel')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('01-pdf-open.png') });

    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);
    // The page count is the PDF's no more: a picture has none.
    await expect(page.locator('[data-nxs-viewer-page]')).toHaveCount(0);
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(SECOND_TITLE);
    await expect(page.locator('[data-nxs-viewer-page]')).toHaveCount(2);
    await expect(controls(page)).toContainText('of 2');
    // The subfolder is not a file to step to; the Note is, and has nothing to show.
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(NOTE_TITLE);
    await expect(viewer(page)).toContainText('No preview for this file type.');
    await expect(titleBar(page).getByRole('button', { name: 'Next file' })).toBeDisabled();
  });

  test('a picture opens fitted above the bar, zooms and turns, and both reset on Next file', async ({
    signedIn: page,
  }, testInfo) => {
    await openFolder(page);
    await nameOf(page, PICTURE_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);

    const picture = page.locator('nxs-viewer img.lib-viewer-file-stage__picture');
    await expect(picture).toBeVisible();
    await expect(controls(page).getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await expect(controls(page).getByRole('button', { name: /^Rotate/ })).toBeVisible();
    // Zoom and rotate only: a picture has no pages to step through.
    await expect(controls(page).getByRole('button', { name: 'Next page' })).toHaveCount(0);

    // Load-bearing: the fitted picture ends above the floating bar, not under it.
    const bar = controls(page).locator('.nxs-viewer-controls__bar');
    await expect
      .poll(async () => {
        const image = await picture.boundingBox();
        const strip = await bar.boundingBox();
        return image && strip ? strip.y - (image.y + image.height) : -1;
      })
      .toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath('02-picture-fitted.png') });

    const before = await picture.boundingBox();
    await controls(page).getByRole('button', { name: 'Zoom in' }).click();
    await expect
      .poll(async () => (await picture.boundingBox())?.width ?? 0)
      .toBeGreaterThan((before?.width ?? 0) + 1);
    await controls(page)
      .getByRole('button', { name: /^Rotate/ })
      .click();
    await expect(picture).toHaveCSS('transform', /matrix\(/);
    const turned = await picture.evaluate((node) => getComputedStyle(node).transform);
    expect(turned, 'the picture should be turned a quarter').toMatch(
      /matrix\((-?0(\.0+)?(e-\d+)?|-?[0-9.]+e-\d+), 1, -1,/,
    );
    await page.screenshot({ path: testInfo.outputPath('03-picture-zoomed-turned.png') });

    // Next file and back: the picture starts again at 100%, upright.
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(SECOND_TITLE);
    await titleBar(page).getByRole('button', { name: 'Previous file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);
    await expect(picture).toBeVisible();
    await expect
      .poll(async () => Math.round((await picture.boundingBox())?.width ?? 0))
      .toBe(Math.round(before?.width ?? 0));
    expect(await picture.evaluate((node) => getComputedStyle(node).transform)).toMatch(
      /matrix\(1, 0, 0, 1,/,
    );
  });

  test('Copy link and Download in the title bar work on the file on screen', async ({
    signedIn: page,
  }) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    await expect(viewer(page)).toBeVisible();

    await titleBar(page).locator('[data-action-id="viewer.copyLink"]').click();
    await expect(viewer(page).getByRole('status')).toHaveText('Link copied');

    const download = page.waitForEvent('download');
    await titleBar(page).locator('[data-action-id="viewer.download"]').click();
    // Load-bearing: the browser saves the file under its own name, fetched with the app's auth.
    expect((await download).suggestedFilename()).toBe(PDF_TITLE);
  });

  test('a folder still opens in Browse, and a Note on its page', async ({ signedIn: page }) => {
    await openFolder(page);
    await nameOf(page, SUBFOLDER_TITLE).click();
    await expect(page).toHaveURL(/\/browse\/.*D%20subfolder$|\/browse\/.*D subfolder$/);
    await expect(viewer(page)).toHaveCount(0);

    await openFolder(page);
    await nameOf(page, NOTE_TITLE).click();
    await expect(page).toHaveURL(/#\/doc\//);
    await expect(viewer(page)).toHaveCount(0);
  });

  test('the header’s Preview opens the ticked file', async ({ signedIn: page }, testInfo) => {
    await openFolder(page);
    await page
      .locator('lib-browse tbody tr')
      .filter({ hasText: SECOND_TITLE })
      .getByRole('checkbox')
      .check();
    await page.locator('[data-action-id="app.headerActions.preview"]').first().click();
    await expect(viewer(page)).toBeVisible();
    await expect(titleBar(page).locator('h2')).toHaveText(SECOND_TITLE);
    await page.screenshot({ path: testInfo.outputPath('04-header-preview.png') });
  });

  test('Escape and Close preview close it, and focus goes back to the name', async ({
    signedIn: page,
  }) => {
    await openFolder(page);
    const name = nameOf(page, PDF_TITLE);
    await name.click();
    await expect(viewer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toHaveCount(0);
    await expect(name).toBeFocused();

    await name.click();
    await expect(viewer(page)).toBeVisible();
    await titleBar(page).getByRole('button', { name: 'Close preview' }).click();
    await expect(viewer(page)).toHaveCount(0);
    await expect(name).toBeFocused();
  });

  test('at 375px wide the title bar fits', async ({ signedIn: page }, testInfo) => {
    // Opened at the desktop width, where the list shows the name, then narrowed: the viewer is the
    // window's width either way, and Browse's own phone layout is not what is under test.
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    await expect(viewer(page)).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    const bar = titleBar(page);
    const box = await bar.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(375);
    // Nothing in the bar is cut off at the right edge, and the name keeps room.
    const overflow = await bar.evaluate((node) => {
      const right = node.getBoundingClientRect().right;
      return Array.from(node.querySelectorAll('button, h2')).some(
        (child) => child.getBoundingClientRect().right > right + 0.5,
      );
    });
    expect(overflow, 'no control should spill out of the bar').toBe(false);
    expect((await bar.locator('h2').boundingBox())?.width ?? 0).toBeGreaterThan(60);
    await expect(bar.getByRole('button', { name: 'Close preview' })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('05-title-bar-375.png') });
  });
});
