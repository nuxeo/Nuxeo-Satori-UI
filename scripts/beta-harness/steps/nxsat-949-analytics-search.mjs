/**
 * NXSAT-949 — Administration > Analytics > Search: the six widgets show Web UI's numbers for the same range on the
 * same server.
 *
 * How "the same numbers" is established: Web UI's six Search requests, built by 943's port of Web UI's request builder
 * for Web UI's default dates (a month back to today), are sent to the same server. Satori is then opened on the same
 * days (a custom range), its own answers are captured, and each widget is compared two ways: Satori's answer against
 * Web UI's (the data), and what Satori draws against its answer (the rendering). Run it with `TZ=UTC` for the strict comparison: 946 reads the days in the
 * browser's zone and Web UI sends bare dates the server reads as UTC days, so on any other zone the two ranges are
 * offset by the zone's hours (a deliberate difference, reported, not failed, when `TZ` is not UTC).
 *
 * Deliberate differences, checked as such: S1's empty page provider is "Other searches"; S4 and S5 show Web UI's
 * range names as readable labels; S6 asks for 15 filters (Web UI 5), hides the internal ones and shows the first
 * five left with readable names. For S6 the load-bearing check is that every filter Web UI lists and Satori does not
 * hide has Web UI's count.
 *
 * Load-bearing checks: the per-widget comparisons; the customer's hidden-filter list taking effect from a manifest
 * after a real `page.reload()`; the grid's guide values (16px gap, 340px minimum column, layout.md:96,
 * foundations.md:22); the numbers surviving a reload. Negative checks: no internal filter shown by default, and the
 * same filters shown once the customer's list no longer hides them (so the default hiding is what removed them).
 *
 * Needs a full administrator (`NUXEO_USER`), a Nuxeo with the `/site/es` passthrough and Web UI (the 8081 one in
 * docs/opensearch-setup.md), and the app proxied to it.
 *
 * Run: TZ=UTC APP_URL=http://localhost:4249 node scripts/beta-harness/phase-runner.mjs nxsat-949-analytics-search
 */

import { widgetRequests } from '../../../libs/shared/testing/src/lib/analytics-fixtures/generator/web-ui-requests.mjs';
import { configResponse } from '../config-response.mjs';

const MANIFEST_ROUTE = '**/agentic-ui-config/manifest.json';
const WIDGETS = ['by-type', 'by-hour', 'terms', 'results', 'pages', 'filters'];
const HEADINGS = [
  'Searches by type',
  'Searches by hour of the day',
  'Most popular search terms',
  'Number of results',
  'Pages viewed',
  'Most used filters',
];
const RESULT_LABELS = {
  'no result': 'No results',
  'less than 50': 'Less than 50',
  'between 51 and 200': 'Between 51 and 200',
  'between 200 and 1000': 'Between 200 and 1000',
  'more than 1000': 'More than 1000',
};
const PAGE_LABELS = {
  'First page': 'First page',
  'Page 2': 'Page 2',
  'Pages 3 to 5': 'Pages 3 to 5',
  'Pages 6 to 10': 'Pages 6 to 10',
  'After 10 pages': 'After 10 pages',
};
const hiddenByDefault = (id) => id.startsWith('saved:') || id.endsWith(':ecm_trashed');

/** Which widget a `_search` body is, by its aggregation: the same test for Web UI's bodies and ours. */
function widgetOf(body) {
  const by = body?.aggs?.by;
  if (!by) return null;
  if (by.terms?.field === 'extended.pageProviderName') return 'S1';
  if (by.date_histogram?.field === 'eventDate' && by.date_histogram.interval === 'hour') return 'S2';
  if (by.terms?.field === 'extended.searchDocumentModel.properties.defaults:ecm_fulltext')
    return 'S3';
  if (by.range?.field === 'extended.resultsCount') return 'S4';
  if (by.range?.field === 'extended.pageIndex') return 'S5';
  if (by.terms?.field === 'extended.searchFields') return 'S6';
  return null;
}

