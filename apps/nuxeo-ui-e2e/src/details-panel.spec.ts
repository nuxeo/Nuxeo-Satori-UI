import { type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';

import { aWorkspacePath, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * The document details panel (NXSAT-912), registered as `nxs.components.detailsPanel` and drawn by
 * Browse, the full-screen viewer and the document page, against a live Nuxeo.
 *
 * The spec makes its own folder in the account's personal workspace: two one-page PDFs (so the
 * viewer has a Next file) and a subfolder holding one Note (so a folder has a Contents count).
 * Everything it made is deleted at the end, even when a test fails.
 *
 * Load-bearing checks, each read back from Nuxeo through the API and not only from the screen:
 * - a saved value is stored, and is still shown after a real `page.reload()`;
 * - a Save sends only the properties that changed;
 * - Escape discards the draft, with nothing sent;
 * - while editing, Browse keeps the panel on the edited file and the viewer disables Previous and
 *   Next;
 * - a tag added in the panel is stored;
 * - an attachment upload is stored and Undo takes it off;
 * - a comment is posted, and the box stops at 250 characters with a count;
 * - a folder shows its Contents count;
 * - a comment with @, & and markup reads as text, though Nuxeo stores it as HTML (NXSAT-939 F3);
 * - Dublin Core shows Nature, Coverage and Expires, a Nature edit is stored, and an Expires left
 *   alone keeps its stored time (NXSAT-939 F4);
 *
 * Informational, not a verdict: axe runs over the panel in read and edit mode and what it finds is
 * recorded on the test. WCAG conformance is `phase-6-a11y`'s to decide (docs/accessibility.md, "The
 * rule"), with the pinned engine; that phase scans the panel in both modes.
 *
 * Negative checks: the positive control for the editing lock (not editing, the panel follows the
 * selection), and Save after Escape sending nothing.
 */

let api: APIRequestContext;
let folder: { uid: string; path: string; title: string };
let first: { uid: string; path: string };
let second: { uid: string; path: string };
let subfolder: { uid: string; path: string };
let longTitled: { uid: string; path: string };
let catalogued: { uid: string; path: string };
const made: string[] = [];

const FIRST_TITLE = 'A details first.pdf';
const SECOND_TITLE = 'B details second.pdf';
const SUBFOLDER_TITLE = 'C details subfolder';
const NOTE_TITLE = 'inside the subfolder';
/** A file with the Dublin Core values QA found missing from the panel (NXSAT-939, F4). */
const CATALOGUED_TITLE = 'D details catalogued.pdf';
/** About 190 characters, as in the QA report (NXSAT-939, F2). */
const LONG_TITLE =
  'Board pack Q4 2026 — consolidated financial statements, auditor management letter, ' +
  'treasury and liquidity review, capital expenditure plan and the risk register for approval.pdf';

/** Where the evidence screenshots go: outside the repository, never committed. */
const EVIDENCE = `${process.env['HOME'] ?? '.'}/Desktop/agentic-ui-evidence/NXSAT-912/evidence/st8`;

/** A text-only one-page PDF. */
function pdf(label: string): Buffer {
  const stream = `BT /F1 48 Tf 72 700 Td (${label}) Tj ET`;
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

async function createPdf(title: string): Promise<{ uid: string; path: string }> {
  const batch = (await (await api.post('/nuxeo/api/v1/upload/')).json()).batchId as string;
  const upload = await api.post(`/nuxeo/api/v1/upload/${batch}/0`, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(title),
      'X-File-Type': 'application/pdf',
    },
    data: pdf(title),
  });
  expect(upload.ok(), `uploading ${title} should succeed`).toBe(true);
  return create(folder.path, 'File', title, {
    'file:content': { 'upload-batch': batch, 'upload-fileId': '0' },
  });
}

