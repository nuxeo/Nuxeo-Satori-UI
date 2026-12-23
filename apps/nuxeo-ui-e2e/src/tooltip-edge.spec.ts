import { type APIRequestContext } from '@playwright/test';

import { aWorkspacePath, createFile, removeDoc, uniqueTitle } from './e2e-data';
import { expect, newNuxeoApiContext, test } from './fixtures';

/**
 * A tooltip at the window's right edge stays on screen: Browse's header ends with More actions,
 * whose tooltip Material centred below it and cut off at the edge.
 *
 * The spec makes a folder holding one file in the account's personal workspace, checks the file
 * so the header shows the item actions, and deletes the folder at the end.
 *
 * Load-bearing: the More actions tooltip lies wholly inside the window. Negative: a header button
 * with room on both sides keeps its tooltip below it.
 */

let api: APIRequestContext;
let folder: { uid: string; path: string };
const FILE = uniqueTitle('tooltip edge file');

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
  const parent = await aWorkspacePath(api);
  const title = uniqueTitle('tooltip edge');
  const response = await api.post(`/nuxeo/api/v1/path${encodeURI(parent)}`, {
    data: {
      'entity-type': 'document',
      type: 'Folder',
      name: title,
      properties: { 'dc:title': title },
    },
  });
  expect(response.status(), 'creating the folder should succeed').toBe(201);
  const body = await response.json();
  folder = { uid: body.uid as string, path: body.path as string };
  expect(
    await createFile(api, folder.path, FILE),
    'creating the file should succeed',
  ).not.toBeNull();
});

test.afterAll(async () => {
  if (folder) await removeDoc(api, folder.uid);
  await api?.dispose();
});

test('More actions’ tooltip at the right edge of the header stays inside the window', async ({
  signedIn: page,
}, testInfo) => {
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  const row = page.locator('lib-browse tbody tr').filter({ hasText: FILE });
  await expect(row).toBeVisible();
  await row.getByRole('checkbox').check();

  const more = page.locator('.header-actions__bar').getByRole('button', { name: 'More actions' });
  await more.hover();
  const tooltip = page.locator('.mat-mdc-tooltip').filter({ hasText: 'More actions' });
  await expect(tooltip).toBeVisible();
  const box = await tooltip.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box, 'the tooltip should be laid out').not.toBeNull();
  expect(box!.x, 'the tooltip starts inside the window').toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, 'the tooltip ends inside the window').toBeLessThanOrEqual(width);
  // Since NXSAT-913 the avatar sits after More actions, as in the design, so the button is no longer
  // at the window's edge and its tooltip fits centred below it: the guarantee is that it stays inside.
  await page.screenshot({ path: testInfo.outputPath('more-actions-tooltip.png') });

  // Load-bearing for the style fix, and negative for the edge: Add to collection has room on
  // both sides, so its tooltip stays below it, centred on it. While a leaked `position: fixed` made
  // every tooltip measure 0px wide, Material started this one at the button's centre instead.
  await page.mouse.move(0, 0);
  const upload = page.locator('.header-actions__bar').getByRole('button', {
    name: 'Add to collection',
  });
  await upload.hover();
  const below = page.locator('.mat-mdc-tooltip').filter({ hasText: 'Add to collection' });
  await expect(below).toBeVisible();
  const uploadBox = (await upload.boundingBox())!;
  const belowBox = (await below.boundingBox())!;
  expect(belowBox.y, 'below the button').toBeGreaterThan(uploadBox.y + uploadBox.height - 1);
  const centre = (r: { x: number; width: number }) => r.x + r.width / 2;
  expect(Math.abs(centre(belowBox) - centre(uploadBox)), 'centred on the button').toBeLessThan(2);
});

test('every header tooltip stays inside a 768px window', async ({ signedIn: page }, testInfo) => {
  await page.setViewportSize({ width: 768, height: 720 });
  await page.goto(`/#/browse${folder.path}`, { waitUntil: 'networkidle' });
  const row = page.locator('lib-browse tbody tr').filter({ hasText: FILE });
  await expect(row).toBeVisible();
  await row.getByRole('checkbox').check();

  const buttons = page.locator('.header-actions__bar button.mat-mdc-tooltip-trigger');
  const count = await buttons.count();
  expect(count, 'the header shows tooltip buttons').toBeGreaterThan(0);
  let checked = 0;
  for (let index = 0; index < count; index++) {
    const button = buttons.nth(index);
    if (!(await button.isVisible())) continue;
    await page.mouse.move(0, 700);
    await expect(page.locator('.mat-mdc-tooltip')).toHaveCount(0);
    await button.hover();
    const tooltip = page.locator('.mat-mdc-tooltip');
    await expect(tooltip).toBeVisible();
    const box = (await tooltip.boundingBox())!;
    const label = (await button.getAttribute('aria-label')) ?? `button ${index}`;
    expect(box.x, `${label}: starts inside the window`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${label}: ends inside the window`).toBeLessThanOrEqual(768);
    checked++;
  }
  expect(checked, 'at least one visible header button was checked').toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath('narrow-window.png') });
});
