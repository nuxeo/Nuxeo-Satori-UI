#!/usr/bin/env node
/* eslint-disable no-console -- a command-line script: what it prints is its report. */
// Generate the made-up Analytics responses in the exact shapes the beta server returned (NXSAT-943).
//
// It never reads a real response, so no real user name, document title, id or search term can reach a fixture.
// The only names reused are platform names that ship with Nuxeo: document types, MIME types, page provider
// names, workflow models, task message keys and search filter fields. Everything else is made up below.
//
// Deterministic (seeded) and in UTC, so the output is the same on every machine. `analytics-fixtures.spec.ts`
// regenerates it and requires the committed files to be byte-for-byte equal, so a hand edit, or a real value
// pasted into a fixture, fails the test.
//
// Usage: node generator/make-fixtures.mjs [--out <dir>]     default: the analytics-fixtures folder
// Each fixture file is { name, scenario, range, request, status, response }.

import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { widgetRequests } from './web-ui-requests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const UTC = '+00:00';

// ---------------------------------------------------------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = rng(925);
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) =>
    (c === 'x' ? int(0, 15) : 8 + int(0, 3)).toString(16),
  );

// Descending counts that add up to roughly `total`, like a terms aggregation's buckets.
function descending(n, total) {
  // No more buckets than events: a terms bucket exists only for a value that occurs, so each holds at least 1
  // (NXSAT-946 found W4 task buckets at -1 from splitting a count of 1 into three).
  const parts = Math.min(n, total);
  if (parts <= 0) return [];
  const weights = Array.from({ length: parts }, (_, i) => 1 / (i + 1) ** 1.1 + rand() * 0.02);
  const sum = weights.reduce((a, b) => a + b, 0);
  const counts = weights
    .map((w) => Math.max(1, Math.round((w / sum) * total)))
    .sort((a, b) => b - a);
  // Exactly `total`, as a server's buckets are (pre-PR review round 9): add to the largest, or take from the
  // largest that can spare one, so no bucket drops below 1.
  let diff = total - counts.reduce((a, b) => a + b, 0);
  counts[0] += Math.max(diff, 0);
  for (; diff < 0; diff++) counts[counts.findIndex((c) => c === Math.max(...counts) && c > 1)] -= 1;
  return counts.sort((a, b) => b - a);
}

/** One count per day of the range: the events that every interval of a histogram over them must add up to. */
function dailyEvents(range, draw) {
  const days = [];
  for (
    let t = Date.parse(`${range.startDate}T00:00:00Z`);
    t <= Date.parse(`${range.endDate}T00:00:00Z`);
    t += DAY
  )
    days.push([t, draw()]);
  return days;
}

/**
 * The same days, scaled to exactly `total` events: largest remainder, so empty days stay empty. R1 to R5 and the
 * created histograms send one query, so they must report one total (pre-merge review of NXSAT-943).
 */
function scaledTo(days, total) {
  const drawn = days.reduce((a, [, n]) => a + n, 0);
  const exact = days.map(([t, n]) => [t, (n / drawn) * total]);
  const out = exact.map(([t, x]) => [t, Math.floor(x)]);
  let left = total - out.reduce((a, [, n]) => a + n, 0);
  const byRemainder = exact
    .map(([, x], i) => [x - Math.floor(x), i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of byRemainder) if (left-- > 0) out[i][1] += 1;
  return out;
}

/** The histogram of those same events at an interval: each day's count goes to the bucket it falls in. */
function histogramOf(range, interval, days) {
  const buckets = histogram(range.startDate, range.endDate, interval, () => 0);
  for (const [t, n] of days) buckets.findLast((b) => b.key <= t).doc_count += n;
  return buckets;
}
const sumOf = (buckets) => buckets.reduce((a, b) => a + b.doc_count, 0);

// ---------------------------------------------------------------------------------------------------------------
// Response envelopes, as OpenSearch returns them through /site/es

function es({ total, relation = 'eq', aggregations }) {
  return {
    took: int(3, 60),
    timed_out: false,
    _shards: { total: 1, successful: 1, skipped: 0, failed: 0 },
    hits: { total: { value: total, relation }, max_score: null, hits: [] },
    aggregations,
  };
}

const terms = (buckets, other = 0) => ({
  by: { doc_count_error_upper_bound: 0, sum_other_doc_count: other, buckets },
});
const metric = (value) => ({ metrics: { value } });

const DAY = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// date_histogram buckets between two dates, zero-filled (extended_bounds), weeks starting Monday as OpenSearch does.
function histogram(from, to, interval, count) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const keys = [];
  if (interval === 'day') for (let t = start; t <= end; t += DAY) keys.push(t);
  if (interval === 'week') {
    const dow = (new Date(start).getUTCDay() + 6) % 7; // 0 = Monday
    for (let t = start - dow * DAY; t <= end; t += 7 * DAY) keys.push(t);
  }
  if (interval === 'month') {
    const d = new Date(start);
    for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); Date.UTC(y, m, 1) <= end; m++)
      keys.push(Date.UTC(y, m, 1));
  }
  return keys.map((key) => ({ key_as_string: isoDay(key), key, doc_count: count(key) }));
}

