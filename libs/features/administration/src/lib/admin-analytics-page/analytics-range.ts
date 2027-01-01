/**
 * The Analytics date range, as calendar days in the browser's time zone (NXSAT-947; user decisions Q7, Q18b).
 *
 * The day and range types, the 12-month limit, day parsing and the 12-month rule itself come from the data service's
 * `analytics-data/analytics-queries.ts` (NXSAT-946), so the page and the service cannot disagree about which ranges
 * are allowed. They are re-exported here for the page's own files. This file adds what only the page needs: the four
 * choices, the presets, and which of the page's messages a refused custom range gets.
 *
 * The presets count back the way Web UI's Analytics does (`moment().subtract(1, 'month')` to today, both days
 * included): Last 7 days is today minus 7 days to today, Last 12 months today minus 12 months to today, the longest
 * range there is.
 */

import {
  ANALYTICS_MAX_MONTHS,
  isValidAnalyticsRange,
  parseAnalyticsDay,
  type AnalyticsDay,
  type AnalyticsRange,
} from '../analytics-data/analytics-queries';

export { ANALYTICS_MAX_MONTHS, parseAnalyticsDay, type AnalyticsDay, type AnalyticsRange };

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

/** Why a custom range cannot be used, or `null` when it can. */
export type AnalyticsRangeProblem = 'missing' | 'order' | 'future' | 'too-long';

export function isAnalyticsRangeChoice(value: unknown): value is AnalyticsRangeChoice {
  return (
    typeof value === 'string' && (ANALYTICS_RANGE_CHOICES as readonly string[]).includes(value)
  );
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
 * Why a custom From / To pair cannot be used: a day missing or not real, To after `today`, From after To, or more
 * than 12 calendar months. The last is the data service's own `isValidAnalyticsRange` (To minus 12 months is the
 * earliest From), so a range the page accepts is one the service sends.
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
  if (!isValidAnalyticsRange({ from: f, to: t })) return 'too-long';
  return null;
}

function formatDay(y: number, m: number, d: number): AnalyticsDay {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
