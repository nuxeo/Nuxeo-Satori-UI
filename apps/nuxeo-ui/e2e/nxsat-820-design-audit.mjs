import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  assertIdentity,
  checkPageIdentity,
  checkRequestIdentity,
  watchNuxeoApiOrigins,
  ME_PATH,
} from '../../../scripts/beta-harness/identity-guard.mjs';
const root = resolve(import.meta.dirname, '../../..');
const require = createRequire(join(root, 'output/headless-audit/loader.cjs'));
const { chromium } = require('playwright');

// Explicit live or deterministic-fixture UI audit; fixture mode is not server integration proof.
// Credentials stay in memory and are never written to reports, traces, or screenshots.
const args = process.argv.slice(2);
const option = (name, fallback) =>
  args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback;
const baseURL = option('base-url', 'http://127.0.0.1:4205');
const phase = option('phase', 'current');
const mode = option('mode', 'live');
const only = option('only', 'all');
const fixtureRole = option('fixture-role', 'user');
if (!['admin', 'user'].includes(fixtureRole)) throw new Error('Fixture role must be admin or user');
if (!['live', 'fixture'].includes(mode)) throw new Error('Mode must explicitly be live or fixture');
if (mode === 'live' && only !== 'layout') {
  throw new Error(
    'Live mode supports only --only layout and requires nonempty Search results; functional scenarios require --mode fixture.',
  );
}
if (!/^[a-z0-9-]+$/i.test(phase)) throw new Error('Phase must be a plain filename segment');
const widths = option('widths', '1440,1024,768,390').split(',').map(Number);
const height = Number(option('height', '900'));
const themes = option('themes', 'light,dark').split(',');
const out = join(root, 'output/headless-audit', phase);
mkdirSync(out, { recursive: true });
const username = mode === 'fixture' ? `audit-fixture-${fixtureRole}` : process.env.NUXEO_USER;
const isAdministrator =
  mode === 'fixture' ? fixtureRole === 'admin' : username?.toLowerCase() === 'administrator';
const password = mode === 'fixture' ? 'nonsecret-fixture-value' : process.env.NUXEO_PASS;
if (!username || !password)
  throw new Error('NUXEO_USER and NUXEO_PASS are required; no credentials fallback');