// ---------------------------------------------------------------------------------------------------------------
// Platform names (ship with Nuxeo; not customer data)

const TYPES = [
  'Note',
  'Folder',
  'File',
  'Picture',
  'Workspace',
  'UserProfile',
  'Favorites',
  'TemplateBasedFile',
  'Collection',
  'TemplateSource',
];
const MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'video/mp4',
  'text/x-freemarker',
  'application/msword',
  'audio/mpeg',
];
const PROVIDERS = [
  'nxql_search',
  'advanced_document_content',
  'default_search',
  '',
  'document_picker',
  'default_trash_search',
  'expired_search',
];
const FILTERS = [
  'saved:currentPageIndex',
  'saved:queryParams',
  'advanced_content:ecm_parentId',
  'advanced_content:ecm_trashed',
  'advanced_content:title',
];
const MODELS = ['ParallelDocumentReview', 'SerialDocumentReview'];
const TASKS = [
  'wf.parallelDocumentReview.chooseParticipants.title',
  'wf.parallelDocumentReview.consolidate.title',
  'wf.parallelDocumentReview.give_opinion.title',
];
// Made up
const USERS = Array.from({ length: 12 }, (_, i) => `user-${pad(i + 1)}`);
const SEARCH_TERMS = ['invoice', 'contract', 'quarterly report', 'policy', 'budget'];
const SEARCH_RANGES = {
  S4: [
    ['no result', undefined, 1],
    ['less than 50', 1, 50],
    ['between 51 and 200', 51, 200],
    ['between 200 and 1000', 201, 1000],
    ['more than 1000', 1001, undefined],
  ],
  S5: [
    ['First page', 0, 1],
    ['Page 2', 1, 2],
    ['Pages 3 to 5', 2, 5],
    ['Pages 6 to 10', 6, 10],
    ['After 10 pages', 10, undefined],
  ],
};
const rangeBuckets = (spec, counts) =>
  spec.map(([key, from, to], i) => ({
    key,
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to }),
    doc_count: counts[i],
  }));

function workflowModels() {
  return {
    'entity-type': 'workflows',
    entries: MODELS.map((name) => ({
      'entity-type': 'workflow',
      id: name,
      name,
      title: `wf.${name[0].toLowerCase()}${name.slice(1)}.title`,
      state: 'validated',
      workflowModelName: name,
      initiator: null,
      attachedDocumentIds: [],
      // Each model has its own variables (as on the beta server). One model carries the platform's
      // `validation` value, so the fixtures show both types the server sent for it (null and string).
      variables:
        name === 'SerialDocumentReview'
          ? { index: 0, initiatorComment: null, participants: [], validationOrReview: 'validation' }
          : {
              end_date: null,
              initiatorComment: null,
              participants: [],
              review_result: null,
              review_result_file: null,
              validationOrReview: null,
            },
      graphResource: `/api/v1/workflowModel/${name}/graph`,
    })),
  };
}

