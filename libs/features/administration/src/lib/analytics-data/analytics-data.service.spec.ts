import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';

import {
  type AnalyticsAnswer,
  AnalyticsDataService,
  isAnalyticsRefusal,
} from './analytics-data.service';
import { readSeries } from './analytics-answers';
import { type AnalyticsRange, UTC_ANALYTICS_ZONE, browserAnalyticsZone } from './analytics-queries';
import {
  type AnalyticsFixture,
  type AnalyticsFixtureName,
  type AnalyticsFixtureScenario,
  analyticsFixture,
} from '@agentic-ui/shared/testing';

/** A fixture response as `TestRequest.flush` takes it: it is JSON, and the code under test checks it. */
const json = (value: unknown) => value as string | number | boolean | object | null;

/**
 * Every widget against the sample responses (NXSAT-943's fixtures): the request is Web UI's (compared with the
 * request the fixture records, after undoing Satori's named deviations), and the answer is read from the fixture's
 * response, for the typical, empty and refused/failed scenarios.
 */

const MODEL = 'ParallelDocumentReview';

/**
 * Satori's body back into Web UI's: bare UTC dates for the range (deviation 2), Web UI's group limits (4) and
 * week histograms (5). `size: 0` (1) is already in the fixture bodies, which are Web UI's query plus `size: 0`.
 * Anything else that differs fails the comparison.
 */
function asWebUi(body: unknown, interval?: string): unknown {
  const copy = JSON.parse(JSON.stringify(body)) as {
    query: { bool: { must: Array<{ range?: Record<string, { gte: string; lte: string }> }> } };
    aggs: {
      by?: { terms?: { field: string; size?: number }; date_histogram?: { interval: string } };
    };
  };
  for (const clause of copy.query.bool.must) {
    for (const bounds of Object.values(clause.range ?? {})) {
      expect(bounds.gte).toMatch(/T00:00:00\.000\+00:00$/);
      expect(bounds.lte).toMatch(/T23:59:59\.999\+00:00$/);
      bounds.gte = bounds.gte.slice(0, 10);
      bounds.lte = bounds.lte.slice(0, 10);
    }
  }
  const terms = copy.aggs.by?.terms;
  if (terms?.field === 'docUUID' && terms.size === 20) terms.size = 10;
  if (terms?.field === 'extended.searchFields' && terms.size === 15) terms.size = 5;
  const histogram = copy.aggs.by?.date_histogram;
  if (histogram && interval) histogram.interval = interval;
  return copy;
}

function rangeOf(f: AnalyticsFixture): AnalyticsRange {
  return { from: f.range.startDate, to: f.range.endDate };
}

