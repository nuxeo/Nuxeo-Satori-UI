/**
 * The Analytics date range, as calendar days in the browser's time zone (NXSAT-947; user decisions Q7, Q18b).
 *
 * `AnalyticsRange` has the same shape as the data service's (NXSAT-946, `analytics-data/analytics-queries.ts`), and
 * `customRangeProblem` applies the same 12-month rule as its `isValidAnalyticsRange`, so the service reads the page's
 * range as it is. The two were built in parallel; once both are merged, one copy goes.
 *
 * The presets count back the way Web UI's Analytics does (`moment().subtract(1, 'month')` to today, both days
 * included): Last 7 days is today minus 7 days to today, Last 12 months today minus 12 months to today, the longest
 * range there is.
 */

/** A calendar day, `YYYY-MM-DD`, in the browser's time zone. */
export type AnalyticsDay = string;

/** The selected period: both days included, in the browser's time zone. */
export interface AnalyticsRange {
  readonly from: AnalyticsDay;
  readonly to: AnalyticsDay;
}

/** What the Date range select offers (Q18b: these four only). */
export type AnalyticsRangeChoice = '7d' | '30d' | '12m' | 'custom';

export const ANALYTICS_RANGE_CHOICES: readonly AnalyticsRangeChoice[] = [
  '7d',
  '30d',
  '12m',
  'custom',
];

/** The range a page opens with when the address names none. */
export const DEFAULT_ANALYTICS_RANGE_CHOICE: AnalyticsRangeChoice = '30d';

/** The longest range (user decision, 2026-12-30): 12 calendar months. */
export const ANALYTICS_MAX_MONTHS = 12;

/** Why a custom range cannot be used, or `null` when it can. */
export type AnalyticsRangeProblem = 'missing' | 'order' | 'future' | 'too-long';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isAnalyticsRangeChoice(value: unknown): value is AnalyticsRangeChoice {
  return (
    typeof value === 'string' && (ANALYTICS_RANGE_CHOICES as readonly string[]).includes(value)
  );
}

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

/** The calendar day `date` falls on in the browser's time zone. */
export function analyticsDayOf(date: Date): AnalyticsDay {
  return formatDay(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Today, in the browser's time zone. */
export function analyticsToday(now: Date = new Date()): AnalyticsDay {
  return analyticsDayOf(now);
}

/** Local midnight of `day`, for a date field; `null` when `day` is not a real day. */
export function analyticsDayToDate(day: AnalyticsDay | null | undefined): Date | null {
  const parts = parseAnalyticsDay(day);
  if (!parts) return null;
  const [y, m, d] = parts;
  const date = new Date(y, m - 1, d);
  // `new Date(y, …)` maps years 0-99 to 1900-1999.
  date.setFullYear(y);
  return date;
}

/** `day` moved by whole calendar days. Assumes a real day. */
export function addAnalyticsDays(day: AnalyticsDay, days: number): AnalyticsDay {
  const [y, m, d] = parseAnalyticsDay(day) ?? [1970, 1, 1];
  const moved = new Date(Date.UTC(y, m - 1, d + days));
  return formatDay(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate());
}

/** `day` moved by calendar months, clamped to the month's last day (31 March minus 1 month is 28/29 February). */
export function addAnalyticsMonths(day: AnalyticsDay, months: number): AnalyticsDay {
  const [y, m, d] = parseAnalyticsDay(day) ?? [1970, 1, 1];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return formatDay(year, month + 1, Math.min(d, last));
}

/** The range a preset covers, ending `today`. */
export function presetAnalyticsRange(
  choice: Exclude<AnalyticsRangeChoice, 'custom'>,
  today: AnalyticsDay,
): AnalyticsRange {
  switch (choice) {
    case '7d':
      return { from: addAnalyticsDays(today, -7), to: today };
    case '30d':
      return { from: addAnalyticsDays(today, -30), to: today };
    case '12m':
      return { from: addAnalyticsMonths(today, -ANALYTICS_MAX_MONTHS), to: today };
  }
}

/**
 * Why a custom From / To pair cannot be used: a day missing or not real, From after To, To after `today`, or more
 * than 12 calendar months (To minus 12 months is the earliest From, as NXSAT-946 checks it).
 */
export function customRangeProblem(
  from: AnalyticsDay | null | undefined,
  to: AnalyticsDay | null | undefined,
  today: AnalyticsDay,
): AnalyticsRangeProblem | null {
  if (!parseAnalyticsDay(from) || !parseAnalyticsDay(to)) return 'missing';
  const f = from as AnalyticsDay;
  const t = to as AnalyticsDay;
  if (t > today) return 'future';
  if (f > t) return 'order';
  if (f < addAnalyticsMonths(t, -ANALYTICS_MAX_MONTHS)) return 'too-long';
  return null;
}

function formatDay(y: number, m: number, d: number): AnalyticsDay {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
