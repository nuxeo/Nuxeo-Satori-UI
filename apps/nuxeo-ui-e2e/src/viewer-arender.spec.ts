import { type APIRequestContext, type Page, type Route } from '@playwright/test';

import { aWorkspacePath, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * NXSAT-909 — a file opted into ARender (the View tab's `preferARender`) opens in ARender inside the
 * full-screen viewer, and in the viewer's own stage, with a note and Try again, when ARender does not
 * answer.
 *
 * The local Nuxeo has no ARender, so the spec stands one in: it adds a fragment to the served
 * `bootstrap.json` naming a viewer origin, and one to `manifest.json` opting the View tab in, and
 * answers that origin and `Document.ARenderGetPreviewerUrl` through Playwright routes. Everything
 * else (the folder, its two PDFs, Browse, the viewer) is the real application on the real server.
 *
 * Load-bearing checks: the ARender frame shows inside the viewer's dialog, on the URL the server
 * answered, with no controls bar and Print disabled, while the address stays on Browse; Next file
 * opens the next file in a new frame; when the operation fails the note and the built-in PDF pages
 * show, and Try again brings ARender back. Negative: without the opt-in the operation is never
 * called and the built-in pages show.
 */

const ARENDER = 'https://arender.test';
const EVIDENCE = `${process.env['HOME']}/Desktop/agentic-ui-evidence/NXSAT-867/arender`;

let api: APIRequestContext;
let folder: { uid: string; path: string };
const made: string[] = [];
const term = uniqueTitle('NXSAT-909');
const FIRST = `${term} alpha.pdf`;
const SECOND = `${term} beta.pdf`;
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
  api = await newNuxeoApiContext();
  folder = await create(await aWorkspacePath(api), 'Folder', uniqueTitle('NXSAT-909 arender'));
  await createPdf(FIRST);
  await createPdf(SECOND);
});

