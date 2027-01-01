/**
 * Turns the Analytics passthrough's JSON into typed numbers (NXSAT-946). Every function takes `unknown` and checks
 * the shape it reads: a response that is not the expected shape gives `null`, which the service reports as an
 * error, never as zeros.
 *
 * Totals never come from `hits.total`: on the audit index the server caps it at 10,000 (`relation: "gte"`), so a
 * total is the sum of the groups, plus `sum_other_doc_count` for a terms grouping (the groups past its size).
 *
 * Server names (users, types, terms, ids) stay values in arrays, in the server's order; nothing is used as an
 * object key.
 */

import type { AnalyticsDay, AnalyticsInterval, AnalyticsRange } from './analytics-queries';

/** One group: the server's key and how many entries it holds. */
export interface AnalyticsCount {
  readonly key: string;
  readonly count: number;
}

/** A grouped widget: the groups in the server's order, and the total of every group, shown or not. */
export interface AnalyticsGroups {
  readonly groups: readonly AnalyticsCount[];
  /** The sum of the groups plus the entries in groups past the requested size. */
  readonly total: number;
}

/** A date histogram bucket: the day it starts (the range start for the first one) and its count. */
export interface AnalyticsPoint {
  readonly start: AnalyticsDay;
  readonly count: number;
}

export interface AnalyticsSeries {
  readonly interval: AnalyticsInterval;
  readonly points: readonly AnalyticsPoint[];
  readonly total: number;
}

/** W4: the tasks one user ended, per task. */
export interface AnalyticsActorTasks {
  readonly actor: string;
  readonly count: number;
  readonly tasks: readonly AnalyticsCount[];
}

/** W5: one user's average task duration. */
export interface AnalyticsActorDuration {
  readonly actor: string;
  readonly count: number;
  /** Milliseconds; `null` when the server has no number for it. */
  readonly averageMs: number | null;
}

export interface AnalyticsWorkflowModel {
  /** The model name, sent back as `extended.modelName`. */
  readonly name: string;
  /** A message key such as `wf.serialDocumentReview.title`; translated by the tab, raw when it has none. */
  readonly title: string;
}

/** A downloaded document that still resolves, with its rank's count. */
export interface AnalyticsDownload {
  readonly id: string;
  readonly count: number;
  readonly title: string;
  readonly type: string;
  readonly path: string;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function aggregation(response: unknown, name: 'by' | 'metrics'): Json | null {
  if (!isObject(response) || !isObject(response['aggregations'])) return null;
  const agg = response['aggregations'][name];
  return isObject(agg) ? agg : null;
}

function bucketsOf(agg: Json | null): Json[] | null {
  if (!agg || !Array.isArray(agg['buckets'])) return null;
  const buckets = agg['buckets'];
  return buckets.every(isObject) ? (buckets as Json[]) : null;
}

/** Terms buckets to counts. Keys are strings (an empty one is a real group: searches with no page provider). */
function termCounts(agg: Json | null): AnalyticsGroups | null {
  const buckets = bucketsOf(agg);
  if (!buckets || !agg) return null;
  const groups: AnalyticsCount[] = [];
  for (const b of buckets) {
    const key = b['key'];
    if ((typeof key !== 'string' && typeof key !== 'number') || !isCount(b['doc_count']))
      return null;
    groups.push({ key: String(key), count: b['doc_count'] });
  }
  const other = agg['sum_other_doc_count'] ?? 0;
  if (!isCount(other)) return null;
  return { groups, total: sum(groups) + other };
}

const sum = (groups: readonly AnalyticsCount[]) => groups.reduce((n, g) => n + g.count, 0);

/** A single-number metric (`aggregations.metrics.value`). `null` value = no entries (an average over nothing). */
function metricValue(response: unknown): { value: number | null } | null {
  const agg = aggregation(response, 'metrics');
  if (!agg || !('value' in agg)) return null;
  const v = agg['value'];
  if (v === null) return { value: null };
  return typeof v === 'number' && Number.isFinite(v) ? { value: v } : null;
}

/** R1: the document count. */
export function readDocumentCount(response: unknown): number | null {
  const m = metricValue(response);
  if (!m) return null;
  return m.value === null ? 0 : m.value;
}

/** R2, R3, R4, R5, S1, S3, S6, W3: a terms grouping. */
export function readGroups(response: unknown): AnalyticsGroups | null {
  return termCounts(aggregation(response, 'by'));
}

/**
 * S4, S5: range buckets, in the order the request gave them; the total is their sum. Web UI's ranges have holes
 * (`to` is exclusive: 50, 200 and 1000 results, and page index 5, fall in none), so this total is the searches the
 * ranges hold, not every search. Don't label it as the number of searches.
 */
export function readRanges(response: unknown): AnalyticsGroups | null {
  const buckets = bucketsOf(aggregation(response, 'by'));
  if (!buckets) return null;
  const groups: AnalyticsCount[] = [];
  for (const b of buckets) {
    if (typeof b['key'] !== 'string' || !isCount(b['doc_count'])) return null;
    groups.push({ key: b['key'], count: b['doc_count'] });
  }
  return { groups, total: sum(groups) };
}

/**
 * R6, R7: a date histogram. The server starts the first bucket at the start of its week or month, which can be
 * before the range; that bucket, and only the first, is labelled from the range start instead (a second one before
 * the range is an unexpected shape). Zero buckets are kept: "no data" means
 * every count is 0, not "no buckets".
 */
export function readSeries(
  response: unknown,
  range: AnalyticsRange,
  interval: AnalyticsInterval,
): AnalyticsSeries | null {
  const buckets = bucketsOf(aggregation(response, 'by'));
  if (!buckets) return null;
  const points: AnalyticsPoint[] = [];
  for (const b of buckets) {
    const day = b['key_as_string'];
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !isCount(b['doc_count']))
      return null;
    if (day < range.from && points.length > 0) return null;
    points.push({ start: day < range.from ? range.from : day, count: b['doc_count'] });
  }
  return { interval, points, total: points.reduce((n, p) => n + p.count, 0) };
}

