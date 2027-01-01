import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  ANALYTICS_FIXTURE_NAMES,
  ANALYTICS_FIXTURE_SCENARIOS,
  analyticsFixture,
  analyticsFixtureNames,
  type AnalyticsFixture,
  type AnalyticsFixtureScenario,
} from './analytics-fixtures';
import { generateAnalyticsFixtures } from './generator/make-fixtures.mjs';
import { rangeDifferences, shapeDifferences } from './generator/response-paths.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const onDisk = (scenario: AnalyticsFixtureScenario): string[] =>
  readdirSync(`${HERE}${scenario}`)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();

/**
 * Every file under this folder, at any depth, relative to it, `/`-separated, that git would commit: tracked, or
 * untracked and not ignored. An ignored file (`.DS_Store`, an editor swap file) cannot reach a commit, so it is
 * left out (pre-PR review round 4); anything else, a capture folder included, is listed.
 */
const everyFile = (): string[] =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'], {
    cwd: HERE,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
    .sort();
/** The files that are not generated: the loader, its specs, the generator, the manifest and the README. */
const SOURCE_FILES = [
  'README.md',
  'analytics-fixtures.jsdom.spec.ts',
  'analytics-fixtures.spec.ts',
  'analytics-fixtures.ts',
  'generator/check-capture.mjs',
  'generator/make-fixtures.d.mts',
  'generator/make-fixtures.mjs',
  'generator/response-paths.d.mts',
  'generator/response-paths.mjs',
  'generator/web-ui-requests.mjs',
  'shape.json',
];

/** `shape.json`: per captured beta response, its field paths and value types. Written by `check-capture.mjs`. */
const SHAPE = new Map(
  Object.entries(
    JSON.parse(readFileSync(`${HERE}shape.json`, 'utf8')) as Record<
      string,
      Record<string, string[]>
    >,
  ).map(([name, paths]) => [name, new Map(Object.entries(paths))]),
);

/** The search body, whose `aggs` say where an average may be `null`; a GET has none. */
const searchBody = (fixture: AnalyticsFixture) =>
  fixture.request.body as { aggs?: object } | undefined;

/** Where a fixture's shape departs from the capture's (`shapeDifferences` in `generator/response-paths.mjs`). */
function shapeDiff(fixture: AnalyticsFixture, name: string, exact: boolean): string[] {
  const captured = SHAPE.get(name);
  return captured
    ? shapeDifferences(fixture.response, captured, { exact, request: searchBody(fixture) })
    : [`no captured shape for ${name}`];
}

/**
 * An empty answer still has every captured path that is not inside a list element: the envelope, `hits.total`, the
 * `aggregations` block and its bucket list (empty) or metric (`null`). Only element paths (`buckets[].key`) go.
 * The probe reads its required paths from `empty-30d`, so this is also what keeps the probe strict.
 */
function emptyShapeDiff(fixture: AnalyticsFixture, name: string): string[] {
  const captured = SHAPE.get(name);
  if (!captured) return [`no captured shape for ${name}`];
  const outsideLists = [...captured.keys()].filter((p) => !p.includes('[]'));
  return shapeDifferences(fixture.response, captured, {
    required: outsideLists,
    request: searchBody(fixture),
  });
}

/**
 * Every string a fixture response may hold. The generator writes only platform names that ship with Nuxeo and
 * values it makes up; this list names both, so a real name or title typed into the generator fails here, and adding
 * a value means adding it below, in a diff a reviewer reads (pre-PR review, NXSAT-943). The real-capture leak check
 * (`generator/check-capture.mjs`) is the other half, and runs locally only.
 */