test.afterAll(async () => {
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

/**
 * Adds one fragment to a configuration layer. The development server does not serve the layers
 * (its base href resolves them to `index.html`), so when the answer is not a layer the stand-in
 * answers with a layer holding only this fragment, in the shape the server's configuration
 * service sends.
 */
async function withFragment(
  route: Route,
  layer: 'bootstrap' | 'manifest',
  content: Record<string, unknown>,
): Promise<void> {
  const fragment = { name: 'nxsat-909-e2e', content };
  const response = await route.fetch();
  const served = await response.json().catch(() => null);
  if (served?.layer === layer && Array.isArray(served.fragments)) {
    served.fragments = [...served.fragments, fragment];
    return route.fulfill({ response, json: served });
  }
  return route.fulfill({
    json: { format: 'nuxeo-agentic-ui-config/1', layer, fragments: [fragment], diagnostics: [] },
  });
}

interface Stand {
  /** The documents `Document.ARenderGetPreviewerUrl` was asked for, in order. */
  readonly asked: string[];
  /** Whether the operation answers (as the `nuxeo-arender` addon does) or fails (404). */
  answers: boolean;
}

/**
 * Stands ARender in for the page: the viewer origin in the bootstrap, the operation, and the
 * previewer page itself. `optIn` adds the View tab's `preferARender` to the manifest.
 */
async function standInARender(page: Page, optIn: boolean): Promise<Stand> {
  const stand: Stand = { asked: [], answers: true };
  await page.route('**/agentic-ui-config/bootstrap.json', (route) =>
    withFragment(route, 'bootstrap', { integrations: { arender: { viewerOrigin: ARENDER } } }),
  );
  if (optIn) {
    await page.route('**/agentic-ui-config/manifest.json', (route) =>
      withFragment(route, 'manifest', {
        extensions: {
          slots: {
            tabs: [{ id: 'app.tabs.view', preferARender: { type: 'core.true' } }],
          },
        },
      }),
    );
  }
  await page.route('**/automation/Document.ARenderGetPreviewerUrl', async (route) => {
    const uid = (route.request().postDataJSON() as { input: string }).input;
    stand.asked.push(uid);
    if (!stand.answers) return route.fulfill({ status: 404, json: { status: 404 } });
    return route.fulfill({
      json: { previewerUrl: `${ARENDER}/arendergwt/?documentId=default,${uid},file:content` },
    });
  });
  await page.route(`${ARENDER}/**`, (route) => {
    const documentId = new URL(route.request().url()).searchParams.get('documentId') ?? '';
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>ARender</title><body style="font:20px sans-serif;margin:32px">
        <h1>ARender stand-in</h1><p id="document">${documentId}</p></body>`,
    });
  });
  return stand;
}

const viewer = (page: Page) => page.locator('nxs-viewer [role="dialog"]');
const fileName = (page: Page) => page.locator('nxs-viewer-title-bar h2');
const frame = (page: Page) => page.locator('nxs-viewer lib-viewer-arender-stage iframe');
const note = (page: Page) => page.locator('nxs-viewer nxs-banner.lib-viewer-host__arender-note');
const builtInPages = (page: Page) => page.locator('nxs-viewer [data-nxs-viewer-page]');
const print = (page: Page) => page.locator('nxs-viewer-title-bar [data-action-id="viewer.print"]');

/** Loads Browse on the folder for real, so the bootstrap and manifest are read again. */
async function openFolder(page: Page): Promise<void> {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('lib-browse tbody tr').filter({ hasText: FIRST })).toBeVisible();
}

async function openFile(page: Page, title: string): Promise<void> {
  await page
    .locator('lib-browse tbody tr')
    .filter({ hasText: title })
    .locator('.nxs-document-list__open')
    .click();
  await expect(viewer(page)).toBeVisible();
  await expect(fileName(page)).toHaveText(title);
}

test.describe('ARender in the full-screen viewer', () => {
  test('an opted-in file opens in ARender inside the viewer, and Next file in a new frame', async ({
    signedIn: page,
  }) => {
    const stand = await standInARender(page, true);
    await openFolder(page);

    await openFile(page, FIRST);
    await expect(frame(page)).toBeVisible();
    await expect(frame(page)).toHaveAttribute(
      'src',
      `${ARENDER}/arendergwt/?documentId=default,${docs[FIRST]},file:content`,
    );
    await expect(frame(page)).toHaveAttribute('title', `Annotations for ${FIRST}`);
    await expect(
      page.frameLocator('nxs-viewer lib-viewer-arender-stage iframe').locator('#document'),
    ).toHaveText(`default,${docs[FIRST]},file:content`);
    // ARender has its own page, zoom and print tools: the viewer's controls and pages are gone.
    await expect(page.locator('nxs-viewer-controls')).toHaveCount(0);
    await expect(builtInPages(page)).toHaveCount(0);
    await expect(print(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(print(page)).toHaveClass(/mat-mdc-button-disabled/);
    await expect(note(page)).toHaveCount(0);
    expect(page.url()).toContain('/browse');
    expect(page.url()).not.toContain('/doc/');
    await page.screenshot({ path: `${EVIDENCE}/01-arender-in-viewer.png` });

    // Whichever way Browse sorts the two, the other one is a step away.
    const previous = page.getByRole('button', { name: 'Previous file' });
    const next = page.getByRole('button', { name: 'Next file' });
    await expect(async () => {
      expect((await previous.isEnabled()) || (await next.isEnabled())).toBe(true);
    }).toPass();
    await ((await next.isEnabled()) ? next : previous).click();
    await expect(fileName(page)).toHaveText(SECOND);
    await expect(frame(page)).toHaveAttribute(
      'src',
      `${ARENDER}/arendergwt/?documentId=default,${docs[SECOND]},file:content`,
    );
    expect(stand.asked).toEqual([docs[FIRST], docs[SECOND]]);
    await page.screenshot({ path: `${EVIDENCE}/02-arender-next-file.png` });
  });

  test('when ARender does not answer, the viewer shows its own pages with a note, and Try again brings ARender back', async ({
    signedIn: page,
  }) => {
    const stand = await standInARender(page, true);
    stand.answers = false;
    await openFolder(page);

    await openFile(page, FIRST);
    await expect(note(page)).toBeVisible();
    await expect(note(page)).toContainText('We couldn’t open the enhanced viewer.');
    // The banner's own row: icon, message and Try again side by side, as wide as the page below.
    const [noteBox, pageBox] = [
      await note(page).boundingBox(),
      await page.locator('[data-nxs-viewer-page="1"]').boundingBox(),
    ];
    expect(Math.round(noteBox?.width ?? 0)).toBe(Math.round(pageBox?.width ?? -1));
    expect(Math.round(noteBox?.x ?? 0)).toBe(Math.round(pageBox?.x ?? -1));
    await expect(note(page)).toHaveCSS('display', 'flex');
    await expect(frame(page)).toHaveCount(0);
    await expect(builtInPages(page)).toHaveCount(1);
    await expect(page.locator('[data-nxs-viewer-page="1"] canvas').first()).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/03-arender-unavailable-fallback.png` });

    stand.answers = true;
    await note(page).getByRole('button', { name: 'Try again' }).click();
    await expect(frame(page)).toBeVisible();
    await expect(note(page)).toHaveCount(0);
    await expect(builtInPages(page)).toHaveCount(0);
    expect(stand.asked).toEqual([docs[FIRST], docs[FIRST]]);
    await page.screenshot({ path: `${EVIDENCE}/04-arender-after-try-again.png` });
  });

  test('without the opt-in, the viewer never asks ARender and shows its own pages', async ({
    signedIn: page,
  }) => {
    const stand = await standInARender(page, false);
    await openFolder(page);

    await openFile(page, FIRST);
    await expect(builtInPages(page)).toHaveCount(1);
    await expect(frame(page)).toHaveCount(0);
    await expect(note(page)).toHaveCount(0);
    expect(stand.asked).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}/05-no-opt-in-built-in.png` });
  });
});
