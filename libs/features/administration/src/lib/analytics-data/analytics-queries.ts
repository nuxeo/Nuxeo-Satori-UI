/**
 * The Administration > Analytics requests (NXSAT-946): a typed port of the classic Web UI's request builder
 * (`nuxeo-elements/dataviz/nuxeo-aggregate-data-behavior.js` and the `*-data.js` elements, as used by
 * `nuxeo-web-ui/elements/nuxeo-admin/*analytics*.js`), so both UIs send the same query to the same
 * `/nuxeo/site/es/<index>/_search` passthrough. For a browser on UTC both show the same totals; elsewhere Satori
 * reads the days in the browser's zone (product decision), so a total can differ by the hours between the zones.
 *
 * Satori departs from Web UI's request in five ways only:
 *
 * 1. `size: 0`: aggregations only. Web UI sends no `size` and so also downloads 10 raw index records per call.
 *    (The fixtures record Web UI's request with `size: 0` already added; the spec checks it on every body.)
 * 2. The range is two instants in the browser's zone, the first millisecond of the first day and the last
 *    millisecond of the last day. Web UI sends bare dates, which the server reads as whole UTC days (a bare `lte`
 *    date rounds up to the end of that day: checked on a local OpenSearch 1 Nuxeo, 2026-12-30). So only the
 *    zone changes, not which days are included.
 * 3. `time_zone` is the browser's IANA zone (daylight-saving correct over 12 months), not a fixed UTC offset.
 * 4. Top downloads ask for 20 groups (Web UI 10), so enough still resolve to a document after deleted or unreadable
 *    ones are skipped. Filters ask for 15 (Web UI 5), so enough are left once internal fields are hidden.
 * 5. The created / modified histograms use a day, week or month interval picked from the range; Web UI always
 *    uses week.
 *
 * The service spec checks 1, 4 and 5 directly, then undoes 2, 4 and 5 and compares the body with the fixture's
 * recorded request, so any other difference fails. 3 is checked on the service's default zone.
 *
 * Every value in a body comes from the range, the zone or a workflow model name, and goes into JSON, never into a
 * string another parser reads. Nothing here sends a request.
 */

/** A calendar day, `YYYY-MM-DD`, in the browser's time zone. */
export type AnalyticsDay = string;

/** The selected period: both days included, in the browser's time zone. */
export interface AnalyticsRange {
  readonly from: AnalyticsDay;
  readonly to: AnalyticsDay;
}

/** The longest range (user decision, 2026-12-30): 12 calendar months. */
export const ANALYTICS_MAX_MONTHS = 12;

/** The time zone the days are read in. The browser's own in the app; a fixed one in specs. */
export interface AnalyticsZone {
  /** Sent as `time_zone`: an IANA zone such as `Europe/Paris`, or an offset such as `+00:00`. */
  readonly name: string;
  /** The first millisecond of `day` in this zone, as ISO-8601 with its offset. */
  dayStart(day: AnalyticsDay): string;
  /** The last millisecond of `day` in this zone, as ISO-8601 with its offset. */
  dayEnd(day: AnalyticsDay): string;
}

export type AnalyticsInterval = 'day' | 'week' | 'month';

/** One `_search` call: the index after `/site/es/`, and the JSON body. */
export interface AnalyticsSearchRequest {
  readonly index: '_all' | 'audit' | 'audit_wf';
  readonly body: AnalyticsSearchBody;
}

export interface AnalyticsSearchBody {
  readonly size: 0;
  readonly query: { readonly bool: { readonly must: readonly AnalyticsClause[] } };
  readonly aggs: AnalyticsAggregations;
}

export type AnalyticsClause =
  | { readonly term: Readonly<Record<string, string>> }
  | { readonly range: Readonly<Record<string, { readonly gte: string; readonly lte: string }>> };

/** A single-number aggregation. `value_count` only for R0, the range-free total, which Web UI has no query for. */
export type AnalyticsMetric = 'avg' | 'cardinality' | 'value_count';

/** The aggregation tree. Web UI names a grouping level `by` and a single-number level `metrics`. */
export type AnalyticsAggregations =
  | { readonly by: AnalyticsBucketAggregation }
  | { readonly metrics: Readonly<Partial<Record<AnalyticsMetric, { readonly field: string }>>> };