function documents(ids) {
  const entries = ids.map((uid, i) => ({
    'entity-type': 'document',
    repository: 'default',
    uid,
    path: `/default-domain/workspaces/Sample workspace/sample-${i + 1}`,
    type: 'File',
    state: 'project',
    parentRef: uuid(),
    isCheckedOut: true,
    isRecord: false,
    retainUntil: null,
    hasLegalHold: false,
    isUnderRetentionOrLegalHold: false,
    isVersion: false,
    isProxy: false,
    changeToken: `${int(1, 9)}-0`,
    isTrashed: false,
    title: `Sample document ${i + 1}.pdf`,
    lastModified: '2026-11-0' + (i + 1) + 'T10:00:00.000Z',
    facets: ['Versionable', 'Commentable', 'Downloadable'],
    schemas: [
      { name: 'dublincore', prefix: 'dc' },
      { name: 'common', prefix: 'common' },
    ],
  }));
  const n = entries.length;
  return {
    'entity-type': 'documents',
    isPaginable: true,
    resultsCount: n,
    pageSize: 10,
    maxPageSize: 1000,
    resultsCountLimit: 10000,
    currentPageSize: n,
    currentPageIndex: 0,
    currentPageOffset: 0,
    numberOfPages: 1,
    isPreviousPageAvailable: false,
    isNextPageAvailable: false,
    isLastPageAvailable: false,
    isSortable: true,
    hasError: false,
    errorMessage: null,
    totalSize: n,
    pageIndex: 0,
    pageCount: 1,
    entries,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Scenarios

// The beta server's shapes and behaviours, with invented figures kept at least 25% from its real ones
// (`check-capture.mjs`, 2c): sparse weekly creation, search totals capped at 10,000 ("gte"),
// an empty page-provider name, and top downloads where only 3 of the 10 ids still resolve to a document.
function typical(range) {
  const docs = 1158;
  const searchCalls = 15700; // more than hits.total can show: the UI must sum buckets, not read hits.total
  // The same created documents behind the week, day and month histograms, so all three, and their hits.total, agree
  // (pre-PR review round 9: they summed to three different numbers). Sparse: most days and weeks have none.
  const createdDays = scaledTo(
    dailyEvents(range, () => (rand() < 0.93 ? 0 : int(1, 13))),
    docs,
  );
  const modifiedDays = dailyEvents(range, () => (rand() < 0.9 ? 0 : int(1, 17)));
  const createdWeeks = histogramOf(range, 'week', createdDays);
  const modifiedWeeks = histogramOf(range, 'week', modifiedDays);
  const downloadIds = Array.from({ length: 10 }, uuid);
  const hourStart = Date.parse(`${range.endDate}T00:00:00Z`) - 144 * DAY; // no extended bounds: starts at the first event
  const hours = [];
  for (let t = hourStart; t <= Date.parse(`${range.endDate}T00:00:00Z`); t += 3_600_000) {
    const h = new Date(t).getUTCHours();
    hours.push({
      key_as_string: pad(h),
      key: t,
      doc_count: rand() < 0.92 ? 0 : int(1, 40) * (h >= 8 && h <= 18 ? 3 : 1),
    });
  }
  // Without extended bounds the histogram spans first event to last, so both end buckets hold events (as captured).
  hours[0].doc_count ||= 1;
  hours[hours.length - 1].doc_count ||= 1;
  // The same search calls as S1, S4 and S5, so the hourly buckets add up to theirs (pre-PR review round 9): the
  // remainder goes to the busiest hour.
  const drawn = sumOf(hours);
  for (const h of hours)
    h.doc_count = Math.round((h.doc_count / drawn) * searchCalls) || (h.doc_count && 1);
  hours.reduce((a, b) => (b.doc_count > a.doc_count ? b : a)).doc_count +=
    searchCalls - sumOf(hours);
  const actors = USERS.slice(0, 10);
  return {
    'W1-workflow-models': [200, workflowModels()],
    'R1-total': [200, es({ total: docs, aggregations: metric(docs) })],
    'R2-types': [
      200,
      es({
        total: docs,
        aggregations: terms(
          descending(10, docs - 103).map((doc_count, i) => ({ key: TYPES[i], doc_count })),
          103,
        ),
      }),
    ],
    'R3-mime-types': [
      200,
      es({
        total: docs,
        aggregations: terms(
          descending(10, 900).map((doc_count, i) => ({ key: MIME[i], doc_count })),
          6,
        ),
      }),
    ],
    'R4-top-downloads': [
      200,
      es({
        total: 2390,
        aggregations: terms(
          descending(10, 908).map((doc_count, i) => ({ key: downloadIds[i], doc_count })),
          2390 - 908, // one docUUID per download event: the buckets and the rest are exactly the total
        ),
      }),
    ],
    'R4b-top-downloads-documents': [
      200,
      documents([downloadIds[1], downloadIds[4], downloadIds[7]]),
    ],
    'R5-creators': [
      200,
      es({
        total: docs,
        aggregations: terms(
          descending(10, docs - 96).map((doc_count, i) => ({ key: USERS[i], doc_count })),
          96,
        ),
      }),
    ],
    'R6-created-per-week': [
      200,
      es({ total: sumOf(createdWeeks), aggregations: { by: { buckets: createdWeeks } } }),
    ],
    'R7-modified-per-week': [
      200,
      es({ total: sumOf(modifiedWeeks), aggregations: { by: { buckets: modifiedWeeks } } }),
    ],
    'satori-R6-created-per-day': [
      200,
      es({
        total: sumOf(createdWeeks),
        aggregations: { by: { buckets: histogramOf(range, 'day', createdDays) } },
      }),
    ],
    'satori-R6-created-per-month': [
      200,
      es({
        total: sumOf(createdWeeks),
        aggregations: { by: { buckets: histogramOf(range, 'month', createdDays) } },
      }),
    ],
    'S1-by-page-provider': [
      200,
      es({
        total: 10000,
        relation: 'gte',
        aggregations: terms(
          descending(7, searchCalls).map((doc_count, i) => ({ key: PROVIDERS[i], doc_count })),
          0,
        ),
      }),
    ],
    'S2-per-hour': [
      200,
      es({ total: 10000, relation: 'gte', aggregations: { by: { buckets: hours } } }),
    ],
    'S3-fulltext-terms': [
      200,
      es({
        total: 10000,
        relation: 'gte',
        aggregations: terms(
          descending(5, 600).map((doc_count, i) => ({ key: SEARCH_TERMS[i], doc_count })),
          170,
        ),
      }),
    ],
    'S4-results-count': [
      200,
      es({
        total: 10000,
        relation: 'gte',
        aggregations: {
          by: { buckets: rangeBuckets(SEARCH_RANGES.S4, [1460, 12210, 1335, 420, 275]) },
        },
      }),
    ],
    'S5-page-index': [
      200,
      es({
        total: 10000,
        relation: 'gte',
        aggregations: {
          by: { buckets: rangeBuckets(SEARCH_RANGES.S5, [13860, 890, 605, 235, 110]) },
        },
      }),
    ],
    'S6-filters': [
      200,
      es({
        total: 10000,
        relation: 'gte',
        aggregations: terms(
          descending(5, 6000).map((doc_count, i) => ({ key: FILTERS[i], doc_count })),
          1650,
        ),
      }),
    ],
    'W2-avg-workflow-length': [200, es({ total: 26, aggregations: metric(118_000 + int(0, 999)) })],
    'W3-initiators': [
      200,
      es({
        total: 27,
        aggregations: terms(
          descending(10, 21).map((doc_count, i) => ({ key: actors[i], doc_count })),
          6,
        ),
      }),
    ],
    'W4-actions-per-user': [
      200,
      es({
        total: 40,
        aggregations: terms(
          descending(10, 21).map((doc_count, i) => ({
            key: actors[i],
            doc_count,
            by: terms(
              descending(int(1, 3), doc_count).map((n, j) => ({ key: TASKS[j], doc_count: n })),
              0,
            ).by,
          })),
          19,
        ),
      }),
    ],
    'W5-avg-task-duration': [
      200,
      es({
        total: 40,
        aggregations: terms(
          descending(10, 21).map((doc_count, i) => ({
            key: actors[i],
            doc_count,
            metrics: { value: int(600_000, 3_000_000) + rand() },
          })),
          19,
        ),
      }),
    ],
  };
}

// Nothing in the period: totals 0, histograms zero-filled (extended bounds), the hourly histogram empty (no
// extended bounds), ranges at 0, averages null. Top downloads has no ids, so there is no R4b request.
function empty(range) {
  const zero = () => 0;
  const none = (total = 0) => es({ total, aggregations: terms([], 0) });
  return {
    'W1-workflow-models': [200, workflowModels()],
    'R1-total': [200, es({ total: 0, aggregations: metric(0) })],
    'R2-types': [200, none()],
    'R3-mime-types': [200, none()],
    'R4-top-downloads': [200, none()],
    'R5-creators': [200, none()],
    'R6-created-per-week': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: histogram(range.startDate, range.endDate, 'week', zero) } },
      }),
    ],
    'R7-modified-per-week': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: histogram(range.startDate, range.endDate, 'week', zero) } },
      }),
    ],
    'satori-R6-created-per-day': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: histogram(range.startDate, range.endDate, 'day', zero) } },
      }),
    ],
    'satori-R6-created-per-month': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: histogram(range.startDate, range.endDate, 'month', zero) } },
      }),
    ],
    'S1-by-page-provider': [200, none()],
    'S2-per-hour': [200, es({ total: 0, aggregations: { by: { buckets: [] } } })],
    'S3-fulltext-terms': [200, none()],
    'S4-results-count': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: rangeBuckets(SEARCH_RANGES.S4, [0, 0, 0, 0, 0]) } },
      }),
    ],
    'S5-page-index': [
      200,
      es({
        total: 0,
        aggregations: { by: { buckets: rangeBuckets(SEARCH_RANGES.S5, [0, 0, 0, 0, 0]) } },
      }),
    ],
    'S6-filters': [200, none()],
    'W2-avg-workflow-length': [200, es({ total: 0, aggregations: metric(null) })],
    'W3-initiators': [200, none()],
    'W4-actions-per-user': [200, none()],
    'W5-avg-task-duration': [200, none()],
  };
}

