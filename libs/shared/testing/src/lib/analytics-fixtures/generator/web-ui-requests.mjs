// The OpenSearch requests behind the classic Web UI's Administration > Analytics page, as plain objects.
//
// A port of nuxeo-elements `nuxeo-aggregate-data-behavior.js` and the four `dataviz/*-data.js` elements, with the
// widget list of nuxeo-web-ui `elements/nuxeo-admin/*analytics*.js`. Two Satori-only histogram intervals (day and
// month) are labelled `satori-*`.
//
// Pure: no network, no clock, no environment. The fixtures record these requests next to the made-up responses,
// so the Analytics data service (NXSAT-946) can be checked against the exact bodies the beta server answered.

/**
 * Nest the aggregation levels Web UI builds from a widget's attributes.
 *
 * @param {object} o widget options: groupedBy, groupLimit, withDateIntervals, withRanges, metrics, dateField…
 * @param {(field: string) => string} fieldFor maps a widget field to the index field (audit adds `extended.`)
 */
function buildAggregates(o, fieldFor = (f) => f) {
  const levels = [];
  if (o.groupedBy) {
    const terms = o.groupedBy
      .split(',')
      .map((t) => ({ by: { terms: { field: fieldFor(t.trim()) } } }));
    if (o.groupLimit !== undefined && terms.length) terms[0].by.terms.size = o.groupLimit;
    levels.push(...terms);
  }
  if (o.withDateIntervals) {
    const histogram = {
      field: o.dateField,
      interval: o.withDateIntervals,
      format: o.dateFormat ?? 'yyyy-MM-dd',
      min_doc_count: 0,
      time_zone: o.timeZone,
    };
    if (!o.withoutExtendedBounds) histogram.extended_bounds = { min: o.startDate, max: o.endDate };
    levels.push({ by: { date_histogram: histogram } });
  } else if (o.withRanges) {
    const key = Object.keys(o.withRanges)[0];
    levels.push({ by: { range: { field: fieldFor(key), ranges: o.withRanges[key] } } });
  }
  if (o.metrics) {
    const parts = o.metrics.match(/[^()]+/g);
    const [op, on] = parts.length === 1 ? ['count', parts[0]] : parts;
    const field = fieldFor(on);
    levels.push(op === 'count' ? { by: { terms: { field } } } : { metrics: { [op]: { field } } });
  }
  const result = {};
  let current = result;
  for (const level of levels) {
    const key = Object.keys(level)[0];
    current.aggs = level;
    current = level[key];
  }
  return result.aggs;
}

const dateRange = (field, startDate, endDate) => ({
  range: { [field]: { gte: startDate, lte: endDate } },
});
const whereTerms = (where = {}) => Object.entries(where).map(([k, v]) => ({ term: { [k]: v } }));
const bool = (must) => ({ bool: { must } });
const extended = (field) => `extended.${field}`;

function repositoryRequest(o) {
  const dateField = o.dateField ?? 'dc:created';
  return {
    index: '_all', // nuxeo-repository-analytics.js sets index="_all"
    query: bool([...whereTerms(o.where), dateRange(dateField, o.startDate, o.endDate)]),
    aggs: buildAggregates({ ...o, dateField }),
  };
}

function auditRequest(o) {
  return {
    index: 'audit',
    query: bool([
      { term: { eventId: o.eventId } },
      dateRange('eventDate', o.startDate, o.endDate),
      ...whereTerms(o.where),
    ]),
    aggs: buildAggregates({ ...o, dateField: 'eventDate' }),
  };
}

function searchRequest(o) {
  const must = [{ term: { eventId: 'search' } }];
  if (o.pageProvider) must.push({ term: { 'extended.pageProviderName': o.pageProvider } });
  must.push(dateRange('eventDate', o.startDate, o.endDate));
  return {
    index: 'audit',
    query: bool(must),
    aggs: buildAggregates({ ...o, dateField: 'eventDate' }, extended),
  };
}

function workflowRequest(o) {
  const must = [{ term: { eventId: o.event } }, { term: { 'extended.modelName': o.workflow } }];
  must.push(dateRange('eventDate', o.startDate, o.endDate));
  return {
    index: 'audit_wf',
    query: bool(must),
    aggs: buildAggregates({ ...o, dateField: 'eventDate' }, extended),
  };
}