const report = {
  mode:
    mode === 'live'
      ? 'live identity-verified read-only UI audit'
      : 'deterministic API fixture UI audit; NOT live-server integration or persistence proof',
  phase,
  fixtureRole: mode === 'fixture' ? fixtureRole : undefined,
  baseURL,
  startedAt: new Date().toISOString(),
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  worktreeChanges: execFileSync('git', ['diff', 'HEAD', '--name-only'], {
    cwd: root,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .filter(Boolean),
  cases: [],
  failures: [],
};
const browserServer = await chromium.launchServer({ channel: 'chrome', headless: true });
const browser = await chromium.connect(browserServer.wsEndpoint());
async function boundedCleanup(action, label) {
  let timer;
  try {
    await Promise.race([
      action(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} cleanup timed out`)), 10000);
      }),
    ]);
  } catch (error) {
    (report.cleanupWarnings ??= []).push(error.message);
  } finally {
    clearTimeout(timer);
  }
}
const frames = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function screenshot(page, id, fullPage = true, animations = 'disabled') {
  await frames(page);
  await page.screenshot({ path: join(out, `${id}.png`), fullPage, animations });
  return `${id}.png`;
}
async function settleExpandedNavigation(page) {
  await frames(page);
  const animations = await page.locator('sat-platform-nav').evaluate(async (nav) => {
    const finite = nav.getAnimations({ subtree: true }).filter((animation) => {
      const timing = animation.effect?.getComputedTiming();
      return timing && Number.isFinite(timing.endTime) && animation.playState !== 'finished';
    });
    await Promise.allSettled(finite.map((animation) => animation.finished));
    return finite.length;
  });
  await frames(page);
  const bounds = await page.locator('sat-platform-nav').evaluate((nav) => {
    const panel = nav.querySelector('.sat-platform-nav-panel-expanded');
    const panelRect = panel.getBoundingClientRect();
    return {
      panel: {
        left: panelRect.left,
        right: panelRect.right,
        top: panelRect.top,
        bottom: panelRect.bottom,
      },
      icons: [...nav.querySelectorAll('[data-nav-id] mat-icon')].map((icon) => {
        const rect = icon.getBoundingClientRect();
        return {
          id: icon.closest('[data-nav-id]').getAttribute('data-nav-id'),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          inside:
            rect.width > 0 &&
            rect.left >= Math.max(0, panelRect.left) &&
            rect.right <= panelRect.right &&
            rect.top >= panelRect.top &&
            rect.bottom <= panelRect.bottom,
        };
      }),
    };
  });
  check(bounds.icons.length > 0, 'No visible navigation icons were measured');
  check(
    bounds.icons.every((icon) => icon.inside),
    'Navigation icon extends outside the settled panel',
  );
  return { awaitedFiniteAnimations: animations, ...bounds };
}
async function installFixture(context, result) {
  result.fixtureRequests = [];
  const savedSearches = new Map([
    [
      'audit-saved',
      {
        id: 'audit-saved',
        title: 'Fixture invoices',
        params: { ecm_fulltext: 'invoice', dc_nature_agg: '["invoice"]' },
      },
    ],
  ]);
  let servedError = false;
  const docs = Array.from({ length: 120 }, (_, index) => ({
    'entity-type': 'document',
    uid: `audit-doc-${index + 1}`,
    title:
      index === 0
        ? 'Invoice <b>literal title</b> İfoo'
        : `Invoice ${String(index + 1).padStart(3, '0')} — Northern Europe contract`,
    type: index % 4 === 0 ? 'Picture' : 'File',
    path: `/default-domain/workspaces/Finance/<literal-path>/invoice-${index + 1}`,
    lastModified: '2026-11-25T10:30:00Z',
    properties: {
      'dc:title': `Invoice ${index + 1}`,
      'dc:description':
        'Quarterly invoice <b>literal description</b> for the Northern Europe supply agreement. Reviewed by the finance team.',
      'dc:creator': 'alex.morgan',
      'dc:lastContributor': 'casey.lee',
      'dc:created': '2026-10-11T10:00:00Z',
      'dc:nature': 'contract',
      'dc:coverage': 'europe',
      'dc:subjects': ['finance'],
      'file:content': { 'mime-type': 'application/pdf', length: 431000 },
      'ecm:currentLifeCycleState': 'approved',
    },
  }));
  await context.route('**/nuxeo/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    result.fixtureRequests.push({
      path: url.pathname,
      method: request.method(),
      params: Object.fromEntries(url.searchParams),
    });
    let body = { entries: [], resultsCount: 0 };
    if (url.pathname.endsWith('/me'))
      body = {
        id: username,
        username,
        isAdministrator,
        groups: isAdministrator ? ['administrators'] : [],
      };
    else if (url.pathname.includes('/search/pp/assets_search/execute'))
      body = { entries: docs.slice(0, 2), resultsCount: 2, aggregations: {} };
    else if (url.pathname.includes('/search/pp/default_content_collection/execute'))
      body = { entries: docs.slice(0, 1), resultsCount: 1 };
    else if (url.pathname.includes('/search/pp/default_search/execute')) {
      const size = Number(url.searchParams.get('pageSize') ?? 40),
        pageIndex = Number(url.searchParams.get('currentPageIndex') ?? 0);
      const query = url.searchParams.get('ecm_fulltext');
      if (query === 'audit error' && !servedError) {
        servedError = true;
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Deliberate UI audit fixture failure' }),
        });
      }
      const filtered = query === 'audit empty' ? [] : [...docs];
      if (url.searchParams.get('sortOrder') === 'asc') filtered.reverse();
      body = {
        'entity-type': 'documents',
        entries: filtered.slice(pageIndex * size, (pageIndex + 1) * size),
        resultsCount: filtered.length,
        pageSize: size,
        currentPageIndex: pageIndex,
        isNextPageAvailable: (pageIndex + 1) * size < filtered.length,
        aggregations: Object.fromEntries(
          Object.entries({
            dc_modified_agg: ['last24h', 'lastWeek', 'lastMonth'],
            dc_creator_agg: ['alex.morgan', 'casey.lee'],
            dc_nature_agg: ['contract', 'invoice'],
            dc_coverage_agg: ['europe', 'north-america'],
            dc_subjects_agg: ['finance', 'legal'],
            common_size_agg: ['tiny', 'small', 'medium'],
          }).map(([key, values]) => [
            key,
            { buckets: values.map((value) => ({ key: value, docCount: 60 })) },
          ]),
        ),
      };
    } else if (url.pathname.endsWith('/search/saved')) {
      if (request.method() === 'POST') {
        body = { ...request.postDataJSON(), id: `audit-created-${savedSearches.size}` };
        savedSearches.set(body.id, body);
        (result.fixtureWrites ??= []).push({
          method: 'POST',
          id: body.id,
          title: body.title,
          params: body.params,
        });
      } else body = { entries: [...savedSearches.values()] };
    } else if (url.pathname.includes('/search/saved/'))
      body = savedSearches.get(decodeURIComponent(url.pathname.split('/').at(-1))) ?? {};
    else if (url.pathname.includes('User.GetCollections'))
      body = {
        entries: [
          {
            uid: 'audit-collection',
            title: 'Quarterly invoices',
            properties: { 'collection:documentIds': ['audit-doc-1'] },
          },
        ],
      };
    else if (/Directory|\/directory\//.test(url.pathname))
      body = ['europe', 'north-america', 'finance', 'legal', 'contract', 'invoice'].map((id) => ({
        id,
        label: id,
        properties: { id, label: id, obsolete: 0 },
      }));
    else if (/Search.SuggestersLauncher/.test(url.pathname))
      body = docs.slice(0, 6).map((doc) => ({
        id: doc.uid,
        uid: doc.uid,
        title: doc.title,
        displayLabel: doc.title,
        type: 'document',
        path: doc.path,
      }));
    else if (/Tag.Suggestion/.test(url.pathname)) body = [{ id: 'annual', displayLabel: 'annual' }];
    else if (/Suggestion|Suggesters/.test(url.pathname)) body = [];
    else if (/thumbnail|rendition|blob/.test(url.pathname))
      return route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#e6e9ef"/><path d="M24 16h24l10 10v38H24z" fill="#fff" stroke="#657080"/><path d="M30 38h22M30 46h22M30 54h15" stroke="#657080"/></svg>',
      });
    else if (url.pathname.endsWith('/id/audit-collection'))
      body = {
        uid: 'audit-collection',
        title: 'Quarterly invoices',
        type: 'Collection',
        path: '/default-domain/Quarterly invoices',
        facets: ['Collection'],
        properties: { 'dc:title': 'Quarterly invoices', 'collection:documentIds': ['audit-doc-1'] },
        contextParameters: { permissions: ['Read', 'WriteProperties'] },
      };
    else if (/\/id\//.test(url.pathname))
      body = docs.find((doc) => url.pathname.endsWith(doc.uid)) ?? docs[0];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
}
try {
  for (const theme of themes)
    for (const width of widths) {
      const id = `${theme}-${width}`;
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
        httpCredentials: { username, password, origin: baseURL, send: 'always' },
      });
      const result = {
        id,
        width,
        height,
        theme,
        screenshots: [],
        dialogs: [],
        pageErrors: [],
        failedAPI: [],
        checks: [],
      };
      report.cases.push(result);
      let page;
      try {
        if (mode === 'live')
          assertIdentity(
            [
              await checkRequestIdentity(
                context.request,
                new URL(ME_PATH, baseURL).href,
                username,
                'audit API',
              ),
            ],
            'before screenshot audit',
          );
        else await installFixture(context, result);
        await context.addInitScript(
          ({ username, basic, theme, isAdministrator }) => {
            sessionStorage.setItem(
              'agentic_ui_nuxeo_session',
              JSON.stringify({
                kind: 'basic',
                username,
                basic,
                isAdministrator,
                groups: isAdministrator ? ['administrators'] : [],
              }),
            );
            sessionStorage.removeItem('agentic_ui_signed_out');
            localStorage.setItem('agentic_ui_color_theme', theme);
          },
          {
            username,
            basic: Buffer.from(`${username}:${password}`).toString('base64'),
            theme,
            isAdministrator,
          },
        );
        page = await context.newPage();
        page.setDefaultTimeout(45000);
        const foreignApiOrigins = watchNuxeoApiOrigins(page, baseURL);
        page.on('pageerror', (error) => result.pageErrors.push(error.message));
        page.on('response', (response) => {
          const url = new URL(response.url());
          if (url.pathname.includes('/nuxeo/api/') && response.status() >= 400)
            result.failedAPI.push({ path: url.pathname, status: response.status() });
        });
        await page.goto(`${baseURL}/#/search`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.locator('.search-workspace').waitFor({ timeout: 60000 });
        // Search opens empty until it runs, as in the prototype: Enter in the header runs it.
        await page.locator('#global-header-search-input').press('Enter');
        await page
          .locator('.list-row, .result-grid .card-outlet, .simple-list-item')
          .first()
          .waitFor({ timeout: 60000 });
        result.rows = await page
          .locator('.list-row, .result-grid .card-outlet, .simple-list-item')
          .count();
        result.actualTheme = await page.locator('html').getAttribute('data-app-theme');
        check(
          result.actualTheme === theme,
          `Requested ${theme} but rendered ${result.actualTheme}`,
        );
        result.layout = await page.evaluate(() => ({
          viewport: innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          bodyWidth: document.body.scrollWidth,
          title: document.title,
          fontsStatus: document.fonts.status,
          workspaceShadow: getComputedStyle(document.querySelector('.search-workspace')).boxShadow,
          materialBodyFont: getComputedStyle(document.documentElement)
            .getPropertyValue('--mat-sys-body-large-font')
            .trim(),
          navDividers: [...document.querySelectorAll('.nav-group-divider')].map((el) => ({
            width: el.getBoundingClientRect().width,
            collapsed: el.classList.contains('nav-group-divider--collapsed'),
          })),
          fonts: ['body', '#global-header-search-input', '.list-row', '.filter-trigger'].map(
            (selector) => ({
              selector,
              family: getComputedStyle(document.querySelector(selector)).fontFamily,
            }),
          ),
        }));
        check(
          result.layout.workspaceShadow && result.layout.workspaceShadow !== 'none',
          'Search workspace shadow must resolve to a valid non-none value',
        );
        result.tableNameSeparation = await page
          .locator('.list-row')
          .first()
          .evaluate((row) => {
            const name = row.querySelector('.col-name');
            const description = name?.querySelector('.row-description');
            const nextCell = name?.nextElementSibling;
            if (!description || !nextCell) return null;
            const descriptionRight = description.getBoundingClientRect().right;
            const nextCellLeft = nextCell.getBoundingClientRect().left;
            return { descriptionRight, nextCellLeft, gap: nextCellLeft - descriptionRight };
          });
        result.screenshots.push(await screenshot(page, `${id}-search`));
        if (mode === 'fixture' || result.tableNameSeparation) {
          check(
            result.tableNameSeparation?.gap >= 16,
            `Description-to-next-column gap is ${result.tableNameSeparation?.gap}px; expected at least 16px`,
          );
        }
        if (only === 'spacing') {
          result.status = 'passed';
          continue;
        }
        if (width <= 390) {
          await page.locator('nxs-pager').scrollIntoViewIfNeeded();
          result.phonePagination = await page.locator('nxs-pager').evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return {
              scrollY,
              documentHeight: document.documentElement.scrollHeight,
              top: rect.top,
              bottom: rect.bottom,
              reachable: rect.top >= 0 && rect.bottom <= innerHeight,
            };
          });
          check(
            result.phonePagination.reachable,
            'Phone scroll did not reach the pagination controls',
          );
          result.screenshots.push(await screenshot(page, `${id}-pagination-scrolled`, false));
          await page.locator('.search-workspace').scrollIntoViewIfNeeded();
        }
        await page.emulateMedia({ reducedMotion: 'reduce' });
        result.reducedMotionNavDuration = await page
          .locator('sat-platform-nav')
          .evaluate((el) =>
            getComputedStyle(el).getPropertyValue('--sat-platform-nav-animation-duration').trim(),
          );
        check(
          result.reducedMotionNavDuration === '0ms',
          'Native navigation animation remains enabled with reduced motion',
        );
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        result.normalNavDuration = await page
          .locator('sat-platform-nav')
          .evaluate((el) =>
            getComputedStyle(el).getPropertyValue('--sat-platform-nav-animation-duration').trim(),
          );
        if (only === 'layout') {
          check(result.layout.documentWidth <= width, 'Page has horizontal overflow');
          if (mode === 'live') {
            assertIdentity(
              [
                await checkPageIdentity(page, username, new URL(baseURL).origin, {
                  foreignApiOrigins,
                }),
              ],
              'after live layout audit',
            );
          }
          result.identityVerified = mode === 'live';
          result.status = 'passed';
          continue;
        }
        if (only === 'navigation-layout') {
          const mobile = width <= 675;
          const panel = page.locator('.sat-platform-nav-panel');
          const main = page.locator('#main-content');
          const toggle = page.locator('#sat-platform-nav-title-icon');
          const mobileToggle = page.locator('[satAppHeaderPlatformNavMobileTrigger]');
          const expanded = page.locator('.sat-platform-nav-panel-expanded');
          const settle = async () => {
            await page.evaluate(async () => {
              await Promise.allSettled(
                document
                  .getAnimations()
                  .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
                  .map((a) => a.finished),
              );
            });
            await frames(page);
          };
          const open = async () => {
            await (mobile ? mobileToggle : toggle).click();
            await expanded.waitFor();
            await settle();
          };
          const measure = async () => ({
            main: await main.boundingBox(),
            panel: await panel.boundingBox(),
            pointerEvents: await main.evaluate((el) => getComputedStyle(el).pointerEvents),
            backdropVisible: await page.locator('.sat-platform-nav-backdrop').isVisible(),
          });
          result.collapsedNavigation = await measure();
          await open();
          result.expandedNavigation = await measure();
          const before = result.collapsedNavigation;
          const after = result.expandedNavigation;
          check(after.panel.width === 308, 'Native expanded width changed');
          check(
            after.main.x === (mobile ? 0 : after.panel.x + after.panel.width),
            'Workspace does not meet the desktop push/mobile overlay contract',
          );
          check(
            after.pointerEvents === (mobile ? 'none' : 'auto'),
            'Workspace interactivity is incorrect',
          );
          check(after.backdropVisible === mobile, 'Backdrop must appear only on mobile');
          check(mobile || after.main.width < before.main.width, 'Desktop workspace did not shrink');
          await toggle.evaluate((el) => el.blur());
          await page.mouse.move(width - 12, height - 12);
          await page.getByRole('tooltip').waitFor({ state: 'hidden' });
          result.screenshots.push(
            await screenshot(page, id + '-navigation-push-or-overlay', false, 'allow'),
          );
          await page.emulateMedia({ reducedMotion: 'reduce' });
          check(
            (await main.evaluate((el) => getComputedStyle(el).transitionDuration)) === '0s',
            'Workspace movement ignores reduced motion',
          );
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          if (width === 1440) {
            await page.setViewportSize({ width: 390, height });
            await settle();
            const phone = await measure();
            check(
              phone.main.x === 0 && phone.backdropVisible,
              'Resize did not activate the mobile overlay',
            );
            await page.setViewportSize({ width, height });
            await settle();
            const desktop = await measure();
            check(
              desktop.main.x === 308 && !desktop.backdropVisible,
              'Resize did not restore desktop push layout',
            );
          }
          if (!mobile) {
            const columnsButton = page.getByRole('button', { name: 'Manage columns', exact: true });
            await columnsButton.click();
            const picker = page.locator('nxs-column-picker [role="dialog"]');
            await picker.waitFor({ state: 'visible' });
            await page.keyboard.press('Escape');
            await picker.waitFor({ state: 'hidden' });
            check((await expanded.count()) === 1, 'Closing column picker also closed navigation');
            check(
              await columnsButton.evaluate((el) => el === document.activeElement),
              'Column picker Escape did not restore focus to its opener',
            );
            const actions = page.locator('.header-search-actions');
            const settings = page.locator('.header-settings-menu-button');
            const actionBounds = await actions.boundingBox();
            const settingsBounds = await settings.boundingBox();
            check(
              actionBounds.x + actionBounds.width <= width &&
                (actionBounds.x + actionBounds.width <= settingsBounds.x ||
                  actionBounds.y >= settingsBounds.y + settingsBounds.height),
              'Search actions overlap settings or overflow the viewport',
            );
            await page.locator('.header-search input').fill('navigation regression');
            await actions.getByRole('button', { name: 'Search', exact: true }).click();
            await actions.getByRole('button', { name: 'Clear', exact: true }).click();
            check(
              (await page.locator('.header-search input').inputValue()) === '',
              'Clear did not clear keywords',
            );
            await settings.click();
            await page.getByRole('menu').waitFor({ state: 'visible' });
            await page.keyboard.press('Escape');
            await page.getByRole('menu').waitFor({ state: 'hidden' });
            await page.locator('.filter-trigger').first().click();
            check(
              await page.locator('dialog.filter-panel').isVisible(),
              'Desktop content is blocked by navigation',
            );
            await page.keyboard.press('Escape');
            await page.locator('dialog.filter-panel').waitFor({ state: 'hidden' });
            check((await expanded.count()) === 1, 'Closing a filter also closed navigation');
          } else {
            await page.mouse.click(width - 12, 450);
            check((await expanded.count()) === 0, 'Mobile backdrop did not dismiss navigation');
            await open();
          }
          await toggle.focus();
          await page.keyboard.press('Escape');
          check((await expanded.count()) === 0, 'Escape did not close navigation');
          check(
            await (mobile ? mobileToggle : toggle).evaluate((el) => el === document.activeElement),
            'Escape did not restore focus to the visible trigger',
          );
          await settle();
          result.screenshots.push(
            await screenshot(page, id + '-navigation-escape-closed', false, 'allow'),
          );
          await open();
          if (!mobile) {
            const keyword = page.locator('.header-search input');
            await keyword.focus();
            await keyword.dispatchEvent('keydown', {
              key: 'Escape',
              code: 'Escape',
              isComposing: true,
              bubbles: true,
            });
            check((await expanded.count()) === 1, 'IME Escape closed navigation');
            check(new URL(page.url()).hash.startsWith('#/search'), 'IME Escape left Search');
            await keyword.press('Escape');
            check((await expanded.count()) === 0, 'Keyword Escape did not close navigation');
            check(
              new URL(page.url()).hash.startsWith('#/search'),
              'Navigation Escape also left Search',
            );
            await open();
          }
          await page.locator('[data-nav-id="app.navbar.dashboard"]').click();
          await page.waitForURL('**/#/dashboard');
          check((await expanded.count()) === 0, 'Navigation selection did not collapse the panel');
          result.checks.push(
            'Desktop content reflows and stays interactive; mobile backdrop retained; Escape restores focus; filter/Search Escape remains separate; Dashboard navigation works.',
          );
          if (!mobile) {
            await page.goto(baseURL + '/#/collections/audit-collection');
            const rename = page.getByRole('button', { name: 'Rename collection', exact: true });
            await rename.waitFor({ state: 'visible' });
            await open();
            await rename.click();
            const name = page.locator('lib-collection-title input[name="name"]');
            await name.fill('Unsaved collection name');
            for (const label of ['Save name', 'Cancel renaming']) {
              const control = page.getByRole('button', { name: label, exact: true });
              await control.click({ trial: true });
            }
            const editorBounds = await page.locator('lib-collection-title form').boundingBox();
            const searchBounds = await page.locator('.header-search').boundingBox();
            check(
              editorBounds.x + editorBounds.width <= searchBounds.x ||
                editorBounds.y + editorBounds.height <= searchBounds.y,
              'Collection title editor overlaps global Search',
            );
            if (width === 676) {
              result.screenshots.push(
                await screenshot(page, id + '-collection-editing', false, 'allow'),
              );
            }
            await name.press('Escape');
            await name.waitFor({ state: 'hidden' });
            await settle();
            check(
              (await expanded.count()) === 1,
              'Collection rename Escape also closed navigation',
            );
            check(
              await rename.evaluate((el) => el === document.activeElement),
              'Rename cancellation lost pencil focus',
            );
            check(
              (await page.locator('lib-collection-title').innerText()).includes(
                'Quarterly invoices',
              ),
              'Cancel changed the collection title',
            );
            check(
              !result.fixtureRequests.some((request) => request.method === 'PUT'),
              'Cancel sent a document update',
            );
            result.screenshots.push(
              await screenshot(page, id + '-collection-escape', false, 'allow'),
            );
            result.checks.push(
              'Collection rename Escape cancels without saving, preserves expanded navigation and restores pencil focus.',
            );
          }
          if (!mobile) {
            await page.goto(baseURL + '/#/documents');
            await page.getByRole('button', { name: 'Table view', exact: true }).click();
            const columns = page.getByRole('button', { name: 'Manage columns', exact: true });
            await columns.waitFor({ state: 'visible' });
            if ((await expanded.count()) === 0) await open();
            const headers = await page.locator('.list-header').innerText();
            for (const selector of [
              'input[type="checkbox"]',
              '.col-panel-actions button:first-child',
              '.col-panel-actions button:last-child',
            ]) {
              await columns.click();
              const panel = page.locator('.col-panel');
              await panel.waitFor({ state: 'visible' });
              await page.waitForFunction(() =>
                document.querySelector('.col-panel')?.contains(document.activeElement),
              );
              if (selector === 'input[type="checkbox"]') {
                for (const kind of ['consumed', 'composition']) {
                  await panel
                    .locator('input[type="checkbox"]')
                    .first()
                    .evaluate((el, kind) => {
                      const event = new KeyboardEvent('keydown', {
                        key: 'Escape',
                        code: 'Escape',
                        keyCode: 27,
                        bubbles: true,
                        cancelable: true,
                        isComposing: kind === 'composition',
                      });
                      if (kind === 'consumed') event.preventDefault();
                      el.dispatchEvent(event);
                    }, kind);
                  await settle();
                  check(
                    await panel.isVisible(),
                    'Guarded Assets Escape detached the picker: ' + kind,
                  );
                  check((await expanded.count()) === 1, 'Guarded Assets Escape closed navigation');
                }
              }
              await panel.locator('.col-panel-actions button').last().focus();
              await page.keyboard.press('Tab');
              check(
                await panel.evaluate((el) => el.contains(document.activeElement)),
                'Tab escaped the Assets picker',
              );
              await page.keyboard.press('Shift+Tab');
              check(
                await panel.evaluate((el) => el.contains(document.activeElement)),
                'Shift+Tab escaped the Assets picker',
              );
              if (width === 676 && selector === 'input[type="checkbox"]') {
                result.screenshots.push(
                  await screenshot(page, id + '-assets-picker-open', false, 'allow'),
                );
              }
              await panel.locator('input[type="checkbox"]').first().click();
              await panel.locator(selector).first().press('Escape');
              await panel.waitFor({ state: 'hidden' });
              check((await expanded.count()) === 1, 'Assets picker Escape also closed navigation');
              check(
                await columns.evaluate((el) => el === document.activeElement),
                'Assets picker lost opener focus',
              );
              check(
                (await page.locator('.list-header').innerText()) === headers,
                'Assets picker Escape applied pending columns',
              );
            }
            await columns.click();
            await page.locator('.col-panel').waitFor({ state: 'visible' });
            await page.locator('.cdk-overlay-backdrop').waitFor({ state: 'visible' });
            await page.mouse.click(5, 5);
            await page.locator('.col-panel').waitFor({ state: 'hidden' });
            check((await expanded.count()) === 1, 'Assets backdrop click also closed navigation');
            check(
              await columns.evaluate((el) => el === document.activeElement),
              'Assets backdrop dismissal lost opener focus',
            );
            result.screenshots.push(
              await screenshot(page, id + '-assets-picker-escape', false, 'allow'),
            );
            result.checks.push(
              'Assets picker checkbox/Reset/Done Escape discards pending columns, restores opener focus and leaves desktop navigation expanded.',
            );
          }
          check(result.pageErrors.length === 0, 'Browser renderer error during navigation audit');
          result.status = 'passed';
          continue;
        }
        if (only === 'navigation') {
          check(mode === 'fixture', 'Role audit requires explicit fixture mode');
          const groups = [
            ['dashboard', 'browse', 'assets', 'collections'],
            ['personalSpace', 'recentlyViewed', 'favorites', 'clipboard', 'configurableView'],
            ['tasks', 'expiredQueue'],
            ...(fixtureRole === 'admin' ? [['administration']] : []),
            ['trash'],
          ];
          const expectedOrder = groups.flatMap((group, index) => [
            ...(index ? ['|'] : []),
            ...group.map((id) => `app.navbar.${id}`),
          ]);
          result.navigation = await page.locator('sat-platform-nav-menu').evaluate((el) => ({
            order: [...el.querySelectorAll('[data-nav-id], .nav-group-divider')].map(
              (item) => item.getAttribute('data-nav-id') ?? '|',
            ),
            labels: [...el.querySelectorAll('[data-nav-id]')].map((item) =>
              item.textContent.trim(),
            ),
            collapsedDividerWidths: [...el.querySelectorAll('.nav-group-divider')].map(
              (item) => item.getBoundingClientRect().width,
            ),
          }));
          check(
            JSON.stringify(result.navigation.order) === JSON.stringify(expectedOrder),
            'Navigation order/group boundaries differ from packaged expected role',
          );
          check(
            result.navigation.collapsedDividerWidths.every((value) => value === 40),
            'Collapsed navigation divider width is not 40px',
          );
          const expectedLabels = [
            'Dashboard',
            'Browse',
            'Assets',
            'Collections',
            'Personal Space',
            'Recently viewed',
            'Favorites',
            'Clipboard',
            'User’s Configurable View',
            'Tasks',
            'Expired Queues',
            ...(fixtureRole === 'admin' ? ['Administration'] : []),
            'Trash',
          ];
          check(
            JSON.stringify(result.navigation.labels) === JSON.stringify(expectedLabels),
            'Navigation labels differ from expected presentation',
          );
          check(
            (await page.locator('[data-nav-id="app.navbar.administration"]').count()) ===
              (fixtureRole === 'admin' ? 1 : 0),
            'Administration visibility disagrees with fixture role',
          );
          check(
            (await page.locator('[data-nav-id="app.navbar.search"]').count()) === 0,
            'Search unexpectedly appears in navigation',
          );
          await page.locator('#sat-platform-nav-title-icon').click();
          await page.waitForFunction(() =>
            document.querySelector('.sat-platform-nav-panel-expanded'),
          );
          await page.mouse.move(width - 20, height - 20);
          result.navigationSettled = await settleExpandedNavigation(page);
          result.screenshots.push(
            await screenshot(page, `${id}-${fixtureRole}-navigation-expanded`, true, 'allow'),
          );
          result.checks.push(
            `${fixtureRole} role has expected navigation labels/order, ${groups.length} groups, 40px collapsed dividers, no Search entry, and correct Administration visibility (fixture client rule only)`,
          );
          result.status = 'passed';
          continue;
        }
        if (only === 'metadata') {
          check(mode === 'fixture', 'Metadata assertion data requires fixture mode');
          const triggers = page.locator('.search-workspace .filter-trigger');
          const panel = page.locator('dialog.filter-panel');
          const selections = [
            { name: 'date', menu: 3, param: 'dc_modified_agg', value: 'last24h', kind: 'checkbox' },
            {
              name: 'nature',
              menu: 2,
              param: 'dc_nature_agg',
              value: 'contract',
              kind: 'checkbox',
            },
            { name: 'size', menu: 2, param: 'common_size_agg', value: 'tiny', kind: 'size' },
            {
              name: 'people',
              menu: 4,
              param: 'dc_creator_agg',
              value: 'alex.morgan',
              kind: 'choice',
            },
            {
              name: 'coverage',
              menu: 5,
              param: 'dc_coverage_agg',
              value: 'europe',
              kind: 'checkbox',
            },
            {
              name: 'categories',
              menu: 6,
              param: 'dc_subjects_agg',
              value: 'finance',
              kind: 'checkbox',
            },
            { name: 'tags', menu: 7, param: 'ecm_tags', value: 'annual', kind: 'tag' },
            {
              name: 'collections',
              menu: 8,
              param: 'ecm_collections',
              value: 'audit-collection',
              kind: 'choice',
            },
          ];
          result.metadata = [];
          const waitParam = (param, present) =>
            page.waitForResponse((response) => {
              const url = new URL(response.url());
              return (
                url.pathname.endsWith('/search/pp/default_search/execute') &&
                (present
                  ? url.searchParams.get(param) === JSON.stringify([present])
                  : !url.searchParams.has(param))
              );
            });
          for (const selection of selections) {
            await triggers.nth(selection.menu).click();
            await panel.waitFor();
            const checkbox =
              selection.kind === 'size'
                ? panel.getByRole('checkbox', { name: /Less than 100 KB/ })
                : panel.getByRole('checkbox').first();
            if (selection.kind === 'tag') await panel.locator('input').fill('ann');
            const selectedResponse = waitParam(selection.param, selection.value);
            if (selection.kind === 'checkbox' || selection.kind === 'size') await checkbox.check();
            else await panel.locator('.filter-option').first().click();
            const response = await selectedResponse;
            if (selection.kind === 'checkbox' || selection.kind === 'size')
              check(await checkbox.isChecked(), `${selection.name} checkbox is not selected`);
            else
              check(
                (await panel.locator('mat-chip').count()) === 1,
                `${selection.name} selection chip missing`,
              );
            result.screenshots.push(await screenshot(page, `${id}-metadata-${selection.name}`));
            const clearedResponse = waitParam(selection.param, null);
            if (selection.kind === 'checkbox' || selection.kind === 'size')
              await checkbox.uncheck();
            else await panel.locator('mat-chip button').click();
            await clearedResponse;
            if (selection.kind === 'checkbox' || selection.kind === 'size')
              check(!(await checkbox.isChecked()), `${selection.name} checkbox did not clear`);
            else
              check(
                (await panel.locator('mat-chip').count()) === 0,
                `${selection.name} chip did not clear`,
              );
            result.metadata.push({
              name: selection.name,
              parameter: selection.param,
              selectedValue: new URL(response.url()).searchParams.get(selection.param),
              cleared: true,
            });
            await page.keyboard.press('Escape');
            await panel.waitFor({ state: 'hidden' });
          }
          await triggers.nth(1).click();
          check(
            await panel.locator('.filter-panel__body p').isVisible(),
            'Logic availability explanation missing',
          );
          check(
            (await panel.locator('.filter-panel__body').getByRole('checkbox').count()) === 0,
            'Logic exposes unexpected functional checkbox',
          );
          result.screenshots.push(await screenshot(page, `${id}-metadata-logic-placeholder`));
          await page.keyboard.press('Escape');
          check(result.pageErrors.length === 0, 'Browser exception in metadata flow');
          result.checks.push(
            'Date, nature, size, People, Coverage, Categories, Tags, Collections select/clear update outgoing query parameters and selected indicators; Logic remains informational',
          );
          result.status = 'passed';
          continue;
        }
        if (only === 'extended') {
          check(
            mode === 'fixture',
            'Extended audit creates fixture-only saved searches; live writes are disabled',
          );
          const input = page.locator('#global-header-search-input');
          await input.fill('invoice');
          await input.press('Enter');
          await page.locator('.results-count').filter({ hasText: 'invoice' }).waitFor();
          await page
            .locator('.search-workspace__actions')
            .getByRole('button', { name: 'Save Search', exact: true })
            .click();
          const name = page.locator('mat-dialog-container .saved-search-input');
          await name.fill('Audit saved roundtrip');
          result.screenshots.push(await screenshot(page, `${id}-save-dialog`));
          await name.press('Enter');
          await page.waitForFunction(
            () =>
              document.querySelector('.search-filter-set input')?.value === 'Audit saved roundtrip',
          );
          await page.locator('.search-filter-set .nxs-saved-search-select__clear').click();
          const saved = page.locator('.search-filter-set input');
          await saved.fill('Audit saved');
          await page.getByRole('option', { name: 'Audit saved roundtrip', exact: true }).click();
          await page.locator('.results-count').filter({ hasText: 'invoice' }).waitFor();
          check(
            result.fixtureWrites?.[0]?.params?.ecm_fulltext === 'invoice',
            'Save request did not serialize applied query',
          );
          result.screenshots.push(await screenshot(page, `${id}-saved-reopened`));
          await page
            .locator('.search-workspace__actions')
            .getByRole('button', { name: 'Reset', exact: true })
            .click();
          await page.waitForFunction(
            () => document.querySelector('.search-filter-set input')?.value === 'Default',
          );
          result.checks.push(
            'Save Search dialog POST stores criteria in fixture map; Clear and reopen GET restore query; Reset restores Default. Not server persistence proof.',
          );
          await input.fill('audit empty');
          await input.press('Enter');
          await page.locator('.results-empty').waitFor();
          check(
            (await page.locator('.list-row').count()) === 0,
            'Empty response retained result rows',
          );
          result.screenshots.push(await screenshot(page, `${id}-empty`));
          await input.fill('audit error');
          await input.press('Enter');
          const errorState = page.locator('nxs-error-state');
          await errorState.waitFor();
          result.screenshots.push(await screenshot(page, `${id}-error`));
          await errorState.getByRole('button').click();
          await page.locator('.list-row').first().waitFor();
          result.screenshots.push(await screenshot(page, `${id}-retried`));
          result.checks.push(
            'Zero-result state clears rows; HTTP500 fixture shows error; Retry returns data',
          );
          const downloadPromise = page.waitForEvent('download');
          await page
            .locator('.toolbar-actions button')
            .filter({ has: page.locator('mat-icon[svgIcon="download"]') })
            .click();
          const download = await downloadPromise;
          result.exportFilename = download.suggestedFilename();
          await download.saveAs(join(out, `${id}-export.csv`));
          result.checks.push('Export CSV triggers a download from displayed fixture results');
          check(result.pageErrors.length === 0, 'Browser renderer error during extended UI flow');
          result.status = 'passed';
          continue;
        }
        if (only === 'suggestions') {
          // The header has no type-ahead: typing must neither query suggestions nor open a list.
          const suggestionRequests = [];
          const onRequest = (request) => {
            if (/Suggesters|Suggestion/.test(new URL(request.url()).pathname)) {
              suggestionRequests.push(request.url());
            }
          };
          page.on('request', onRequest);
          await page.locator('#global-header-search-input').fill('invoice');
          await page.waitForTimeout(1000);
          await frames(page);
          page.off('request', onRequest);
          result.suggestionRequests = suggestionRequests;
          result.dropdownCount = await page.locator('.header-search-dropdown').count();
          result.screenshots.push(await screenshot(page, `${id}-no-suggestions`));
          check(suggestionRequests.length === 0, 'Typing in header search sent a suggestion query');
          check(result.dropdownCount === 0, 'Typing in header search opened a suggestion list');
          result.status = 'passed';
          continue;
        }
        if (width === 1440 || width === 1400) {
          const navToggle = page.locator('#sat-platform-nav-title-icon');
          await navToggle.click();
          await page.waitForFunction(() =>
            document.querySelector('sat-platform-nav .sat-platform-nav-panel-expanded'),
          );
          result.navigationSettled = await settleExpandedNavigation(page);
          result.screenshots.push(
            await screenshot(page, `${id}-expanded-navigation`, true, 'allow'),
          );
          await navToggle.click();
          await page.waitForFunction(
            () => !document.querySelector('sat-platform-nav .sat-platform-nav-panel-expanded'),
          );
        }
        const triggers = page.locator('.search-workspace .filter-trigger');
        result.triggerCount = await triggers.count();
        check(
          result.triggerCount === 9,
          `Expected nine filter triggers; got ${result.triggerCount}`,
        );
        for (let index = 0; index < result.triggerCount; index++) {
          const trigger = triggers.nth(index);
          const label = (await trigger.innerText()).trim();
          await trigger.click();
          const panel = page.locator('dialog.filter-panel');
          await panel.waitFor();
          await frames(page);
          const state = await panel.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return {
              label: element.getAttribute('aria-label'),
              focusInside: element.contains(document.activeElement),
              modal: element.getAttribute('aria-modal'),
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              withinViewport:
                rect.x >= -1 &&
                rect.right <= innerWidth + 1 &&
                rect.y >= -1 &&
                rect.bottom <= innerHeight + 1,
            };
          });
          const dialog = { index, trigger: label, ...state };
          result.dialogs.push(dialog);
          result.screenshots.push(await screenshot(page, `${id}-filter-${index + 1}`));
          check(state.focusInside, `Focus outside opened filter ${label}`);
          check(state.withinViewport, `Filter exceeds viewport: ${label}`);
          await page.keyboard.press('Escape');
          await panel.waitFor({ state: 'hidden' });
          await frames(page);
          check(
            await trigger.evaluate((element) => document.activeElement === element),
            `Escape did not restore ${label}`,
          );
        }
        // The review's exact reused-dialog transition, with native pointer focus and real Tab.
        await triggers.nth(4).click();
        await page.locator('dialog.filter-panel').waitFor();
        await triggers.nth(5).click();
        await frames(page);
        check(
          await page
            .locator('dialog.filter-panel')
            .evaluate((el) => el.contains(document.activeElement)),
          'Switched dialog did not capture focus',
        );
        await page.keyboard.press('Tab');
        check(
          await page
            .locator('dialog.filter-panel')
            .evaluate((el) => el.contains(document.activeElement)),
          'Tab left the switched dialog',
        );
        await page.keyboard.press('Escape');
        await frames(page);
        check(
          await triggers.nth(5).evaluate((el) => el === document.activeElement),
          'Switched dialog Escape restored wrong trigger',
        );
        result.checks.push(
          'Nine dialogs open, fit, capture focus, and restore focus on Escape; switched-dialog Tab remains inside',
        );
        const headerInput = page.locator('#global-header-search-input');
        const waitSearch = (predicate = () => true) =>
          page.waitForResponse((response) => {
            const url = new URL(response.url());
            return (
              url.pathname.endsWith('/search/pp/default_search/execute') &&
              predicate(url.searchParams)
            );
          });
        await headerInput.fill('invoice');
        await Promise.all([
          waitSearch((params) => params.get('ecm_fulltext') === 'invoice'),
          headerInput.press('Enter'),
        ]);
        await page.locator('.results-count').filter({ hasText: 'invoice' }).waitFor();
        await headerInput.fill('unsubmitted draft');
        await frames(page);
        check(
          (await page.locator('.results-count').innerText()).includes('invoice'),
          'Unsubmitted draft replaced applied query',
        );
        check(
          !(await page.locator('.results-count').innerText()).includes('unsubmitted draft'),
          'Summary shows draft before submission',
        );
        await Promise.all([
          waitSearch((params) => params.get('ecm_fulltext') === 'unsubmitted draft'),
          headerInput.press('Enter'),
        ]);
        await page.locator('.results-count').filter({ hasText: 'unsubmitted draft' }).waitFor();
        result.checks.push(
          'Header draft does not change applied-query summary until Enter submits',
        );
        await page
          .locator('.search-workspace__actions')
          .getByRole('button', { name: 'Reset', exact: true })
          .click();
        await page.locator('.list-row').first().waitFor();
        const escapedTitle = page
          .locator('.row-name-text')
          .filter({ hasText: '<b>literal title</b>' });
        check((await escapedTitle.count()) === 1, 'Literal title fixture missing');
        check((await escapedTitle.locator('b').count()) === 0, 'Title parsed HTML');
        check((await page.locator('.row-path literal-path').count()) === 0, 'Path parsed HTML');
        check((await page.locator('.row-description b').count()) === 0, 'Description parsed HTML');
        check(
          (await page.locator('.row-description').first().innerText()).includes(
            '<b>literal description</b>',
          ),
          'Description fixture was not rendered as literal text',
        );
        result.checks.push('Title/description/path containing angle brackets remain escaped text');
        const saved = page.locator('.search-filter-set input');
        await saved.fill('Fixture');
        await page.getByRole('option', { name: 'Fixture invoices', exact: true }).waitFor();
        await saved.press('ArrowDown');
        await saved.press('ArrowDown');
        await saved.press('Enter');
        await page.locator('.search-filter-set .nxs-saved-search-select__clear').waitFor();
        check(
          (await saved.inputValue()) === 'Fixture invoices',
          'Keyboard saved selection did not retain label',
        );
        result.screenshots.push(await screenshot(page, `${id}-saved-filter`));
        await page.locator('.search-filter-set .nxs-saved-search-select__clear').click();
        await frames(page);
        check(
          (await saved.inputValue()) === 'Default',
          'Saved filter Clear did not restore Default',
        );
        result.checks.push(
          'Keyboard saved-filter selection, display label, and Clear restore Default (fixture response only)',
        );
        await triggers.nth(0).click();
        await page
          .locator('dialog.filter-panel')
          .getByRole('radio', { name: 'Files', exact: true })
          .check();
        await page
          .locator('dialog.filter-panel')
          .getByRole('button', { name: 'Apply', exact: true })
          .click();
        await page.waitForURL((url) => url.hash.includes('noFolder'));
        await page
          .locator('.search-workspace__actions')
          .getByRole('button', { name: 'Reset', exact: true })
          .click();
        await page.waitForURL((url) => !url.hash.includes('noFolder'));
        result.checks.push('Files scope Apply reaches URL and Reset removes it');
        await Promise.all([
          waitSearch((params) => params.get('currentPageIndex') === '1'),
          page.locator('nxs-pager .nxs-pager__next').click(),
        ]);
        await page.waitForURL((url) => url.hash.includes('page=2'));
        await page.locator('nxs-pager .nxs-pager__previous').click();
        await page.locator('.list-header .col-sortable').first().click();
        await page.waitForURL((url) => url.hash.includes('sortBy='));
        result.checks.push('Paging and title sorting update request and URL');
        const viewButtons = page.locator('.toolbar-actions button[aria-pressed]');
        for (let view = 0; view < 3; view++) {
          await viewButtons.nth(view).click();
          await frames(page);
          check(
            (await viewButtons.nth(view).getAttribute('aria-pressed')) === 'true',
            `View ${view} did not activate`,
          );
          result.screenshots.push(await screenshot(page, `${id}-view-${view}`));
        }
        await viewButtons.nth(1).click();
        const selection = page.locator('.list-header .col-checkbox button');
        await selection.click();
        // The scope menu's items carry their counts ("3 results · Page 1 of 3") after the label.
        await page.getByRole('menuitem', { name: /^Select this page\b/ }).click();
        await page.locator('.list-row.selected').first().waitFor();
        // Clear selection sits beside the line above the list, as in the prototype.
        await page.locator('.results-clear').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.list-row.selected').length === 0,
        );
        result.checks.push('Grid/table/list views and Select page/Clear selection work');
        check(result.pageErrors.length === 0, 'Browser renderer error during UI audit');
        const documentLink = page.locator('.row-name-text').first();
        await documentLink.focus();
        await documentLink.press('Enter');
        await page.waitForURL((url) => /#\/doc\//.test(url.href));
        result.checks.push('Keyboard Enter on a document title opens its document route');
        if (mode === 'live')
          assertIdentity(
            [
              await checkPageIdentity(page, username, new URL(baseURL).origin, {
                foreignApiOrigins,
              }),
            ],
            'after screenshot audit',
          );
        result.identityVerified = mode === 'live';
        result.status = 'passed';
      } catch (error) {
        result.status = 'failed';
        result.error = error.message;
        report.failures.push({ case: id, error: error.message });
        if (page)
          result.screenshots.push(
            await screenshot(page, `${id}-failure`).catch(() => 'capture-failed'),
          );
      } finally {
        writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
        await boundedCleanup(() => context.close(), 'context');
      }
      writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
      console.log(
        JSON.stringify({
          case: id,
          status: result.status,
          screenshots: result.screenshots.length,
          error: result.error,
        }),
      );
    }
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  await boundedCleanup(() => browser.close(), 'browser');
  await boundedCleanup(() => browserServer.close(), 'browser server');
  if (browserServer.process().exitCode === null) browserServer.process().kill('SIGKILL');
}
console.log(
  JSON.stringify({
    report: join(out, 'report.json'),
    cases: report.cases.length,
    failures: report.failures.length,
  }),
);
if (report.failures.length) process.exitCode = 1;