describe('AnalyticsDataService', () => {
  let service: AnalyticsDataService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AnalyticsDataService);
    // The fixtures were generated in UTC, as Web UI's bare dates are read.
    service.zone = UTC_ANALYTICS_ZONE;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Answer the one pending passthrough call with the fixture's status and response. */
  function answer(req: TestRequest, f: AnalyticsFixture): void {
    if (f.status === 200) req.flush(json(f.response));
    else req.flush(json(f.response), { status: f.status, statusText: 'Error' });
  }

  /**
   * Run one widget method against a fixture: one POST to the fixture's index, Web UI's body, the fixture's answer.
   * `interval` is the histogram interval Satori is expected to send (the fixture's is Web UI's week).
   */
  async function run<T>(
    scenario: AnalyticsFixtureScenario,
    name: AnalyticsFixtureName,
    call: (range: AnalyticsRange) => Observable<AnalyticsAnswer<T>>,
    interval?: { sent: string; fixture: string },
    respondWith?: AnalyticsFixtureName,
  ): Promise<AnalyticsAnswer<T>> {
    const f = analyticsFixture(scenario, name);
    const result = firstValueFrom(call(rangeOf(f)));
    const req = http.expectOne(`/nuxeo${f.request.path}`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body.size).toBe(0);
    if (interval) expect(req.request.body.aggs.by.date_histogram.interval).toBe(interval.sent);
    expect(asWebUi(req.request.body, interval?.fixture)).toEqual(f.request.body);
    answer(req, respondWith ? analyticsFixture(scenario, respondWith) : f);
    return result;
  }

  const ready = <T>(a: AnalyticsAnswer<T>): T => {
    expect(a.kind).toBe('ready');
    return (a as { data: T }).data;
  };

  describe('R0: the range-free total (NXSAT-948, not a Web UI query)', () => {
    it('counts every document in the repository index exactly, with no date filter', async () => {
      const result = firstValueFrom(service.documentTotal());
      const req = http.expectOne('/nuxeo/site/es/_all/_search');
      expect(req.request.method).toBe('POST');
      // The whole body: aggregations only, nothing filtered, an exact count (R1 is Web UI's estimate).
      expect(req.request.body).toEqual({
        size: 0,
        query: { bool: { must: [] } },
        aggs: { metrics: { value_count: { field: 'ecm:uuid' } } },
      });
      // R1's sample response has the same shape as a value_count's.
      req.flush(json(analyticsFixture('typical-12m', 'R1-total').response));
      expect(ready(await result)).toBe(1158);
    });

    it('is a refusal or an error like every other widget, never a number', async () => {
      const refused = firstValueFrom(service.documentTotal());
      http
        .expectOne('/nuxeo/site/es/_all/_search')
        .flush(
          json({ message: 'java.lang.IllegalArgumentException: Invalid index submitted: _all' }),
          {
            status: 400,
            statusText: 'Bad Request',
          },
        );
      expect((await refused).kind).toBe('forbidden');

      const failed = firstValueFrom(service.documentTotal());
      http
        .expectOne('/nuxeo/site/es/_all/_search')
        .flush(json({ message: 'boom' }), { status: 500, statusText: 'Error' });
      expect((await failed).kind).toBe('error');

      const malformed = firstValueFrom(service.documentTotal());
      http.expectOne('/nuxeo/site/es/_all/_search').flush(json({ aggregations: {} }));
      expect((await malformed).kind).toBe('error');
    });
  });

  describe('typical-12m: every widget', () => {
    const t = 'typical-12m' as const;

    it('R1 counts the documents created in the range', async () => {
      expect(ready(await run(t, 'R1-total', (r) => service.documentCount(r)))).toBe(1158);
    });

    it('R2 types: 10 groups in server order, total includes the groups past 10', async () => {
      const d = ready(await run(t, 'R2-types', (r) => service.documentTypes(r)));
      expect(d.groups).toHaveLength(10);
      expect(d.groups[0]).toEqual({ key: 'Note', count: 386 });
      expect(d.total).toBe(1055 + 103);
    });

    it('R3 MIME types, raw', async () => {
      const d = ready(await run(t, 'R3-mime-types', (r) => service.mimeTypes(r)));
      expect(d.groups[0]).toEqual({ key: 'application/pdf', count: 330 });
      expect(d.total).toBe(906);
    });

    it('R5 top creators', async () => {
      const d = ready(await run(t, 'R5-creators', (r) => service.topCreators(r)));
      expect(d.groups[0]).toEqual({ key: 'user-01', count: 385 });
      expect(d.total).toBe(1062 + 96);
    });

    it('R6 created: a 12-month range is per month, the first bucket labelled from the range start', async () => {
      const d = ready(
        await run(t, 'satori-R6-created-per-month', (r) => service.createdOverTime(r), {
          sent: 'month',
          fixture: 'month',
        }),
      );
      expect(d.interval).toBe('month');
      expect(d.points).toHaveLength(13);
      expect(d.points[0]).toEqual({ start: '2025-12-30', count: 0 });
      expect(d.points[12]).toEqual({ start: '2026-12-01', count: 43 });
      expect(d.total).toBe(1158);
    });

    it('R7 modified: Web UI query on dc:modified, sent per month for 12 months, zero buckets kept', async () => {
      // No monthly R7 sample exists: the body is compared with the weekly R7 request (interval undone), and the
      // answer is the monthly R6 sample, which has the same shape.
      const d = ready(
        await run(
          t,
          'R7-modified-per-week',
          (r) => service.modifiedOverTime(r),
          { sent: 'month', fixture: 'week' },
          'satori-R6-created-per-month',
        ),
      );
      expect(d.interval).toBe('month');
      expect(d.points).toHaveLength(13);
      expect(d.points[0].start).toBe('2025-12-30');
      expect(d.total).toBe(1158);
    });

    it('R7 weekly sample: sparse weeks keep their zero buckets, the first labelled from the range start', () => {
      const f = analyticsFixture(t, 'R7-modified-per-week');
      const d = readSeries(f.response, rangeOf(f), 'week');
      expect(d?.points).toHaveLength(53);
      expect(d?.points[0].start).toBe('2025-12-30');
      expect(d?.points.filter((p) => p.count === 0).length).toBeGreaterThan(0);
      expect(d?.total).toBe(309);
    });

    it('S1 per page provider: the empty name is a group, the total sums the groups past the 10,000 cap', async () => {
      const f = analyticsFixture(t, 'S1-by-page-provider');
      expect((f.response as { hits: { total: unknown } }).hits.total).toEqual({
        value: 10000,
        relation: 'gte',
      });
      const d = ready(await run(t, 'S1-by-page-provider', (r) => service.searchesByProvider(r)));
      expect(d.groups.find((g) => g.key === '')).toEqual({ key: '', count: 1443 });
      expect(d.total).toBe(15700);
    });

    it('S2 per hour: folds one bucket per hour of the period into 24 hour-of-day totals', async () => {
      const d = ready(await run(t, 'S2-per-hour', (r) => service.searchesPerHour(r)));
      expect(d.counts).toEqual([
        398, 442, 327, 113, 444, 371, 275, 208, 750, 1172, 1036, 1096, 876, 417, 1696, 859, 1225,
        776, 1501, 477, 316, 179, 427, 319,
      ]);
      expect(d.total).toBe(15700);
    });

    it('S3 full-text terms', async () => {
      const d = ready(await run(t, 'S3-fulltext-terms', (r) => service.topSearchTerms(r)));
      expect(d.groups.map((g) => g.key)).toEqual([
        'invoice',
        'contract',
        'quarterly report',
        'policy',
        'budget',
      ]);
      expect(d.total).toBe(600 + 170);
    });

    it('S4 results count: Web UI ranges in order, total is their sum', async () => {
      const d = ready(await run(t, 'S4-results-count', (r) => service.searchesByResultCount(r)));
      expect(d.groups.map((g) => g.key)).toEqual([
        'no result',
        'less than 50',
        'between 51 and 200',
        'between 200 and 1000',
        'more than 1000',
      ]);
      expect(d.total).toBe(15700);
    });

    it('S5 page index', async () => {
      const d = ready(await run(t, 'S5-page-index', (r) => service.searchesByPage(r)));
      expect(d.groups[0]).toEqual({ key: 'First page', count: 13860 });
      expect(d.total).toBe(15700);
    });

    it('S6 filters: asks for 15 groups, returns raw field ids', async () => {
      const f = analyticsFixture(t, 'S6-filters');
      const result = firstValueFrom(service.topFilters(rangeOf(f)));
      const req = http.expectOne('/nuxeo/site/es/audit/_search');
      expect(req.request.body.aggs.by.terms.size).toBe(15);
      expect(asWebUi(req.request.body)).toEqual(f.request.body);
      req.flush(json(f.response));
      const d = ready(await result);
      expect(d.groups[0]).toEqual({ key: 'saved:currentPageIndex', count: 2757 });
      expect(d.total).toBe(6000 + 1650);
    });

    it('W1 workflow models', async () => {
      const f = analyticsFixture(t, 'W1-workflow-models');
      const result = firstValueFrom(service.workflowModels());
      const req = http.expectOne('/nuxeo/api/v1/workflowModel');
      expect(req.request.method).toBe('GET');
      answer(req, f);
      expect(ready(await result)).toEqual([
        { name: 'ParallelDocumentReview', title: 'wf.parallelDocumentReview.title' },
        { name: 'SerialDocumentReview', title: 'wf.serialDocumentReview.title' },
      ]);
    });

    it('W2 average duration of finished workflows, in ms', async () => {
      const d = ready(
        await run(t, 'W2-avg-workflow-length', (r) => service.workflowDuration(r, MODEL)),
      );
      expect(d).toEqual({ averageMs: 118859 });
    });

    it('W3 initiators', async () => {
      const d = ready(await run(t, 'W3-initiators', (r) => service.workflowInitiators(r, MODEL)));
      expect(d.groups[0]).toEqual({ key: 'user-01', count: 7 });
      expect(d.total).toBe(27);
    });

    it('W4 actions: per user, then per task', async () => {
      const d = ready(
        await run(t, 'W4-actions-per-user', (r) => service.workflowActions(r, MODEL)),
      );
      expect(d.actors.map((a) => [a.actor, a.count, a.tasks.map((task) => task.count)])).toEqual([
        ['user-01', 7, [4, 2, 1]],
        ['user-02', 4, [2, 1, 1]],
        ['user-03', 2, [2]],
        ['user-04', 2, [1, 1]],
        ['user-05', 1, [1]],
        ['user-06', 1, [1]],
        ['user-07', 1, [1]],
        ['user-08', 1, [1]],
        ['user-09', 1, [1]],
        ['user-10', 1, [1]],
      ]);
      expect(d.actors[0].tasks).toEqual([
        { key: 'wf.parallelDocumentReview.chooseParticipants.title', count: 4 },
        { key: 'wf.parallelDocumentReview.consolidate.title', count: 2 },
        { key: 'wf.parallelDocumentReview.give_opinion.title', count: 1 },
      ]);
      expect(d.total).toBe(21 + 19);
    });

    it('W4 with a negative task count is an error, never shown as numbers', async () => {
      const f = analyticsFixture(t, 'W4-actions-per-user');
      const response = f.response as {
        aggregations: { by: { buckets: Array<{ by: { buckets: Array<{ doc_count: number }> } }> } };
      };
      response.aggregations.by.buckets[0].by.buckets[0].doc_count = -1;
      const result = firstValueFrom(service.workflowActions(rangeOf(f), MODEL));
      http.expectOne('/nuxeo/site/es/audit_wf/_search').flush(json(response));
      expect(await result).toEqual({ kind: 'error' });
    });

    it('W5 average task duration per user, in ms', async () => {
      const d = ready(
        await run(t, 'W5-avg-task-duration', (r) => service.workflowTaskDuration(r, MODEL)),
      );
      expect(d.actors[0]).toEqual({ actor: 'user-01', count: 7, averageMs: 1936996.1761990192 });
    });
  });

  describe('R4 top downloads (ranking, then the title lookup)', () => {
    const t = 'typical-12m' as const;
    const ranking = analyticsFixture(t, 'R4-top-downloads');
    const ids = (
      ranking.response as { aggregations: { by: { buckets: Array<{ key: string }> } } }
    ).aggregations.by.buckets.map((b) => b.key);

    function lookupRequest(expectedIds: readonly string[]): TestRequest {
      const req = http.expectOne((r) => r.url === '/nuxeo/api/v1/search/lang/NXQL/execute');
      expect(req.request.method).toBe('GET');
      const lookup = analyticsFixture(t, 'R4b-top-downloads-documents');
      const template = lookup.request.params?.['query'] ?? '';
      const list = expectedIds.map((id) => `'${id}'`).join(',');
      expect(req.request.params.get('query')).toBe(template.replace('<R4 bucket keys>', list));
      expect(req.request.params.get('pageSize')).toBe(String(expectedIds.length));
      return req;
    }

    it('keeps rank order and skips ids the lookup did not return (3 of 10 resolve)', async () => {
      const result = firstValueFrom(service.topDownloads(rangeOf(ranking)));
      const req = http.expectOne('/nuxeo/site/es/audit/_search');
      expect(req.request.body.aggs.by.terms.size).toBe(20);
      expect(asWebUi(req.request.body)).toEqual(ranking.request.body);
      req.flush(json(ranking.response));
      lookupRequest(ids).flush(json(analyticsFixture(t, 'R4b-top-downloads-documents').response));
      expect(ready(await result)).toEqual([
        {
          id: 'c1cce271-b040-424c-bfd2-62c73cd505e8',
          count: 157,
          title: 'Sample document 1.pdf',
          type: 'File',
          path: '/default-domain/workspaces/Sample workspace/sample-1',
        },
        expect.objectContaining({ id: '31c94e8f-0b99-4996-b840-988eb3ce1f81', count: 60 }),
        expect.objectContaining({ id: '8383ba29-896a-4828-bd15-560cdb98148a', count: 34 }),
      ]);
    });

    it('with 20 groups, fills from further down the ranking (Q23)', async () => {
      // Made-up ids for ranks 11-20, appended to the fixture's 10.
      const extra = Array.from(
        { length: 10 },
        (_, i) => `00000000-0000-4000-8000-0000000000${String(i + 10).padStart(2, '0')}`,
      );
      const response = analyticsFixture(t, 'R4-top-downloads').response as {
        aggregations: { by: { buckets: Array<{ key: string; doc_count: number }> } };
      };
      response.aggregations.by.buckets.push(...extra.map((key, i) => ({ key, doc_count: 20 - i })));
      const docs = (
        analyticsFixture(t, 'R4b-top-downloads-documents').response as { entries: object[] }
      ).entries;
      const found = [
        ...docs,
        { uid: extra[0], title: 'Rank 11' },
        { uid: extra[5], title: 'Rank 16' },
      ];

      const result = firstValueFrom(service.topDownloads(rangeOf(ranking)));
      http.expectOne('/nuxeo/site/es/audit/_search').flush(json(response));
      lookupRequest([...ids, ...extra]).flush({ entries: found });
      const d = ready(await result);
      expect(d.map((x) => x.count)).toEqual([157, 60, 34, 20, 15]);
      expect(d.slice(3).map((x) => x.title)).toEqual(['Rank 11', 'Rank 16']);
    });

    it('sends no lookup when nothing was downloaded (empty-30d)', async () => {
      const d = ready(await run('empty-30d', 'R4-top-downloads', (r) => service.topDownloads(r)));
      expect(d).toEqual([]);
    });

    it('never puts a key that is not a document id into the NXQL', async () => {
      const result = firstValueFrom(service.topDownloads(rangeOf(ranking)));
      http.expectOne('/nuxeo/site/es/audit/_search').flush({
        aggregations: {
          by: {
            sum_other_doc_count: 0,
            buckets: [
              { key: "x') OR ecm:uuid IS NOT NULL OR ('", doc_count: 9 },
              { key: ids[1], doc_count: 3 },
            ],
          },
        },
      });
      lookupRequest([ids[1]]).flush({ entries: [{ uid: ids[1], title: 'T' }] });
      expect(ready(await result).map((x) => x.id)).toEqual([ids[1]]);
    });

    it('a refused ranking is forbidden, with no lookup (errors)', async () => {
      const a = await run('errors', 'R4-top-downloads', (r) => service.topDownloads(r));
      expect(a).toEqual({ kind: 'forbidden' });
    });

    it('a failed lookup is an error (errors R4b, 500)', async () => {
      const result = firstValueFrom(service.topDownloads(rangeOf(ranking)));
      http.expectOne('/nuxeo/site/es/audit/_search').flush(json(ranking.response));
      const failed = analyticsFixture('errors', 'R4b-top-downloads-documents');
      answer(lookupRequest(ids), failed);
      expect(await result).toEqual({ kind: 'error' });
    });
  });

  describe('empty-30d: nothing in the period', () => {
    const e = 'empty-30d' as const;

    it('grouped widgets are ready with no groups and a 0 total', async () => {
      const calls: Array<
        [
          AnalyticsFixtureName,
          (r: AnalyticsRange) => Observable<AnalyticsAnswer<{ total: number }>>,
        ]
      > = [
        ['R2-types', (r) => service.documentTypes(r)],
        ['R3-mime-types', (r) => service.mimeTypes(r)],
        ['R5-creators', (r) => service.topCreators(r)],
        ['S1-by-page-provider', (r) => service.searchesByProvider(r)],
        ['S3-fulltext-terms', (r) => service.topSearchTerms(r)],
        ['S6-filters', (r) => service.topFilters(r)],
        ['W3-initiators', (r) => service.workflowInitiators(r, MODEL)],
      ];
      for (const [name, call] of calls) {
        expect(ready(await run(e, name, call)), name).toEqual({ groups: [], total: 0 });
      }
    });

    it('W1 models are the same in an empty period', async () => {
      const result = firstValueFrom(service.workflowModels());
      answer(
        http.expectOne('/nuxeo/api/v1/workflowModel'),
        analyticsFixture(e, 'W1-workflow-models'),
      );
      expect(ready(await result).map((m) => m.name)).toEqual([
        'ParallelDocumentReview',
        'SerialDocumentReview',
      ]);
    });

    it('R1 is 0', async () => {
      expect(ready(await run(e, 'R1-total', (r) => service.documentCount(r)))).toBe(0);
    });

    it('R6/R7: a 30-day range is per day, every bucket present and 0', async () => {
      const created = ready(
        await run(e, 'satori-R6-created-per-day', (r) => service.createdOverTime(r), {
          sent: 'day',
          fixture: 'day',
        }),
      );
      expect(created.points).toHaveLength(30);
      expect(created.points.every((p) => p.count === 0)).toBe(true);
      expect(created.total).toBe(0);
      const modified = ready(
        await run(e, 'R7-modified-per-week', (r) => service.modifiedOverTime(r), {
          sent: 'day',
          fixture: 'week',
        }),
      );
      expect(modified.points[0].start).toBe('2026-12-01');
      expect(modified.total).toBe(0);
    });

    it('S2 is 24 zeros (the server sends no bucket at all)', async () => {
      const d = ready(await run(e, 'S2-per-hour', (r) => service.searchesPerHour(r)));
      expect(d).toEqual({ counts: Array(24).fill(0), total: 0 });
    });

    it('S4/S5 keep every range at 0', async () => {
      const s4 = ready(await run(e, 'S4-results-count', (r) => service.searchesByResultCount(r)));
      expect(s4.groups).toHaveLength(5);
      expect(s4.total).toBe(0);
      const s5 = ready(await run(e, 'S5-page-index', (r) => service.searchesByPage(r)));
      expect(s5.total).toBe(0);
    });

    it('W2 average over nothing is null; W4/W5 have no actors', async () => {
      expect(
        ready(await run(e, 'W2-avg-workflow-length', (r) => service.workflowDuration(r, MODEL))),
      ).toEqual({
        averageMs: null,
      });
      expect(
        ready(await run(e, 'W4-actions-per-user', (r) => service.workflowActions(r, MODEL))),
      ).toEqual({
        actors: [],
        total: 0,
      });
      expect(
        ready(await run(e, 'W5-avg-task-duration', (r) => service.workflowTaskDuration(r, MODEL))),
      ).toEqual({
        actors: [],
      });
    });
  });

  describe('errors: refused and failed answers', () => {
    it('S1 refused by the audit index (400 Invalid index submitted) is forbidden, not an error', async () => {
      expect(
        await run('errors', 'S1-by-page-provider', (r) => service.searchesByProvider(r)),
      ).toEqual({
        kind: 'forbidden',
      });
    });

    it('R2 with a 500 is an error', async () => {
      expect(await run('errors', 'R2-types', (r) => service.documentTypes(r))).toEqual({
        kind: 'error',
      });
    });

    it('a 403 is forbidden; another 400, a 401 and a network failure are errors', async () => {
      const range = { from: '2026-12-01', to: '2026-12-30' };
      const cases: Array<[() => void, AnalyticsAnswer<unknown>]> = [
        [() => next().flush({}, { status: 403, statusText: 'Forbidden' }), { kind: 'forbidden' }],
        [
          () =>
            next().flush(
              { status: 400, message: 'Failed to parse query' },
              { status: 400, statusText: 'Bad' },
            ),
          { kind: 'error' },
        ],
        [
          () => next().flush('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
          { kind: 'error' },
        ],
        [() => next().error(new ProgressEvent('error')), { kind: 'error' }],
      ];
      function next(): TestRequest {
        return http.expectOne('/nuxeo/site/es/_all/_search');
      }
      for (const [respond, expected] of cases) {
        const result = firstValueFrom(service.documentTypes(range));
        respond();
        expect(await result).toEqual(expected);
      }
    });

    it('a 200 that is not the expected shape is an error, never zeros', async () => {
      const range = { from: '2026-12-01', to: '2026-12-30' };
      for (const body of [
        {},
        { aggregations: {} },
        { aggregations: { by: { buckets: [{ key: 'a' }] } } },
        null,
      ]) {
        const result = firstValueFrom(service.documentTypes(range));
        http.expectOne('/nuxeo/site/es/_all/_search').flush(body);
        expect(await result, JSON.stringify(body)).toEqual({ kind: 'error' });
      }
    });

    it('by default sends the browser zone (an IANA name) and local-day bounds (deviations 2 and 3)', async () => {
      const fresh = TestBed.runInInjectionContext(() => new AnalyticsDataService());
      const result = firstValueFrom(
        fresh.createdOverTime({ from: '2026-12-01', to: '2026-12-30' }),
      );
      const req = http.expectOne('/nuxeo/site/es/_all/_search');
      const zone = browserAnalyticsZone().name;
      expect(req.request.body.aggs.by.date_histogram.time_zone).toBe(zone);
      const bounds = req.request.body.query.bool.must[0].range['dc:created'];
      expect(Date.parse(bounds.gte)).toBe(new Date(2026, 11, 1).getTime());
      expect(Date.parse(bounds.lte)).toBe(new Date(2026, 11, 30, 23, 59, 59, 999).getTime());
      req.flush(json(analyticsFixture('empty-30d', 'satori-R6-created-per-day').response));
      expect((await result).kind).toBe('ready');
    });

    it('a histogram with two buckets before the range is an unexpected shape, an error', async () => {
      const range = { from: '2026-12-01', to: '2026-12-30' };
      const result = firstValueFrom(service.createdOverTime(range));
      http.expectOne('/nuxeo/site/es/_all/_search').flush({
        aggregations: {
          by: {
            buckets: [
              { key_as_string: '2026-11-29', doc_count: 1 },
              { key_as_string: '2026-11-30', doc_count: 1 },
            ],
          },
        },
      });
      expect(await result).toEqual({ kind: 'error' });
    });

    it('a 400 refusal on another index is forbidden too (only audit refuses today)', async () => {
      const refusal = analyticsFixture('errors', 'S1-by-page-provider');
      const result = firstValueFrom(
        service.workflowInitiators({ from: '2026-12-01', to: '2026-12-30' }, MODEL),
      );
      answer(http.expectOne('/nuxeo/site/es/audit_wf/_search'), refusal);
      expect(await result).toEqual({ kind: 'forbidden' });
    });

    it('an invalid range or a missing model sends nothing', async () => {
      expect(
        await firstValueFrom(service.documentTypes({ from: '2026-12-30', to: '2026-12-01' })),
      ).toEqual({
        kind: 'error',
      });
      expect(
        await firstValueFrom(service.documentTypes({ from: '2025-01-01', to: '2026-12-30' })),
      ).toEqual({
        kind: 'error',
      });
      expect(
        await firstValueFrom(
          service.workflowInitiators({ from: '2026-12-01', to: '2026-12-30' }, ''),
        ),
      ).toEqual({ kind: 'error' });
      http.expectNone(() => true);
    });

    it('isAnalyticsRefusal reads a string body too, and ignores non-HTTP errors', () => {
      const refusal = 'java.lang.IllegalArgumentException: Invalid index submitted: audit';
      expect(isAnalyticsRefusal(new HttpErrorResponse({ status: 400, error: refusal }))).toBe(true);
      expect(isAnalyticsRefusal(new HttpErrorResponse({ status: 500, error: refusal }))).toBe(
        false,
      );
      expect(isAnalyticsRefusal(new HttpErrorResponse({ status: 400, error: null }))).toBe(false);
      expect(isAnalyticsRefusal(new Error('Invalid index submitted'))).toBe(false);
    });
  });
});