/** Records every Search `_search` answer a page receives, keyed S1..S6 (the last one wins). */
function capture(target) {
  const seen = {};
  target.on('response', async (res) => {
    if (!/\/site\/es\/audit\/_search$/.test(new URL(res.url()).pathname)) return;
    let body;
    try {
      body = JSON.parse(res.request().postData() ?? 'null');
    } catch {
      return;
    }
    const id = widgetOf(body);
    if (!id) return;
    try {
      seen[id] = { request: body, response: await res.json(), status: res.status() };
    } catch {
      seen[id] = { request: body, response: null, status: res.status() };
    }
  });
  return seen;
}

const buckets = (answer) => answer?.response?.aggregations?.by?.buckets ?? [];
const groups = (answer) => buckets(answer).map((b) => [String(b.key), b.doc_count]);
function hours(answer) {
  const counts = Array.from({ length: 24 }, () => 0);
  for (const b of buckets(answer)) counts[Number(b.key_as_string)] += b.doc_count;
  return counts;
}
const number = (text) => Number(String(text).replace(/[^\d]/g, ''));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The range a body asks for, as the two `eventDate` bounds. */
function boundsOf(answer) {
  for (const clause of answer?.request?.query?.bool?.must ?? []) {
    if (clause.range?.eventDate) return clause.range.eventDate;
  }
  return null;
}

async function waitForCards(page) {
  await page.waitForFunction(
    (ids) =>
      ids.every((id) => {
        const card = document.querySelector(`[data-search-widget="${id}"]`);
        return card && !card.querySelector('nxs-spinner');
      }),
    WIDGETS,
    { timeout: 30000 },
  );
  await page.waitForTimeout(400);
}

/** What Satori draws, read from the page. */
async function drawn(page) {
  return page.evaluate(() => {
    const card = (id) => document.querySelector(`[data-search-widget="${id}"]`);
    const text = (el) => el?.textContent?.trim() ?? '';
    const legend = (id) =>
      [...(card(id)?.querySelectorAll('.nxs-chart-legend__item') ?? [])].map((li) => [
        text(li.querySelector('.nxs-chart-legend__label')),
        text(li.querySelector('.nxs-chart-legend__value')),
      ]);
    const bars = (id) =>
      [...(card(id)?.querySelectorAll('.nxs-bar-chart__row') ?? [])].map((row) => [
        text(row.querySelector('.nxs-bar-chart__label')),
        text(row.querySelector('.nxs-bar-chart__value')),
      ]);
    const list = (id) =>
      [...(card(id)?.querySelectorAll('tbody tr') ?? [])].map((tr) =>
        [...tr.querySelectorAll('th, td')].map(text),
      );
    const hourLabel = card('by-hour')?.querySelector('[role="img"]')?.getAttribute('aria-label') ?? '';
    return {
      headings: [...document.querySelectorAll('[data-search-widget] h3')].map(text),
      state: Object.fromEntries(
        [...document.querySelectorAll('[data-search-widget]')].map((c) => [
          c.getAttribute('data-search-widget'),
          c.querySelector('[role="img"], table') ? 'ready' : text(c.querySelector('[role="status"]')) || 'other',
        ]),
      ),
      byType: legend('by-type'),
      byHour: [...hourLabel.matchAll(/(\d{2}):00: ([\d,.\s]+?)(?=,\s\d{2}:00|$)/g)].map((m) => [
        m[1],
        m[2],
      ]),
      columns: card('by-hour')?.querySelectorAll('.nxs-bar-chart__column').length ?? 0,
      terms: list('terms'),
      results: list('results'),
      pages: bars('pages'),
      filters: bars('filters'),
    };
  });
}

