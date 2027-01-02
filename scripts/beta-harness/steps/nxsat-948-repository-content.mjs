/**
 * NXSAT-948 — Analytics > Repository content: every widget against Web UI's Repository analytics queries on the same
 * Nuxeo, for the same range (see `webUi` for why the queries rather than Web UI's screen).
 *
 * The app must be served against a Nuxeo that has the `/site/es` passthrough (the local OpenSearch 1
 * Nuxeo, `docs/opensearch-setup.md`), and the run must be in UTC, the zone Web UI counts days in, so the two can agree
 * to the document:
 *
 *   TZ=UTC APP_URL=http://localhost:4262 WEBUI_SRC=<nuxeo-web-ui checkout> \
 *     node scripts/beta-harness/phase-runner.mjs nxsat-948-repository-content
 *
 * Load-bearing checks, for Last 30 days (per day), a custom 2 months (per week) and Last 12 months (per month): Documents "added" is Web UI's Documents number; Document
 * types, Files by type (labels included) and the first 5 creators are Web UI's, in Web UI's order; every Top
 * downloads row is a document Web UI counts the same, and opens that document; the line charts add up to Web UI's
 * weekly charts, with one point per day (30 days) or per month (12 months). The range-free total is checked against
 * the index's own exact hit count. Then the guide's values (layout.md:96, foundations.md, components.md:148) and the
 * four test widths. Negative checks: no "Other" slice, no sixth creator, no sixth download row.
 *
 * Deliberate differences, recorded not failed: Web UI's line charts are weekly; Satori's follow the range (Q18a).
 * Outside UTC, days are the browser's (Q7c), so a total can differ from Web UI's by a few hours' worth.
 *
 * Needs a full administrator (`NUXEO_USER`, `NUXEO_PASS`; never printed).
 */

import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { widgetRequests } from '../../../libs/shared/testing/src/lib/analytics-fixtures/generator/web-ui-requests.mjs';

const PAGE = '#/administration/analytics';
const CARDS = [
  'documents',
  'document-types',
  'mime-types',
  'top-downloads',
  'top-creators',
  'created',
  'modified',
];

async function settle(page) {
  await page.waitForFunction(
    () => {
      const root = document.querySelector('lib-analytics-repository-content');
      if (!root) return false;
      const cards = [...root.querySelectorAll('nxs-widget-card')];
      return cards.length === 7 && cards.every((c) => !/Loading/.test(c.textContent ?? ''));
    },
    undefined,
    { timeout: 30000 },
  );
  await page.waitForTimeout(300);
}

/** What each card shows, read from the screen (legends, rows, numbers), not from the network. */
async function shown(page) {
  const read = await page.evaluate(() => {
    const card = (w) =>
      document.querySelector(`lib-analytics-repository-content [data-widget="${w}"]`);
    const num = (t) => Number((t ?? '').replace(/[^\d]/g, ''));
    const legend = (w) =>
      [...(card(w)?.querySelectorAll('.nxs-chart-legend__item') ?? [])].map((li) => ({
        label: li.querySelector('.nxs-chart-legend__label')?.textContent?.trim(),
        value: num(li.querySelector('.nxs-chart-legend__value')?.textContent),
      }));
    const docs = card('documents');
    return {
      headings: [
        ...document.querySelectorAll('lib-analytics-repository-content nxs-widget-card h2'),
      ].map((h) => h.textContent?.trim()),
      total: num(docs?.querySelector('.analytics-repository__number')?.textContent),
      addedText: docs?.querySelector('.analytics-repository__note')?.textContent?.trim(),
      types: legend('document-types'),
      mimeTypes: legend('mime-types'),
      creators: [...(card('top-creators')?.querySelectorAll('.nxs-bar-chart__row') ?? [])].map(
        (r) => ({
          label: r.querySelector('.nxs-bar-chart__label')?.textContent?.trim(),
          value: num(r.querySelector('.nxs-bar-chart__value')?.textContent),
        }),
      ),
      downloads: [...(card('top-downloads')?.querySelectorAll('tbody tr') ?? [])].map((r) => ({
        label: r.querySelector('th')?.textContent?.trim(),
        href: r.querySelector('a')?.getAttribute('href'),
        value: num(r.querySelector('td')?.textContent),
      })),
      empty: Object.fromEntries(
        [
          'document-types',
          'mime-types',
          'top-downloads',
          'top-creators',
          'created',
          'modified',
        ].map((w) => [w, /No data in this period/.test(card(w)?.textContent ?? '')]),
      ),
    };
  });
  read.added = Number(
    (read.addedText ?? '').match(/([\d,]+) added/)?.[1]?.replace(/,/g, '') ?? NaN,
  );
  read.created = await linePoints(page, 'created');
  read.modified = await linePoints(page, 'modified');
  return read;
}

