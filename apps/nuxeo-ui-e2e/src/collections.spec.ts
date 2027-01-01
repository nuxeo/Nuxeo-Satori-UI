import { expect, newNuxeoApiContext, test } from './fixtures';
import { type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { aWorkspacePath, createFile, removeDoc, uniqueTitle } from './e2e-data';

/**
 * Collections — the detail page reads a real collection. The collection is created by the spec
 * through `Collection.Create`, the operation the app itself uses, and deleted afterwards.
 */
let api: APIRequestContext;
let uid: string | null = null;
/** Everything else a spec made, removed with `uid` after it. */
const made: string[] = [];

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
});

test.afterEach(async () => {
  if (uid) await removeDoc(api, uid);
  uid = null;
  for (const id of made.splice(0)) await removeDoc(api, id);
});

test.afterAll(async () => {
  await api?.dispose();
});

/** Asks Nuxeo to index a write before it answers, so the page's one read of the index sees it. */
const SYNC_INDEX = { 'nx-es-sync': 'true' };

/**
 * Waits until the search index shows what a setup write made. The page reads the collection names
 * and a collection's members once, when it opens, so a write the index has not caught up with
 * would be missed for good and the spec would time out on the page, not on the setup.
 */
async function untilIndexed(what: string, count: () => Promise<number>): Promise<void> {
  await expect
    .poll(count, { message: `${what} in the search index`, timeout: 30_000 })
    .toBeGreaterThan(0);
}

async function collectionsNamed(name: string): Promise<number> {
  const response = await api.get('/nuxeo/api/v1/search/lang/NXQL/execute', {
    params: {
      query: `SELECT * FROM Document WHERE ecm:primaryType = 'Collection' AND dc:title = '${name}'`,
    },
  });
  return (await response.json()).entries?.length ?? 0;
}

async function membersOf(collection: string, fileUid: string): Promise<number> {
  const response = await api.get('/nuxeo/api/v1/search/pp/default_content_collection/execute', {
    params: { queryParams: collection, pageSize: 50 },
  });
  const entries: { uid: string }[] = (await response.json()).entries ?? [];
  return entries.filter((entry) => entry.uid === fileUid).length;
}

test.describe('collections', () => {
  test('shows the collection it was opened for', async ({ signedIn: page }) => {
    const name = uniqueTitle('e2e-collection');
    const created = await api.post('/nuxeo/api/v1/automation/Collection.Create', {
      data: { params: { name, description: 'created by the E2E suite' }, context: {} },
    });
    expect(created.status(), 'Collection.Create should succeed for the test account').toBe(200);
    uid = (await created.json()).uid;
    expect(uid).toBeTruthy();

    await page.goto(`/#/collections/${uid}`, { waitUntil: 'networkidle' });
    // The name is the page's heading in the app header, outside the page's own host.
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.locator('lib-collection-detail')).toBeVisible();
  });

  test('an unknown collection id does not render a collection', async ({ signedIn: page }) => {
    await page.goto(`/#/collections/${randomUUID()}`, { waitUntil: 'networkidle' });
    await expect(page.locator('app-shell')).toBeVisible();
    await expect(page.locator('lib-collection-detail .unavailable-title')).toHaveText(
      'Collection not found',
    );
  });

  /**
   * NXSAT-920 item 3. The rename error used to hang below the app header, where the page under it
   * painted over it: it was in the DOM and nothing could be read. `elementFromPoint` at the error is
   * the check that found it, and the only one that can — a visibility assertion passes on a covered
   * element. A unit test cannot say: jsdom has no layout.
   */
  for (const width of [1024, 1440, 1920]) {
    test(`the rename error is not covered by the header at ${width}px`, async ({
      signedIn: page,
    }) => {
      const first = uniqueTitle('e2e-rename-a');
      const second = uniqueTitle('e2e-rename-b');
      for (const name of [first, second]) {
        const created = await api.post('/nuxeo/api/v1/automation/Collection.Create', {
          data: { params: { name, description: 'created by the E2E suite' }, context: {} },
          headers: SYNC_INDEX,
        });
        expect(created.status()).toBe(200);
        made.push((await created.json()).uid);
        await untilIndexed(`collection ${name}`, () => collectionsNamed(name));
      }
      uid = made.shift() ?? null;

      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/#/collections/${uid}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Rename collection' }).click();
      const field = page.getByRole('textbox', { name: 'Collection name' });

      const errorIsOnTop = async (text: string): Promise<boolean> => {
        const error = page.locator('#collection-title-error');
        await expect(error).toHaveText(text);
        return error.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + 10, box.top + box.height / 2);
          return hit === element;
        });
      };

      await field.fill('');
      await field.press('Enter');
      expect(await errorIsOnTop('Enter a name for the collection.')).toBe(true);

      await field.fill(second.toUpperCase());
      await field.press('Enter');
      expect(await errorIsOnTop('A collection with this name already exists.')).toBe(true);
    });
  }

  /**
   * NXSAT-920 item 12. On a phone the page's actions wrap onto two rows. The header's height was
   * fixed for one, so the second row fell below the header, under the page, and five of the seven
   * actions could not be reached.
   */
  test('every header action is inside the header on a 390px phone with a file selected', async ({
    signedIn: page,
  }) => {
    test.setTimeout(120_000);
    const created = await api.post('/nuxeo/api/v1/automation/Collection.Create', {
      data: { params: { name: uniqueTitle('e2e-phone'), description: 'e2e' }, context: {} },
      headers: SYNC_INDEX,
    });
    expect(created.status()).toBe(200);
    uid = (await created.json()).uid;
    const file = await createFile(api, await aWorkspacePath(api), uniqueTitle('e2e-phone-file'));
    expect(file, 'a File in the test account workspace').not.toBeNull();
    made.push(file?.uid ?? '');
    const added = await api.post(`/nuxeo/api/v1/id/${file?.uid}/@op/Collection.AddToCollection`, {
      data: { params: { collection: uid }, context: {} },
      headers: SYNC_INDEX,
    });
    expect(added.status()).toBe(200);
    await untilIndexed('the file as a member', () => membersOf(uid ?? '', file?.uid ?? ''));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/#/collections/${uid}`, { waitUntil: 'networkidle' });
    // The members come from the search index, which lags the write.
    await page.getByRole('checkbox', { name: `Select ${file?.title}` }).check({ timeout: 60_000 });

    const actions = page.locator('.app-shell-page-actions button:visible');
    await expect(actions).toHaveCount(7);
    // Polled, not read once: the header grows after the actions appear (a resize observer measures
    // them, a signal carries the height into the header's minimum height), so the first reading can
    // come before the header has made room.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const header = document.querySelector('sat-app-header')?.getBoundingClientRect();
            if (!header) return ['no header'];
            return [...document.querySelectorAll('.app-shell-page-actions button')].flatMap(
              (button) => {
                const box = button.getBoundingClientRect();
                const label =
                  button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '?';
                return box.bottom > header.bottom + 0.5 || box.right > window.innerWidth + 0.5
                  ? [`${label}: bottom ${Math.round(box.bottom)} of ${Math.round(header.bottom)}`]
                  : [];
              },
            );
          }),
        { message: 'header actions outside the header', timeout: 10_000 },
      )
      .toEqual([]);
  });
});