/**
 * S2: searches per hour of the day. The server returns one bucket per hour of the whole period, keyed `"00"` to
 * `"23"` in the requested zone; they are added up into 24 totals, as Web UI's `_aggregatePerHourOfDay` means to.
 * `counts[h]` is hour `h`. (Web UI keys its totals by the two-digit string and reads them back by number, so its
 * screen shows 0 for 00:00 to 09:00 whatever the server answered; NXSAT-949 keeps the real counts.)
 */
export function readHoursOfDay(
  response: unknown,
): { counts: readonly number[]; total: number } | null {
  const buckets = bucketsOf(aggregation(response, 'by'));
  if (!buckets) return null;
  const counts = Array.from({ length: 24 }, () => 0);
  for (const b of buckets) {
    const hour = b['key_as_string'];
    if (
      typeof hour !== 'string' ||
      !/^\d{2}$/.test(hour) ||
      Number(hour) > 23 ||
      !isCount(b['doc_count'])
    ) {
      return null;
    }
    counts[Number(hour)] += b['doc_count'];
  }
  return { counts, total: counts.reduce((n, c) => n + c, 0) };
}

/** W2: average duration of finished workflows, in milliseconds. `null` = none finished in the range. */
export function readWorkflowDuration(response: unknown): { averageMs: number | null } | null {
  const m = metricValue(response);
  return m && { averageMs: m.value };
}

/** W4: tasks ended per user, then per task. */
export function readActorTasks(response: unknown): {
  actors: readonly AnalyticsActorTasks[];
  total: number;
} | null {
  const agg = aggregation(response, 'by');
  const outer = termCounts(agg);
  const buckets = bucketsOf(agg);
  if (!outer || !buckets) return null;
  const actors: AnalyticsActorTasks[] = [];
  for (const [i, b] of buckets.entries()) {
    const inner = termCounts(isObject(b['by']) ? b['by'] : null);
    if (!inner) return null;
    actors.push({ actor: outer.groups[i].key, count: outer.groups[i].count, tasks: inner.groups });
  }
  return { actors, total: outer.total };
}

/** W5: average task duration per user. */
export function readActorDurations(response: unknown): {
  actors: readonly AnalyticsActorDuration[];
} | null {
  const agg = aggregation(response, 'by');
  const outer = termCounts(agg);
  const buckets = bucketsOf(agg);
  if (!outer || !buckets) return null;
  const actors: AnalyticsActorDuration[] = [];
  for (const [i, b] of buckets.entries()) {
    const m = metricValue({ aggregations: { metrics: b['metrics'] } });
    if (!m) return null;
    actors.push({ actor: outer.groups[i].key, count: outer.groups[i].count, averageMs: m.value });
  }
  return { actors };
}

/** W1: the workflow models (`GET /api/v1/workflowModel`). */
export function readWorkflowModels(response: unknown): readonly AnalyticsWorkflowModel[] | null {
  if (!isObject(response) || !Array.isArray(response['entries'])) return null;
  const models: AnalyticsWorkflowModel[] = [];
  for (const e of response['entries']) {
    if (!isObject(e)) return null;
    const name = e['workflowModelName'] ?? e['name'];
    if (typeof name !== 'string' || name === '') return null;
    const title = typeof e['title'] === 'string' && e['title'] !== '' ? e['title'] : name;
    models.push({ name, title });
  }
  return models;
}

/**
 * R4 + R4b: the ranked download ids joined with the documents the lookup found, in rank order. An id the lookup did
 * not return (deleted, or not readable by this user) is left out (Q23).
 */
export function joinDownloads(
  ranked: readonly AnalyticsCount[],
  lookup: unknown,
): readonly AnalyticsDownload[] | null {
  if (!isObject(lookup) || !Array.isArray(lookup['entries'])) return null;
  const found = new Map<string, Json>();
  for (const e of lookup['entries']) {
    if (isObject(e) && typeof e['uid'] === 'string') found.set(e['uid'], e);
  }
  const out: AnalyticsDownload[] = [];
  for (const { key, count } of ranked) {
    const doc = found.get(key);
    if (!doc) continue;
    const text = (k: string) => (typeof doc[k] === 'string' ? (doc[k] as string) : '');
    out.push({ id: key, count, title: text('title'), type: text('type'), path: text('path') });
  }
  return out;
}
