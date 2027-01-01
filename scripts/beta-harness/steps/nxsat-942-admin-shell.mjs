/**
 * NXSAT-942 — the Administration shell: its column, its page select, its header, and the widths.
 *
 * Every value measured here is the design guide's (ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design,
 * layout.md "Administration", components.md:46 and :145, foundations.md:12, :21, :54, :57). Colours
 * are compared to the token the guide names, resolved in the page, not to a hex copied here, so a
 * theme change cannot make a wrong colour pass.
 *
 * Load-bearing checks: the column's presence, width and colours at each band; the page list and
 * the current page; the header title, the hidden h2 and the single h1; the select replacing the
 * column; the automatic rail and its restore; keyboard order and the focus ring.
 * Negative checks: no select beside the column, no column with the select, no page heading left
 * on any page, no drawer on Administration.
 *
 * Needs a full administrator (`NUXEO_USER`). The power-user view (three pages) is unit-tested; a
 * second account is not part of this run.
 *
 * Run: APP_URL=http://localhost:4219 node scripts/beta-harness/phase-runner.mjs nxsat-942-admin-shell
 */

import { configResponse } from '../config-response.mjs';

const MANIFEST_ROUTE = '**/agentic-ui-config/manifest.json';

/**
 * A customer's own Administration page, added by manifest alone (decision D2): a route under
 * `administration/` serving a component the app registers, and the `adminPages` descriptor that
 * lists it. No code, no rebuild.
 */
const CUSTOMER_PAGE = {
  slots: {
    routes: [
      {
        id: 'acme.routes.retention',
        path: 'administration/retention',
        componentId: 'app.sidebar.assets',
      },
    ],
    adminPages: [
      {
        id: 'acme.admin.retention',
        label: 'Retention',
        path: '/administration/retention',
        order: 45,
        rule: 'app.rules.hasAdministrationAccess',
      },
    ],
  },
};

const PAGES = [
  ['app.admin.analytics', '/administration/analytics', 'Analytics'],
  ['app.admin.usersGroups', '/administration/users-groups', 'Users & Groups'],
  ['app.admin.vocabularies', '/administration/vocabularies', 'Vocabularies'],
  ['app.admin.audit', '/administration/audit', 'Audit'],
  ['app.admin.cloudServices', '/administration/cloud-services', 'Cloud Services'],
  ['app.admin.nxqlSearch', '/administration/nxql-search', 'NXQL Search'],
];

const COLUMN = 'lib-admin-page-nav';
const SELECT = 'lib-admin-page-select';
const EXPAND = '[data-automation-id="platform-nav-expand-button"]';

/** Resolve a CSS custom property the way the page paints it, as an rgb() string. */
async function token(page, name, property = 'backgroundColor') {
  return page.evaluate(
    ([n, p]) => {
      const probe = document.createElement('div');
      probe.style[p] = `var(${n})`;
      document.body.append(probe);
      const value = getComputedStyle(probe)[p];
      probe.remove();
      return value;
    },
    [name, property],
  );
}

/** The 8% on-surface hover layer, as the browser paints it over nothing. */
async function hoverLayer(page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'color-mix(in srgb, var(--mat-sys-on-surface) 8%, transparent)';
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
}

async function layout(page) {
  return page.evaluate(
    ([column, select]) => {
      const col = document.querySelector(column);
      const sel = document.querySelector(select);
      const nav = document.querySelector('.sat-platform-nav-container');
      const rect = col?.getBoundingClientRect();
      const workspace = document.querySelector('.shell-workspace')?.getBoundingClientRect();
      return {
        column: !!col,
        columnWidth: rect ? Math.round(rect.width) : null,
        columnLeft: rect ? Math.round(rect.left) : null,
        columnTop: rect ? Math.round(rect.top) : null,
        columnHeight: rect ? Math.round(rect.height) : null,
        workspaceLeft: workspace ? Math.round(workspace.left) : null,
        select: !!sel,
        navExpanded: !!nav?.classList.contains('navigation-expanded'),
        drawerOpen: !!document.querySelector('.nav-drawer-sidenav.mat-drawer-opened'),
        viewport: window.innerHeight,
      };
    },
    [COLUMN, SELECT],
  );
}

async function open(page, h, path) {
  await h.goTo(`/#${path}`);
  await page.waitForFunction((p) => location.hash === `#${p}`, path, { timeout: 15000 });
  await page.waitForTimeout(400);
}