const RESULTS_COUNT_RANGES = [
  { key: 'no result', to: 1 },
  { key: 'less than 50', from: 1, to: 50 },
  { key: 'between 51 and 200', from: 51, to: 200 },
  { key: 'between 200 and 1000', from: 201, to: 1000 },
  { key: 'more than 1000', from: 1001 },
];
const PAGE_INDEX_RANGES = [
  { key: 'First page', from: 0, to: 1 },
  { key: 'Page 2', from: 1, to: 2 },
  { key: 'Pages 3 to 5', from: 2, to: 5 },
  { key: 'Pages 6 to 10', from: 6, to: 10 },
  { key: 'After 10 pages', from: 10 },
];

/**
 * Every widget's request, in Web UI's order, as `[name, { index, query, aggs }]`.
 *
 * @param {{ startDate: string, endDate: string }} range `YYYY-MM-DD`, as Web UI sends them
 * @param {string | undefined} workflow the workflow model name; W2–W5 are left out without one
 * @param {string} timeZone the UTC offset Web UI sends (`moment().format('Z')`), for example `+00:00`
 */
export function widgetRequests(range, workflow, timeZone) {
  const r = { ...range, timeZone };
  const list = [
    // Repository content (nuxeo-repository-analytics.js)
    ['R1-total', repositoryRequest({ ...r, metrics: 'cardinality(ecm:uuid)' })],
    ['R2-types', repositoryRequest({ ...r, groupedBy: 'ecm:primaryType', groupLimit: 10 })],
    ['R3-mime-types', repositoryRequest({ ...r, groupedBy: 'file:content.mime-type' })],
    [
      'R4-top-downloads',
      auditRequest({
        ...r,
        eventId: 'download',
        where: { 'extended.downloadReason': 'download' },
        groupedBy: 'docUUID',
        groupLimit: 10,
      }),
    ],
    ['R5-creators', repositoryRequest({ ...r, groupedBy: 'dc:creator', groupLimit: 10 })],
    [
      'R6-created-per-week',
      repositoryRequest({ ...r, withDateIntervals: 'week', dateField: 'dc:created' }),
    ],
    [
      'R7-modified-per-week',
      repositoryRequest({ ...r, withDateIntervals: 'week', dateField: 'dc:modified' }),
    ],
    // Satori only: the day and month intervals
    [
      'satori-R6-created-per-day',
      repositoryRequest({ ...r, withDateIntervals: 'day', dateField: 'dc:created' }),
    ],
    [
      'satori-R6-created-per-month',
      repositoryRequest({ ...r, withDateIntervals: 'month', dateField: 'dc:created' }),
    ],

    // Search (nuxeo-search-analytics.js)
    ['S1-by-page-provider', searchRequest({ ...r, groupedBy: 'pageProviderName' })],
    [
      'S2-per-hour',
      searchRequest({
        ...r,
        withDateIntervals: 'hour',
        withoutExtendedBounds: true,
        dateFormat: 'HH',
      }),
    ],
    [
      'S3-fulltext-terms',
      searchRequest({
        ...r,
        groupedBy: 'searchDocumentModel.properties.defaults:ecm_fulltext',
        groupLimit: 5,
      }),
    ],
    [
      'S4-results-count',
      searchRequest({ ...r, withRanges: { resultsCount: RESULTS_COUNT_RANGES } }),
    ],
    ['S5-page-index', searchRequest({ ...r, withRanges: { pageIndex: PAGE_INDEX_RANGES } })],
    ['S6-filters', searchRequest({ ...r, groupedBy: 'searchFields', groupLimit: 5 })],
  ];
  if (workflow) {
    list.push(
      [
        'W2-avg-workflow-length',
        workflowRequest({
          ...r,
          workflow,
          event: 'afterWorkflowFinish',
          metrics: 'avg(timeSinceWfStarted)',
        }),
      ],
      [
        'W3-initiators',
        workflowRequest({
          ...r,
          workflow,
          event: 'afterWorkflowStarted',
          groupedBy: 'workflowInitiator',
        }),
      ],
      [
        'W4-actions-per-user',
        workflowRequest({
          ...r,
          workflow,
          event: 'afterWorkflowTaskEnded',
          groupedBy: 'taskActor, taskName',
        }),
      ],
      [
        'W5-avg-task-duration',
        workflowRequest({
          ...r,
          workflow,
          event: 'afterWorkflowTaskEnded',
          groupedBy: 'taskActor',
          metrics: 'avg(timeSinceTaskStarted)',
        }),
      ],
    );
  }
  return list;
}