// Failures. The 400 is what the beta server returns to a non-admin for the audit index (captured 2026-12-30, Q22):
// the passthrough refuses with 400, not 403. The 500s use the same Nuxeo exception format, but no real 500 was
// captured. A non-admin gets 200 with no data from audit_wf, which the empty-30d scenario covers.
function errors() {
  const exception = (status, message) => ({ 'entity-type': 'exception', status, message });
  const auditRefused = exception(
    400,
    'java.lang.IllegalArgumentException: Invalid index submitted: audit',
  );
  return {
    'R4-top-downloads': [400, auditRefused],
    'S1-by-page-provider': [400, auditRefused],
    'R2-types': [500, exception(500, 'Internal Server Error')],
    'R4b-top-downloads-documents': [500, exception(500, 'Internal Server Error')],
  };
}

// ---------------------------------------------------------------------------------------------------------------

const SCENARIOS = [
  ['typical-12m', { startDate: '2025-12-30', endDate: '2026-12-30' }, typical, 925],
  ['empty-30d', { startDate: '2026-12-01', endDate: '2026-12-30' }, empty, 1],
  ['errors', { startDate: '2026-12-01', endDate: '2026-12-30' }, errors, 2],
];

function requestFor(name, requests) {
  if (name === 'W1-workflow-models') return { method: 'GET', path: '/api/v1/workflowModel' };
  if (name === 'R4b-top-downloads-documents') {
    // Web UI's query parameters, as sent: the NXQL over the R4 bucket keys, and a page of 10.
    return {
      method: 'GET',
      path: '/api/v1/search/lang/NXQL/execute',
      params: {
        query: 'SELECT * FROM Document WHERE ecm:uuid IN (<R4 bucket keys>)',
        pageSize: '10',
      },
    };
  }
  const req = requests.get(name);
  // Satori's request: Web UI's query and aggregations, plus size: 0 so no raw records come back (hits.hits = []).
  return {
    method: 'POST',
    path: `/site/es/${req.index}/_search`,
    body: { size: 0, query: req.query, aggs: req.aggs },
  };
}