export default async function run(page, h) {
  /** `null` answers 404, as a server with no configuration service does. */
  let manifestBody = null;
  await page.route(MANIFEST_ROUTE, (route) =>
    route.fulfill({
      status: manifestBody === null ? 404 : 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      // `configResponse()` already returns the serialised response.
      body:
        manifestBody === null
          ? 'Not Found'
          : typeof manifestBody === 'string'
            ? manifestBody
            : JSON.stringify(manifestBody),
    }),
  );

  await h.step('Set up as a full administrator');
  await h.login();
  await h.expectVisible('app shell rendered', 'app-shell');
  // `page.request` sends the run's own user, so the answer is the one the guard expects.
  const meResponse = await page.request.get(new URL('/nuxeo/api/v1/me', page.url()).href, {
    headers: { accept: 'application/json' },
  });
  const me = meResponse.ok() ? await meResponse.json() : null;
  h.requirePrecondition(
    'the account is a full administrator',
    me?.isAdministrator === true,
    'this file measures the six-page view; run it as an administrator',
  );

  // ── 1400px: column, values, header ────────────────────────────────────────────────────────
  await h.step('At 1400px the column sits between the navigation and the page');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.locator('[data-nav-id="app.navbar.administration"]').click();
  await page
    .waitForFunction(() => location.hash === '#/administration/analytics', null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(400);
  const landed = await page.evaluate(() => location.hash);
  h.check(
    'the Administration entry opens Analytics, the first page',
    landed === '#/administration/analytics',
    landed,
  );
  let l = await layout(page);
  h.check('the column is shown', l.column, JSON.stringify(l));
  h.check('no select beside the column', !l.select, JSON.stringify(l));
  h.check('the column is 232px wide (layout.md:91)', l.columnWidth === 232, `${l.columnWidth}px`);
  h.check(
    'the page starts at the column’s right edge',
    l.workspaceLeft === l.columnLeft + l.columnWidth,
    `column ${l.columnLeft}+${l.columnWidth}, page ${l.workspaceLeft}`,
  );
  h.check(
    'the column is full height, from the top of the window',
    l.columnTop === 0 && l.columnHeight === l.viewport,
    `top ${l.columnTop}, height ${l.columnHeight} of ${l.viewport}`,
  );
  h.check('no drawer opens for Administration', !l.drawerOpen, JSON.stringify(l));

  const column = await page.evaluate((selector) => {
    const host = document.querySelector(selector);
    const s = getComputedStyle(host);
    const nav = host.querySelector('nav');
    const items = [...host.querySelectorAll('a')].map((a) => {
      const c = getComputedStyle(a);
      return {
        id: a.dataset.adminPageId,
        text: a.textContent.trim(),
        href: a.getAttribute('href'),
        current: a.getAttribute('aria-current'),
        height: Math.round(a.getBoundingClientRect().height),
        radius: c.borderTopLeftRadius,
        fontSize: c.fontSize,
        lineHeight: c.lineHeight,
        fontWeight: c.fontWeight,
        color: c.color,
        background: c.backgroundColor,
        icons: a.querySelectorAll('mat-icon, svg').length,
      };
    });
    return {
      background: s.backgroundColor,
      borderRight: `${s.borderRightWidth} ${s.borderRightStyle} ${s.borderRightColor}`,
      position: s.position,
      overflowY: s.overflowY,
      navLabel: nav?.getAttribute('aria-label'),
      headings: host.querySelectorAll('h1,h2,h3,h4,[role="heading"]').length,
      items,
    };
  }, COLUMN);
  const surfaceLow = await token(page, '--mat-sys-surface-container-low');
  const outlineVariant = await token(page, '--mat-sys-outline-variant', 'borderRightColor');
  const onSurface = await token(page, '--mat-sys-on-surface', 'color');
  const secondaryContainer = await token(page, '--mat-sys-secondary-container');
  const onSecondaryContainer = await token(page, '--mat-sys-on-secondary-container', 'color');

  h.check(
    'it lists the six pages, in the guide’s order, linking to each page',
    // The app routes on the hash, so a link's href is the path behind `#`.
    JSON.stringify(column.items.map((i) => [i.id, i.href?.replace(/^#/, ''), i.text])) ===
      JSON.stringify(PAGES),
    JSON.stringify(column.items.map((i) => [i.id, i.href, i.text])),
  );
  h.check(
    'background is surface-container-low (layout.md:91)',
    column.background === surfaceLow,
    `${column.background} vs ${surfaceLow}`,
  );
  h.check(
    'right edge is 1px outline-variant (layout.md:91)',
    column.borderRight === `1px solid ${outlineVariant}`,
    column.borderRight,
  );
  h.check(
    'sticky, scrolling on its own (layout.md:91)',
    column.position === 'sticky' && column.overflowY === 'auto',
    `${column.position}, overflow-y ${column.overflowY}`,
  );
  h.check(
    'no visible heading; the landmark is named "Administration" (16 Dec 2026)',
    column.headings === 0 && column.navLabel === 'Administration',
    `headings ${column.headings}, label ${column.navLabel}`,
  );
  h.check(
    'items are 48px high with a 24px radius (components.md:145)',
    column.items.every((i) => i.height === 48 && i.radius === '24px'),
    JSON.stringify(column.items.map((i) => [i.height, i.radius])),
  );
  h.check(
    'items are 14px/20px, weight 500 (foundations.md:12)',
    column.items.every(
      (i) => i.fontSize === '14px' && i.lineHeight === '20px' && i.fontWeight === '500',
    ),
    JSON.stringify(column.items.map((i) => [i.fontSize, i.lineHeight, i.fontWeight])),
  );
  h.check(
    'items are text only, no icons (components.md:145)',
    column.items.every((i) => i.icons === 0),
    JSON.stringify(column.items.map((i) => i.icons)),
  );
  const current = column.items.filter((i) => i.current === 'page');
  h.check(
    'exactly Analytics is current, with aria-current="page"',
    current.length === 1 && current[0].id === 'app.admin.analytics',
    JSON.stringify(current.map((i) => i.id)),
  );
  h.note(
    'In this theme primary-container and secondary-container paint the same colour, so the fill check below cannot tell them apart; it does catch any other fill (seen failing on surface-container-highest).',
  );
  h.check(
    'the current page is on secondary-container (components.md:145)',
    current[0]?.background === secondaryContainer && current[0]?.color === onSecondaryContainer,
    `${current[0]?.background} / ${current[0]?.color}`,
  );
  h.check(
    'other pages are on-surface text on no fill',
    column.items
      .filter((i) => i.current !== 'page')
      .every((i) => i.color === onSurface && i.background === 'rgba(0, 0, 0, 0)'),
    JSON.stringify(column.items.map((i) => [i.color, i.background])),
  );

  const header = await page.evaluate(() => ({
    h1: [...document.querySelectorAll('h1')].map((e) => e.textContent.trim()),
    levelOne: document.querySelectorAll('[role="heading"][aria-level="1"]').length,
    h2: document.querySelector('mat-sidenav-content > h2.cdk-visually-hidden')?.textContent.trim(),
    subtitle: document.querySelector('mat-sidenav-content > lib-page-intro')?.textContent.trim(),
  }));
  h.check(
    'the header title is "Administration", the only h1',
    JSON.stringify(header.h1) === '["Administration"]' && header.levelOne === 0,
    JSON.stringify(header),
  );
  h.check('a visually hidden h2 names the page', header.h2 === 'Analytics', header.h2);
  h.check(
    'the subtitle is the page’s description',
    header.subtitle === 'How the repository is used and what it holds.',
    header.subtitle,
  );
  await h.screenshot('1400-analytics-column');

  await h.step('Hover and keyboard focus follow the guide');
  const vocab = page.locator(`${COLUMN} a[data-admin-page-id="app.admin.vocabularies"]`);
  await vocab.hover();
  const hovered = await vocab.evaluate((a) => getComputedStyle(a).backgroundImage);
  const layer = await hoverLayer(page);
  h.check(
    'hover lays on-surface at 8% over the item (foundations.md:57)',
    hovered.includes(layer),
    `${hovered} should contain ${layer}`,
  );
  await page.mouse.move(1300, 800);
  await page.locator(`${COLUMN} a`).first().focus();
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => {
    const a = document.activeElement;
    const c = getComputedStyle(a);
    return {
      id: a.dataset?.adminPageId,
      outline: `${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor}`,
      offset: c.outlineOffset,
    };
  });
  const primary = await token(page, '--mat-sys-primary', 'outlineColor');
  h.check(
    'Tab moves to the next page in the column',
    focused.id === 'app.admin.usersGroups',
    focused.id,
  );
  h.check(
    'the focus ring is 2px primary, drawn inside (foundations.md:54)',
    focused.outline === `2px solid ${primary}` && focused.offset === '-2px',
    `${focused.outline}, offset ${focused.offset}`,
  );
  await h.screenshot('1400-keyboard-focus-users-groups');

  await h.step('Every page: title, hidden name, one subtitle, no heading of its own');
  for (const [id, path, name] of PAGES) {
    await open(page, h, path);
    const state = await page.evaluate(() => ({
      h1: [...document.querySelectorAll('h1')].map((e) => e.textContent.trim()),
      levelOne: document.querySelectorAll('[role="heading"][aria-level="1"]').length,
      h2: document
        .querySelector('mat-sidenav-content > h2.cdk-visually-hidden')
        ?.textContent.trim(),
      current: document
        .querySelector('lib-admin-page-nav a[aria-current="page"]')
        ?.getAttribute('data-admin-page-id'),
      subtitles: document.querySelectorAll('mat-sidenav-content > lib-page-intro').length,
    }));
    h.check(
      `${name}: header "Administration", hidden h2 "${name}", current in the column`,
      JSON.stringify(state.h1) === '["Administration"]' &&
        state.levelOne === 0 &&
        state.h2 === name &&
        state.current === id &&
        state.subtitles === 1,
      JSON.stringify(state),
    );
  }
  await open(page, h, '/administration/users-groups/user/Administrator');
  const detailCurrent = await page
    .locator(`${COLUMN} a[aria-current="page"]`)
    .getAttribute('data-admin-page-id');
  h.check(
    'a user’s detail page keeps Users & Groups current',
    detailCurrent === 'app.admin.usersGroups',
    detailCurrent,
  );
  await h.screenshot('1400-user-detail-keeps-users-groups');

  await h.step('The page gutter is 32px at the sides and 24px on top (foundations.md:21)');
  await open(page, h, '/administration/audit');
  const gutter = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('.admin-shell__main'));
    return `${s.paddingTop} ${s.paddingRight} ${s.paddingBottom} ${s.paddingLeft}`;
  });
  h.check('the Administration page frame is 24px 32px', gutter === '24px 32px 24px 32px', gutter);

  // ── 901–1100px: rail, 208px, select when the nav is expanded ──────────────────────────────
  await h.step('Between 901 and 1100px the nav is a rail and the column is 208px');
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(400);
  l = await layout(page);
  h.check(
    'at 1000px the column is 208px beside the rail (layout.md:102)',
    l.column && !l.select && !l.navExpanded && l.columnWidth === 208,
    JSON.stringify(l),
  );
  await h.screenshot('1000-rail-compact-column');

  await page.locator(EXPAND).click();
  await page.waitForTimeout(500);
  l = await layout(page);
  h.check(
    'expanding the nav there swaps the column for the select',
    l.navExpanded && !l.column && l.select,
    JSON.stringify(l),
  );
  await h.screenshot('1000-expanded-nav-select');

  await h.step('The automatic rail is undone on widening, and is never the user’s choice');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(400);
  l = await layout(page);
  h.check(
    'at 1400px with the nav expanded, the column is back at 232px',
    l.navExpanded && l.column && l.columnWidth === 232 && !l.select,
    JSON.stringify(l),
  );
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(500);
  l = await layout(page);
  h.check(
    'narrowing into 901–1100px drops the expanded nav to its rail by itself',
    !l.navExpanded && l.column && l.columnWidth === 208,
    JSON.stringify(l),
  );
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(500);
  l = await layout(page);
  h.check(
    'widening past 1100px gives the expanded nav back',
    l.navExpanded && l.column && l.columnWidth === 232,
    JSON.stringify(l),
  );
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(500);
  // By URL, not by the nav: choosing a nav entry collapses the nav by the app's own rule.
  await open(page, h, '/dashboard');
  l = await layout(page);
  h.check(
    'leaving Administration gives the expanded nav back',
    l.navExpanded && !l.column && !l.select,
    JSON.stringify(l),
  );
  await h.screenshot('1000-left-admin-nav-restored');
  // Collapse again so the remaining widths start from the app's default.
  await page.locator('[data-automation-id="platform-nav-collapse-button"]').click();
  await page.waitForTimeout(400);

  // ── 721–900px and 720px and under ─────────────────────────────────────────────────────────
  await h.step('Between 721 and 900px the column stays at 232px');
  await page.setViewportSize({ width: 768, height: 900 });
  await open(page, h, '/administration/vocabularies');
  l = await layout(page);
  h.check(
    'at 768px the column is 232px and there is no select',
    l.column && l.columnWidth === 232 && !l.select,
    JSON.stringify(l),
  );
  await h.screenshot('768-column');

  await h.step('At 720px and under the select replaces the column');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  l = await layout(page);
  h.check('at 390px there is no column', !l.column, JSON.stringify(l));
  h.check('at 390px the select is shown', l.select, JSON.stringify(l));
  const field = await page.evaluate((selector) => {
    const host = document.querySelector(selector);
    const wrapper = host.querySelector('.mat-mdc-text-field-wrapper');
    const leading = host.querySelector('.mdc-notched-outline__leading');
    const value = host.querySelector('.mat-mdc-select-value');
    const label = host.querySelector('mat-label, label');
    return {
      height: Math.round(wrapper.getBoundingClientRect().height),
      radius: getComputedStyle(leading).borderTopLeftRadius,
      outline: getComputedStyle(leading).borderTopWidth,
      paddingLeft: getComputedStyle(wrapper).paddingLeft,
      fontSize: getComputedStyle(value).fontSize,
      lineHeight: getComputedStyle(value).lineHeight,
      label: label?.textContent.trim(),
      value: value?.textContent.trim(),
    };
  }, SELECT);
  h.check(
    'the select is labelled "Administration page" and shows the current page',
    field.label === 'Administration page' && field.value === 'Vocabularies',
    JSON.stringify(field),
  );
  h.check(
    'outlined: 56px high, 4px radius, 1px outline (components.md:46)',
    field.height === 56 && field.radius === '4px' && field.outline === '1px',
    JSON.stringify(field),
  );
  h.check(
    'text is 16px/24px with 16px start padding (components.md:46)',
    field.fontSize === '16px' && field.lineHeight === '24px' && field.paddingLeft === '16px',
    JSON.stringify(field),
  );
  await h.screenshot('390-select');
  await page.locator(`${SELECT} mat-select`).click();
  await page.locator('mat-option[data-admin-page-id="app.admin.audit"]').click();
  await page
    .waitForFunction(() => location.hash === '#/administration/audit', null, { timeout: 15000 })
    .catch(() => {});
  const chosen = await page.evaluate(() => location.hash);
  h.check('choosing Audit in the select opens Audit', chosen === '#/administration/audit', chosen);
  await h.screenshot('390-select-opened-audit');

  await h.step('A customer adds an Administration page by manifest alone (D2)');
  await page.setViewportSize({ width: 1400, height: 900 });
  manifestBody = configResponse('manifest', {
    customer: [{ version: 1, extensions: CUSTOMER_PAGE }],
  });
  await open(page, h, '/administration/audit');
  // A real reload, so the manifest is fetched again by the starting app.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const withCustomer = await page.evaluate(() =>
    [...document.querySelectorAll('lib-admin-page-nav a')].map((a) => a.dataset.adminPageId),
  );
  h.check(
    'the customer page is listed between Audit and Cloud Services (order 45)',
    JSON.stringify(withCustomer) ===
      JSON.stringify([
        'app.admin.analytics',
        'app.admin.usersGroups',
        'app.admin.vocabularies',
        'app.admin.audit',
        'acme.admin.retention',
        'app.admin.cloudServices',
        'app.admin.nxqlSearch',
      ]),
    JSON.stringify(withCustomer),
  );
  await page.locator('lib-admin-page-nav a[data-admin-page-id="acme.admin.retention"]').click();
  await page
    .waitForFunction(() => location.hash === '#/administration/retention', null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  const customer = await page.evaluate(() => ({
    hash: location.hash,
    current: document
      .querySelector('lib-admin-page-nav a[aria-current="page"]')
      ?.getAttribute('data-admin-page-id'),
    h1: [...document.querySelectorAll('h1')].map((e) => e.textContent.trim()),
    h2: document.querySelector('mat-sidenav-content > h2.cdk-visually-hidden')?.textContent.trim(),
    // The customer route is answered by the extension outlet, which renders the registered
    // component in place; the packaged pages are not (they sit in the Administration frame).
    rendered:
      !!document.querySelector('mat-sidenav-content > lib-extension-outlet lib-assets-drawer') &&
      !document.querySelector('.admin-shell__main'),
  }));
  h.check(
    'choosing it opens the customer route, not a redirect',
    customer.hash === '#/administration/retention',
    customer.hash,
  );
  h.check(
    'the customer page is current in the column, under the Administration header',
    customer.current === 'acme.admin.retention' &&
      JSON.stringify(customer.h1) === '["Administration"]' &&
      customer.h2 === 'Retention',
    JSON.stringify(customer),
  );
  h.check(
    'the route renders the component it names, outside the packaged Administration frame',
    customer.rendered,
    JSON.stringify(customer),
  );
  h.note(
    'A customer route sits beside the packaged Administration routes, not inside them, so it has no route guard of its own and no page frame; the descriptor rule only decides who sees it listed.',
  );
  await h.screenshot('1400-customer-page-by-manifest');
  manifestBody = null;
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  await h.step(
    'Review of PR 894: a hidden page still gets the select, a custom destination is kept',
  );
  manifestBody = configResponse('manifest', {
    customer: [
      {
        version: 1,
        extensions: {
          overrides: { 'app.admin.audit': { visible: false } },
          slots: {
            navbar: [{ id: 'app.navbar.administration', path: '/administration/vocabularies' }],
          },
        },
      },
    ],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, h, '/administration/audit');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const hiddenPage = await page.evaluate(() => ({
    hash: location.hash,
    select: !!document.querySelector('lib-admin-page-select'),
    value: document
      .querySelector('lib-admin-page-select .mat-mdc-select-value')
      ?.textContent.trim(),
  }));
  h.check(
    'at 390px on a page the manifest hid, the select is still offered, with no page chosen',
    hiddenPage.hash === '#/administration/audit' && hiddenPage.select && !hiddenPage.value,
    JSON.stringify(hiddenPage),
  );
  await h.screenshot('390-hidden-page-keeps-select');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(500);
  const hiddenHeader = await page.evaluate(() => ({
    h2: document.querySelector('mat-sidenav-content > h2.cdk-visually-hidden')?.textContent.trim(),
    subtitle: !!document.querySelector('mat-sidenav-content lib-page-intro'),
    listed: [...document.querySelectorAll('lib-admin-page-nav a')].map(
      (a) => a.dataset.adminPageId,
    ),
    current: document.querySelector('lib-admin-page-nav a[aria-current="page"]')?.dataset
      .adminPageId,
  }));
  h.check(
    'a page the manifest hid is still named in the header: hidden h2 "Audit" and its subtitle',
    hiddenHeader.h2 === 'Audit' && hiddenHeader.subtitle,
    JSON.stringify(hiddenHeader),
  );
  h.check(
    'and it stays out of the column, with nothing marked current there',
    !hiddenHeader.listed.includes('app.admin.audit') && !hiddenHeader.current,
    JSON.stringify(hiddenHeader),
  );
  await open(page, h, '/dashboard');
  await page.locator('[data-nav-id="app.navbar.administration"]').click();
  await page
    .waitForFunction(() => location.hash === '#/administration/vocabularies', null, {
      timeout: 15000,
    })
    .catch(() => {});
  const destination = await page.evaluate(() => location.hash);
  h.check(
    'a manifest that points the Administration entry elsewhere is honoured',
    destination === '#/administration/vocabularies',
    destination,
  );
  manifestBody = null;
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  await h.step('Review of PR 894: the user’s own collapse is never undone');
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, h, '/dashboard');
  if (await page.locator(EXPAND).count()) await page.locator(EXPAND).click();
  await page.waitForTimeout(400);
  await open(page, h, '/administration/audit');
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(600);
  const autoCollapsed = await layout(page);
  await page.locator(EXPAND).click(); // the user expands
  await page.waitForTimeout(500);
  await page.locator('[data-automation-id="platform-nav-collapse-button"]').click(); // and collapses
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(600);
  const afterWiden = await layout(page);
  h.check(
    'auto-collapse, then expand and collapse by hand, then widen: the nav stays collapsed',
    !autoCollapsed.navExpanded && !afterWiden.navExpanded,
    JSON.stringify({ autoCollapsed, afterWiden }),
  );

  await h.step('Review of PR 894: header buttons keep their place, detail pages keep the gutter');
  // NXSAT-947 removed Analytics' own header button: the guide gives Analytics no header actions
  // (layout.md:94), so only Audit keeps one here.
  await open(page, h, '/administration/analytics');
  const analyticsRendered = await page
    .waitForSelector('lib-admin-analytics-page [role="tab"]', { timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  const analyticsButtons = await page.evaluate(
    () => document.querySelectorAll('lib-admin-analytics-page header button').length,
  );
  // A page that never rendered has no buttons either, so it must not count as a pass.
  h.check(
    '/administration/analytics: the page renders and has no page header buttons (layout.md:94)',
    analyticsRendered && analyticsButtons === 0,
    `rendered=${analyticsRendered}, ${analyticsButtons} button(s)`,
  );
  for (const [path, selector] of [['/administration/audit', '.audit-page__header']]) {
    await open(page, h, path);
    const edge = await page.evaluate((sel) => {
      const header = document.querySelector(sel);
      const button = header?.querySelector('button');
      return {
        header: Math.round(header?.getBoundingClientRect().right ?? -1),
        button: Math.round(button?.getBoundingClientRect().right ?? -2),
      };
    }, selector);
    h.check(
      `${path}: the header button sits at the right end of its row`,
      edge.header === edge.button,
      JSON.stringify(edge),
    );
  }
  for (const [path, host] of [
    ['/administration/users-groups/user/Administrator', 'nxs-admin-user-details-page'],
    ['/administration/users-groups/group/administrators', 'nxs-admin-group-details-page'],
  ]) {
    await open(page, h, path);
    await page.waitForSelector(host, { timeout: 15000 }).catch(() => {});
    const gutter = await page.evaluate((sel) => {
      const frame = document.querySelector('.admin-shell__main');
      const element = document.querySelector(sel);
      const f = frame && getComputedStyle(frame);
      const e = element && getComputedStyle(element);
      return {
        frame: f && `${f.paddingTop} ${f.paddingRight} ${f.paddingBottom} ${f.paddingLeft}`,
        page: e && `${e.paddingTop} ${e.paddingRight} ${e.paddingBottom} ${e.paddingLeft}`,
      };
    }, host);
    h.check(
      `${path}: one 24px 32px gutter, from the frame alone`,
      gutter.frame === '24px 32px 24px 32px' && gutter.page === '0px 0px 0px 0px',
      JSON.stringify(gutter),
    );
  }
  await h.screenshot('1400-group-detail-gutter');

  // ── Blind pre-PR review: narrowing is not widening, and D1's docked nav at 721–900px ─────────
  /** From the Dashboard at 1400px with the nav expanded, into Administration at 1000px. */
  const autoCollapsedAt1000 = async () => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, h, '/dashboard');
    if (!(await layout(page)).navExpanded) {
      await page.locator(EXPAND).click();
      await page.waitForTimeout(400);
    }
    await open(page, h, '/administration/vocabularies');
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.waitForTimeout(600);
    return layout(page);
  };

  await h.step('Narrowing out of 901–1100px never gives the nav back');
  l = await autoCollapsedAt1000();
  h.check('precondition: at 1000px the shell collapsed the nav', !l.navExpanded, JSON.stringify(l));
  await page.setViewportSize({ width: 850, height: 800 });
  await page.waitForTimeout(600);
  l = await layout(page);
  h.check(
    'narrowing to 850px keeps the nav collapsed and the 232px column',
    !l.navExpanded && l.column && l.columnWidth === 232 && !l.select,
    JSON.stringify(l),
  );
  await h.screenshot('850-after-narrowing-nav-kept-collapsed');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(600);
  l = await layout(page);
  h.check(
    'widening past 1100px from there still gives the expanded nav back',
    l.navExpanded && l.column && l.columnWidth === 232,
    JSON.stringify(l),
  );
  l = await autoCollapsedAt1000();
  await page.setViewportSize({ width: 600, height: 800 });
  await page.waitForTimeout(600);
  l = await layout(page);
  h.check(
    'narrowing to 600px does not open the mobile navigation over the page',
    !l.navExpanded && l.select,
    JSON.stringify(l),
  );
  await h.screenshot('600-after-narrowing-no-overlay');

  await h.step('Between 721 and 900px, expanding the docked nav swaps the column for the select');
  await page.setViewportSize({ width: 800, height: 800 });
  await open(page, h, '/administration/vocabularies');
  l = await layout(page);
  if (!l.navExpanded) {
    await page.locator(EXPAND).click();
    await page.waitForTimeout(500);
  }
  l = await layout(page);
  h.check(
    'at 800px with the nav expanded: the select, no column',
    l.navExpanded && !l.column && l.select,
    JSON.stringify(l),
  );
  await h.screenshot('800-expanded-nav-select');
  await page.locator('[data-automation-id="platform-nav-collapse-button"]').click();
  await page.waitForTimeout(400);
  l = await layout(page);
  h.check(
    'collapsing it again brings the 232px column back',
    !l.navExpanded && l.column && l.columnWidth === 232 && !l.select,
    JSON.stringify(l),
  );

  await h.step('Back from Browse into Administration closes the Browse drawer');
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, h, '/administration/vocabularies');
  await page.locator('[data-nav-id="app.navbar.browse"]').click();
  await page
    .waitForFunction(() => location.hash.startsWith('#/browse'), null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  l = await layout(page);
  h.check('precondition: Browse opened its drawer', l.drawerOpen, JSON.stringify(l));
  await page.goBack();
  await page
    .waitForFunction(() => location.hash === '#/administration/vocabularies', null, {
      timeout: 15000,
    })
    .catch(() => {});
  await page.waitForTimeout(800);
  l = await layout(page);
  h.check(
    'after Back, Administration shows its column and no drawer',
    l.column && !l.drawerOpen,
    JSON.stringify(l),
  );
  await h.screenshot('1400-back-from-browse-no-drawer');

  await h.step('A detail page has one h1, and no subtitle borrowed from the list page');
  await page.setViewportSize({ width: 1400, height: 900 });
  for (const [path, host] of [
    ['/administration/users-groups/user/Administrator', 'nxs-admin-user-details-page'],
    ['/administration/users-groups/group/administrators', 'nxs-admin-group-details-page'],
  ]) {
    await open(page, h, path);
    await page.waitForSelector(`${host} h2`, { timeout: 15000 }).catch(() => {});
    const headings = await page.evaluate(
      (sel) => ({
        h1: [...document.querySelectorAll('h1')].map((e) => e.textContent.trim()),
        name: document.querySelector(`${sel} h2`)?.textContent.trim(),
        subtitle: !!document.querySelector('mat-sidenav-content lib-page-intro'),
      }),
      host,
    );
    h.check(
      `${path}: one h1 ("Administration"), the name as an h2, no list-page subtitle`,
      JSON.stringify(headings.h1) === '["Administration"]' && !!headings.name && !headings.subtitle,
      JSON.stringify(headings),
    );
  }

  await h.step('Reaching /administration by URL lands where the nav entry does');
  await open(page, h, '/dashboard');
  await h.goTo('/#/administration');
  await page
    .waitForFunction(() => location.hash !== '#/administration', null, { timeout: 15000 })
    .catch(() => {});
  let landing = await page.evaluate(() => location.hash);
  h.check(
    'by URL, with no manifest, it lands on Analytics',
    landing === '#/administration/analytics',
    landing,
  );
  manifestBody = configResponse('manifest', {
    customer: [
      { version: 1, extensions: { overrides: { 'app.admin.analytics': { visible: false } } } },
    ],
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await open(page, h, '/dashboard');
  await h.goTo('/#/administration');
  await page
    .waitForFunction(() => location.hash !== '#/administration', null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(500);
  landing = await page.evaluate(() => location.hash);
  h.check(
    'with Analytics hidden by the manifest, it lands on the first listed page, Users & Groups',
    landing === '#/administration/users-groups',
    landing,
  );
  manifestBody = null;
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  await h.step('Outside Administration nothing of it shows');
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, h, '/dashboard');
  l = await layout(page);
  h.check('no column and no select on the Dashboard', !l.column && !l.select, JSON.stringify(l));

  await h.step('Health');
  // Environmental, as in the other steps files: a dev server serves no deployment config, so the
  // app runs on its defaults, and the app probes `/nuxeo/logout` on boot. Any other error fails.
  h.note(
    'Console 404s for /agentic-ui-config/*.json and /nuxeo/logout are allow-listed as environmental.',
  );
  h.expectNoConsoleErrors('no unexpected browser console errors', [
    'HTTP 404 /agentic-ui-config/bootstrap.json',
    'HTTP 404 /agentic-ui-config/manifest.json',
    'HTTP 404 /nuxeo/logout',
  ]);
}
