/**
 * NXSAT-950 — Administration > Analytics > Workflow: the Workflow select and the four widgets (W1 to W5).
 *
 * "Same numbers as Web UI": each widget is compared with Web UI's own answer on the same server, model and range.
 * Web UI's answer is its request, sent as Web UI sends it (`nuxeo-workflow-analytics.js`: index `audit_wf`, the
 * same event, model, grouping and metric, and date-only bounds), and its names are Web UI's catalogue served by the
 * same server (`/nuxeo/ui/i18n/messages.json`). So a count, an average or a name that differs from Web UI's fails.
 * What this tab shows differently on purpose is a note, not a failure: durations without seconds (the ticket), days
 * in the browser's zone where Web UI counts UTC days (946), and one bar per user and task.
 *
 * Every value measured is the design guide's (ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design @ 394b71440:
 * layout.md:96 Analytics cards, foundations.md:22 spacing, components.md:46 Select, foundations.md:63 test widths).
 * Colours are compared to the token the guide names, resolved in the page.
 *
 * Load-bearing: every widget's numbers and names against Web UI's, for both shipped models; the workflow written to
 * the address and read back after a real `page.reload()` and in a fresh tab; the select by keyboard; the guide's
 * grid, card and select values; no sideways page scroll at 390px. Negative: no workflow request while another tab is
 * open or while the custom range is refused; a running workflow not counted in the average.
 *
 * Needs a full administrator (`NUXEO_USER`) and a server with the search passthrough and finished workflows in the
 * last 7 days (the OpenSearch 1 Nuxeo of docs/opensearch-setup.md, seeded with workflows run through the REST API).
 *
 * Run: APP_URL=http://localhost:4250 node scripts/beta-harness/phase-runner.mjs nxsat-950-analytics-workflow
 */

const PAGE = '#/administration/analytics';
const HEADINGS = [
  ['duration', 'Average workflow duration'],
  ['initiators', 'Workflow initiators'],
  ['actions', 'Actions per user'],
  ['task-duration', 'Average task duration per user'],
];
const LOCALE = 'en-US';

/** `YYYY-MM-DD` in the browser's zone, `n` days from today. */
async function day(page, n) {
  return page.evaluate((shift) => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, n);
}

async function query(page) {
  return page.evaluate(() =>
    Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] ?? '')),
  );
}

async function settle(page) {
  await page.waitForTimeout(400);
  await page
    .waitForFunction(
      () => !document.querySelector('lib-analytics-workflow-tab [data-state="loading"]'),
      undefined,
      { timeout: 15000 },
    )
    // A card still loading after 15s is not hidden: the checks that read it then fail with what it shows.
    .catch(() => undefined);
  await page.waitForTimeout(200);
}

/** What the tab shows: the select, each card's state, and its numbers as text. */
async function shown(page) {
  return page.evaluate(() => {
    const tab = document.querySelector('lib-analytics-workflow-tab');
    const card = (id) => tab?.querySelector(`[data-workflow-widget="${id}"]`);
    const rows = (id) =>
      [...(card(id)?.querySelectorAll('.nxs-bar-chart__row') ?? [])].map((r) => [
        r.querySelector('.nxs-bar-chart__label')?.textContent.trim(),
        r.querySelector('.nxs-bar-chart__value')?.textContent.trim(),
      ]);
    return {
      select: tab?.querySelector('.mat-mdc-select-value')?.textContent.trim() ?? null,
      selectLabel: tab?.querySelector('mat-form-field mat-label')?.textContent.trim() ?? null,
      headings: [...(tab?.querySelectorAll('[data-workflow-widget]') ?? [])].map((c) => [
        c.getAttribute('data-workflow-widget'),
        c.querySelector('h3')?.textContent.trim(),
      ]),
      states: Object.fromEntries(
        [...(tab?.querySelectorAll('[data-workflow-widget]') ?? [])].map((c) => [
          c.getAttribute('data-workflow-widget'),
          c.getAttribute('data-state'),
        ]),
      ),
      duration:
        card('duration')?.querySelector('[data-workflow-duration]')?.textContent.trim() ?? null,
      durationText: card('duration')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      initiators:
        card('initiators')?.querySelector('[role="img"]')?.getAttribute('aria-label') ?? null,
      initiatorsSummary:
        card('initiators')?.querySelector('.nxs-widget-card__summary')?.textContent.trim() ?? null,
      actions: rows('actions'),
      actionsSummary:
        card('actions')?.querySelector('.nxs-widget-card__summary')?.textContent.trim() ?? null,
      taskDuration: rows('task-duration'),
    };
  });
}

