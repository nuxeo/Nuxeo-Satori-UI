/**
 * NXSAT-947 — the Analytics page frame: its tabs, its Date range and the page state in the address.
 *
 * Every value measured is the design guide's (ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design @ 394b71440:
 * components.md:87 Tabs, components.md:46 Select, layout.md:96 Analytics, foundations.md:63 test widths). Colours are
 * compared to the token the guide names, resolved in the page, never to a hex copied here.
 *
 * Load-bearing checks: tab order and labels; the state written to the address on every change, and read back after a
 * real `page.reload()` and in a fresh tab; arrow keys / Home / End selecting at once; the select and the date fields
 * by keyboard; the custom-range refusals; the strip being the registered Satori tabs, and the guide's tab and select
 * values it meets (the ones it renders differently are notes for design); no page-wide sideways scroll at 390px.
 * Negative checks: no Date range on Document distribution, no history entry added per change, no widget content in
 * a slot, no range for a refused custom range.
 *
 * Needs a full administrator (`NUXEO_USER`). Who else may open the page is unit-tested (`lib.routes.spec.ts`).
 *
 * Run: APP_URL=http://localhost:4247 node scripts/beta-harness/phase-runner.mjs nxsat-947-analytics-frame
 */

const PAGE = '#/administration/analytics';
const TABS = [
  ['repository', 'Repository content'],
  ['search', 'Search'],
  ['workflow', 'Workflow'],
  ['distribution', 'Document distribution'],
];

