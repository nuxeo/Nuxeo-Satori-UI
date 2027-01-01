/**
 * What the Search tab (NXSAT-949) draws from 946's answers: labels, the hidden filters, and the first rows left.
 * Pure functions, so every rule is tested without a page. Numbers are passed through unchanged: the counts shown
 * are the counts the server gave for Web UI's query.
 */

import type { AnalyticsCount } from '../../analytics-data/analytics-answers';

/** A label and a count: a chart datum or a ranked-list row. */
export interface SearchWidgetRow {
  readonly label: string;
  readonly value: number;
}

/**
 * The translated text of a catalogue key, or `null` when the catalogue has none (so the caller shows the raw id).
 * The manifest's `labels` are part of the catalogue, so a customer can relabel any of these keys.
 */
export type SearchLabelLookup = (key: string) => string | null;

/** The key of the label for searches logged with no page provider name (Q24). */
export const OTHER_SEARCHES_KEY = 'admin.analytics.search.other-searches';

/**
 * S1: searches per type of search (page provider). The group with the empty key is "Other searches"; the other
 * names stay as the server logged them, as Web UI shows them.
 */
export function searchTypeRows(
  groups: readonly AnalyticsCount[],
  lookup: SearchLabelLookup,
): readonly SearchWidgetRow[] {
  const other = lookup(OTHER_SEARCHES_KEY) ?? OTHER_SEARCHES_KEY;
  return groups.map((g) => ({ label: g.key.trim() === '' ? other : g.key, value: g.count }));
}

/** S2: the 24 hours, labelled `00:00` to `23:00` (`counts[h]` is hour `h` in the browser's zone). */
export function hourRows(counts: readonly number[]): readonly SearchWidgetRow[] {
  return Array.from({ length: 24 }, (_, h) => ({
    label: `${String(h).padStart(2, '0')}:00`,
    value: counts[h] ?? 0,
  }));
}

/** S3: the search terms, as typed (Q10: raw, the page is administrators only). */
export function termRows(groups: readonly AnalyticsCount[]): readonly SearchWidgetRow[] {
  return groups.map((g) => ({ label: g.key, value: g.count }));
}

/** Web UI's S4 range keys (`RESULT_COUNT_RANGES`) and the catalogue key of each one's label. */
export const RESULT_RANGE_LABEL_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'no result': 'admin.analytics.search.results-range.none',
  'less than 50': 'admin.analytics.search.results-range.under-50',
  'between 51 and 200': 'admin.analytics.search.results-range.from-51-to-200',
  'between 200 and 1000': 'admin.analytics.search.results-range.from-200-to-1000',
  'more than 1000': 'admin.analytics.search.results-range.over-1000',
});

/** Web UI's S5 range keys (`PAGE_INDEX_RANGES`) and the catalogue key of each one's label. */
export const PAGE_RANGE_LABEL_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'First page': 'admin.analytics.search.page-range.first',
  'Page 2': 'admin.analytics.search.page-range.second',
  'Pages 3 to 5': 'admin.analytics.search.page-range.from-3-to-5',
  'Pages 6 to 10': 'admin.analytics.search.page-range.from-6-to-10',
  'After 10 pages': 'admin.analytics.search.page-range.after-10',
});

/**
 * S4, S5: the range groups in the order the request gave them, each with its translated label (Web UI's wording).
 * A key with no label is shown as the server returned it.
 */
export function rangeRows(
  groups: readonly AnalyticsCount[],
  labelKeys: Readonly<Record<string, string>>,
  lookup: SearchLabelLookup,
): readonly SearchWidgetRow[] {
  return groups.map((g) => {
    const key = Object.hasOwn(labelKeys, g.key) ? labelKeys[g.key] : null;
    return { label: (key && lookup(key)) || g.key, value: g.count };
  });
}

// ── S6: filters ────────────────────────────────────────────────────────────────────────────────

/** How many filters the widget shows, once the hidden ones are left out (Q25). */
export const SHOWN_FILTERS = 5;