/** Web UI's request for one widget (`nuxeo-workflow-data`), with `size: 0`: the aggregations are the same. */
function webUiBody(event, model, from, to, aggs) {
  return {
    size: 0,
    query: {
      bool: {
        must: [
          { term: { eventId: event } },
          { term: { 'extended.modelName': model } },
          { range: { eventDate: { gte: from, lte: to } } },
        ],
      },
    },
    aggs,
  };
}

/** Web UI's four answers for a model and range, read as Web UI reads them. */
async function webUi(page, model, from, to) {
  const post = async (event, aggs) => {
    const res = await page.request.post(
      new URL('/nuxeo/site/es/audit_wf/_search', page.url()).href,
      {
        data: webUiBody(event, model, from, to, aggs),
        headers: { 'content-type': 'application/json', accept: 'application/json' },
      },
    );
    if (!res.ok()) throw new Error(`Web UI's ${event} request answered ${res.status()}`);
    return (await res.json()).aggregations;
  };
  const w2 = await post('afterWorkflowFinish', {
    metrics: { avg: { field: 'extended.timeSinceWfStarted' } },
  });
  const w3 = await post('afterWorkflowStarted', {
    by: { terms: { field: 'extended.workflowInitiator' } },
  });
  const w4 = await post('afterWorkflowTaskEnded', {
    by: {
      terms: { field: 'extended.taskActor' },
      aggs: { by: { terms: { field: 'extended.taskName' } } },
    },
  });
  const w5 = await post('afterWorkflowTaskEnded', {
    by: {
      terms: { field: 'extended.taskActor' },
      aggs: { metrics: { avg: { field: 'extended.timeSinceTaskStarted' } } },
    },
  });
  return {
    averageMs: w2.metrics.value,
    initiators: w3.by.buckets.map((b) => [b.key, b.doc_count]),
    initiatorsTotal: w3.by.buckets.reduce((n, b) => n + b.doc_count, 0) + w3.by.sum_other_doc_count,
    actions: w4.by.buckets.flatMap((a) => a.by.buckets.map((t) => [a.key, t.key, t.doc_count])),
    actionsTotal: w4.by.buckets.reduce((n, b) => n + b.doc_count, 0) + w4.by.sum_other_doc_count,
    taskDuration: w5.by.buckets.map((b) => [b.key, b.metrics.value]),
  };
}

/** Web UI's `_asDuration`, for the notes: how Web UI writes the same number. */
function webUiDuration(duration) {
  let seconds = Math.floor(duration / 1000);
  let minutes = Math.floor(seconds / 60);
  let hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  let result = '';
  hours -= days * 24;
  minutes = minutes - days * 24 * 60 - hours * 60;
  seconds = seconds - days * 24 * 60 * 60 - hours * 60 * 60 - minutes * 60;
  if (days > 0) result += `${days} Days `;
  if (hours > 0) result += `${hours}h `;
  if (minutes > 0) result += `${minutes}m `;
  if (seconds > 0) result += `${seconds}s `;
  return result.trim();
}

/** The ticket's format: days, hours and minutes in the language (Intl), rounded down; under a minute, the text. */
function duration(ms) {
  if (!Number.isFinite(ms) || ms < 60000) return 'Less than a minute';
  const total = Math.floor(ms / 60000);
  const parts = [
    [Math.floor(total / 1440), 'day'],
    [Math.floor((total % 1440) / 60), 'hour'],
    [total % 60, 'minute'],
  ]
    .filter(([n]) => n > 0)
    .map(([n, unit]) =>
      new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(n),
    );
  return new Intl.ListFormat('en', { type: 'unit', style: 'long' }).format(parts);
}

