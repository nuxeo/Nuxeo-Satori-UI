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
/** A second folder for More actions, whose files a test renames and trashes (NXSAT-872). */
let actionsFolder: { uid: string; path: string; title: string };
/** A third folder for HTML, text and audio files, so the first folder's stepping order stays. */
let textFolder: { uid: string; path: string; title: string };
const made: string[] = [];

const PDF_TITLE = 'A three-page report.pdf';
const PICTURE_TITLE = 'B gradient picture.png';
const SECOND_TITLE = 'C second report.pdf';
const SUBFOLDER_TITLE = 'D subfolder';
const NOTE_TITLE = 'E meeting note';
const RENAME_TITLE = 'R rename me.pdf';
const RENAMED_TITLE = 'R renamed in the viewer.pdf';
const TRASH_TITLE = 'S trash me.pdf';
const AFTER_TITLE = 'T after the trashed one.pdf';
const HTML_TITLE = 'H release notes.html';
const TEXT_TITLE = 'I plain notes.txt';
const AUDIO_TITLE = 'J one second tone.wav';
const DATA_TITLE = 'K one long line.json';
/** JSON on one line far wider than the sheet: it scrolls sideways rather than wrapping. */
const DATA_BODY = JSON.stringify({ rows: Array.from({ length: 200 }, (_, n) => `value-${n}`) });

/**
 * The HTML file: a heading and a paragraph to find in the frame, and two ways a script could run if
 * the frame or the sanitiser let it, each of which would mark the app's own page.
 */
const HTML_BODY = [
  '<!doctype html><html><head><title>Notes</title></head><body>',
  '<h1>Release notes</h1><p>Static HTML shown in the viewer.</p>',
  '<script>parent.document.body.dataset.viewerScript = "ran"</script>',
  '<img src="missing.png" onerror="parent.document.body.dataset.viewerScript = \'ran\'">',
  '</body></html>',
].join('\n');
const TEXT_BODY = 'First line of the notes.\n<b>Angle brackets stay text.</b>\nLast line.';

/** One second of a 440 Hz tone as 8 kHz, 16-bit mono PCM WAV, which every browser decodes. */
function wav(): Buffer {
  const rate = 8000;
  const samples = rate;
  const data = Buffer.alloc(samples * 2);
  for (let at = 0; at < samples; at += 1) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * at) / rate) * 8000), at * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Where the evidence screenshots go: outside the repository, never committed. */
const EVIDENCE = `${process.env['HOME'] ?? '.'}/Desktop/agentic-ui-evidence/NXSAT-867/print-more`;
const UNDO_EVIDENCE = `${process.env['HOME'] ?? '.'}/Desktop/agentic-ui-evidence/NXSAT-908`;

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