/**
 * Every fixture file, as `{ path, text }` with `path` relative to the analytics-fixtures folder
 * (`typical-12m/R1-total.json`). Pure: writes nothing.
 */
export function generateAnalyticsFixtures() {
  const files = [];
  for (const [scenario, range, make, seed] of SCENARIOS) {
    rand = rng(seed);
    const requests = new Map(widgetRequests(range, MODELS[0], UTC));
    for (const [name, [status, response]] of Object.entries(make(range))) {
      const request = requestFor(name, requests);
      files.push({
        path: `${scenario}/${name}.json`,
        text: `${JSON.stringify({ name, scenario, range, request, status, response }, null, 2)}\n`,
      });
    }
  }
  return files;
}

function main() {
  const outArg = process.argv.indexOf('--out');
  const out = resolve(outArg > -1 ? process.argv[outArg + 1] : join(HERE, '..'));
  const files = generateAnalyticsFixtures();
  for (const { path, text } of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), text);
  }
  console.log(`Wrote ${files.length} fixture files to ${out}`);
}

// Real paths on both sides: on macOS `/tmp` is a link to `/private/tmp`, and comparing the raw paths made
// `node /tmp/…/make-fixtures.mjs` exit 0 having written nothing.
const startedDirectly = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (process.argv[1] && startedDirectly()) main();
