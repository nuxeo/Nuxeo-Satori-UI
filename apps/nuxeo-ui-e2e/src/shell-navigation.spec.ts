import { expect, newNuxeoApiContext, test } from './fixtures';
import { type APIRequestContext, type Page } from '@playwright/test';

import { removeDoc, uniqueTitle } from './e2e-data';

/**
 * NXSAT-920 items 9 and 10 — the shell's side drawers.
 *
 * Item 9: a drawer the ROUTE opened (Browse, after "Open original location" from a collection)
 * stayed open when Back returned to a page that is not in that drawer's section, squeezing the
 * page and leaving Browse highlighted.
 *
 * Item 10: the closed AI-chat drawer sat off the right edge and gave every page about 400 px of
 * horizontal overflow, which let the container scroll sideways.
 */
let api: APIRequestContext;
const uids: string[] = [];

test.beforeAll(async () => {
  api = await newNuxeoApiContext();
});

test.afterEach(async () => {
  while (uids.length) await removeDoc(api, uids.pop()!);
});

test.afterAll(async () => {
  await api?.dispose();
});

async function createCollection(): Promise<string> {
  const created = await api.post('/nuxeo/api/v1/automation/Collection.Create', {
    data: { params: { name: uniqueTitle('e2e-shell'), description: 'NXSAT-920' }, context: {} },
  });
  expect(created.status(), 'Collection.Create should succeed').toBe(200);
  const uid: string = (await created.json()).uid;
  uids.push(uid);
  return uid;
}

/** The side drawer on screen: open, and how wide. */
async function browseDrawer(page: Page) {
  return page.evaluate(() => {
    const drawer = document.querySelector('mat-sidenav.nav-drawer-sidenav');
    const open = !!drawer?.classList.contains('mat-drawer-opened');
    const browseNav = document.querySelector(
      'a[sat-platform-nav-menu-item][data-nav-id="app.navbar.browse"]',
    );
    return {
      open,
      width: drawer?.getBoundingClientRect().width ?? 0,
      browseNavState: `${browseNav?.getAttribute('aria-current')}|${browseNav?.className}`,
    };
  });
}

test.describe('shell side drawers (NXSAT-920)', () => {
  test('Back from a Browse folder to a collection does not leave the Browse tree open', async ({
    signedIn: page,
  }) => {
    const uid = await createCollection();
    await page.goto(`/#/collections/${uid}`);
    await expect(page.locator('lib-collection-detail')).toBeVisible();
    expect((await browseDrawer(page)).open, 'no drawer on a collection page').toBe(false);

    // "Open original location" from a member lands here, with nothing open: the route opens Browse.
    await page.evaluate(() => (window.location.hash = '#/browse'));
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toBeVisible();

    const whileOpen = (await browseDrawer(page)).browseNavState;
    await page.goBack();
    await expect(page.locator('lib-collection-detail')).toBeVisible();
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toHaveCount(0);
    // Browse is no longer the highlighted nav item.
    expect((await browseDrawer(page)).browseNavState).not.toBe(whileOpen);
  });

  test('a direct URL change to a collection closes a Browse tree the route had opened', async ({
    signedIn: page,
  }) => {
    const uid = await createCollection();
    await page.goto('/#/browse', { waitUntil: 'networkidle' });
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toBeVisible();

    await page.evaluate((id) => (window.location.hash = `#/collections/${id}`), uid);
    await expect(page.locator('lib-collection-detail')).toBeVisible();
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toHaveCount(0);
  });

  test('choosing another nav section closes a Browse tree the user opened', async ({
    signedIn: page,
  }) => {
    await page.goto('/#/dashboard', { waitUntil: 'networkidle' });
    await page.locator('a[sat-platform-nav-menu-item][data-nav-id="app.navbar.browse"]').click();
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toBeVisible();
    // Choosing another nav section is the user's own move: it closes the drawer.
    await page
      .locator('a[sat-platform-nav-menu-item][data-nav-id="app.navbar.collections"]')
      .click();
    await expect(page.locator('mat-sidenav.nav-drawer-sidenav.mat-drawer-opened')).toHaveCount(0);
  });

  test('the shell container cannot be scrolled sideways on any page', async ({
    signedIn: page,
  }) => {
    const uid = await createCollection();
    for (const hash of ['#/dashboard', '#/browse', `#/collections/${uid}`]) {
      await page.goto(`/${hash}`, { waitUntil: 'networkidle' });
      await expect(page.locator('mat-sidenav-container.shell-content')).toBeVisible();
      // What opening a collection did: something inside the container scrolled it sideways. The
      // closed AI drawer parked 400px right of the page made that possible.
      const moved = await page.evaluate(() => {
        const container = document.querySelector('mat-sidenav-container.shell-content')!;
        container.scrollLeft = 300;
        document.querySelector('.ai-chat-sidenav')?.scrollIntoView({ inline: 'center' });
        return {
          container: container.scrollLeft,
          page: document.documentElement.scrollLeft,
          content: document.querySelector('mat-sidenav-content')!.scrollLeft,
        };
      });
      expect(moved, `${hash}: nothing scrolled sideways`).toEqual({
        container: 0,
        page: 0,
        content: 0,
      });
    }
  });
});