/** The manifest preset that holds the Search tab's settings (`presets["analytics.search"]`). */
export const SEARCH_ANALYTICS_PRESET = 'analytics.search';

/**
 * The filters hidden when no configuration package says otherwise (Q25): every field of the `saved` schema (the
 * saved search's own state: the page number, the query it stores) and the trashed flag the search forms send.
 */
export const PACKAGED_HIDDEN_FILTERS: readonly string[] = Object.freeze([
  'saved:*',
  '*:ecm_trashed',
]);

/** A pattern longer than this is dropped: no filter id is anywhere near it. */
const MAX_PATTERN_LENGTH = 200;

/**
 * The hidden-filter patterns in force: `presets["analytics.search"].hiddenFilters` from the manifest, when a package
 * set it to a list, **replacing** ours (`[]` hides nothing). Entries that are not text, blank, or too long are
 * dropped. Anything other than a list leaves ours in force.
 */
export function hiddenFilterPatterns(
  presets: Readonly<Record<string, unknown>>,
): readonly string[] {
  const preset = Object.hasOwn(presets, SEARCH_ANALYTICS_PRESET)
    ? presets[SEARCH_ANALYTICS_PRESET]
    : undefined;
  if (typeof preset !== 'object' || preset === null || Array.isArray(preset)) {
    return PACKAGED_HIDDEN_FILTERS;
  }
  const list = (preset as Record<string, unknown>)['hiddenFilters'];
  if (!Array.isArray(list)) return PACKAGED_HIDDEN_FILTERS;
  return list
    .filter((p): p is string => typeof p === 'string')
    .map((p) => p.trim())
    .filter((p) => p !== '' && p.length <= MAX_PATTERN_LENGTH);
}

/**
 * Whether a filter id is hidden. A pattern matches the whole id, case-sensitive; `*` stands for any characters,
 * so `saved:*` is every field of the `saved` schema and `*:ecm_trashed` that field in every schema.
 */
export function isHiddenFilter(id: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    const parts = pattern.split('*');
    if (parts.length === 1) return id === pattern;
    // Anchored at both ends, each literal part found in order: no regular expression, so no pattern can be slow.
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (!id.startsWith(first) || id.length < first.length + last.length || !id.endsWith(last)) {
      return false;
    }
    let at = first.length;
    const end = id.length - last.length;
    for (const part of parts.slice(1, -1)) {
      const found = id.indexOf(part, at);
      if (found === -1 || found + part.length > end) return false;
      at = found + part.length;
    }
    return true;
  });
}

const FIELD_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * The readable name of a filter id (`<schema>:<field>`): the catalogue's `admin.analytics.search.filter.<field>`,
 * where a trailing `_agg` is dropped (the search forms' aggregate fields, `dc_creator_agg`, are the same filter as
 * `dc_creator`). `null` when the catalogue has none, so the caller shows the id.
 */
export function filterLabel(id: string, lookup: SearchLabelLookup): string | null {
  const field = id.slice(id.lastIndexOf(':') + 1).replace(/_agg$/, '');
  if (!FIELD_NAME.test(field)) return null;
  return lookup(`admin.analytics.search.filter.${field}`);
}

/**
 * S6: the first `SHOWN_FILTERS` filters that are not hidden, in the server's order, with readable names. Two rows
 * that would read the same (`defaults:dc_creator` and `advanced:dc_creator`) get the id in brackets, so they can be
 * told apart. The counts are the server's: hiding never moves a count to another row.
 */
export function filterRows(
  groups: readonly AnalyticsCount[],
  hidden: readonly string[],
  lookup: SearchLabelLookup,
): readonly SearchWidgetRow[] {
  const shown = groups.filter((g) => !isHiddenFilter(g.key, hidden)).slice(0, SHOWN_FILTERS);
  const labels = shown.map((g) => filterLabel(g.key, lookup) ?? g.key);
  return shown.map((g, i) => {
    const repeated = labels.filter((l) => l === labels[i]).length > 1;
    return {
      label: repeated && labels[i] !== g.key ? `${labels[i]} (${g.key})` : labels[i],
      value: g.count,
    };
  });
}