export type AnalyticsBucketAggregation = (
  | { readonly terms: { readonly field: string; readonly size?: number } }
  | { readonly date_histogram: AnalyticsDateHistogram }
  | { readonly range: { readonly field: string; readonly ranges: readonly AnalyticsRangeBucket[] } }
) & { readonly aggs?: AnalyticsAggregations };

export interface AnalyticsDateHistogram {
  readonly field: string;
  readonly interval: AnalyticsInterval | 'hour';
  readonly format: string;
  readonly min_doc_count: 0;
  readonly time_zone: string;
  readonly extended_bounds?: { readonly min: AnalyticsDay; readonly max: AnalyticsDay };
}

export interface AnalyticsRangeBucket {
  readonly key: string;
  readonly from?: number;
  readonly to?: number;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` to `[year, month (1-12), day]`, or `null` when it is not a real calendar day. */
export function parseAnalyticsDay(day: unknown): readonly [number, number, number] | null {
  if (typeof day !== 'string') return null;
  const m = DAY.exec(day);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return [y, mo, d];
}

/**
 * Whether `range` can be sent: two real days, `from` not after `to`, and at most 12 calendar months apart
 * (`to` minus 12 months is the earliest `from`). The page validates the same before it asks; this is the backstop,
 * so an invalid range never reaches the server.
 */
export function isValidAnalyticsRange(range: AnalyticsRange | null | undefined): boolean {
  if (!range) return false;
  const from = parseAnalyticsDay(range.from);
  const to = parseAnalyticsDay(range.to);
  if (!from || !to || range.from > range.to) return false;
  const earliest = addMonths(to, -ANALYTICS_MAX_MONTHS);
  return range.from >= earliest;
}

/** Days in the range, both ends included. Assumes a valid range. */
export function analyticsRangeDays(range: AnalyticsRange): number {
  const [fy, fm, fd] = parseAnalyticsDay(range.from) ?? [0, 1, 1];
  const [ty, tm, td] = parseAnalyticsDay(range.to) ?? [0, 1, 1];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1;
}

/**
 * The line-chart interval for a range (Q18a): per day up to 31 days (the 7- and 30-day choices), per week up to
 * 3 calendar months, per month above (the 12-month choice and long custom ranges).
 */
export function analyticsInterval(range: AnalyticsRange): AnalyticsInterval {
  if (analyticsRangeDays(range) <= 31) return 'day';
  const to = parseAnalyticsDay(range.to);
  if (to && range.from >= addMonths(to, -3)) return 'week';
  return 'month';
}

/**
 * `day` moved by calendar months, clamped to the month's last day: 31 March minus 1 month is 28 or 29 February, not
 * 3 March. The one copy of the month arithmetic: the 12-month rule above and the page's presets both use it.
 */
export function addAnalyticsMonths(day: AnalyticsDay, months: number): AnalyticsDay {
  return addMonths(parseAnalyticsDay(day) ?? [1970, 1, 1], months);
}

function addMonths([y, m, d]: readonly [number, number, number], months: number): AnalyticsDay {
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return formatAnalyticsDay(year, month + 1, Math.min(d, last));
}

/** A year, month (1-12) and day as `YYYY-MM-DD`. */
export function formatAnalyticsDay(y: number, m: number, d: number): AnalyticsDay {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatOffset(minutesEast: number): string {
  const sign = minutesEast >= 0 ? '+' : '-';
  const a = Math.abs(minutesEast);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** A local instant as the browser's `Date` sees it: its own wall-clock time and that moment's offset. */
function formatLocal(t: Date): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const time = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}.${pad(t.getMilliseconds(), 3)}`;
  return `${formatAnalyticsDay(t.getFullYear(), t.getMonth() + 1, t.getDate())}T${time}${formatOffset(-t.getTimezoneOffset())}`;
}

/**
 * The first instant of a local day: midnight, or the first time that exists when the day starts in a
 * daylight-saving gap (`Date` moves a skipped time forward).
 */