async function stored(uid: string): Promise<Record<string, unknown>> {
  const response = await api.get(`/nuxeo/api/v1/id/${uid}`, { headers: { properties: '*' } });
  expect(response.status()).toBe(200);
  return (await response.json()).properties;
}

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
  const workspace = await aWorkspacePath(api);
  const title = uniqueTitle('NXSAT-912 details panel');
  folder = { ...(await create(workspace, 'Folder', title)), title };
  first = await createPdf(FIRST_TITLE);
  second = await createPdf(SECOND_TITLE);
  subfolder = await create(folder.path, 'Folder', SUBFOLDER_TITLE);
  await create(subfolder.path, 'Note', NOTE_TITLE, { 'note:note': 'Agenda' });
  // Next to the folder, not in it, so the folder's listing and the viewer's Next stay as they are.
  longTitled = await create(workspace, 'File', LONG_TITLE);
  catalogued = await create(workspace, 'File', CATALOGUED_TITLE, {
    'dc:nature': 'application',
    'dc:coverage': 'africa/Benin',
    // A picked day is stored at its UTC midnight; the time here proves a Save does not rewrite it.
    'dc:expired': '2027-01-31T15:45:00.000Z',
  });
});

test.afterAll(async () => {
  for (const uid of made.reverse()) await removeDoc(api, uid);
  await api?.dispose();
});

const row = (page: Page, title: string): Locator =>
  page.locator('lib-browse tbody tr').filter({ hasText: title });
/** The panel for a document, by the landmark name every host gives it. */
const panelOf = (page: Page, title: string): Locator =>
  page.getByRole('complementary', { name: `Details of ${title}` });
const titleBar = (page: Page): Locator => page.locator('nxs-viewer-title-bar');
/** The value of a section's row, by its label. */
const rowValue = (panel: Locator, section: string, label: string): Locator =>
  panel
    .locator(`nxs-panel-section[data-section="${section}"] dl > div`)
    .filter({ has: panel.page().locator('dt', { hasText: new RegExp(`^\\s*${label}\\s*$`) }) })
    .locator('dd');

async function openFolder(page: Page): Promise<void> {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  await openPanel(page);
}

/** Browse does not keep the panel open across a reload, so every load opens it again. */
async function openPanel(page: Page): Promise<void> {
  await expect(row(page, FIRST_TITLE)).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Toggle details panel' });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
}

/** Selects a row the way a click on its Modified cell does, which neither opens nor navigates. */
async function select(page: Page, title: string): Promise<Locator> {
  await row(page, title).locator('td').nth(2).click();
  const panel = panelOf(page, title);
  await expect(panel).toBeVisible();
  return panel;
}

/** The document `PUT`s the page sends, so a spec can say what a Save carried. */
function watchUpdates(page: Page, uid: string): Request[] {
  const seen: Request[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      new URL(request.url()).pathname.endsWith(`/api/v1/id/${uid}`)
    ) {
      seen.push(request);
    }
  });
  return seen;
}