/** Resolve a CSS custom property the way the page paints it. */
async function token(page, name, property = 'color') {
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

/** The query of the hash route, as an object. */
async function query(page) {
  return page.evaluate(() => {
    const q = location.hash.split('?')[1] ?? '';
    return Object.fromEntries(new URLSearchParams(q));
  });
}

/** The visible tab panel: Satori's strip keeps a body once shown, hidden while another tab is selected. */
const PANEL = '[role="tabpanel"]:not([hidden])';

async function frame(page) {
  return page.evaluate((panelSel) => {
    const tabs = [...document.querySelectorAll('lib-admin-analytics-page [role="tab"]')];
    const panel = document.querySelector(`lib-admin-analytics-page ${panelSel}`);
    return {
      tabs: tabs.map((t) => ({
        id:
          t.getAttribute('data-tab-id') ??
          t.querySelector('[data-tab-id]')?.getAttribute('data-tab-id'),
        text: t.textContent.trim(),
        selected: t.getAttribute('aria-selected'),
      })),
      focusedTab:
        document.activeElement?.closest?.('[data-tab-id]')?.getAttribute('data-tab-id') ?? null,
      panelTab:
        panel?.querySelector('[data-analytics-tab]')?.getAttribute('data-analytics-tab') ?? null,
      hasRange: !!panel?.querySelector('lib-analytics-range-filter'),
      rangeValue: panel?.querySelector('.mat-mdc-select-value')?.textContent.trim() ?? null,
      days: [...(panel?.querySelectorAll('nxs-date-input input') ?? [])].map((i) => i.value),
      problem: panel?.querySelector('[data-range-problem]')?.textContent.trim() ?? null,
      slot: panel?.querySelector('[data-analytics-slot]')?.textContent.trim() ?? null,
      slotWidgets: panel?.querySelectorAll(
        '[data-analytics-slot] svg, [data-analytics-slot] table, nxs-widget-card',
      ).length,
      history: history.length,
    };
  }, PANEL);
}

/** `YYYY-MM-DD` days relative to today, in the browser's zone. */
async function days(page) {
  return page.evaluate(() => {
    const f = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const shift = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    // Clamped to the month's last day, as the page does: 29 February less 12 months is 28 February, not 1 March.
    const monthsAgo = (n) => {
      const last = new Date(now.getFullYear(), now.getMonth() - n + 1, 0).getDate();
      return new Date(now.getFullYear(), now.getMonth() - n, Math.min(now.getDate(), last));
    };
    return {
      today: f(now),
      tomorrow: f(shift(1)),
      minus7: f(shift(-7)),
      minus20: f(shift(-20)),
      minus10: f(shift(-10)),
      over12m: (() => {
        const m = monthsAgo(12);
        return f(new Date(m.getFullYear(), m.getMonth(), m.getDate() - 1));
      })(),
    };
  });
}

async function settle(page) {
  await page.waitForTimeout(350);
}

export default async function run(page, h) {
  await h.step('Set up as a full administrator');
  await h.login();
  await h.expectVisible('app shell rendered', 'app-shell');
  const meResponse = await page.request.get(new URL('/nuxeo/api/v1/me', page.url()).href, {
    headers: { accept: 'application/json' },
  });
  const me = meResponse.ok() ? await meResponse.json() : null;
  h.requirePrecondition(
    'the account is a full administrator',
    me?.isAdministrator === true,
    'Analytics is for administrators only; run this as one',
  );
  const d = await days(page);

  // ── Defaults and the frame ──────────────────────────────────────────────────────────────────
  await h.step(
    'Analytics opens in the Administration shell, on Repository content and Last 30 days',
  );
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(new URL(`/${PAGE}`, page.url()).href);
  await page.waitForSelector('lib-admin-analytics-page [role="tab"]', { timeout: 20000 });
  await settle(page);
  let f = await frame(page);
  h.check(
    'the page sits in the Administration column layout',
    (await page.locator('lib-admin-page-nav a[aria-current="page"]').textContent())?.trim() ===
      'Analytics',
    'current column entry',
  );
  h.check(
    'the four tabs of the guide come first, in order, labelled as the ticket writes them (layout.md:96)',
    JSON.stringify(f.tabs.slice(0, 4).map((t) => [t.id, t.text])) === JSON.stringify(TABS),
    JSON.stringify(f.tabs),
  );
  h.note(
    f.tabs.length === 5
      ? `AI is enabled on this server: the fifth tab is "${f.tabs[4].text}" (Q4).`
      : 'AI is off on this server, so there is no fifth tab; the AI tab is unit-tested.',
  );
  h.check(
    'with nothing in the address: Repository content, Last 30 days',
    f.panelTab === 'repository' && f.rangeValue === 'Last 30 days',
    JSON.stringify(f),
  );
  h.check(
    'the slot is a placeholder, with no widget drawn (NXSAT-948 fills it)',
    f.slot === 'Not built yet.' && f.slotWidgets === 0,
    JSON.stringify({ slot: f.slot, widgets: f.slotWidgets }),
  );

  // ── Guide values ────────────────────────────────────────────────────────────────────────────
  await h.step('The tabs and the select measure as the guide states');
  // The strip is whatever `nxs.primitives.tabs` resolves to (AGENTS/00-architecture.md, rule 9): Satori's
  // `nxs-satori-tabs` in this app. Where Satori renders a guide value differently the difference is recorded for
  // design, not overridden (CLAUDE.md); the checks below are the values it does meet.
  const tabValues = await page.evaluate(() => {
    const host = document.querySelector('lib-admin-analytics-page');
    const strip = host.querySelector('nxs-satori-tabs sat-navigation-tabs');
    const tabs = [...host.querySelectorAll('[role="tab"]')];
    const sel = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
    const unsel = tabs.find((t) => t.getAttribute('aria-selected') !== 'true');
    if (!strip || !sel || !unsel) return { registered: false, strip: !!strip };
    const s = getComputedStyle(sel);
    const hs = getComputedStyle(strip);
    const ink = getComputedStyle(sel, '::after');
    return {
      registered: !!strip && !host.querySelector('nxs-tabs'),
      rowHeight: Math.round(strip.getBoundingClientRect().height),
      border: `${hs.borderBottomWidth} ${hs.borderBottomStyle} ${hs.borderBottomColor}`,
      tabHeight: Math.round(sel.getBoundingClientRect().height),
      padding: `${s.paddingLeft} ${s.paddingRight}`,
      font: `${s.fontSize}/${s.lineHeight} ${s.fontWeight}`,
      letterSpacing: s.letterSpacing,
      selectedColor: s.color,
      unselectedColor: getComputedStyle(unsel).color,
      indicator: `${ink.height} ${ink.backgroundColor}`,
      start: Math.round(tabs[0].getBoundingClientRect().left - strip.getBoundingClientRect().left),
    };
  });
  const outlineVariant = await token(page, '--mat-sys-outline-variant', 'borderBottomColor');
  const onSurface = await token(page, '--mat-sys-on-surface');
  const onSurfaceVariant = await token(page, '--mat-sys-on-surface-variant');
  const primary = await token(page, '--mat-sys-primary');
  const primaryBg = await token(page, '--mat-sys-primary', 'backgroundColor');
  h.check(
    "the strip is the registered nxs.primitives.tabs, Satori's, not nxs-tabs written into the page",
    tabValues.registered,
    JSON.stringify(tabValues),
  );
  if (!tabValues.registered) {
    h.note('No Satori strip to measure, so its guide values were not measured.');
  } else {
    h.check(
      'one 1px outline-variant line under the tab row (components.md:87)',
      tabValues.border === `1px solid ${outlineVariant}`,
      tabValues.border,
    );
    h.check(
      'labels 14px/20px medium (components.md:87)',
      tabValues.font === '14px/20px 500',
      tabValues.font,
    );
    h.check(
      'a primary indicator under the selected tab (components.md:87)',
      tabValues.indicator.endsWith(primaryBg),
      tabValues.indicator,
    );
    h.check(
      'tabs sit at the start of the row (Fixed)',
      tabValues.start === 0,
      `${tabValues.start}px`,
    );
    // Satori's strip next to the guide: recorded for design (CLAUDE.md), not overridden.
    const gaps = [
      [
        tabValues.tabHeight === 48,
        `tabs ${tabValues.tabHeight}px high (guide 48px), row ${tabValues.rowHeight}px (guide 49px)`,
      ],
      [tabValues.padding === '24px 24px', `side padding ${tabValues.padding} (guide 24px)`],
      [
        tabValues.letterSpacing === '0.1px',
        `letter spacing ${tabValues.letterSpacing} (guide 0.1px)`,
      ],
      [
        tabValues.selectedColor === onSurface && tabValues.unselectedColor === onSurfaceVariant,
        `selected label ${tabValues.selectedColor}, unselected ${tabValues.unselectedColor} (guide on-surface ${onSurface} / on-surface-variant ${onSurfaceVariant})`,
      ],
      [
        tabValues.indicator.startsWith('2px'),
        `indicator ${tabValues.indicator.split(' ')[0]} (guide 2px)`,
      ],
    ];
    for (const [meets, text] of gaps) {
      if (!meets) h.note(`Satori Tabs: ${text}. Flagged to design.`);
    }
  }

  const field = await page.evaluate((panelSel) => {
    const host = document.querySelector(
      `lib-admin-analytics-page ${panelSel} lib-analytics-range-filter mat-form-field`,
    );
    const wrapper = host.querySelector('.mat-mdc-text-field-wrapper');
    const leading = host.querySelector('.mdc-notched-outline__leading');
    const value = host.querySelector('.mat-mdc-select-value');
    const w = wrapper.getBoundingClientRect();
    const v = value.getBoundingClientRect();
    return {
      height: Math.round(w.height),
      radius: getComputedStyle(leading).borderTopLeftRadius,
      outline: getComputedStyle(leading).borderTopWidth,
      start: Math.round(v.left - w.left),
      end: Math.round(w.right - v.right),
      font: `${getComputedStyle(value).fontSize}/${getComputedStyle(value).lineHeight}`,
      label: host.querySelector('mat-label')?.textContent.trim(),
      labelOnBorder:
        host.querySelector('.mdc-notched-outline--notched, .mdc-floating-label--float-above') !==
        null,
    };
  }, PANEL);
  h.check(
    'the select is labelled "Date range", label on the border',
    field.label === 'Date range' && field.labelOnBorder,
    JSON.stringify(field),
  );
  h.check(
    'select 56px, 4px radius, 1px outline (components.md:46)',
    field.height === 56 && field.radius === '4px' && field.outline === '1px',
    JSON.stringify(field),
  );
  h.check(
    'select text 16px/24px, 16px start padding (components.md:46)',
    field.font === '16px/24px' && field.start === 16,
    JSON.stringify(field),
  );
  // The guide's `0 48px 0 16px` leaves 48px at the end for the icon. The Satori-themed Material select ends its text
  // where its own arrow starts, as the Administration page select (NXSAT-942) does: a rendering difference,
  // flagged to design rather than overridden.
  h.note(
    `Select text ends ${field.end}px from the field's end; the guide states 48px. Flagged to design.`,
  );
  await h.screenshot('1400-repository-default');

  // ── Keyboard: tabs ──────────────────────────────────────────────────────────────────────────
  await h.step('Keyboard: arrows, Home and End select the tab at once; focus stays on it');
  const historyBefore = f.history;
  await page.locator('lib-admin-analytics-page [role="tab"][aria-selected="true"]').focus();
  await page.keyboard.press('ArrowRight');
  await settle(page);
  f = await frame(page);
  let q = await query(page);
  h.check(
    'ArrowRight selects Search and keeps focus on it',
    f.panelTab === 'search' && f.focusedTab === 'search' && q.tab === 'search',
    JSON.stringify({ f: f.panelTab, focus: f.focusedTab, q }),
  );
  // Satori draws its focus ring as the tab's ::before, not as an outline.
  const ring = await page.evaluate(() => {
    const a = document.activeElement;
    const b = getComputedStyle(a, '::before');
    return {
      focusVisible: a.matches(':focus-visible'),
      border: `${b.borderTopWidth} ${b.borderTopStyle} ${b.borderTopColor}`,
      inset: b.top,
      radius: b.borderTopLeftRadius,
    };
  });
  h.check(
    'a visible 2px primary focus ring on the focused tab (components.md:87)',
    ring.focusVisible && ring.border === `2px solid ${primary}`,
    JSON.stringify(ring),
  );
  if (ring.radius !== '12px' || ring.inset !== '6px') {
    h.note(
      `Satori Tabs: focus ring corners ${ring.radius} (guide 12px), drawn ${ring.inset} in (guide 6px). Flagged to design.`,
    );
  }
  await h.screenshot('1400-keyboard-focus-search');
  await page.keyboard.press('End');
  await settle(page);
  f = await frame(page);
  const lastId = f.tabs[f.tabs.length - 1].id;
  h.check(
    'End selects the last tab',
    f.panelTab === lastId && f.focusedTab === lastId,
    JSON.stringify({ panel: f.panelTab, lastId }),
  );
  await page.keyboard.press('Home');
  await settle(page);
  f = await frame(page);
  h.check(
    'Home selects Repository content',
    f.panelTab === 'repository' && f.focusedTab === 'repository',
    f.panelTab,
  );
  h.check(
    'tab changes replace the history entry instead of adding one',
    f.history === historyBefore,
    `${historyBefore} → ${f.history}`,
  );

  // ── Keyboard: the range ─────────────────────────────────────────────────────────────────────
  await h.step('Keyboard: Tab to the Date range, choose Last 12 months, then Custom');
  await page.keyboard.press('ArrowRight'); // Search
  await settle(page);
  await page.keyboard.press('Tab');
  const onSelect = await page.evaluate(() => document.activeElement?.tagName.toLowerCase());
  h.check(
    'Tab moves from the tab strip to the Date range select',
    onSelect === 'mat-select',
    onSelect,
  );
  await page.keyboard.press('Enter');
  await settle(page);
  const options = await page.locator('mat-option').allTextContents();
  h.check(
    'the four choices, and nothing else (Q18b)',
    JSON.stringify(options.map((o) => o.trim())) ===
      JSON.stringify(['Last 7 days', 'Last 30 days', 'Last 12 months', 'Custom']),
    JSON.stringify(options),
  );
  await page.keyboard.press('ArrowDown'); // focus starts on the selected option (30d)
  await page.keyboard.press('Enter');
  await settle(page);
  q = await query(page);
  f = await frame(page);
  h.check(
    'Last 12 months is chosen by keyboard and written to the address',
    q.range === '12m' && q.tab === 'search' && f.rangeValue === 'Last 12 months',
    JSON.stringify(q),
  );

  await page.keyboard.press('Enter');
  await settle(page);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await settle(page);
  q = await query(page);
  f = await frame(page);
  h.check(
    'Custom shows From and To, pre-filled with the 12 months on screen',
    q.range === 'custom' && f.days.length === 2 && f.days.every((v) => v) && q.to === d.today,
    JSON.stringify({ q, days: f.days }),
  );

  // Type a From by keyboard, in the field's own format.
  const placeholder = await page
    .locator(`lib-admin-analytics-page ${PANEL} [data-range-day="from"] input`)
    .getAttribute('placeholder');
  const [y, m, dd] = d.minus20.split('-');
  const typed = (placeholder ?? 'DD/MM/YYYY')
    .replace(/Y+/i, y)
    .replace(/M+/i, m)
    .replace(/D+/i, dd);
  await page.keyboard.press('Tab'); // → From input
  const inFrom = await page.evaluate(
    () => !!document.activeElement?.closest('[data-range-day="from"]'),
  );
  h.check('Tab moves from the select to From', inFrom, String(inFrom));
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.type(typed);
  await page.keyboard.press('Tab');
  await settle(page);
  q = await query(page);
  h.check(
    'a From typed by keyboard is written to the address',
    q.from === d.minus20 && q.to === d.today,
    JSON.stringify({ q, typed, placeholder }),
  );
  await h.screenshot('1400-custom-range-search');

  // ── Reload ──────────────────────────────────────────────────────────────────────────────────
  await h.step('A real reload keeps the tab and the custom range');
  const before = await page.evaluate(() => location.hash);
  // What From and To show now, so the reload must bring back these exact values, not just any two.
  const daysBefore = (await frame(page)).days;
  await page.reload();
  await page.waitForSelector('lib-admin-analytics-page [role="tab"]', { timeout: 30000 });
  await settle(page);
  f = await frame(page);
  q = await query(page);
  h.check(
    'the address survives the reload unchanged',
    (await page.evaluate(() => location.hash)) === before,
    before,
  );
  h.check(
    'after reload: Search, Custom, and From and To show what they showed before',
    f.panelTab === 'search' &&
      f.rangeValue === 'Custom' &&
      q.from === d.minus20 &&
      q.to === d.today &&
      daysBefore.length === 2 &&
      daysBefore.every((v) => v) &&
      JSON.stringify(f.days) === JSON.stringify(daysBefore),
    JSON.stringify({ daysBefore, f, q }),
  );

  await h.step('A shared link opens the same state in a fresh tab');
  const shared = page.url().replace(/#.*/, '') + `#/administration/analytics?tab=workflow&range=7d`;
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 1400, height: 900 });
  await other.goto(shared);
  await other.waitForSelector('lib-admin-analytics-page [role="tab"]', { timeout: 30000 });
  await settle(other);
  const fo = await frame(other);
  h.check(
    'the fresh tab opens Workflow with Last 7 days',
    fo.panelTab === 'workflow' && fo.rangeValue === 'Last 7 days',
    JSON.stringify(fo),
  );
  await other.close();

  // ── One range for every tab ─────────────────────────────────────────────────────────────────
  await h.step('One range for every tab; none on Document distribution');
  await page.goto(new URL(`/${PAGE}?tab=repository&range=7d`, page.url()).href);
  await page.waitForSelector('lib-admin-analytics-page [role="tab"]');
  await settle(page);
  await page.locator('lib-admin-analytics-page [data-tab-id="workflow"]').click();
  await settle(page);
  f = await frame(page);
  q = await query(page);
  h.check(
    'a click on Workflow keeps Last 7 days',
    f.panelTab === 'workflow' && f.rangeValue === 'Last 7 days' && q.range === '7d',
    JSON.stringify({ q, v: f.rangeValue }),
  );
  await page.locator('lib-admin-analytics-page [data-tab-id="distribution"]').click();
  await settle(page);
  f = await frame(page);
  q = await query(page);
  h.check(
    'Document distribution shows no Date range, and the range stays in the address',
    !f.hasRange && q.range === '7d' && q.tab === 'distribution',
    JSON.stringify({ hasRange: f.hasRange, q }),
  );

  // ── Refusals ────────────────────────────────────────────────────────────────────────────────
  await h.step('Custom refuses a future To, more than 12 months and From after To');
  const cases = [
    [`from=${d.minus7}&to=${d.tomorrow}`, "To can't be after today."],
    [`from=${d.over12m}&to=${d.today}`, 'The range can be at most 12 months.'],
    [`from=${d.minus10}&to=${d.minus20}`, 'From must be on or before To.'],
  ];
  for (const [range, message] of cases) {
    await page.goto(new URL(`/${PAGE}?tab=repository&range=custom&${range}`, page.url()).href);
    await page.waitForSelector('lib-admin-analytics-page [role="tab"]');
    await settle(page);
    f = await frame(page);
    h.check(`${range}: "${message}"`, f.problem === message, f.problem);
  }
  await h.screenshot('1400-custom-range-refused');
  await page.goto(
    new URL(`/${PAGE}?tab=repository&range=custom&from=${d.minus20}&to=${d.today}`, page.url())
      .href,
  );
  await page.waitForSelector('lib-admin-analytics-page [role="tab"]');
  await settle(page);
  await page
    .locator(`lib-admin-analytics-page ${PANEL} [data-range-day="to"] mat-datepicker-toggle button`)
    .click();
  await page.waitForSelector('.mat-calendar-body-today', { timeout: 10000 });
  const calendar = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.mat-calendar-body-cell')];
    const at = cells.findIndex((c) => c.querySelector('.mat-calendar-body-today'));
    const next = cells[at + 1];
    const nextMonth = document.querySelector('.mat-calendar-next-button');
    return {
      todayDisabled: cells[at]?.getAttribute('aria-disabled') === 'true',
      // The day after today in this month, or null on the month's last day.
      nextDisabled: next ? next.getAttribute('aria-disabled') === 'true' : null,
      // With the calendar's max at today the next month is out of reach on every day of the month, the last one
      // included, so this is what proves the bound when no later day is on screen.
      nextMonthDisabled: nextMonth
        ? nextMonth.hasAttribute('disabled') || nextMonth.getAttribute('aria-disabled') === 'true'
        : null,
    };
  });
  h.check(
    "To's calendar offers today but no later day, and no later month (Q7d)",
    !calendar.todayDisabled &&
      calendar.nextDisabled !== false &&
      calendar.nextMonthDisabled === true,
    JSON.stringify(calendar),
  );
  await page.keyboard.press('Escape');

  // ── Widths ──────────────────────────────────────────────────────────────────────────────────
  for (const [w, hgt] of [
    [1400, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
  ]) {
    await h.step(`At ${w}px (foundations.md:63)`);
    await page.setViewportSize({ width: w, height: hgt });
    await settle(page);
    const l = await page.evaluate(() => {
      const header = document.querySelector('lib-admin-analytics-page sat-navigation-tabs');
      return {
        pageScroll: document.scrollingElement.scrollWidth > window.innerWidth,
        headerWidth: Math.round(header.getBoundingClientRect().width),
        headerRight: Math.round(header.getBoundingClientRect().right),
        viewport: window.innerWidth,
        tabRows: new Set(
          [...header.querySelectorAll('[role="tab"]')].map((t) =>
            Math.round(t.getBoundingClientRect().top),
          ),
        ).size,
      };
    });
    h.check(
      `at ${w}px the page does not scroll sideways; the tab row stays inside it`,
      !l.pageScroll && l.headerRight <= l.viewport,
      JSON.stringify(l),
    );
    if (l.tabRows > 1) {
      h.note(
        `Satori Tabs: at ${w}px the tabs wrap onto ${l.tabRows} rows. Flagged to design.`,
      );
    }
    await h.screenshot(`${w}-custom-range`);
  }

  h.expectNoConsoleErrors('no browser console errors', [
    /\/agentic-ui-config\//,
    /\/nuxeo\/logout/,
    /satori-icons/i,
  ]);
}