/**
 * A line chart's points as the chart tells them: focus the plot, Home, then the right arrow, reading the chart's
 * own live announcement at each category (the keyboard path a screen reader user takes).
 */
async function linePoints(page, widget) {
  const plot = page.locator(
    `lib-analytics-repository-content [data-widget="${widget}"] nxs-line-chart [role="img"]`,
  );
  if ((await plot.count()) === 0) return [];
  const live = page.locator(
    `lib-analytics-repository-content [data-widget="${widget}"] nxs-line-chart .nxs-chart-live`,
  );
  await plot.focus();
  await page.keyboard.press('Home');
  const points = [];
  for (let i = 0; i < 400; i += 1) {
    await page.waitForTimeout(30);
    const text = (await live.textContent())?.trim() ?? '';
    const value = Number(text.match(/([\d,]+)\D*$/)?.[1]?.replace(/,/g, '') ?? NaN);
    if (points.length && points[points.length - 1].text === text) break;
    points.push({ text, value });
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Escape');
  return points;
}

/**
 * Web UI's Repository analytics numbers for the same range: **Web UI's own requests** (943's port of its request
 * builder, `web-ui-requests.mjs`, the bodies the fixtures were recorded with), sent to the same server, read the way
 * Web UI's `nuxeo-repository-analytics.js` reads them. Its MIME labels come from Web UI's own table
 * (`WEBUI_SRC/elements/nuxeo-admin/nuxeo-mime-types.js`) and its `_types()` rule, not from ours.
 *
 * Why not Web UI's screen: the local Web UI (2025.23) stops after sign-in on this server (it never loads its
 * elements), so its page cannot be read. Same queries, same server, same range is what "the same numbers" rests on.
 */
async function webUi(page, range) {
  const post = async (index, body) => {
    const res = await page.request.post(
      new URL(`/nuxeo/site/es/${index}/_search`, page.url()).href,
      {
        data: body,
      },
    );
    if (!res.ok()) throw new Error(`Web UI's ${index} request: ${res.status()}`);
    return res.json();
  };
  const requests = new Map(
    widgetRequests({ startDate: range.from, endDate: range.to }, undefined, '+00:00'),
  );
  const answer = async (name) => {
    const { index, query, aggs } = requests.get(name);
    // Web UI's body exactly as it sends it: no `size`, so the server also returns 10 raw records (ignored here).
    return (await post(index, { query, aggs })).aggregations;
  };
  const buckets = (aggs) =>
    aggs.by.buckets.map((b) => ({ key: b.key_as_string ?? b.key, value: b.doc_count }));

  const { mimeTypes } = await import(
    resolve(process.env['WEBUI_SRC'], 'elements/nuxeo-admin/nuxeo-mime-types.js')
  );
  // nuxeo-repository-analytics.js `_types()`.
  const webUiLabel = (key) => {
    const t = Object.prototype.hasOwnProperty.call(mimeTypes, key) ? mimeTypes[key] : undefined;
    if (t) {
      if (t.name) return t.name;
      if (t.extensions && t.extensions.length > 0) return t.extensions[0].toUpperCase();
    }
    return key;
  };

  const downloads = buckets(await answer('R4-top-downloads'));
  let downloadedDocs = [];
  if (downloads.length) {
    const query = `SELECT * FROM Document WHERE ecm:uuid IN (${downloads.map((d) => `'${d.key}'`).join(',')})`;
    const res = await page.request.get(
      new URL('/nuxeo/api/v1/search/lang/NXQL/execute', page.url()).href,
      {
        params: { query, pageSize: '10' },
        headers: { 'X-NXproperties': 'dublincore, common' },
      },
    );
    downloadedDocs = ((await res.json()).entries ?? []).map((d) => ({ id: d.uid, title: d.title }));
  }
  return {
    range,
    documents: (await answer('R1-total')).metrics.value,
    types: buckets(await answer('R2-types')).map((b) => ({ label: b.key, value: b.value })),
    mimeTypes: buckets(await answer('R3-mime-types')).map((b) => ({
      label: webUiLabel(b.key),
      value: b.value,
    })),
    creators: buckets(await answer('R5-creators')).map((b) => ({ label: b.key, value: b.value })),
    created: buckets(await answer('R6-created-per-week')),
    modified: buckets(await answer('R7-modified-per-week')),
    downloads: downloads.map((d) => ({ id: d.key, value: d.value })),
    downloadedDocs,
  };
}

const sum = (xs) => xs.reduce((a, x) => a + x.value, 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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

export default async function run(page, h, outDir) {
  await h.step('Set up as a full administrator, in UTC (Web UI’s zone)');
  await h.login();
  await h.expectVisible('app shell rendered', 'app-shell');
  const me = await (
    await page.request.get(new URL('/nuxeo/api/v1/me', page.url()).href, {
      headers: { accept: 'application/json' },
    })
  ).json();
  h.requirePrecondition(
    'the account is a full administrator',
    me?.isAdministrator === true,
    'run as one',
  );
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  h.requirePrecondition(
    'the browser runs in UTC, as Web UI counts days',
    zone === 'UTC',
    `zone ${zone}`,
  );
  const passthrough = await page.request.post(
    new URL('/nuxeo/site/es/_all/_search', page.url()).href,
    {
      data: { size: 0, track_total_hits: true, query: { bool: { must: [] } } },
    },
  );
  h.requirePrecondition(
    'the Nuxeo has the /site/es passthrough',
    passthrough.ok(),
    `${passthrough.status()}`,
  );
  const indexTotal = (await passthrough.json())?.hits?.total?.value;

  h.requirePrecondition(
    'WEBUI_SRC names a Web UI checkout (for its MIME table)',
    Boolean(process.env['WEBUI_SRC']),
    'set WEBUI_SRC to nuxeo-web-ui',
  );

  const comparison = [];
  // The runs: each preset, and a custom 2-month range for the weekly interval. Days are UTC (the run's zone).
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const now = new Date();
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const today = iso(todayMs);
  const minusDays = (n) => iso(todayMs - n * 86_400_000);
  const minusMonths = (n) =>
    iso(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, now.getUTCDate()));
  /** Weekly buckets (weeks start on Monday, the first clamped to the range start) the range touches. */
  const weeksIn = (from, to) => {
    const monday = (day) => {
      const t = Date.parse(`${day}T00:00:00Z`);
      return t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000;
    };
    return Math.round((monday(to) - monday(from)) / (7 * 86_400_000)) + 1;
  };
  const twoMonths = { from: minusMonths(2), to: today };
  const runs = [
    {
      choice: '30d',
      label: 'Last 30 days',
      query: 'range=30d',
      range: { from: minusDays(30), to: today },
      interval: 'day',
      points: 31,
    },
    {
      choice: 'custom-2m',
      label: `Custom ${twoMonths.from} to ${twoMonths.to}`,
      query: `range=custom&from=${twoMonths.from}&to=${twoMonths.to}`,
      range: twoMonths,
      interval: 'week',
      points: weeksIn(twoMonths.from, twoMonths.to),
    },
    {
      choice: '12m',
      label: 'Last 12 months',
      query: 'range=12m',
      range: { from: minusMonths(12), to: today },
      interval: 'month',
      points: 13,
    },
  ];
  for (const { choice, label, query, range, interval, points } of runs) {
    await h.step(`${label}: every widget shows the numbers of Web UI’s queries (per ${interval})`);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(new URL(`/${PAGE}?tab=repository&${query}`, page.url()).href);
    await page.waitForSelector('lib-analytics-repository-content', { timeout: 20000 });
    await settle(page);

    await page
      .locator('lib-admin-analytics-page [role="tablist"]')
      .first()
      .scrollIntoViewIfNeeded();
    await h.screenshot(`1400-${choice}-top`);
    await page.locator('[data-widget="modified"]').scrollIntoViewIfNeeded();
    await h.screenshot(`1400-${choice}-bottom`);
    const ours = await shown(page);
    const theirs = await webUi(page, range);
    comparison.push({ choice, range, ours, webUi: theirs });

    h.check(
      'the seven cards, in order, with the titles following the range',
      same(ours.headings, [
        'Documents',
        'Document types',
        'Files by type',
        'Top downloads',
        'Top 5 creators',
        `Documents created per ${interval}`,
        `Documents modified per ${interval}`,
      ]),
      JSON.stringify(ours.headings),
    );
    h.check(
      `Documents: "added in this period" is Web UI's Documents query (${ours.added} / ${theirs.documents})`,
      ours.added === theirs.documents,
    );
    h.check(
      `Documents: the total is the index's exact count, whatever the range (${ours.total} / ${indexTotal})`,
      ours.total === indexTotal && ours.total >= ours.added,
    );
    h.check(
      'Document types: Web UI’s query’s groups, names and counts, in its order',
      same(ours.types, theirs.types),
      JSON.stringify({ ours: ours.types, webUi: theirs.types }),
    );
    h.check(
      'Files by type: Web UI’s query, labelled by Web UI’s own MIME table, in its order',
      same(ours.mimeTypes, theirs.mimeTypes),
      JSON.stringify({ ours: ours.mimeTypes, webUi: theirs.mimeTypes }),
    );
    h.check(
      'Top 5 creators: the first 5 of Web UI’s query, in its order',
      same(ours.creators, theirs.creators.slice(0, 5)),
      JSON.stringify({ ours: ours.creators, webUi: theirs.creators }),
    );
    h.check(
      'negative: no sixth creator, no sixth download row',
      ours.creators.length <= 5 && ours.downloads.length <= 5,
    );
    const byId = new Map(theirs.downloads.map((e) => [e.id, e.value]));
    const titles = new Map(theirs.downloadedDocs.map((e) => [e.id, e.title]));
    h.check(
      'Top downloads: each row is a document Web UI counts the same, and opens it',
      ours.downloads.every((r) => {
        const id = r.href?.replace(/^.*\/doc\//, '');
        return r.href?.includes('/doc/') && byId.get(id) === r.value;
      }),
      JSON.stringify({ ours: ours.downloads, webUi: theirs.downloads }),
    );
    h.check(
      'Top downloads: the rows Web UI shows too, it titles the same',
      ours.downloads.every((r) => {
        const id = r.href?.replace(/^.*\/doc\//, '');
        return !titles.has(id) || titles.get(id) === r.label;
      }),
    );
    // Q23: Web UI's ranking with the documents that no longer resolve left out, first 5. Web UI's own top 10 is
    // enough here (the seed has 8 downloaded documents); past 10, Satori fills from its ranks 11 to 20.
    const resolvable = new Set(theirs.downloadedDocs.map((d) => d.id));
    const expected = theirs.downloads
      .filter((d) => resolvable.has(d.id))
      .slice(0, 5)
      .map((d) => d.id);
    h.check(
      'Top downloads: Web UI’s query’s ranking, skipping documents that no longer exist, first 5 (Q23)',
      expected.length > 0 &&
        same(
          ours.downloads.map((r) => r.href?.replace(/^.*\/doc\//, '')),
          expected,
        ),
      JSON.stringify({
        ours: ours.downloads.map((r) => r.label),
        expected,
        skipped: theirs.downloads.filter((d) => !resolvable.has(d.id)).map((d) => d.id),
      }),
    );
    h.check(
      'not vacuous: the server has data for every widget in this range',
      ours.types.length > 0 &&
        ours.mimeTypes.length > 0 &&
        ours.creators.length > 0 &&
        ours.downloads.length > 0 &&
        sum(ours.created) > 0 &&
        sum(ours.modified) > 0,
    );
    h.check(
      `Created over time: ${points} points (per ${interval}), adding up to Web UI's weekly query`,
      ours.created.length === points && sum(ours.created) === sum(theirs.created),
      `${ours.created.length} points, ${sum(ours.created)} / Web UI ${sum(theirs.created)} over ${theirs.created.length} weeks`,
    );
    h.check(
      `Modified over time: ${points} points (per ${interval}), adding up to Web UI's weekly query`,
      ours.modified.length === points && sum(ours.modified) === sum(theirs.modified),
      `${ours.modified.length} points, ${sum(ours.modified)} / Web UI ${sum(theirs.modified)}`,
    );
    h.check(
      'negative: no "Other" slice',
      ![...ours.types, ...ours.mimeTypes].some((e) => /^other$/i.test(e.label ?? '')),
    );
  }
  await writeFile(
    resolve(outDir, 'comparison.json'),
    `${JSON.stringify(comparison, null, 2)}\n`,
    'utf8',
  );

  // ── The guide's values ──────────────────────────────────────────────────────────────────────
  await h.step('The grid, cards, text and charts measure as the guide states');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(new URL(`/${PAGE}?tab=repository&range=30d`, page.url()).href);
  await settle(page);
  const m = await page.evaluate(() => {
    const grid = document.querySelector('.analytics-repository');
    const gs = getComputedStyle(grid);
    const card = grid.querySelector('nxs-widget-card');
    const cs = getComputedStyle(card);
    const heading = getComputedStyle(card.querySelector('h2'));
    const note = getComputedStyle(document.querySelector('.analytics-repository__note'));
    const list = document.querySelector('[data-widget="top-downloads"] table');
    const row = list?.querySelector('tbody tr');
    const th = list?.querySelector('thead th');
    const td = list?.querySelector('tbody td');
    const charts = [...grid.querySelectorAll('[role="img"]')];
    const cards = [...grid.querySelectorAll('nxs-widget-card')].map((c) =>
      c.getBoundingClientRect(),
    );
    return {
      columns: gs.gridTemplateColumns.split(' ').map(parseFloat),
      columnGap: gs.columnGap,
      rowGap: gs.rowGap,
      radius: cs.borderTopLeftRadius,
      padding: cs.paddingTop,
      background: cs.backgroundColor,
      heading: [heading.fontSize, heading.lineHeight, heading.fontWeight, heading.color],
      note: [note.fontSize, note.color],
      rowHeight: row?.getBoundingClientRect().height,
      header: th ? [getComputedStyle(th).fontSize, getComputedStyle(th).fontWeight] : null,
      cell: td ? getComputedStyle(td).fontSize : null,
      charts: charts.map((c) => Boolean(c.getAttribute('aria-label'))),
      minCardWidth: Math.min(...cards.map((r) => r.width)),
    };
  });
  h.check(
    `cards in a responsive grid, each at least 340px (layout.md:96): ${m.columns.join(', ')}`,
    m.columns.every((w) => w >= 340) && m.minCardWidth >= 340,
  );
  h.check(
    `16px between cards (foundations.md:22): ${m.columnGap} / ${m.rowGap}`,
    m.columnGap === '16px' && m.rowGap === '16px',
  );
  h.check(
    `card radius 12px, padding 16px (layout.md:32, foundations.md:22): ${m.radius}, ${m.padding}`,
    m.radius === '12px' && m.padding === '16px',
  );
  h.check(
    'card surface is surface-container-lowest',
    m.background === (await token(page, '--mat-sys-surface-container-lowest', 'backgroundColor')),
  );
  h.check(
    `card heading 16/24 500 on-surface (foundations.md:11): ${m.heading.slice(0, 3).join(' ')}`,
    m.heading[0] === '16px' &&
      m.heading[1] === '24px' &&
      m.heading[2] === '500' &&
      m.heading[3] === (await token(page, '--mat-sys-on-surface')),
  );
  h.check(
    `secondary text 14px on-surface-variant (foundations.md:13): ${m.note[0]}`,
    m.note[0] === '14px' && m.note[1] === (await token(page, '--mat-sys-on-surface-variant')),
  );
  h.check('not vacuous: Top downloads has rows to measure', m.rowHeight !== undefined);
  if (m.rowHeight !== undefined) {
    h.check(
      `Top downloads rows 32px, 12px/500 headers, 13px cells (layout.md:70): ${m.rowHeight}, ${m.header?.join('/')}, ${m.cell}`,
      Math.round(m.rowHeight) === 32 &&
        m.header?.[0] === '12px' &&
        m.header?.[1] === '500' &&
        m.cell === '13px',
    );
  }
  h.check(
    'every chart is role="img" with an aria-label (components.md:148)',
    m.charts.length >= 1 && m.charts.every(Boolean),
    `${m.charts.length} charts`,
  );
  h.note(
    'GAP for design: the big number (24px / 32px, 400, on-surface) — the guide gives no size for it.',
  );

  await h.step(
    'Keyboard: Tab reaches each chart and the Top downloads links, with a visible focus ring',
  );
  const first = page.locator('[data-widget="document-types"] [role="img"]');
  await first.focus();
  const ring = await first.evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.outlineStyle, s.outlineWidth, s.outlineColor];
  });
  h.check(
    `focus ring: 2px primary (foundations.md:54): ${ring.join(' ')}`,
    ring[0] !== 'none' && ring[1] === '2px' && ring[2] === (await token(page, '--mat-sys-primary')),
  );
  await h.screenshot('1400-keyboard-focus-chart');
  const link = page.locator('[data-widget="top-downloads"] a').first();
  h.check('not vacuous: Top downloads has a link to follow', (await link.count()) > 0);
  if ((await link.count()) > 0) {
    const href = await link.getAttribute('href');
    await link.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/doc\//, { timeout: 15000 });
    h.check(
      'Enter on a Top downloads row opens that document',
      page.url().includes(href.replace(/^\//, '')),
      page.url(),
    );
    await page.goBack();
    await settle(page);
  }

  for (const width of [1024, 768, 390]) {
    await h.step(`${width}px: the cards reflow and nothing scrolls sideways`);
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    h.check(`no page-wide sideways scroll at ${width}px (${overflow}px)`, overflow <= 0);
    await h.screenshot(`${width}-30d`);
  }
}