function localDayStart(day: AnalyticsDay): Date {
  const [y, m, d] = parseAnalyticsDay(day) ?? [1970, 1, 1];
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function localInstant(day: AnalyticsDay, end: boolean): string {
  if (!end) return formatLocal(localDayStart(day));
  // The last instant is one millisecond before the next day starts, not a built 23:59:59.999: that time is
  // skipped when the clocks go forward in the last hour (America/Nuuk, 28 March 2026), and happens twice when they
  // go back (America/Santiago, 4 April 2026), where `Date` picks the first and drops the repeated hour.
  const [y, m, d] = parseAnalyticsDay(day) ?? [1970, 1, 1];
  const next = new Date(y, m - 1, d + 1, 0, 0, 0, 0);
  return formatLocal(new Date(next.getTime() - 1));
}

/** The browser's own zone: what `Intl` reports, with the offsets the browser's `Date` applies. */
export function browserAnalyticsZone(): AnalyticsZone {
  let name = '';
  try {
    name = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    // ICU reports `Etc/Unknown` when it cannot tell the zone (an empty `TZ`); the server would reject it.
    if (name === 'Etc/Unknown') name = '';
  } catch {
    name = '';
  }
  return {
    // Without an IANA name (rare), fall back to today's offset, as Web UI sends it.
    name: name || formatOffset(-new Date().getTimezoneOffset()),
    dayStart: (day) => localInstant(day, false),
    dayEnd: (day) => localInstant(day, true),
  };
}

/** UTC, for specs and for comparing with Web UI's own (UTC) days. */
export const UTC_ANALYTICS_ZONE: AnalyticsZone = {
  name: '+00:00',
  dayStart: (day) => `${day}T00:00:00.000+00:00`,
  dayEnd: (day) => `${day}T23:59:59.999+00:00`,
};

// ---------------------------------------------------------------------------------------------------------------
// The builder: Web UI's `groupedBy` / `groupLimit` / `withDateIntervals` / `withRanges` / `metrics` properties.

interface Aggregate {
  readonly groupedBy?: readonly string[];
  readonly groupLimit?: number;
  readonly histogram?: Omit<AnalyticsDateHistogram, 'min_doc_count' | 'time_zone' | 'format'> & {
    readonly format?: string;
  };
  readonly ranges?: { readonly field: string; readonly ranges: readonly AnalyticsRangeBucket[] };
  readonly metric?: { readonly op: AnalyticsMetric; readonly field: string };
}

function aggregations(o: Aggregate, zone: AnalyticsZone): AnalyticsAggregations {
  const levels: AnalyticsAggregations[] = [];
  (o.groupedBy ?? []).forEach((field, i) => {
    const size = i === 0 ? o.groupLimit : undefined;
    levels.push({ by: { terms: size === undefined ? { field } : { field, size } } });
  });
  if (o.histogram) {
    const { format, ...rest } = o.histogram;
    levels.push({
      by: {
        date_histogram: {
          field: rest.field,
          interval: rest.interval,
          format: format ?? 'yyyy-MM-dd',
          min_doc_count: 0,
          time_zone: zone.name,
          ...(rest.extended_bounds ? { extended_bounds: rest.extended_bounds } : {}),
        },
      },
    });
  } else if (o.ranges) {
    levels.push({ by: { range: o.ranges } });
  }
  if (o.metric)
    levels.push({ metrics: { [o.metric.op]: { field: o.metric.field } } } as AnalyticsAggregations);
  // Nest each level inside the previous one's `aggs`, as Web UI's builder does.
  return levels.reduceRight<AnalyticsAggregations | undefined>((inner, level) => {
    if (!inner) return level;
    const by = (level as { by: AnalyticsBucketAggregation }).by;
    return { by: { ...by, aggs: inner } as AnalyticsBucketAggregation };
  }, undefined) as AnalyticsAggregations;
}

function dateRange(field: string, range: AnalyticsRange, zone: AnalyticsZone): AnalyticsClause {
  return { range: { [field]: { gte: zone.dayStart(range.from), lte: zone.dayEnd(range.to) } } };
}

const term = (field: string, value: string): AnalyticsClause => ({ term: { [field]: value } });

function search(
  index: AnalyticsSearchRequest['index'],
  must: readonly AnalyticsClause[],
  aggs: AnalyticsAggregations,
): AnalyticsSearchRequest {
  return { index, body: { size: 0, query: { bool: { must } }, aggs } };
}

/** Repository content (`nuxeo-repository-analytics.js`, index `_all`), filtered on `dc:created` unless told otherwise. */
function repository(
  range: AnalyticsRange,
  zone: AnalyticsZone,
  o: Aggregate,
  dateField = 'dc:created',
): AnalyticsSearchRequest {
  return search('_all', [dateRange(dateField, range, zone)], aggregations(o, zone));
}

/** Search history (`nuxeo-search-analytics.js`, index `audit`, `eventId = search`); fields under `extended.`. */
function searches(
  range: AnalyticsRange,
  zone: AnalyticsZone,
  o: Aggregate,
): AnalyticsSearchRequest {
  return search(
    'audit',
    [term('eventId', 'search'), dateRange('eventDate', range, zone)],
    aggregations(o, zone),
  );
}

/** Workflow history (`nuxeo-workflow-analytics.js`, index `audit_wf`), one model at a time. */
function workflow(
  range: AnalyticsRange,
  zone: AnalyticsZone,
  model: string,
  event: string,
  o: Aggregate,
): AnalyticsSearchRequest {
  return search(
    'audit_wf',
    [
      term('eventId', event),
      term('extended.modelName', model),
      dateRange('eventDate', range, zone),
    ],
    aggregations(o, zone),
  );
}

/** Top downloads ask for this many groups, so 5 can still be shown after missing documents are skipped (Q23). */
export const TOP_DOWNLOADS_GROUPS = 20;
/** Filters ask for this many groups, so 5 are left once internal fields are hidden (Q25). */
export const FILTER_GROUPS = 15;

/** Web UI's result-count ranges (S4), keys and bounds as it sends them. */
export const RESULT_COUNT_RANGES: readonly AnalyticsRangeBucket[] = [
  { key: 'no result', to: 1 },
  { key: 'less than 50', from: 1, to: 50 },
  { key: 'between 51 and 200', from: 51, to: 200 },
  { key: 'between 200 and 1000', from: 201, to: 1000 },
  { key: 'more than 1000', from: 1001 },
];

/** Web UI's page-index ranges (S5), keys and bounds as it sends them. */
export const PAGE_INDEX_RANGES: readonly AnalyticsRangeBucket[] = [
  { key: 'First page', from: 0, to: 1 },
  { key: 'Page 2', from: 1, to: 2 },
  { key: 'Pages 3 to 5', from: 2, to: 5 },
  { key: 'Pages 6 to 10', from: 6, to: 10 },
  { key: 'After 10 pages', from: 10 },
];

/** One builder per widget. The ids are NXSAT-925's (R repository, S search, W workflow). */
export const analyticsQueries = {
  /**
   * R0: every document in the repository index, whatever the range (NXSAT-948, user decision 2027-01-02: the
   * Documents card shows this total and R1 under it). **Not a Web UI query**: Web UI's Documents card is R1 only. So
   * no date filter, and `value_count`, exact, where R1's `cardinality` (Web UI's) is an estimate past 3,000.
   */
  documentTotal: (): AnalyticsSearchRequest =>
    search('_all', [], { metrics: { value_count: { field: 'ecm:uuid' } } }),
  /** R1: documents created in the range (`cardinality(ecm:uuid)`). */
  documentCount: (r: AnalyticsRange, z: AnalyticsZone) =>
    repository(r, z, { metric: { op: 'cardinality', field: 'ecm:uuid' } }),
  /** R2: the 10 most common document types. */
  documentTypes: (r: AnalyticsRange, z: AnalyticsZone) =>
    repository(r, z, { groupedBy: ['ecm:primaryType'], groupLimit: 10 }),
  /** R3: files by MIME type (the server's default 10 groups, as Web UI). */
  mimeTypes: (r: AnalyticsRange, z: AnalyticsZone) =>
    repository(r, z, { groupedBy: ['file:content.mime-type'] }),
  /** R4: the most downloaded document ids (real downloads, not renditions such as thumbnails). */
  topDownloads: (r: AnalyticsRange, z: AnalyticsZone) =>
    search(
      'audit',
      [
        term('eventId', 'download'),
        dateRange('eventDate', r, z),
        term('extended.downloadReason', 'download'),
      ],
      aggregations({ groupedBy: ['docUUID'], groupLimit: TOP_DOWNLOADS_GROUPS }, z),
    ),
  /** R5: the 10 users who created the most documents. */
  topCreators: (r: AnalyticsRange, z: AnalyticsZone) =>
    repository(r, z, { groupedBy: ['dc:creator'], groupLimit: 10 }),
  /** R6: documents created per day, week or month. */
  createdOverTime: (r: AnalyticsRange, z: AnalyticsZone, interval = analyticsInterval(r)) =>
    repository(r, z, {
      histogram: { field: 'dc:created', interval, extended_bounds: { min: r.from, max: r.to } },
    }),
  /** R7: documents modified per day, week or month (filtered on `dc:modified`). */
  modifiedOverTime: (r: AnalyticsRange, z: AnalyticsZone, interval = analyticsInterval(r)) =>
    repository(
      r,
      z,
      {
        histogram: { field: 'dc:modified', interval, extended_bounds: { min: r.from, max: r.to } },
      },
      'dc:modified',
    ),
  /** S1: searches per page provider. */
  searchesByProvider: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, { groupedBy: ['extended.pageProviderName'] }),
  /** S2: searches per hour, one bucket per hour of the period (folded into 24 by the answer). */
  searchesPerHour: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, { histogram: { field: 'eventDate', interval: 'hour', format: 'HH' } }),
  /** S3: the 5 most searched full-text terms. */
  topSearchTerms: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, {
      groupedBy: ['extended.searchDocumentModel.properties.defaults:ecm_fulltext'],
      groupLimit: 5,
    }),
  /** S4: searches by number of results. */
  searchesByResultCount: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, { ranges: { field: 'extended.resultsCount', ranges: RESULT_COUNT_RANGES } }),
  /** S5: searches by the page of results shown. */
  searchesByPage: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, { ranges: { field: 'extended.pageIndex', ranges: PAGE_INDEX_RANGES } }),
  /** S6: the most used search filters. */
  topFilters: (r: AnalyticsRange, z: AnalyticsZone) =>
    searches(r, z, { groupedBy: ['extended.searchFields'], groupLimit: FILTER_GROUPS }),
  /** W2: average duration of the finished workflows of one model, in milliseconds. */
  workflowDuration: (r: AnalyticsRange, z: AnalyticsZone, model: string) =>
    workflow(r, z, model, 'afterWorkflowFinish', {
      metric: { op: 'avg', field: 'extended.timeSinceWfStarted' },
    }),
  /** W3: who started workflows of one model. */
  workflowInitiators: (r: AnalyticsRange, z: AnalyticsZone, model: string) =>
    workflow(r, z, model, 'afterWorkflowStarted', { groupedBy: ['extended.workflowInitiator'] }),
  /** W4: tasks ended per user, then per task. */
  workflowActions: (r: AnalyticsRange, z: AnalyticsZone, model: string) =>
    workflow(r, z, model, 'afterWorkflowTaskEnded', {
      groupedBy: ['extended.taskActor', 'extended.taskName'],
    }),
  /** W5: average task duration per user, in milliseconds. */
  workflowTaskDuration: (r: AnalyticsRange, z: AnalyticsZone, model: string) =>
    workflow(r, z, model, 'afterWorkflowTaskEnded', {
      groupedBy: ['extended.taskActor'],
      metric: { op: 'avg', field: 'extended.timeSinceTaskStarted' },
    }),
} as const;

// Letters, digits and dashes: a UUID, and also the other id types a repository can use (a `sequence` id is
// digits), with no character that could end the NXQL string literal.
const DOCUMENT_ID = /^[0-9A-Za-z-]{1,64}$/;

/** Whether `id` is a document id that may go into the title lookup's NXQL. */
export function isDocumentId(id: unknown): id is string {
  return typeof id === 'string' && DOCUMENT_ID.test(id);
}

/**
 * R4b: Web UI's title lookup for the downloaded ids. Only ids that pass `isDocumentId` are given; they hold
 * nothing but letters, digits and dashes, so no quote can reach the query.
 */
export function topDownloadsLookupQuery(ids: readonly string[]): string {
  return `SELECT * FROM Document WHERE ecm:uuid IN (${ids.map((id) => `'${id}'`).join(',')})`;
}