const MADE_UP = [
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, // seeded ids
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/, // dates
  /^\d{2}$/, // hour-of-day keys
  /^\d-0$/, // change tokens
  /^user-\d{2}$/,
  /^Sample document \d+\.pdf$/,
  /^\/default-domain\/workspaces\/Sample workspace\/sample-\d+$/,
  /^\/api\/v1\/workflowModel\/(Parallel|Serial)DocumentReview\/graph$/,
];
const MADE_UP_TERMS = ['invoice', 'contract', 'quarterly report', 'policy', 'budget'];
const PLATFORM = new Set([
  '', // the page provider with no name (beta finding F5)
  ...[
    'Collection',
    'Favorites',
    'File',
    'Folder',
    'Note',
    'Picture',
    'TemplateBasedFile',
    'TemplateSource',
    'UserProfile',
    'Workspace',
  ],
  ...[
    'Commentable',
    'Downloadable',
    'Versionable',
    'common',
    'dc',
    'dublincore',
    'default',
    'project',
    'validated',
    'validation',
  ],
  ...['document', 'documents', 'exception', 'workflow', 'workflows', 'eq', 'gte'],
  ...[
    'ParallelDocumentReview',
    'SerialDocumentReview',
    'wf.parallelDocumentReview.title',
    'wf.serialDocumentReview.title',
  ],
  'wf.parallelDocumentReview.chooseParticipants.title',
  'wf.parallelDocumentReview.consolidate.title',
  'wf.parallelDocumentReview.give_opinion.title',
  ...[
    'advanced_document_content',
    'default_search',
    'default_trash_search',
    'document_picker',
    'expired_search',
    'nxql_search',
  ],
  ...[
    'advanced_content:ecm_parentId',
    'advanced_content:ecm_trashed',
    'advanced_content:title',
    'saved:currentPageIndex',
    'saved:queryParams',
  ],
  ...[
    'application/msword',
    'application/pdf',
    'application/vnd.oasis.opendocument.text',
    'audio/mpeg',
    'image/jpeg',
    'image/png',
  ],
  ...[
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/x-freemarker',
    'video/mp4',
  ],
  ...['no result', 'less than 50', 'between 51 and 200', 'between 200 and 1000', 'more than 1000'],
  ...['First page', 'Page 2', 'Pages 3 to 5', 'Pages 6 to 10', 'After 10 pages'],
  'Internal Server Error',
  'java.lang.IllegalArgumentException: Invalid index submitted: audit',
]);
const strings = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
};
const unknownStrings = (value: unknown): string[] =>
  strings(value).filter(
    (s) => !PLATFORM.has(s) && !MADE_UP_TERMS.includes(s) && !MADE_UP.some((p) => p.test(s)),
  );

/**
 * What a recorded request may hold besides the strings above: the Web UI's own field names, event ids, intervals,
 * formats and paths (`generator/web-ui-requests.mjs`). Requests are checked too, so a real user or term added to a
 * query builder fails here (pre-PR review round 3, NXSAT-943).
 */
const REQUEST_PLATFORM = new Set([
  ...['GET', 'POST', '+00:00', '10', 'HH', 'yyyy-MM-dd', 'day', 'hour', 'month', 'week'],
  ...['/api/v1/search/lang/NXQL/execute', '/api/v1/workflowModel'],
  ...['/site/es/_all/_search', '/site/es/audit/_search', '/site/es/audit_wf/_search'],
  'SELECT * FROM Document WHERE ecm:uuid IN (<R4 bucket keys>)',
  ...[
    'afterWorkflowFinish',
    'afterWorkflowStarted',
    'afterWorkflowTaskEnded',
    'download',
    'search',
  ],
  ...[
    'dc:created',
    'dc:creator',
    'dc:modified',
    'docUUID',
    'ecm:primaryType',
    'ecm:uuid',
    'eventDate',
  ],
  'file:content.mime-type',
  ...[
    'extended.pageIndex',
    'extended.pageProviderName',
    'extended.resultsCount',
    'extended.searchFields',
  ],
  'extended.searchDocumentModel.properties.defaults:ecm_fulltext',
  ...['extended.taskActor', 'extended.taskName', 'extended.workflowInitiator'],
  ...['extended.timeSinceTaskStarted', 'extended.timeSinceWfStarted'],
]);

/**
 * Every key of a recorded request. A term query names its field in a key (`{ term: { 'extended.downloadReason':
 * 'download' } }`), so a value check alone would let a real field or user named in a key through (pre-PR review
 * round 9). These are the query DSL's own words and the audit and document fields Web UI queries.
 */