async function axeViolations(page: Page, scope: Locator): Promise<string[]> {
  // CommonJS here (the e2e project has no `"type": "module"`), so `require.resolve` is available.
  const axePath = require.resolve('axe-core/axe.min.js');
  await page.addScriptTag({ path: axePath });
  const handle = await scope.elementHandle();
  return page.evaluate(async (element) => {
    type Violation = { id: string; nodes: { target: string[]; html: string }[] };
    type Axe = {
      run: (context: Element | null, options: object) => Promise<{ violations: Violation[] }>;
    };
    const axe = (window as unknown as { axe: Axe }).axe;
    const result = await axe.run(element, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    });
    return result.violations.map(
      (v) =>
        `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)}`).join(', ')}`,
    );
  }, handle);
}

test.describe('details panel in Browse', () => {
  test('a saved Description is stored, sent alone, and still shown after a reload', async ({
    signedIn: page,
  }, testInfo) => {
    const description = `Saved by the e2e run ${Date.now()}`;
    const updates = watchUpdates(page, first.uid);
    await openFolder(page);
    let panel = await select(page, FIRST_TITLE);

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await panel.getByLabel('Description').fill(description);
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Changes saved')).toBeVisible();

    // Load-bearing: one PUT, carrying the one property that changed.
    expect(updates).toHaveLength(1);
    const sent = updates[0].postDataJSON() as { properties: Record<string, unknown> };
    expect(Object.keys(sent.properties)).toEqual(['dc:description']);
    // Load-bearing: Nuxeo has it.
    expect((await stored(first.uid))['dc:description']).toBe(description);

    // Load-bearing: a real reload re-runs the app, and the panel reads it back from Nuxeo.
    await page.reload({ waitUntil: 'networkidle' });
    await openPanel(page);
    panel = await select(page, FIRST_TITLE);
    await expect(panel.getByText(description)).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/01-browse-saved-after-reload.png` });
    testInfo.annotations.push({
      type: 'evidence',
      description: '01-browse-saved-after-reload.png',
    });
  });

  test('Escape discards the draft and sends nothing', async ({ signedIn: page }) => {
    const before = (await stored(first.uid))['dc:description'];
    const updates = watchUpdates(page, first.uid);
    await openFolder(page);
    const panel = await select(page, FIRST_TITLE);

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await panel.getByLabel('Description').fill('This draft must not be stored');
    await page.keyboard.press('Escape');

    await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    // Load-bearing: Edit again starts from the stored value, not the discarded draft.
    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(panel.getByLabel('Description')).toHaveValue(String(before ?? ''));
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    // Negative: nothing was sent, and Nuxeo is unchanged.
    expect(updates).toHaveLength(0);
    expect((await stored(first.uid))['dc:description']).toBe(before);
  });

  test('while editing, the panel stays on the edited file; otherwise it follows the selection', async ({
    signedIn: page,
  }, testInfo) => {
    await openFolder(page);
    const panel = await select(page, FIRST_TITLE);

    // Positive control: not editing, selecting another row moves the panel to it.
    await select(page, SECOND_TITLE);
    await expect(panelOf(page, FIRST_TITLE)).toHaveCount(0);
    await select(page, FIRST_TITLE);

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    // The tabs are off while editing (prototype, Q12).
    await expect(panel.getByRole('tab', { name: 'Comments' })).toBeDisabled();
    await row(page, SECOND_TITLE).locator('td').nth(2).click();
    // Load-bearing: the panel is still the first file's, with the edit open.
    await expect(panelOf(page, FIRST_TITLE)).toBeVisible();
    await expect(panelOf(page, SECOND_TITLE)).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/02-browse-editing-locked.png` });
    testInfo.annotations.push({ type: 'evidence', description: '02-browse-editing-locked.png' });
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  test('a folder shows its Contents count', async ({ signedIn: page }) => {
    await openFolder(page);
    const panel = await select(page, SUBFOLDER_TITLE);
    await expect(panel.getByText('1 item', { exact: true })).toBeVisible();
  });

  test('an attachment is stored at once, and Undo takes it off again', async ({
    signedIn: page,
  }) => {
    await openFolder(page);
    const panel = await select(page, SECOND_TITLE);
    const name = 'details-attachment.txt';

    await panel.locator('input[type="file"]').setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from('attached by the e2e run'),
    });
    await expect(page.getByText(`Attached “${name}”.`)).toBeVisible();
    // Load-bearing: Nuxeo has it in `files:files`.
    await expect
      .poll(async () => ((await stored(second.uid))['files:files'] as unknown[]).length)
      .toBe(1);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(async () => ((await stored(second.uid))['files:files'] as unknown[]).length)
      .toBe(0);
  });
});

test.describe('details panel on the document page', () => {
  test('a tag added in the panel is stored and shown after a reload', async ({
    signedIn: page,
  }) => {
    const tag = `nxsat912-${Date.now()}`;
    await page.goto(`/#/doc/${first.uid}`, { waitUntil: 'networkidle' });
    const panel = panelOf(page, FIRST_TITLE);
    await expect(panel).toBeVisible();
    // The version control moved to the page header (ST7 decision).
    await expect(page.locator('.header-version nxs-manage-versions')).toBeVisible();

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    const tags = panel.getByRole('combobox', { name: 'Add a tag' });
    await tags.fill(tag);
    await tags.press('Enter');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Changes saved')).toBeVisible();

    // Load-bearing: stored, and read back after a real reload.
    await expect
      .poll(async () =>
        ((await stored(first.uid))['nxtag:tags'] as { label: string }[]).map((t) => t.label),
      )
      .toContain(tag);
    await page.reload({ waitUntil: 'networkidle' });
    // Tags is closed by default (only General info, Collections and Attachments open), so open it.
    const tagsHead = panelOf(page, FIRST_TITLE).getByRole('button', { name: 'Tags', exact: true });
    if ((await tagsHead.getAttribute('aria-expanded')) !== 'true') await tagsHead.click();
    await expect(panelOf(page, FIRST_TITLE).getByText(tag)).toBeVisible();
  });

  test('a comment is posted; the box stops at 250 characters and counts them', async ({
    signedIn: page,
  }, testInfo) => {
    const text = `Posted by the e2e run ${Date.now()}`;
    await page.goto(`/#/doc/${first.uid}`, { waitUntil: 'networkidle' });
    const panel = panelOf(page, FIRST_TITLE);
    await panel.getByRole('tab', { name: 'Comments' }).click();

    const box = panel.getByLabel('Add a comment');
    await box.fill('x'.repeat(260));
    // Load-bearing: the box holds 250, and says so.
    await expect(box).toHaveValue('x'.repeat(250));
    await expect(panel.getByText('250 / 250')).toBeVisible();

    await box.fill('   ');
    await expect(panel.getByRole('button', { name: 'Post', exact: true })).toBeDisabled();
    await box.fill(text);
    await panel.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(panel.getByText(text)).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/03-document-comment-posted.png` });
    testInfo.annotations.push({ type: 'evidence', description: '03-document-comment-posted.png' });

    // Load-bearing: Nuxeo has the comment.
    const comments = await api.get(`/nuxeo/api/v1/id/${first.uid}/@comment`);
    expect(comments.ok()).toBe(true);
    const texts = ((await comments.json()).entries as { text: string }[]).map((c) => c.text);
    expect(texts).toContain(text);
  });

  test('a very long name takes two lines at most, with the full name on hover (NXSAT-939 F2)', async ({
    signedIn: page,
  }) => {
    await page.goto(`/#/doc/${longTitled.uid}`, { waitUntil: 'networkidle' });
    const title = panelOf(page, LONG_TITLE).locator('.nxs-details-panel__title');
    await expect(title).toBeVisible();
    const box = await title.evaluate((node) => ({
      height: node.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(node).lineHeight),
      clipped: node.scrollHeight > node.clientHeight,
    }));
    // Load-bearing: two lines high, and the rest of the name is cut, not wrapped below.
    expect(box.height).toBeLessThanOrEqual(2 * box.lineHeight + 1);
    expect(box.clipped).toBe(true);
    await expect(title).toHaveAttribute('title', LONG_TITLE);
    await expect(title).toHaveText(LONG_TITLE);
  });

  test('a comment with @, & and markup reads as text, not as the HTML Nuxeo stores (NXSAT-939 F3)', async ({
    signedIn: page,
  }) => {
    const text = `Please check @QA & R&D <i>you</i> ${Date.now()}`;
    await page.goto(`/#/doc/${first.uid}`, { waitUntil: 'networkidle' });
    const panel = panelOf(page, FIRST_TITLE);
    await panel.getByRole('tab', { name: 'Comments' }).click();
    await panel.getByLabel('Add a comment').fill(text);
    await panel.getByRole('button', { name: 'Post', exact: true }).click();

    const read = text.replace('<i>you</i>', 'you');
    const body = panel.locator('.nxs-comments__body').filter({ hasText: read });
    // Load-bearing: decoded at once, from Nuxeo's answer to the post, and again after a reload.
    await expect(body).toHaveText(read);
    await page.reload({ waitUntil: 'networkidle' });
    await panelOf(page, FIRST_TITLE).getByRole('tab', { name: 'Comments' }).click();
    const again = panelOf(page, FIRST_TITLE)
      .locator('.nxs-comments__body')
      .filter({ hasText: read });
    await expect(again).toHaveText(read);
    await expect(again.locator('i')).toHaveCount(0);

    // Negative check: Nuxeo really does store the codes, so the panel is what decodes them.
    const comments = await api.get(`/nuxeo/api/v1/id/${first.uid}/@comment`);
    const storedTexts = ((await comments.json()).entries as { text: string }[]).map((c) => c.text);
    expect(storedTexts.some((t) => t.includes('&#64;QA &amp; R&amp;D'))).toBe(true);
  });

  test('Dublin Core shows Nature, Coverage and Expires; General info its state and creation date (NXSAT-939 F4)', async ({
    signedIn: page,
  }) => {
    await page.goto(`/#/doc/${catalogued.uid}`, { waitUntil: 'networkidle' });
    const panel = panelOf(page, CATALOGUED_TITLE);
    await expect(panel).toBeVisible();
    await expect(rowValue(panel, 'general', 'State')).toHaveText('Project');
    await expect(rowValue(panel, 'general', 'Created')).not.toHaveText('—');
    // Dublin Core is closed by default.
    const head = panel.getByRole('button', { name: 'Dublin Core', exact: true });
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
    // Load-bearing: labels from the vocabularies, and the stored day in UTC.
    await expect(rowValue(panel, 'dublinCore', 'Nature')).toHaveText('Application');
    await expect(rowValue(panel, 'dublinCore', 'Coverage')).toHaveText('Africa / Benin');
    await expect(rowValue(panel, 'dublinCore', 'Expires')).toHaveText('January 31, 2027');

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    const nature = panel.getByRole('combobox', { name: 'Nature' });
    await nature.click();
    await nature.fill('Report');
    await page.getByRole('option', { name: 'Report', exact: true }).click();
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Changes saved')).toBeVisible();

    // Load-bearing: Nature is stored; Expires, left alone, keeps its time (not rewritten to midnight).
    await expect.poll(async () => (await stored(catalogued.uid))['dc:nature']).toBe('report');
    const after = await stored(catalogued.uid);
    expect(after['dc:expired']).toBe('2027-01-31T15:45:00.000Z');
    expect(after['dc:coverage']).toBe('africa/Benin');
    await expect(rowValue(panel, 'dublinCore', 'Nature')).toHaveText('Report');
  });

  test('records what axe finds in the panel, read and edit (informational)', async ({
    signedIn: page,
  }, testInfo) => {
    // Not a verdict: phase-6-a11y owns WCAG conformance (docs/accessibility.md, "The rule").
    const record = (mode: string, violations: string[]): void => {
      testInfo.annotations.push({
        type: 'axe (informational)',
        description: `${mode}: ${violations.length ? violations.join('; ') : 'none'}`,
      });
    };
    await page.goto(`/#/doc/${first.uid}`, { waitUntil: 'networkidle' });
    const panel = panelOf(page, FIRST_TITLE);
    await expect(panel).toBeVisible();
    await expect(panel.getByText('General info')).toBeVisible();
    record('read mode', await axeViolations(page, panel));

    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(panel.getByLabel('Description')).toBeVisible();
    record('edit mode', await axeViolations(page, panel));
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
});