async function chooseModel(page, name) {
  await page.locator('lib-analytics-workflow-tab [data-workflow-select]').click();
  await page.locator(`mat-option[data-workflow-model="${name}"]`).click();
  await settle(page);
}

export default async function run(page, h) {
  await h.step('Set up as a full administrator, on a server with finished workflows');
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
    'run as an administrator',
  );
  const from = await day(page, -7);
  const to = await day(page, 0);
  const catalogue = await (
    await page.request.get(new URL('/nuxeo/ui/i18n/messages.json', page.url()).href)
  ).json();
  const webUiText = (key) => (typeof catalogue[key] === 'string' ? catalogue[key] : key);
  const models = (
    await (
      await page.request.get(new URL('/nuxeo/api/v1/workflowModel', page.url()).href, {
        headers: { accept: 'application/json' },
      })
    ).json()
  ).entries.map((e) => ({ name: e.name, label: webUiText(e.title) }));
  const firstAnswers = await webUi(page, models[0].name, from, to);
  h.requirePrecondition(
    'the server has finished workflows of the first model in the last 7 days',
    firstAnswers.averageMs !== null,
    'seed workflows first (NXSAT-950 evidence: workflows started and completed through the REST API)',
  );
  h.check(
    'Web UI’s catalogue is served by this server (names are compared with it)',
    Object.keys(catalogue).length > 100,
  );

  // ── The tab ──────────────────────────────────────────────────────────────────────────────────
  await h.step('The Workflow tab: a Workflow select on the first model, and the four cards');
  await page.setViewportSize({ width: 1400, height: 1000 });
  const requests = [];
  page.on('request', (r) => {
    if (r.url().includes('/site/es/audit_wf/')) requests.push(r.url());
  });
  await page.goto(new URL(`/${PAGE}?tab=workflow&range=7d`, page.url()).href);
  await page.waitForSelector('lib-analytics-workflow-tab [data-workflow-select]', {
    timeout: 30000,
  });
  await settle(page);
  let s = await shown(page);
  h.check(
    'the select is labelled "Workflow"',
    s.selectLabel === 'Workflow',
    JSON.stringify(s.selectLabel),
  );
  h.check(
    'the first model is chosen, as in Web UI, named as Web UI’s catalogue names it',
    s.select === models[0].label,
    `${s.select} vs ${models[0].label}`,
  );
  await page.locator('lib-analytics-workflow-tab [data-workflow-select]').click();
  await page.waitForTimeout(300);
  const options = await page.locator('mat-option').allTextContents();
  h.check(
    'the select lists the server’s models, in its order, with Web UI’s names',
    JSON.stringify(options.map((o) => o.trim())) === JSON.stringify(models.map((m) => m.label)),
    JSON.stringify({ options, models }),
  );
  await h.screenshot('select-open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  h.check(
    'four cards, with the Web UI widgets’ headings',
    JSON.stringify(s.headings) === JSON.stringify(HEADINGS),
    JSON.stringify(s.headings),
  );
  await h.screenshot('workflow-tab-1400');

  // ── Same numbers as Web UI ───────────────────────────────────────────────────────────────────
  for (const [i, model] of models.entries()) {
    await h.step(`${model.label}, last 7 days: every widget against Web UI’s answer`);
    if (i > 0) await chooseModel(page, model.name);
    s = await shown(page);
    const w = i === 0 ? firstAnswers : await webUi(page, model.name, from, to);
    h.check(
      `the address names the workflow (${model.name})`,
      i === 0 || (await query(page)).workflow === model.name,
    );

    if (w.averageMs === null) {
      h.check(
        'W2: no finished workflow in Web UI, and the card says so',
        s.states.duration === 'empty',
        s.durationText,
      );
    } else {
      h.check(
        'W2: the average of the finished workflows is Web UI’s, in days, hours and minutes',
        s.duration === duration(w.averageMs),
        `${s.duration} vs ${duration(w.averageMs)} (${w.averageMs} ms)`,
      );
      h.note(
        `W2: Web UI writes ${webUiDuration(w.averageMs)}; here ${s.duration} (no seconds, as the ticket says).`,
      );
    }

    const list = new Intl.ListFormat(LOCALE, { type: 'unit', style: 'short' });
    const number = new Intl.NumberFormat(LOCALE);
    const expectInitiators = `Workflow initiators: ${list.format(w.initiators.map(([k, n]) => `${k}: ${number.format(n)}`))}`;
    h.check(
      'W3: who started workflows, and how many each, as Web UI',
      s.initiators === expectInitiators,
      `${s.initiators} vs ${expectInitiators}`,
    );
    h.check(
      'W3: the summary is Web UI’s count of starts (the groups, plus any past the tenth)',
      s.initiatorsSummary ===
        `${number.format(w.initiatorsTotal)} workflow${w.initiatorsTotal === 1 ? '' : 's'} started`,
      s.initiatorsSummary,
    );

    const expectActions = w.actions.map(([actor, task, n]) => [
      `${actor}: ${webUiText(task)}`,
      number.format(n),
    ]);
    h.check(
      'W4: tasks ended per user and task, with Web UI’s task names',
      JSON.stringify(s.actions) === JSON.stringify(expectActions),
      JSON.stringify({ shown: s.actions, webUi: expectActions }),
    );
    h.check(
      'W4: the summary is Web UI’s total of ended tasks',
      s.actionsSummary ===
        `${number.format(w.actionsTotal)} task${w.actionsTotal === 1 ? '' : 's'} ended`,
      s.actionsSummary,
    );

    const expectTasks = w.taskDuration
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, duration(v)]);
    h.check(
      'W5: each user’s average task duration is Web UI’s',
      JSON.stringify(s.taskDuration) === JSON.stringify(expectTasks),
      JSON.stringify({ shown: s.taskDuration, webUi: expectTasks }),
    );
    h.note(
      `W5: Web UI writes ${w.taskDuration.map(([k, v]) => `${k} ${webUiDuration(v)}`).join('; ')}; here ${s.taskDuration.map((r) => r.join(' ')).join('; ')}.`,
    );
    await h.screenshot(`numbers-${model.name}`);
  }

  // ── Finished workflows only ──────────────────────────────────────────────────────────────────
  await h.step(
    'The average is over finished workflows only, with workflows of the model still running',
  );
  {
    // For each model: how many started and how many finished in the range (Web UI's events), and the average of the
    // finished ones' durations as the server computes it. The tab's number was checked equal to that average above;
    // here the range is shown to hold running workflows too, so "finished only" is a real filter, not a vacuous one.
    for (const model of models) {
      const count = async (event) => {
        const res = await page.request.post(
          new URL('/nuxeo/site/es/audit_wf/_search', page.url()).href,
          {
            data: webUiBody(event, model.name, from, to, {
              n: { value_count: { field: 'eventId' } },
            }),
            headers: { 'content-type': 'application/json', accept: 'application/json' },
          },
        );
        return (await res.json()).aggregations.n.value;
      };
      const started = await count('afterWorkflowStarted');
      const finished = await count('afterWorkflowFinish');
      h.check(
        `${model.label}: ${started} started and ${finished} finished in the range, so some are still running`,
        started > finished && finished > 0,
        JSON.stringify({ started, finished }),
      );
    }
  }

  // ── The address ──────────────────────────────────────────────────────────────────────────────
  const last = models[models.length - 1];
  await h.step('The workflow survives a reload, a shared link, a tab change and a range change');
  const before = await shown(page);
  await page.reload();
  await page.waitForSelector('lib-analytics-workflow-tab [data-workflow-select]', {
    timeout: 30000,
  });
  await settle(page);
  s = await shown(page);
  h.check(
    `after a real reload: ${last.label} and the same numbers`,
    s.select === last.label && JSON.stringify(s.actions) === JSON.stringify(before.actions),
    JSON.stringify({ select: s.select }),
  );
  const url = page.url();
  const fresh = await page.context().newPage();
  await fresh.goto(url);
  await fresh.waitForSelector('lib-analytics-workflow-tab [data-workflow-select]', {
    timeout: 30000,
  });
  await settle(fresh);
  const sf = await shown(fresh);
  h.check(
    'a shared link, opened in a fresh tab, shows the same workflow',
    sf.select === last.label,
    JSON.stringify(sf.select),
  );
  await fresh.close();
  await page.locator('[role="tab"]', { hasText: 'Search' }).first().click();
  await page.waitForTimeout(400);
  h.check(
    'another tab keeps the workflow in the address',
    (await query(page)).workflow === last.name,
    JSON.stringify(await query(page)),
  );
  await page.locator('[role="tab"]', { hasText: 'Workflow' }).first().click();
  await settle(page);
  await page
    .locator('[role="tabpanel"]:not([hidden]) lib-analytics-range-filter mat-select')
    .click();
  await page.locator('[data-range-choice="30d"]').click();
  await settle(page);
  const q = await query(page);
  s = await shown(page);
  h.check(
    'Last 30 days keeps the workflow',
    q.range === '30d' && q.workflow === last.name && s.select === last.label,
    JSON.stringify(q),
  );
  const w30 = await webUi(page, last.name, await day(page, -30), to);
  h.check(
    'and the numbers follow the new range (W4 against Web UI for 30 days)',
    JSON.stringify(s.actions) ===
      JSON.stringify(w30.actions.map(([a, t, n]) => [`${a}: ${webUiText(t)}`, String(n)])),
    JSON.stringify(s.actions),
  );

  // ── Keyboard ─────────────────────────────────────────────────────────────────────────────────
  await h.step('The select by keyboard');
  await page.locator('lib-analytics-workflow-tab [data-workflow-select]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await settle(page);
  s = await shown(page);
  h.check(
    'Enter opens it, Home and Enter choose the first model',
    s.select === models[0].label && (await query(page)).workflow === models[0].name,
    JSON.stringify(s.select),
  );
  const focusRing = await page.evaluate(() => {
    const el = document.activeElement?.closest('mat-form-field');
    return !!el && el.classList.contains('mat-focused');
  });
  h.check('focus comes back to the select, drawn as focused', focusRing);
  await h.screenshot('keyboard-select');

  // ── Guide values ─────────────────────────────────────────────────────────────────────────────
  await h.step('Cards and select measure as the guide states');
  // Measured at rest: a focused field draws a 2px outline (the focus state), not the guide's 1px.
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.click(5, 995);
  await page.waitForTimeout(300);
  const values = await page.evaluate(() => {
    const probe = (name, prop = 'backgroundColor') => {
      const d = document.createElement('div');
      d.style[prop] = `var(${name})`;
      document.body.append(d);
      const v = getComputedStyle(d)[prop];
      d.remove();
      return v;
    };
    const grid = document.querySelector('lib-analytics-workflow-tab .analytics-workflow__grid');
    const cards = [...grid.querySelectorAll('nxs-widget-card')];
    const cs = getComputedStyle(cards[0]);
    const field = document.querySelector('lib-analytics-workflow-tab .mdc-text-field');
    const outline = document.querySelector(
      'lib-analytics-workflow-tab .mdc-notched-outline__leading',
    );
    const text = document.querySelector('lib-analytics-workflow-tab .mat-mdc-select-value');
    return {
      gap: getComputedStyle(grid).columnGap,
      rowGap: getComputedStyle(grid).rowGap,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat),
      radius: cs.borderTopLeftRadius,
      padding: cs.paddingTop + ' ' + cs.paddingLeft,
      background: cs.backgroundColor,
      white: probe('--mat-sys-surface-container-lowest'),
      fieldHeight: field?.getBoundingClientRect().height,
      outlineRadius: outline ? getComputedStyle(outline).borderTopLeftRadius : null,
      outlineWidth: outline ? getComputedStyle(outline).borderTopWidth : null,
      font: text ? `${getComputedStyle(text).fontSize}/${getComputedStyle(text).lineHeight}` : null,
      padStart: field ? getComputedStyle(field).paddingLeft : null,
    };
  });
  h.check(
    'cards 16px apart (foundations.md:22)',
    values.gap === '16px' && values.rowGap === '16px',
    JSON.stringify(values),
  );
  h.check(
    'columns at least 340px (layout.md:96)',
    values.columns.every((c) => c >= 340),
    JSON.stringify(values.columns),
  );
  h.check(
    'card radius 12px, padding 16px, white surface (layout.md:96)',
    values.radius === '12px' &&
      values.padding === '16px 16px' &&
      values.background === values.white,
    JSON.stringify(values),
  );
  h.check(
    'select 56px, 4px radius, 1px outline (components.md:46)',
    values.fieldHeight === 56 && values.outlineRadius === '4px' && values.outlineWidth === '1px',
    JSON.stringify(values),
  );
  h.check(
    'select text 16px/24px, 16px start padding (components.md:46)',
    values.font === '16px/24px' && values.padStart === '16px',
    JSON.stringify(values),
  );
  h.note(
    'GAP for design: the guide gives no size for a card’s big number (headline-medium here) and no width for the select (240px, as the Date range).',
  );

  for (const width of [1024, 768, 390]) {
    await h.step(`At ${width}px`);
    await page.setViewportSize({ width, height: 1000 });
    await settle(page);
    const layout = await page.evaluate(() => ({
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      columns: getComputedStyle(
        document.querySelector('lib-analytics-workflow-tab .analytics-workflow__grid'),
      ).gridTemplateColumns.split(' ').length,
    }));
    h.check('no sideways page scroll', !layout.sideways, JSON.stringify(layout));
    h.note(`${layout.columns} column(s) of cards.`);
    await h.screenshot(`workflow-tab-${width}`);
  }
  await page.setViewportSize({ width: 1400, height: 1000 });

  // ── Negative: nothing asked when it should not be ────────────────────────────────────────────
  await h.step('No workflow request on another tab, or for a refused custom range');
  // A real load of each address: the Workflow body of the page already open has been opened, and follows the range.
  await page.goto(new URL(`/${PAGE}?tab=repository&range=7d`, page.url()).href);
  requests.length = 0;
  await page.reload();
  await page.waitForSelector('lib-admin-analytics-page [role="tab"]', { timeout: 30000 });
  await page.waitForTimeout(2500);
  h.check(
    'opening Analytics on Repository content sends no workflow request',
    requests.length === 0,
    `${requests.length} sent`,
  );
  await page.goto(
    new URL(`/${PAGE}?tab=workflow&range=custom&from=${to}&to=${from}`, page.url()).href,
  );
  requests.length = 0;
  await page.reload();
  await page.waitForSelector('lib-analytics-workflow-tab [data-workflow-select]', {
    timeout: 30000,
  });
  await page.waitForTimeout(2500);
  h.check(
    'a refused custom range (From after To) sends no workflow request',
    requests.length === 0,
    `${requests.length} sent`,
  );
  await h.screenshot('refused-range');

  // The positive control for the two checks above: the same load on a usable range does ask.
  await page.goto(new URL(`/${PAGE}?tab=workflow&range=7d`, page.url()).href);
  requests.length = 0;
  await page.reload();
  await page.waitForSelector('lib-analytics-workflow-tab [data-workflow-select]', {
    timeout: 30000,
  });
  await settle(page);
  h.check(
    'control: the same load on Last 7 days sends the four workflow requests',
    requests.length === 4,
    `${requests.length} sent`,
  );

  // The app's optional Layer 0 files are absent on a dev server (404 by design), and the
  // login clears a session through `/nuxeo/logout`, which this server does not serve; as in NXSAT-947's run.
  h.expectNoConsoleErrors('no browser console errors', [
    /\/agentic-ui-config\//,
    /\/nuxeo\/logout/,
    /satori-icons/i,
  ]);
}