const REQUEST_KEYS = new Set([
  ...['method', 'path', 'body', 'params', 'pageSize', 'query', 'size'],
  ...[
    'aggs',
    'avg',
    'bool',
    'by',
    'cardinality',
    'date_histogram',
    'extended_bounds',
    'field',
    'format',
  ],
  ...[
    'from',
    'gte',
    'interval',
    'key',
    'lte',
    'max',
    'metrics',
    'min',
    'min_doc_count',
    'must',
    'range',
  ],
  ...['ranges', 'term', 'terms', 'time_zone', 'to'],
  ...[
    'dc:created',
    'dc:modified',
    'eventDate',
    'eventId',
    'extended.downloadReason',
    'extended.modelName',
  ],
]);
const keysOf = (value: unknown, out: string[] = []): string[] => {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  return out;
};

type Bucket = { key: string | number; doc_count: number; from?: number; to?: number };
const buckets = (
  scenario: AnalyticsFixtureScenario,
  name: (typeof ANALYTICS_FIXTURE_NAMES)[number],
): Bucket[] =>
  (analyticsFixture(scenario, name).response as { aggregations: { by: { buckets: Bucket[] } } })
    .aggregations.by.buckets;

describe('Analytics fixtures', () => {
  describe('the files', () => {
    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s on disk are exactly the names the loader lists',
      (scenario) => {
        expect(onDisk(scenario)).toEqual([...analyticsFixtureNames(scenario)].sort());
      },
    );

    it('every file is byte for byte what the seeded generator writes, and nothing else is there', () => {
      const generated = generateAnalyticsFixtures();
      // Every file at any depth, of any kind, so a capture folder or a stray copy dropped in here fails (pre-PR
      // review round 3, NXSAT-943: only *.json in the three scenario folders used to be listed).
      expect(everyFile()).toEqual([...generated.map((f) => f.path), ...SOURCE_FILES].sort());
      // Compared one by one, so a failure names the file instead of printing 500 KB.
      const changed = generated
        .filter(({ path, text }) => readFileSync(`${HERE}${path}`, 'utf8') !== text)
        .map((f) => f.path);
      expect(changed).toEqual([]);
    });

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: every string in a response is a platform name or a made-up value',
      (scenario) => {
        const found = analyticsFixtureNames(scenario).flatMap((name) =>
          unknownStrings(analyticsFixture(scenario, name).response).map(
            (v) => `${name}: ${JSON.stringify(v)}`,
          ),
        );
        expect(found).toEqual([]);
      },
    );

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: every string and every key in a recorded request is a platform name or a made-up value',
      (scenario) => {
        const found = analyticsFixtureNames(scenario).flatMap((name) =>
          [
            ...unknownStrings(analyticsFixture(scenario, name).request).filter(
              (v) => !REQUEST_PLATFORM.has(v),
            ),
            ...keysOf(analyticsFixture(scenario, name).request).filter((k) => !REQUEST_KEYS.has(k)),
          ].map((v) => `${name}: ${JSON.stringify(v)}`),
        );
        expect(found).toEqual([]);
      },
    );

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: each file names itself and records its request',
      (scenario) => {
        for (const name of analyticsFixtureNames(scenario)) {
          const f = analyticsFixture(scenario, name);
          expect([f.name, f.scenario]).toEqual([name, scenario]);
          expect(f.range.startDate < f.range.endDate).toBe(true);
          expect(Number.isInteger(f.status)).toBe(true);
          if (f.request.method === 'POST') {
            expect(f.request.path).toMatch(/^\/site\/es\/(_all|audit|audit_wf)\/_search$/);
            // Satori always sends size: 0 (beta finding F1: without it every call returns 10 raw index records).
            expect(f.request.body).toMatchObject({ size: 0 });
          }
        }
      },
    );

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: a search answered with 200 carries no index records, as size: 0 makes the server answer (F1)',
      (scenario) => {
        // The shape check stops at hits.hits[], so this is what keeps records (titles, ACLs, paths) out of it.
        const withRecords = analyticsFixtureNames(scenario).filter((name) => {
          const f = analyticsFixture(scenario, name);
          if (f.request.method !== 'POST' || f.status !== 200) return false;
          const hits = (f.response as { hits?: { hits?: unknown } }).hits?.hits;
          return !Array.isArray(hits) || hits.length > 0;
        });
        expect(withRecords).toEqual([]);
      },
    );
  });

  describe('the shape, against the beta capture (shape.json)', () => {
    it('has an entry for every response typical-12m has, and no other', () => {
      expect([...SHAPE.keys()].sort()).toEqual([...analyticsFixtureNames('typical-12m')].sort());
    });

    it.each(analyticsFixtureNames('typical-12m'))(
      'typical-12m/%s has every captured path and type, and no more',
      (name) => {
        expect(shapeDiff(analyticsFixture('typical-12m', name), name, true)).toEqual([]);
      },
    );

    it.each(analyticsFixtureNames('empty-30d'))(
      'empty-30d/%s adds no path or type the capture lacks, and keeps every path outside a list',
      (name) => {
        expect(emptyShapeDiff(analyticsFixture('empty-30d', name), name)).toEqual([]);
      },
    );

    it('the error fixtures use the Nuxeo exception format', () => {
      for (const name of analyticsFixtureNames('errors')) {
        const f = analyticsFixture('errors', name);
        expect(f.status).toBeGreaterThanOrEqual(400);
        expect(f.response).toEqual({
          'entity-type': 'exception',
          status: f.status,
          message: expect.any(String),
        });
      }
    });
  });

  // What each scenario is for (README.md). These pin the awkward cases the beta server showed, so a regenerated
  // fixture cannot quietly lose the case a consumer's test depends on.
  describe('what the scenarios cover', () => {
    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: no count is negative, and a nested terms bucket holds at least one event and splits its parent',
      (scenario) => {
        // No server sends a negative doc_count, and terms buckets only exist for values that occur. NXSAT-946's
        // parser found W4 task buckets at -1, from splitting a count of 1 into three parts.
        type Node = { doc_count?: number; by?: { buckets?: Node[] } };
        const wrong: string[] = [];
        const walk = (v: unknown, path: string): void => {
          if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
          else if (v && typeof v === 'object') {
            const node = v as Node & Record<string, unknown>;
            if (typeof node.doc_count === 'number' && node.doc_count < 0)
              wrong.push(`${path}: ${node.doc_count}`);
            const inner = node.by?.buckets;
            if (typeof node.doc_count === 'number' && Array.isArray(inner)) {
              if (inner.some((b) => (b.doc_count ?? 0) < 1))
                wrong.push(`${path}.by: an empty or negative bucket`);
              if (inner.reduce((t, b) => t + (b.doc_count ?? 0), 0) > node.doc_count)
                wrong.push(`${path}.by: more than its parent`);
            }
            for (const [k, x] of Object.entries(node)) walk(x, `${path}.${k}`);
          }
        };
        for (const name of analyticsFixtureNames(scenario))
          walk(analyticsFixture(scenario, name).response, `${name} $`);
        expect(wrong).toEqual([]);
      },
    );

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: searches that send the same query report the same total, whatever they aggregate',
      (scenario) => {
        // hits.total counts what the query matches; the aggregation cannot change it (PR 900 review).
        const totals = new Map<string, Set<string>>();
        for (const name of analyticsFixtureNames(scenario)) {
          const f = analyticsFixture(scenario, name);
          if (f.request.method !== 'POST' || f.status !== 200) continue;
          const query = `${f.request.path} ${JSON.stringify((f.request.body as { query?: unknown }).query)}`;
          const total = (f.response as { hits: { total: { value: number; relation: string } } })
            .hits.total;
          totals.set(
            query,
            (totals.get(query) ?? new Set()).add(`${total.value} ${total.relation}`),
          );
        }
        expect([...totals.values()].filter((t) => t.size > 1).map((t) => [...t])).toEqual([]);
      },
    );

    it('typical-12m: the figures add up as one server would make them (pre-PR review round 9)', () => {
      type Answer = {
        hits: { total: { value: number; relation: string } };
        aggregations: { by: { buckets: { doc_count: number }[]; sum_other_doc_count?: number } };
      };
      const answer = (name: (typeof ANALYTICS_FIXTURE_NAMES)[number]) =>
        analyticsFixture('typical-12m', name).response as Answer;
      const sum = (name: (typeof ANALYTICS_FIXTURE_NAMES)[number]) =>
        answer(name).aggregations.by.buckets.reduce((t, b) => t + b.doc_count, 0);
      const withOther = (name: (typeof ANALYTICS_FIXTURE_NAMES)[number]) =>
        sum(name) + (answer(name).aggregations.by.sum_other_doc_count ?? 0);
      // A terms aggregation over a field every event has: its buckets and the rest are the exact total.
      for (const name of [
        'R2-types',
        'R4-top-downloads',
        'R5-creators',
        'W3-initiators',
        'W4-actions-per-user',
      ] as const)
        expect([name, withOther(name)]).toEqual([name, answer(name).hits.total.value]);
      // MIME type only where there is a file: at most the total.
      expect(withOther('R3-mime-types')).toBeLessThanOrEqual(
        answer('R3-mime-types').hits.total.value,
      );
      // The same created documents at three intervals, and their total.
      const created = answer('R6-created-per-week').hits.total.value;
      expect(
        (
          [
            'R6-created-per-week',
            'satori-R6-created-per-day',
            'satori-R6-created-per-month',
          ] as const
        ).map(sum),
      ).toEqual([created, created, created]);
      expect(created).toBeLessThanOrEqual(answer('R1-total').hits.total.value);
      expect(sum('R7-modified-per-week')).toBe(answer('R7-modified-per-week').hits.total.value);
      // The same search calls, counted four ways.
      const calls = sum('S1-by-page-provider');
      expect((['S2-per-hour', 'S4-results-count', 'S5-page-index'] as const).map(sum)).toEqual([
        calls,
        calls,
        calls,
      ]);
    });

    it('typical-12m: the search total is capped at 10,000 while the buckets add up to more (F2)', () => {
      const r = analyticsFixture('typical-12m', 'S1-by-page-provider').response as {
        hits: { total: unknown };
      };
      expect(r.hits.total).toEqual({ value: 10000, relation: 'gte' });
      expect(
        buckets('typical-12m', 'S1-by-page-provider').reduce((a, b) => a + b.doc_count, 0),
      ).toBeGreaterThan(10000);
    });

    it('typical-12m: one page provider has an empty name (F5)', () => {
      expect(buckets('typical-12m', 'S1-by-page-provider').map((b) => b.key)).toContain('');
    });

    it('typical-12m: 3 of the 10 most downloaded ids still resolve to a document (F4)', () => {
      const ids = buckets('typical-12m', 'R4-top-downloads').map((b) => b.key);
      const found = (
        analyticsFixture('typical-12m', 'R4b-top-downloads-documents').response as {
          entries: { uid: string }[];
        }
      ).entries;
      expect(ids).toHaveLength(10);
      expect(found.map((d) => d.uid).filter((uid) => ids.includes(uid))).toHaveLength(3);
    });

    it('typical-12m: weekly data is sparse, and the first week starts before the range (F8, F9)', () => {
      const weeks = buckets('typical-12m', 'R6-created-per-week');
      expect(weeks.some((b) => b.doc_count === 0)).toBe(true);
      expect(weeks.some((b) => b.doc_count > 0)).toBe(true);
      const { startDate } = analyticsFixture('typical-12m', 'R6-created-per-week').range;
      expect(weeks[0].key).toBeLessThan(Date.parse(`${startDate}T00:00:00Z`));
    });

    it('typical-12m: calls per hour come one bucket per hour of the period, keyed "00" to "23" (F3)', () => {
      const hours = (
        analyticsFixture('typical-12m', 'S2-per-hour').response as {
          aggregations: { by: { buckets: { key_as_string: string; doc_count: number }[] } };
        }
      ).aggregations.by.buckets;
      expect(hours.length).toBeGreaterThan(24);
      // No extended bounds: the histogram runs from the first event to the last, so both ends hold events.
      expect([hours[0].doc_count > 0, hours[hours.length - 1].doc_count > 0]).toEqual([true, true]);
      expect(new Set(hours.map((b) => b.key_as_string))).toEqual(
        new Set(Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'))),
      );
    });

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: a bounded histogram has exactly the buckets its request asks for, in order',
      (scenario) => {
        // Worked out here, apart from the generator: OpenSearch answers one bucket per calendar day, Monday-started
        // week or month that meets [min, max]. A lost or extra bucket fails this (pre-PR review round 6).
        type Histogram = {
          interval: 'day' | 'week' | 'month';
          time_zone: string;
          extended_bounds?: { min: string; max: string };
        };
        const day = (t: number) => new Date(t).toISOString().slice(0, 10);
        const expected = ({
          interval,
          extended_bounds: b,
        }: Histogram & { extended_bounds: { min: string; max: string } }) => {
          const min = Date.parse(`${b.min}T00:00:00Z`);
          const max = Date.parse(`${b.max}T00:00:00Z`);
          const start = new Date(min);
          if (interval === 'week')
            start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
          if (interval === 'month') start.setUTCDate(1);
          const keys: string[] = [];
          for (const t = start; t.getTime() <= max;) {
            keys.push(day(t.getTime()));
            if (interval === 'month') t.setUTCMonth(t.getUTCMonth() + 1);
            else t.setUTCDate(t.getUTCDate() + (interval === 'week' ? 7 : 1));
          }
          return keys;
        };
        const wrong = analyticsFixtureNames(scenario).flatMap((name) => {
          const f = analyticsFixture(scenario, name);
          const h = (
            f.request.body as { aggs?: { by?: { date_histogram?: Histogram } } } | undefined
          )?.aggs?.by?.date_histogram;
          if (!h?.extended_bounds || f.status !== 200) return [];
          expect(h.time_zone).toBe('+00:00');
          const got = (
            f.response as {
              aggregations: { by: { buckets: { key: number; key_as_string: string }[] } };
            }
          ).aggregations.by.buckets;
          const want = expected({ ...h, extended_bounds: h.extended_bounds });
          const ok =
            JSON.stringify(got.map((b) => b.key_as_string)) === JSON.stringify(want) &&
            got.every((b) => day(b.key) === b.key_as_string);
          return ok ? [] : [`${name}: ${got.length} buckets, expected ${want.length}`];
        });
        expect(wrong).toEqual([]);
      },
    );

    it.each(ANALYTICS_FIXTURE_SCENARIOS)(
      '%s: a range aggregation answers exactly the ranges its request asks for, in order',
      (scenario) => {
        type Agg = {
          aggs?: { by?: { range?: { ranges: { key?: string; from?: number; to?: number }[] } } };
        };
        const wrong = analyticsFixtureNames(scenario).flatMap((name) => {
          const f = analyticsFixture(scenario, name);
          const ranges = (f.request.body as Agg | undefined)?.aggs?.by?.range?.ranges;
          if (!ranges || f.status !== 200) return [];
          return rangeDifferences(buckets(scenario, name), ranges).map((d) => `${name}: ${d}`);
        });
        expect(wrong).toEqual([]);
      },
    );

    it('the range comparison reports a malformed answer instead of throwing, and ignores member order', () => {
      // The probe runs it on a live server's answer, so it must not abort the run (PR 900 review).
      const ranges = [
        { key: 'none', to: 1 },
        { key: 'some', from: 1 },
      ];
      expect(rangeDifferences({ not: 'a list' }, ranges)).toEqual(['range buckets are not a list']);
      expect(rangeDifferences([null, { key: 'some', from: 1, doc_count: 0 }], ranges)).toEqual([
        'range bucket 0 is not an object',
      ]);
      expect(
        rangeDifferences(
          [
            { doc_count: 0, to: 1, key: 'none' },
            { from: 1, doc_count: 2, key: 'some' },
          ],
          ranges,
        ),
      ).toEqual([]);
      // A wrong key is named as a field, never printed: the probe's output carries no server value.
      expect(
        rangeDifferences(
          [
            { key: 'a private name', to: 1, doc_count: 0 },
            { key: 'some', from: 1, doc_count: 0 },
          ],
          ranges,
        ),
      ).toEqual(['range bucket 0: key differs from the request']);
      expect(rangeDifferences([{ key: 'none', to: 2, doc_count: 0 }], ranges)).toEqual([
        '1 range buckets, the request asks for 2',
        'range bucket 0: to differs from the request',
      ]);
    });

    it('empty-30d: every bounded histogram and every range has all its buckets, at 0; the rest have none', () => {
      // Read from each request: extended_bounds and ranges make the server answer every bucket, even with no
      // events; terms and the unbounded hourly histogram answer none. The probe takes its required paths from
      // these files, so an empty list here would also let a server with no buckets pass (pre-PR review round 4).
      type Agg = {
        aggs?: { by?: Record<string, { extended_bounds?: unknown; ranges?: unknown[] }> };
      };
      const wrong = analyticsFixtureNames('empty-30d').flatMap((name) => {
        const by = (analyticsFixture('empty-30d', name).request.body as Agg | undefined)?.aggs?.by;
        if (!by) return [];
        const list = buckets('empty-30d', name);
        const bounded = by['date_histogram']?.extended_bounds !== undefined;
        const ranges = by['range']?.ranges;
        if (ranges) {
          // The complete buckets, not their count: a duplicated bucket or a moved bound must fail (PR 900 review).
          const want = JSON.stringify(ranges.map((r) => ({ ...(r as object), doc_count: 0 })));
          return JSON.stringify(list) === want ? [] : [name];
        }
        if (bounded) return list.length > 0 && list.every((b) => b.doc_count === 0) ? [] : [name];
        return list.length === 0 ? [] : [name];
      });
      expect(wrong).toEqual([]);
    });

    it('empty-30d: histograms are zero-filled, the hourly one is empty, and the average is null', () => {
      const weeks = buckets('empty-30d', 'R6-created-per-week');
      expect(weeks.length).toBeGreaterThan(0);
      expect(weeks.every((b) => b.doc_count === 0)).toBe(true);
      expect(buckets('empty-30d', 'S2-per-hour')).toEqual([]);
      const avg = analyticsFixture('empty-30d', 'W2-avg-workflow-length').response as {
        aggregations: { metrics: { value: unknown } };
      };
      expect(avg.aggregations.metrics.value).toBeNull();
    });

    it('errors: the audit index is refused with 400, not 403, as the beta server does for a non-admin (F15)', () => {
      for (const name of ['R4-top-downloads', 'S1-by-page-provider'] as const) {
        const f = analyticsFixture('errors', name);
        expect(f.status).toBe(400);
        expect((f.response as { message: string }).message).toContain(
          'Invalid index submitted: audit',
        );
      }
    });
  });

  describe('the loader', () => {
    it('refuses a name the scenario does not have', () => {
      expect(() => analyticsFixture('empty-30d', 'R4b-top-downloads-documents')).toThrow(
        'The empty-30d Analytics scenario has no R4b-top-downloads-documents fixture.',
      );
    });

    it.each(['typical', 'toString', '__proto__'])(
      'refuses an unknown scenario %j with a clear error',
      (scenario) => {
        const unknown = scenario as AnalyticsFixtureScenario;
        expect(() => analyticsFixture(unknown, 'R1-total')).toThrow(
          `There is no ${scenario} Analytics scenario.`,
        );
        expect(() => analyticsFixtureNames(unknown)).toThrow(
          `There is no ${scenario} Analytics scenario.`,
        );
      },
    );

    it("records the R4b lookup with Web UI's query parameters", () => {
      expect(analyticsFixture('typical-12m', 'R4b-top-downloads-documents').request).toEqual({
        method: 'GET',
        path: '/api/v1/search/lang/NXQL/execute',
        params: {
          query: 'SELECT * FROM Document WHERE ecm:uuid IN (<R4 bucket keys>)',
          pageSize: '10',
        },
      });
    });

    it('the exported lists are frozen, so a caller cannot reorder or extend what the loader reads', () => {
      expect(() => (ANALYTICS_FIXTURE_NAMES as unknown as string[]).reverse()).toThrow(TypeError);
      expect(() => (ANALYTICS_FIXTURE_NAMES as unknown as string[]).push('extra')).toThrow(
        TypeError,
      );
      expect(() => (ANALYTICS_FIXTURE_SCENARIOS as unknown as string[]).push('extra')).toThrow(
        TypeError,
      );
      expect(analyticsFixtureNames('typical-12m')).toEqual(ANALYTICS_FIXTURE_NAMES);
    });

    it('hands out a copy of the names, so a caller that sorts them changes nothing for the next', () => {
      const first = analyticsFixtureNames('typical-12m');
      (first as string[]).reverse();
      expect(analyticsFixtureNames('typical-12m')[0]).toBe(ANALYTICS_FIXTURE_NAMES[0]);
      expect(ANALYTICS_FIXTURE_NAMES[0]).toBe('R1-total');
    });

    it('parses afresh on every call, so one spec cannot change what the next reads', () => {
      const first = analyticsFixture('typical-12m', 'R1-total') as { response: { took?: number } };
      first.response.took = -1;
      expect(
        (analyticsFixture('typical-12m', 'R1-total').response as { took: number }).took,
      ).not.toBe(-1);
    });
  });
});