async function createFile(
  type: string,
  title: string,
  mime: string,
  bytes: Buffer,
  parentPath = folder.path,
) {
  const { batch } = await upload(title, mime, bytes);
  return create(parentPath, type, title, {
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

  const actionsTitle = uniqueTitle('NXSAT-872 viewer actions');
  actionsFolder = { ...(await create(workspace, 'Folder', actionsTitle)), title: actionsTitle };
  for (const title of [RENAME_TITLE, TRASH_TITLE, AFTER_TITLE]) {
    await createFile('File', title, 'application/pdf', pdf(1), actionsFolder.path);
  }

  const textTitle = uniqueTitle('NXSAT-867 viewer text');
  textFolder = { ...(await create(workspace, 'Folder', textTitle)), title: textTitle };
  await createFile('File', HTML_TITLE, 'text/html', Buffer.from(HTML_BODY), textFolder.path);
  await createFile('File', TEXT_TITLE, 'text/plain', Buffer.from(TEXT_BODY), textFolder.path);
  await createFile('File', AUDIO_TITLE, 'audio/wav', wav(), textFolder.path);
  await createFile('File', DATA_TITLE, 'application/json', Buffer.from(DATA_BODY), textFolder.path);
});

test.afterAll(async () => {
  // The folders last, so a failed child delete still leaves nothing half-made in the workspace.
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

async function openFolder(page: Page): Promise<void> {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  await expect(page.locator('lib-browse tbody tr').filter({ hasText: PDF_TITLE })).toBeVisible();
}

async function openActionsFolder(page: Page): Promise<void> {
  await page.goto(`/#/browse${actionsFolder.path}`, { waitUntil: 'networkidle' });
  await expect(page.locator('lib-browse tbody tr').filter({ hasText: AFTER_TITLE })).toBeVisible();
}

const nameOf = (page: Page, title: string): Locator =>
  page
    .locator('lib-browse tbody tr')
    .filter({ hasText: title })
    .locator('.nxs-document-list__open');
const viewer = (page: Page): Locator => page.locator('nxs-viewer [role="dialog"]');
/**
 * The viewer's note (Link copied, Added to the clipboard). Not any `status` in the viewer: the
 * Properties panel inside it has live regions of its own since NXSAT-912.
 */
const viewerNote = (page: Page): Locator =>
  viewer(page).locator('.nxs-viewer__note').getByRole('status');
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
    await expect(
      page.locator('nxs-viewer').getByRole('complementary', { name: /^Details of / }),
    ).toBeVisible();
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
    // The viewer's own note, not the Properties panel's live regions ("Changes saved", loading).
    await expect(viewerNote(page)).toHaveText('Link copied');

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

test.describe('HTML, text and audio in the viewer (NXSAT-867)', () => {
  async function openTextFolder(page: Page): Promise<void> {
    await page.goto(`/#/browse${textFolder.path}`, { waitUntil: 'networkidle' });
    await expect(
      page.locator('lib-browse tbody tr').filter({ hasText: AUDIO_TITLE }),
    ).toBeVisible();
  }

  test('an HTML file opens in the viewer, shown in a frame that runs none of its script', async ({
    signedIn: page,
  }, testInfo) => {
    await openTextFolder(page);
    await nameOf(page, HTML_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(HTML_TITLE);

    const frame = page.locator('nxs-viewer iframe.lib-viewer-file-stage__html');
    // Load-bearing: the file's own markup is on screen, inside the frame.
    const inside = page.frameLocator('nxs-viewer iframe.lib-viewer-file-stage__html');
    await expect(inside.locator('h1')).toHaveText('Release notes');
    // By text: Angular's srcdoc sanitiser keeps no `id`, as on the document page.
    await expect(inside.getByText('Static HTML shown in the viewer.')).toBeVisible();
    // The frame takes the column's width, not the browser's 300px default for a frame.
    expect((await frame.boundingBox())?.width ?? 0).toBeGreaterThan(500);
    await expect(viewer(page)).not.toContainText('No preview for this file type.');
    // Negative: sandboxed with no permission, and neither the script nor the handler ran.
    await expect(frame).toHaveAttribute('sandbox', '');
    await expect(inside.locator('script, [onerror]')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.dataset['viewerScript'] ?? null)).toBeNull();
    // Not paged and not zoomable: no controls bar.
    await expect(controls(page)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('06-html.png') });
  });

  test('from inside the HTML frame, Tab leaves it and Escape then closes the viewer', async ({
    signedIn: page,
  }) => {
    // Known limit: Escape pressed in the frame stays in the frame's document. The way out the
    // docs give is Tab, which leaves a frame with nothing focusable in it.
    await openTextFolder(page);
    const name = nameOf(page, HTML_TITLE);
    await name.click();
    const inside = page.frameLocator('nxs-viewer iframe.lib-viewer-file-stage__html');
    await inside.locator('h1').click();
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() =>
        document.activeElement?.classList.contains('lib-viewer-file-stage__html'),
      ),
      'Tab should leave the frame',
    ).toBe(false);
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toHaveCount(0);
    await expect(name).toBeFocused();
  });

  test('a text file opens in the viewer as written, its angle brackets as text', async ({
    signedIn: page,
  }, testInfo) => {
    await openTextFolder(page);
    await nameOf(page, TEXT_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(TEXT_TITLE);

    const text = page.locator('nxs-viewer pre.lib-viewer-file-stage__text');
    // Load-bearing: the whole file, as written; `<b>` is shown, not obeyed.
    await expect(text).toHaveText(TEXT_BODY);
    await expect(text.locator('b')).toHaveCount(0);
    expect((await text.boundingBox())?.width ?? 0).toBeGreaterThan(500);
    await expect(controls(page)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('07-text.png') });
  });

  test('a long JSON line stays on screen and scrolls: Left and Right move it, not the file', async ({
    signedIn: page,
  }, testInfo) => {
    await openTextFolder(page);
    await nameOf(page, DATA_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(DATA_TITLE);
    const sheet = page.locator('nxs-viewer pre.lib-viewer-file-stage__text');
    await expect(sheet).toHaveText(DATA_BODY);
    // Load-bearing: the sheet keeps the column's width. Its 20,000px line once widened the column
    // and centred the sheet about 9,800px off screen, leaving the file area empty.
    await expect(sheet).toBeInViewport();
    const box = await sheet.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect(box?.width ?? 0).toBeLessThanOrEqual(960);

    // A named tab stop with a visible ring, as Safari does not focus a scroller on its own.
    await expect(sheet).toHaveAttribute('tabindex', '0');
    await expect(sheet).toHaveAttribute('role', 'region');
    await expect(sheet).toHaveAttribute('aria-label', DATA_TITLE);
    await sheet.focus();
    expect(await sheet.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('solid');

    // Load-bearing: the line is wider than the sheet, and ArrowRight scrolls it, on the same file.
    expect(await sheet.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => sheet.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press('ArrowLeft');
    await expect(titleBar(page).locator('h2')).toHaveText(DATA_TITLE);
    await page.screenshot({ path: testInfo.outputPath('08-json-long-line.png') });
    // Negative: from the title bar, ArrowLeft still steps to the previous file.
    await titleBar(page).getByRole('button', { name: 'Close preview' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(titleBar(page).locator('h2')).toHaveText(AUDIO_TITLE);
  });

  test('an audio file opens in the viewer in the browser’s player, and decodes', async ({
    signedIn: page,
  }, testInfo) => {
    await openTextFolder(page);
    await nameOf(page, AUDIO_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(AUDIO_TITLE);

    const audio = page.locator('nxs-viewer audio.lib-viewer-file-stage__audio');
    await expect(audio).toBeVisible();
    await expect(audio).toHaveAttribute('controls', '');
    await expect(audio).toHaveAttribute('src', /^blob:/);
    // Load-bearing: the browser read the file's length from the fetched bytes (one second).
    await expect
      .poll(() => audio.evaluate((node) => Math.round((node as HTMLAudioElement).duration)), {
        timeout: 10_000,
      })
      .toBe(1);
    await expect(controls(page)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('08-audio.png') });

    // Stepping back to the text file lets go of the audio's object URL.
    const url = (await audio.getAttribute('src')) as string;
    await titleBar(page).getByRole('button', { name: 'Previous file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(TEXT_TITLE);
    expect(await blobAlive(page, url), 'the audio’s blob URL should be revoked').toBe(false);
  });
});

/** What was in the page when the app asked the browser to print, recorded by a stubbed `print()`. */
interface PrintRecord {
  readonly sheets: number;
  readonly images: readonly { src: string; width: number; height: number }[];
  readonly styles: string;
}

/** Replaces `window.print` with a recorder, so the test sees what would print. */
async function stubPrint(page: Page): Promise<void> {
  await page.evaluate(() => {
    const records: unknown[] = [];
    (window as unknown as { __prints: unknown[] }).__prints = records;
    window.print = () => {
      const root = document.querySelector('.lib-viewer-print');
      records.push({
        sheets: root?.querySelectorAll('.lib-viewer-print__page').length ?? 0,
        images: [...(root?.querySelectorAll('img') ?? [])].map((image) => ({
          src: image.src,
          width: image.naturalWidth,
          height: image.naturalHeight,
        })),
        styles: root?.querySelector('style')?.textContent ?? '',
      });
    };
  });
}

async function printed(page: Page): Promise<PrintRecord> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __prints: unknown[] }).__prints.length))
    .toBe(1);
  return page.evaluate(
    () => (window as unknown as { __prints: PrintRecord[] }).__prints[0],
  ) as Promise<PrintRecord>;
}

/**
 * In print media, what is shown: whether the application root is drawn, and how many print sheets
 * are. The stylesheet the print adds is what decides it, so this is what a printer would get.
 */
async function printMedia(page: Page): Promise<{ app: string; sheets: string }> {
  await page.emulateMedia({ media: 'print' });
  const shown = await page.evaluate(() => ({
    app: getComputedStyle(document.querySelector('app-root') as Element).display,
    sheets: getComputedStyle(document.querySelector('.lib-viewer-print') as Element).display,
  }));
  return shown;
}

/** Whether a blob URL still answers: a revoked one does not. */
async function blobAlive(page: Page, url: string): Promise<boolean> {
  return page.evaluate(async (src) => {
    try {
      await (await fetch(src)).blob();
      return true;
    } catch {
      return false;
    }
  }, url);
}

test.describe('Print in the viewer (NXSAT-872)', () => {
  test('a PDF prints its pages alone, one per sheet, and lets go of them afterwards', async ({
    signedIn: page,
    browserName,
  }) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    await expect(page.locator('[data-nxs-viewer-page]')).toHaveCount(3);
    const print = titleBar(page).locator('[data-action-id="viewer.print"]');
    await expect(print).toBeEnabled();
    await expect(print).not.toHaveAttribute('aria-disabled', 'true');
    await stubPrint(page);
    await print.click();

    // Load-bearing: three sheets, each the page drawn at 150 dpi (612pt is 1275px), at the PDF's
    // own page size with no margin.
    const record = await printed(page);
    expect(record.sheets).toBe(3);
    expect(record.images).toHaveLength(3);
    for (const image of record.images) {
      expect(image.src).toMatch(/^blob:/);
      expect(image.width).toBe(1275);
      expect(image.height).toBe(1650);
    }
    expect(record.styles).toContain('@page { size: 612pt 792pt; margin: 0; }');

    // Load-bearing: in print media the application is not drawn, the sheets are.
    const media = await printMedia(page);
    expect(media).toEqual({ app: 'none', sheets: 'block' });
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-01-pdf-print-preview.png` });
    expect(await blobAlive(page, record.images[0].src)).toBe(true);
    if (browserName === 'chromium') {
      // What the browser would print, as a PDF: one page per sheet, nothing else. Chromium fires
      // a real `afterprint` once it has made it, which is what lets the sheets go here.
      const printedPdf = await page.pdf({ preferCSSPageSize: true });
      const pages = printedPdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? [];
      expect(pages.length, 'the printed PDF should have three pages').toBe(3);
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    }
    await page.emulateMedia({ media: 'screen' });

    // Load-bearing: afterprint removes the sheets and revokes their blob URLs.
    await expect(page.locator('.lib-viewer-print')).toHaveCount(0);
    for (const image of record.images) expect(await blobAlive(page, image.src)).toBe(false);
  });

  test('a picture prints alone, fitted to one sheet', async ({ signedIn: page, browserName }) => {
    await openFolder(page);
    await nameOf(page, PICTURE_TITLE).click();
    await expect(page.locator('nxs-viewer img.lib-viewer-file-stage__picture')).toBeVisible();
    await stubPrint(page);
    await titleBar(page).locator('[data-action-id="viewer.print"]').click();

    const record = await printed(page);
    // Load-bearing: one sheet, the picture (wider than tall, so landscape), and nothing else.
    expect(record.sheets).toBe(1);
    expect(record.images).toHaveLength(1);
    expect(record.images[0].width).toBeGreaterThan(record.images[0].height);
    expect(record.styles).toContain('@page { size: landscape; margin: 12mm; }');
    expect(record.styles).toContain('object-fit: contain');
    const media = await printMedia(page);
    expect(media).toEqual({ app: 'none', sheets: 'block' });
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-02-picture-print-preview.png` });
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.lib-viewer-print')).toHaveCount(0);
    expect(await blobAlive(page, record.images[0].src)).toBe(false);
  });

  test('a Note has nothing to print: Print is disabled, as Download is', async ({
    signedIn: page,
  }) => {
    await openFolder(page);
    await nameOf(page, SECOND_TITLE).click();
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(NOTE_TITLE);
    await expect(titleBar(page).locator('[data-action-id="viewer.print"]')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(titleBar(page).locator('[data-action-id="viewer.download"]')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

test.describe('More actions in the viewer (NXSAT-872)', () => {
  const more = (page: Page) => titleBar(page).locator('.nxs-document-toolbar__more');
  const menuItems = (page: Page) =>
    page.locator('.mat-mdc-menu-panel').locator('[role="menuitem"], [role="menuitemcheckbox"]');

  async function menuIds(page: Page): Promise<string[]> {
    await more(page).click();
    await expect(menuItems(page).first()).toBeVisible();
    // The menu fades in: wait until it has, so a screenshot shows it as the user sees it.
    await expect(page.locator('.mat-mdc-menu-panel')).toHaveCSS('opacity', '1');
    return menuItems(page).evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-action-id') ?? ''),
    );
  }

  test('lists the header menu for the file, without what the viewer has or leaves out', async ({
    signedIn: page,
    browserName,
  }) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    await expect(viewer(page)).toBeVisible();
    const ids = await menuIds(page);
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-03-more-actions-open.png` });
    // Load-bearing: what the account may do to the file, in the header's order.
    for (const id of ['rename', 'favorite', 'move', 'copy', 'delete', 'permissions', 'share']) {
      expect(ids, id).toContain(`app.headerActions.${id}`);
    }
    expect(ids.indexOf('app.headerActions.rename')).toBeLessThan(
      ids.indexOf('app.headerActions.delete'),
    );
    // Negative: what the viewer has its own button for, or leaves out.
    for (const id of ['download', 'copyLink', 'preview', 'addToCollection', 'showDetails']) {
      expect(ids, id).not.toContain(`app.headerActions.${id}`);
    }
    // The groups draw dividers, as in the header's menu.
    expect(await page.locator('.mat-mdc-menu-panel mat-divider').count()).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
  });

  test('Information opens the viewer’s Properties panel', async ({ signedIn: page }) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    const panel = page.locator('nxs-viewer').getByRole('complementary', { name: /^Details of / });
    await expect(panel).toBeVisible();
    // Closed by the user first, from the title bar's Properties toggle.
    await titleBar(page).locator('[data-action-id="viewer.properties"]').click();
    await expect(panel).toHaveCount(0);

    const ids = await menuIds(page);
    // With the manage group, before Manage Versions, as in the header's menu.
    expect(ids.indexOf('app.headerActions.information')).toBeGreaterThan(-1);
    expect(ids.indexOf('app.headerActions.information')).toBeLessThan(
      ids.indexOf('app.headerActions.permissions'),
    );
    await page
      .locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.information"]')
      .click();
    // Load-bearing: the viewer's own panel opens, and the viewer stays on top (Browse's details
    // panel, behind it, is not what the user is shown).
    await expect(panel).toBeVisible();
    await expect(viewer(page)).toBeVisible();
    await expect(titleBar(page).locator('[data-action-id="viewer.properties"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('Rename opens its dialog above the viewer, the title follows, and focus comes back', async ({
    signedIn: page,
    browserName,
  }) => {
    await openActionsFolder(page);
    await nameOf(page, RENAME_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(RENAME_TITLE);
    await more(page).click();
    await page.locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.rename"]').click();

    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    // Load-bearing: the dialog is drawn above the viewer (what is at its centre is the dialog), and
    // takes focus.
    const onTop = await dialog.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return !!hit && node.contains(hit);
    });
    expect(onTop, 'the rename dialog should be above the viewer').toBe(true);
    await expect(dialog.locator('input')).toBeFocused();
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-04-rename-dialog-over-viewer.png` });

    await dialog.locator('input').fill(RENAMED_TITLE);
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(dialog).toHaveCount(0);
    // Load-bearing: the viewer shows the new name, and focus is back inside the viewer.
    await expect(titleBar(page).locator('h2')).toHaveText(RENAMED_TITLE);
    await expect
      .poll(() => page.evaluate(() => !!document.activeElement?.closest('nxs-viewer')))
      .toBe(true);
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-05-renamed-in-viewer.png` });

    // Rename it back, so the next run in the other browser starts from the same names; this time
    // cancelled first, which must also return focus.
    await more(page).click();
    await page.locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.rename"]').click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => !!document.activeElement?.closest('nxs-viewer')))
      .toBe(true);
    await more(page).click();
    await page.locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.rename"]').click();
    await dialog.locator('input').fill(RENAME_TITLE);
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(RENAME_TITLE);
  });

  test('Delete moves the file to the trash and the viewer steps to the next one', async ({
    signedIn: page,
    browserName,
  }) => {
    await openActionsFolder(page);
    await nameOf(page, TRASH_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(TRASH_TITLE);
    const trashed = (await (
      await api.get(`/nuxeo/api/v1/path${encodeURI(actionsFolder.path)}/@children`)
    ).json()) as { entries: { uid: string; title: string }[] };
    const uid = trashed.entries.find((entry) => entry.title === TRASH_TITLE)?.uid ?? '';
    expect(uid).not.toBe('');
    // Zoomed in before it goes, so the next file taking its place can be seen to start again.
    const zoom = controls(page).locator('input.nxs-viewer-controls__zoom');
    await expect(zoom).toHaveValue(/^100\b/);
    await controls(page).getByRole('button', { name: 'Zoom in' }).click();
    await expect(zoom).toHaveValue(/^125\b/);

    await more(page).click();
    await page.locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.delete"]').click();
    const confirm = page.locator('mat-dialog-container');
    await expect(confirm).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-06-trash-confirm-over-viewer.png` });
    await confirm.getByRole('button', { name: 'Delete' }).click();

    // Load-bearing: the viewer no longer shows the trashed file; the next one is on screen, and
    // Nuxeo has it in the trash.
    await expect(titleBar(page).locator('h2')).toHaveText(AFTER_TITLE);
    await expect(titleBar(page).getByRole('button', { name: 'Next file' })).toBeDisabled();
    // Load-bearing: the next file took the trashed one's place (its index) and is at 100%, not
    // the trashed file's 125%.
    await expect(zoom).toHaveValue(/^100\b/);
    const state = await (await api.get(`/nuxeo/api/v1/id/${uid}`)).json();
    expect(state.isTrashed).toBe(true);
    // Stepping back never reaches the trashed file.
    await titleBar(page).getByRole('button', { name: 'Previous file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(RENAME_TITLE);
    await expect(titleBar(page).getByRole('button', { name: 'Previous file' })).toBeDisabled();
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-07-after-trash.png` });

    // Restore it for the other browser's run.
    await api.post('/nuxeo/api/v1/automation/Document.Untrash', {
      data: { input: uid, params: {} },
    });
  });

  test('Add to Clipboard adds the file on screen, not the row that opened it, and says so', async ({
    signedIn: page,
    browserName,
  }) => {
    const children = (await (
      await api.get(`/nuxeo/api/v1/path${encodeURI(folder.path)}/@children`)
    ).json()) as { entries: { uid: string; title: string; type: string }[] };
    const picture = children.entries.find((entry) => entry.title === PICTURE_TITLE);
    expect(picture, 'the picture should exist').toBeTruthy();
    const clipboard = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('nuxeo_clipboard') ?? '[]') as unknown);

    await openFolder(page);
    await page.evaluate(() => localStorage.removeItem('nuxeo_clipboard'));
    // Opened from the PDF's row, then stepped to the picture: the picture is the file on screen.
    await nameOf(page, PDF_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PDF_TITLE);
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);

    const ids = await menuIds(page);
    // Placement: with Move, Copy and Delete, before Move, as in the header's menu.
    expect(ids.indexOf('app.headerActions.addToClipboard')).toBeGreaterThan(-1);
    expect(ids.indexOf('app.headerActions.addToClipboard')).toBe(
      ids.indexOf('app.headerActions.move') - 1,
    );
    await page
      .locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.addToClipboard"]')
      .click();

    // Load-bearing: the clipboard holds exactly the picture, not the PDF whose row opened the
    // viewer, and the viewer's note says it was added.
    expect(await clipboard()).toEqual([
      { uid: picture?.uid, title: PICTURE_TITLE, type: picture?.type },
    ]);
    const note = viewerNote(page);
    await expect(note).toHaveText(`Added “${PICTURE_TITLE}” to the clipboard.`);
    await expect(page.locator('.mat-mdc-menu-panel')).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-09-add-to-clipboard.png` });

    // Now on the clipboard: the menu offers Remove from Clipboard in Add's place (NXSAT-908).
    const now = await menuIds(page);
    expect(now).not.toContain('app.headerActions.addToClipboard');
    expect(now.indexOf('viewer.removeFromClipboard')).toBe(
      now.indexOf('app.headerActions.move') - 1,
    );
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('nuxeo_clipboard'));
  });

  test('Undo after Add to Clipboard takes off only that file, by keyboard, and the drawer follows; Remove takes Add’s place', async ({
    signedIn: page,
    browserName,
  }) => {
    const children = (await (
      await api.get(`/nuxeo/api/v1/path${encodeURI(folder.path)}/@children`)
    ).json()) as { entries: { uid: string; title: string; type: string }[] };
    const byTitle = (title: string) => children.entries.find((entry) => entry.title === title);
    const picture = byTitle(PICTURE_TITLE);
    const report = byTitle(PDF_TITLE);
    expect(picture && report, 'the picture and the report should exist').toBeTruthy();
    const clipboard = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('nuxeo_clipboard') ?? '[]') as unknown);
    const kept = { uid: report?.uid, title: PDF_TITLE, type: report?.type };

    await openFolder(page);
    // The report was on the clipboard before: Undo must leave it there.
    await page.evaluate((entry) => {
      localStorage.setItem('nuxeo_clipboard', JSON.stringify([entry]));
      window.dispatchEvent(new Event('clipboard-changed'));
    }, kept);
    await nameOf(page, PDF_TITLE).click();
    await titleBar(page).getByRole('button', { name: 'Next file' }).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);
    await menuIds(page);
    await page
      .locator('.mat-mdc-menu-panel [data-action-id="app.headerActions.addToClipboard"]')
      .click();
    expect(await clipboard()).toEqual([
      kept,
      { uid: picture?.uid, title: PICTURE_TITLE, type: picture?.type },
    ]);

    const note = viewerNote(page);
    const undo = viewer(page).getByRole('button', {
      name: `Undo adding “${PICTURE_TITLE}” to the clipboard`,
      exact: true,
    });
    await expect(note).toHaveText(`Added “${PICTURE_TITLE}” to the clipboard.`);
    await expect(undo).toHaveText('Undo');
    // UX guide (Components, "Snackbar"), measured: 6px 8px 6px 16px, an 8px gap, a 40px Undo text
    // button and the 20px body line, so the box is 52px with the text on the button's centre line.
    const metrics = await viewer(page)
      .locator('.nxs-viewer__note')
      .evaluate((box) => {
        const text = box.querySelector('p')?.getBoundingClientRect();
        const button = box.querySelector('button')?.getBoundingClientRect();
        const style = getComputedStyle(box);
        return {
          height: box.getBoundingClientRect().height,
          padding: style.padding,
          gap: style.gap,
          lineHeight: text?.height,
          button: button?.height,
          offCentre:
            text && button
              ? Math.abs((text.top + text.bottom - button.top - button.bottom) / 2)
              : null,
        };
      });
    expect(metrics).toEqual({
      height: 52,
      padding: '6px 8px 6px 16px',
      gap: '8px',
      lineHeight: 20,
      button: 40,
      offCentre: 0,
    });
    // At 375px a long file name without spaces wraps, and Undo stays inside the viewer. The note's
    // text gets such a name here, in a span beside Angular's own text node (replacing that node
    // would stop the note updating): the layout, not the wording, is what is checked.
    await page.setViewportSize({ width: 375, height: 812 });
    await viewer(page)
      .locator('.nxs-viewer__note p')
      .evaluate((text) => {
        const long = document.createElement('span');
        long.className = 'e2e-long-name';
        long.textContent = ' “Quarterly_financial_report_FY2026_final_reviewed_v12.pdf”';
        text.append(long);
      });
    const narrow = await viewer(page)
      .locator('.nxs-viewer__note')
      .evaluate((box) => {
        const button = box.querySelector('button')?.getBoundingClientRect();
        const text = box.querySelector('p')?.getBoundingClientRect();
        return {
          right: button?.right ?? Infinity,
          textRight: text?.right ?? Infinity,
          width: innerWidth,
        };
      });
    // Load-bearing: before the fix Undo was drawn at 460–524px, off a 375px screen.
    expect(narrow.right).toBeLessThanOrEqual(narrow.width);
    expect(narrow.textRight).toBeLessThanOrEqual(narrow.right);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-01b-undo-375-long-name.png` });
    await viewer(page)
      .locator('.nxs-viewer__note p')
      .evaluate((text) => text.querySelector('.e2e-long-name')?.remove());
    await page.setViewportSize({ width: 1280, height: 720 });
    // The live region carries the text only; the button is not read into it.
    await expect(note.getByRole('button')).toHaveCount(0);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-01-undo-offered.png` });

    // Still there past a plain note's 3.2 seconds, so it can be reached.
    await page.waitForTimeout(4000);
    await expect(undo).toBeVisible();
    // By keyboard: Tab reaches it inside the viewer (its focus trap), and Enter presses it. WebKit
    // on macOS tabs only to fields unless Safari's "Press Tab to highlight each item" is on; Option
    // Tab reaches every control, as it does for a Safari user with the default setting.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    let reached = false;
    for (let presses = 0; presses < 40 && !reached; presses += 1) {
      await page.keyboard.press(tab);
      reached = await undo.evaluate((button) => button === document.activeElement);
    }
    expect(reached, 'Tab should reach Undo').toBe(true);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-02-undo-focused.png` });
    // Held by focus: past its 8 seconds, it stays while Undo has focus.
    await page.waitForTimeout(7000);
    await expect(undo).toBeVisible();
    await page.keyboard.press('Enter');

    // Load-bearing: only the picture is taken off; the report the user had put there stays.
    expect(await clipboard()).toEqual([kept]);
    await expect(note).toHaveText(`Removed “${PICTURE_TITLE}” from the clipboard.`);
    await expect(undo).toHaveCount(0);
    // Focus is back inside the viewer, which stays open on the picture.
    expect(await viewer(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
      true,
    );
    await expect(titleBar(page).locator('h2')).toHaveText(PICTURE_TITLE);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-03-after-undo.png` });

    // The Clipboard drawer follows: the report alone.
    await titleBar(page).getByRole('button', { name: 'Close preview' }).click();
    await expect(viewer(page)).toHaveCount(0);
    await page.locator('[data-nav-id="app.navbar.clipboard"]').click();
    await expect(page.locator('.clipboard-card-title')).toHaveText([PDF_TITLE]);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-04-clipboard-drawer.png` });

    // The report is on the clipboard: its menu offers Remove from Clipboard, not Add, in Add's
    // place; choosing it takes off the report alone, and the menu offers Add again.
    await page.keyboard.press('Escape');
    await nameOf(page, PDF_TITLE).click();
    await expect(titleBar(page).locator('h2')).toHaveText(PDF_TITLE);
    const ids = await menuIds(page);
    expect(ids).not.toContain('app.headerActions.addToClipboard');
    expect(ids.indexOf('viewer.removeFromClipboard')).toBe(
      ids.indexOf('app.headerActions.move') - 1,
    );
    const remove = page.locator(
      '.mat-mdc-menu-panel [data-action-id="viewer.removeFromClipboard"]',
    );
    await expect(remove).toHaveText(/Remove from Clipboard/);
    await expect(remove.locator('mat-icon')).toHaveAttribute(
      'data-mat-icon-name',
      'content_paste_off',
    );
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-05-remove-offered.png` });
    await remove.click();
    expect(await clipboard()).toEqual([]);
    await expect(note).toHaveText(`Removed “${PDF_TITLE}” from the clipboard.`);
    await expect(viewer(page).locator('.nxs-viewer__note-action')).toHaveCount(0);
    await page.screenshot({ path: `${UNDO_EVIDENCE}/${browserName}-06-removed.png` });
    const after = await menuIds(page);
    expect(after).toContain('app.headerActions.addToClipboard');
    expect(after).not.toContain('viewer.removeFromClipboard');
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('nuxeo_clipboard'));
  });

  test('at 375px Print is in More actions with Full screen and Copy link', async ({
    signedIn: page,
    browserName,
  }) => {
    await openFolder(page);
    await nameOf(page, PDF_TITLE).click();
    await expect(page.locator('[data-nxs-viewer-page]')).toHaveCount(3);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(titleBar(page).locator('[data-action-id="viewer.print"]')).toHaveCount(0);
    const ids = await menuIds(page);
    // Load-bearing: the three narrow-overflow actions come first, then the header's.
    expect(ids.slice(0, 3)).toEqual(['viewer.fullscreen', 'viewer.copyLink', 'viewer.print']);
    expect(ids).toContain('app.headerActions.rename');
    await page.screenshot({ path: `${EVIDENCE}/${browserName}-08-more-actions-375.png` });
    await stubPrint(page);
    await page.locator('.mat-mdc-menu-panel [data-action-id="viewer.print"]').click();
    expect((await printed(page)).sheets).toBe(3);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  });
});