/** `YYYY-MM-DD` for a `Date`, in the zone the page runs in. */
const dayOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default async function run(page, h) {
  let manifestBody = null;
  await page.route(MANIFEST_ROUTE, (route) =>
    manifestBody === null
      ? route.continue()
      : route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'cache-control': 'no-store' },
          body: manifestBody,
        }),
  );

  await h.step('Set up as a full administrator, on a browser zone the comparison can use');
  await h.login();
  await h.expectVisible('app shell rendered', 'app-shell');
  const me = await (
    await page.request.get(new URL('/nuxeo/api/v1/me', page.url()).href, {
      headers: { accept: 'application/json' },
    })
  ).json();
  h.requirePrecondition('the account is a full administrator', me?.isAdministrator === true, me?.id);
  const zone = await page.evaluate(() => ({
    name: Intl.DateTimeFormat().resolvedOptions().timeZone,
    offsetMinutes: -new Date().getTimezoneOffset(),
  }));
  const utc = zone.offsetMinutes === 0;
  h.note(
    utc
      ? `Browser zone ${zone.name} (UTC): Satori's days and Web UI's bare dates are the same instants, so every number must match.`
      : `Browser zone ${zone.name} (UTC${zone.offsetMinutes >= 0 ? '+' : ''}${zone.offsetMinutes / 60}): Satori counts local days, Web UI UTC days (946's deliberate difference). A widget that differs is reported as a note naming the zone, not failed; run with TZ=UTC for the strict comparison.`,
  );

  // ── Web UI ─────────────────────────────────────────────────────────────────────────────────
  await h.step("Web UI's six Search requests, as Web UI sends them, on the same server");
  // Web UI's default dates: one month back to today (`moment().subtract(1, 'month')`), in the browser's zone.
  const webDays = await page.evaluate(() => {
    const f = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const last = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const start = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), last));
    const off = -now.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const abs = Math.abs(off);
    return {
      startDate: f(start),
      endDate: f(now),
      offset: `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`,
    };
  });
  const webUiAnswers = {};
  for (const [name, request] of widgetRequests(
    { startDate: webDays.startDate, endDate: webDays.endDate },
    undefined,
    webDays.offset,
  )) {
    const id = name.slice(0, 2);
    if (!/^S[1-6]$/.test(id)) continue;
    const { index, ...body } = request;
    const res = await page.request.post(new URL(`/nuxeo/site/es/${index}/_search`, page.url()).href, {
      data: body,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
    });
    webUiAnswers[id] = { request: body, response: res.ok() ? await res.json() : null, status: res.status() };
  }
  h.check(
    "Web UI's six Search requests each answered 200 on this server",
    ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].every((id) => webUiAnswers[id]?.status === 200),
    JSON.stringify(Object.fromEntries(Object.entries(webUiAnswers).map(([k, v]) => [k, v.status]))),
  );
  const webBounds = boundsOf(webUiAnswers['S1']);
  h.note(
    `Web UI's own screen could not be used: on this server its app never starts in the test browser (its root element is never defined, no error is reported), so the comparison replays Web UI's exact requests (943's port of its request builder, checked against Web UI's recorded bodies by 946). Days ${webDays.startDate} to ${webDays.endDate}, time_zone ${webDays.offset}.`,
  );

  // ── Satori, same days ──────────────────────────────────────────────────────────────────────
  await h.step('Open Satori’s Search tab on the same days');
  const satoriAnswers = capture(page);
  const from = webBounds.gte;
  const to = webBounds.lte;
  await page.goto(
    new URL(`#/administration/analytics?tab=search&range=custom&from=${from}&to=${to}`, page.url()).href,
  );
  await waitForCards(page);
  const d = await drawn(page);
  h.check('the six cards, in the ticket’s order', same(d.headings, HEADINGS), JSON.stringify(d.headings));
  h.check(
    'every card drew its numbers (none loading, empty or failed)',
    WIDGETS.every((id) => d.state[id] === 'ready'),
    JSON.stringify(d.state),
  );
  h.check(
    'Satori asked for the same days',
    ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].every((id) => {
      const b = boundsOf(satoriAnswers[id]);
      return b?.gte?.startsWith(from) && b?.lte?.startsWith(to);
    }),
    JSON.stringify(boundsOf(satoriAnswers['S1'])),
  );
  await h.screenshot('1400-search-tab');

  await h.step('Each widget: Satori’s answer, what it draws, and Web UI’s');
  /** Compares Satori's answer with Web UI's for one widget, allowing only the zone difference off UTC. */
  const compare = (name, ours, theirs) => {
    const equal = same(ours, theirs);
    if (utc || equal) {
      h.check(`${name}: Satori's numbers are Web UI's`, equal, JSON.stringify({ satori: ours, webUi: theirs }));
    } else {
      h.note(
        `${name}: differs from Web UI off UTC (browser zone ${zone.name}), the deliberate day-boundary difference: ${JSON.stringify({ satori: ours, webUi: theirs })}`,
      );
    }
  };

  // S1
  const s1Web = groups(webUiAnswers['S1']);
  compare('S1 searches by type', groups(satoriAnswers['S1']), s1Web);
  const s1Expected = groups(satoriAnswers['S1']).map(([k, n]) => [k.trim() === '' ? 'Other searches' : k, n]);
  h.check(
    'S1 draws each type and count from its answer, the empty type as "Other searches"',
    same(d.byType.map(([l, v]) => [l, number(v)]), s1Expected),
    JSON.stringify({ drawn: d.byType, expected: s1Expected }),
  );

  // S2
  const s2Ours = hours(satoriAnswers['S2']);
  compare('S2 searches by hour (the server’s totals)', s2Ours, hours(webUiAnswers['S2']));
  // What Web UI's screen draws: `_aggregatePerHourOfDay` keys its totals by `key_as_string` ("00".."23") and reads
  // them back by number (`agg[0]`, property "0"), so 00:00 to 09:00 always draw 0 there. Satori shows the real counts.
  const webUiScreen = hours(webUiAnswers['S2']).map((n, i) => (i < 10 ? 0 : n));
  compare('S2 from 10:00 to 23:00: Satori draws what Web UI’s screen draws', s2Ours.slice(10), webUiScreen.slice(10));
  const earlyHours = s2Ours.slice(0, 10).reduce((a, b) => a + b, 0);
  h.note(
    earlyHours > 0
      ? `S2 deliberate difference: ${earlyHours} searches fall between 00:00 and 09:59 in this range. Satori shows them; Web UI's screen draws 0 for those hours (a Web UI bug).`
      : 'S2: no searches between 00:00 and 09:59 in this range, so Web UI’s screen and Satori draw the same 24 columns.',
  );
  h.check(
    'S2 draws 24 columns, 00:00 to 23:00, with its answer’s totals',
    d.columns === 24 && d.byHour.length === 24 && same(d.byHour.map(([, v]) => number(v)), s2Ours),
    JSON.stringify({ columns: d.columns, drawn: d.byHour }),
  );
  h.check(
    'S2 asked in the browser’s zone, as Web UI does (its time_zone)',
    typeof satoriAnswers['S2']?.request?.aggs?.by?.date_histogram?.time_zone === 'string',
    JSON.stringify({
      satori: satoriAnswers['S2']?.request?.aggs?.by?.date_histogram?.time_zone,
      webUi: webUiAnswers['S2']?.request?.aggs?.by?.date_histogram?.time_zone,
    }),
  );

  // S3
  compare('S3 most popular search terms', groups(satoriAnswers['S3']), groups(webUiAnswers['S3']));
  h.check(
    'S3 lists each term and count from its answer',
    same(d.terms.map(([l, v]) => [l, number(v)]), groups(satoriAnswers['S3'])),
    JSON.stringify(d.terms),
  );

  // S4, S5
  compare('S4 number of results', groups(satoriAnswers['S4']), groups(webUiAnswers['S4']));
  h.check(
    'S4 lists Web UI’s five ranges, readable, with the counts of its answer',
    same(
      d.results.map(([l, v]) => [l, number(v)]),
      groups(satoriAnswers['S4']).map(([k, n]) => [RESULT_LABELS[k] ?? k, n]),
    ),
    JSON.stringify(d.results),
  );
  compare('S5 pages viewed', groups(satoriAnswers['S5']), groups(webUiAnswers['S5']));
  h.check(
    'S5 draws Web UI’s five ranges, readable, with the counts of its answer',
    same(
      d.pages.map(([l, v]) => [l, number(v)]),
      groups(satoriAnswers['S5']).map(([k, n]) => [PAGE_LABELS[k] ?? k, n]),
    ),
    JSON.stringify(d.pages),
  );

  // S6
  const s6Ours = groups(satoriAnswers['S6']);
  const s6Web = groups(webUiAnswers['S6']);
  h.check(
    'S6 asks for 15 filters (Web UI 5), so five are left once the internal ones are hidden',
    satoriAnswers['S6']?.request?.aggs?.by?.terms?.size === 15 &&
      webUiAnswers['S6']?.request?.aggs?.by?.terms?.size === 5,
    JSON.stringify({
      satori: satoriAnswers['S6']?.request?.aggs?.by?.terms?.size,
      webUi: webUiAnswers['S6']?.request?.aggs?.by?.terms?.size,
    }),
  );
  const shownIds = s6Ours.filter(([k]) => !hiddenByDefault(k)).slice(0, 5);
  h.check(
    'S6 draws the first five filters left after hiding, with the counts of its answer',
    same(d.filters.map(([, v]) => number(v)), shownIds.map(([, n]) => n)),
    JSON.stringify({ drawn: d.filters, expected: shownIds }),
  );
  const webVisible = s6Web.filter(([k]) => !hiddenByDefault(k));
  const mismatched = webVisible.filter(([k, n]) => {
    const ours = s6Ours.find(([o]) => o === k);
    return !ours || ours[1] !== n;
  });
  if (utc || mismatched.length === 0) {
    h.check(
      'S6: every filter Web UI lists and Satori does not hide has Web UI’s count',
      mismatched.length === 0,
      JSON.stringify({ webUi: s6Web, satori: s6Ours }),
    );
  } else {
    h.note(`S6 differs from Web UI off UTC (zone ${zone.name}): ${JSON.stringify(mismatched)}`);
  }
  h.check(
    'S6 shows no internal filter (saved search fields, trashed flag)',
    d.filters.every(([l]) => !l.startsWith('saved:') && !l.includes('ecm_trashed')),
    JSON.stringify(d.filters),
  );
  h.check(
    'S6 shows readable names for the fields it knows',
    shownIds.every(([k], i) => {
      const label = d.filters[i]?.[0] ?? '';
      const field = k.slice(k.lastIndexOf(':') + 1).replace(/_agg$/, '');
      const known = ['ecm_fulltext', 'title', 'dc_creator', 'ecm_tags', 'ecm_parentId', 'dc_modified'];
      return known.includes(field) ? label !== k && !label.includes(':') : true;
    }),
    JSON.stringify({ ids: shownIds.map(([k]) => k), drawn: d.filters.map(([l]) => l) }),
  );
  h.note(
    `Web UI lists S6 as raw ids, internal ones included: ${JSON.stringify(s6Web)}. Satori shows ${JSON.stringify(d.filters)}.`,
  );

  // ── Reload ─────────────────────────────────────────────────────────────────────────────────
  await h.step('A real reload keeps the tab and the days, and draws the same numbers');
  await page.reload();
  await waitForCards(page);
  const again = await drawn(page);
  h.check(
    'after page.reload(): the same numbers in every card',
    same(
      [again.byType, again.byHour, again.terms, again.results, again.pages, again.filters],
      [d.byType, d.byHour, d.terms, d.results, d.pages, d.filters],
    ),
    JSON.stringify(again.state),
  );

  // ── Layer 0 ────────────────────────────────────────────────────────────────────────────────
  await h.step('A customer’s hidden-filter list, from a manifest fragment, takes effect after a reload');
  manifestBody = configResponse('manifest', {
    customer: [{ version: 1, presets: { 'analytics.search': { hiddenFilters: ['*:ecm_parentId'] } } }],
  });
  await page.reload();
  await waitForCards(page);
  const custom = await drawn(page);
  const customIds = s6Ours.filter(([k]) => !k.endsWith(':ecm_parentId')).slice(0, 5);
  h.check(
    'with the customer’s list: the filters it does not hide are shown, in the server’s order',
    same(custom.filters.map(([, v]) => number(v)), customIds.map(([, n]) => n)),
    JSON.stringify({ drawn: custom.filters, expected: customIds }),
  );
  const internalNowShown = customIds.filter(([k]) => hiddenByDefault(k));
  h.requirePrecondition(
    'the customer run has an internal field in its first five, so the negative control below can fail',
    internalNowShown.length > 0,
    JSON.stringify(customIds),
  );
  h.check(
    'negative control: the internal fields hidden by default are shown, as raw ids, once the customer’s list no longer hides them',
    internalNowShown.every(([k]) => custom.filters.some(([l]) => l === k)),
    JSON.stringify({ drawn: custom.filters, internal: internalNowShown }),
  );
  const parentIdCount = s6Ours.find(([k]) => k.endsWith(':ecm_parentId'))?.[1];
  h.check(
    'the field the customer hides is gone: no ecm_parentId row, by id or by count position',
    custom.filters.every(([l]) => !l.includes('ecm_parentId')) &&
      same(custom.filters.map(([, v]) => number(v)), customIds.map(([, n]) => n)) &&
      !customIds.some(([k]) => k.endsWith(':ecm_parentId')),
    JSON.stringify({ drawn: custom.filters, hiddenCount: parentIdCount }),
  );
  await h.screenshot('1400-customer-hidden-filters');
  manifestBody = null;
  await page.reload();
  await waitForCards(page);

  // ── Guide values and widths ────────────────────────────────────────────────────────────────
  await h.step('The grid measures as the guide states, at the guide’s widths');
  for (const width of [1400, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const grid = document.querySelector('.analytics-search');
      const style = grid ? getComputedStyle(grid) : null;
      const cards = [...document.querySelectorAll('[data-search-widget]')].map((c) => c.getBoundingClientRect());
      const columns = new Set(cards.map((r) => Math.round(r.left))).size;
      return {
        rowGap: style?.rowGap,
        columnGap: style?.columnGap,
        columns,
        minWidth: Math.min(...cards.map((r) => r.width)),
        gridWidth: grid?.getBoundingClientRect().width ?? 0,
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    h.check(`${width}px: 16px between cards (foundations.md:22)`, m.rowGap === '16px' && m.columnGap === '16px', JSON.stringify(m));
    h.check(
      `${width}px: every column at least 340px, or one full-width column when narrower (layout.md:96)`,
      m.minWidth >= 340 || (m.columns === 1 && m.gridWidth < 340 * 2 + 16),
      JSON.stringify(m),
    );
    h.check(`${width}px: no sideways page scroll`, !m.sideways, JSON.stringify(m));
    await h.screenshot(`${width}-search-tab`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await h.step('Keyboard and accessibility');
  const hourChart = page.locator('[data-search-widget="by-hour"] [role="img"]');
  await hourChart.focus();
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  const tip = await page.locator('[data-search-widget="by-hour"] .nxs-chart-tooltip').textContent().catch(() => '');
  h.check('S2 by keyboard: End shows 23:00 in the tooltip', /23:00/.test(tip ?? ''), tip ?? '');
  await h.screenshot('1400-keyboard-hour-tooltip');
  await h.expectNoA11yViolations('no WCAG 2.1 AA violations on the Search tab', {
    include: 'lib-analytics-search-tab',
  });

  // This server has no configuration package (the two config files answer 404, which the app tolerates by design),
  // and the logout probe answers 404 on it: the same allowances as NXSAT-947's steps.
  h.expectNoConsoleErrors('no browser console errors', [/\/agentic-ui-config\//, /\/nuxeo\/logout/]);
  // `today` is only used for the note: the compared days are Web UI's own.
  h.note(`Compared days: ${from} to ${to}; browser today ${dayOf(new Date())} (runner clock).`);
}