test.describe('details panel in the viewer', () => {
  test('editing disables Previous too, and Cancel gives it back', async ({ signedIn: page }) => {
    await openFolder(page);
    await row(page, SECOND_TITLE).locator('.nxs-document-list__open').click();
    await expect(titleBar(page).locator('h2')).toHaveText(SECOND_TITLE);
    const panel = page
      .locator('nxs-viewer')
      .getByRole('complementary', { name: `Details of ${SECOND_TITLE}` });
    const previous = titleBar(page).getByRole('button', { name: 'Previous file' });
    await expect(previous).toBeEnabled();
    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    // Load-bearing: the viewer cannot step back off the file being edited either.
    await expect(previous).toBeDisabled();
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(previous).toBeEnabled();
  });

  test('editing disables Next; a saved title reaches the title bar', async ({
    signedIn: page,
  }, testInfo) => {
    const renamed = 'A details first, renamed.pdf';
    await openFolder(page);
    await row(page, FIRST_TITLE).locator('.nxs-document-list__open').click();
    await expect(titleBar(page).locator('h2')).toHaveText(FIRST_TITLE);
    const panel = page
      .locator('nxs-viewer')
      .getByRole('complementary', { name: `Details of ${FIRST_TITLE}` });
    await expect(panel).toBeVisible();
    // The viewer's panel has no close button: its title bar toggles it.
    await expect(panel.getByRole('button', { name: 'Close details' })).toHaveCount(0);

    const next = titleBar(page).getByRole('button', { name: 'Next file' });
    await expect(next).toBeEnabled();
    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    // Load-bearing: the viewer cannot leave the file being edited.
    await expect(next).toBeDisabled();

    try {
      await panel.getByLabel('Title').first().fill(renamed);
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Changes saved')).toBeVisible();
      await expect(titleBar(page).locator('h2')).toHaveText(renamed);
      await expect(next).toBeEnabled();
      expect((await stored(first.uid))['dc:title']).toBe(renamed);
      await page.screenshot({ path: `${EVIDENCE}/04-viewer-saved-title.png` });
      testInfo.annotations.push({ type: 'evidence', description: '04-viewer-saved-title.png' });
    } finally {
      await api.put(`/nuxeo/api/v1/id/${first.uid}`, {
        data: { 'entity-type': 'document', properties: { 'dc:title': FIRST_TITLE } },
      });
    }
  });
});
