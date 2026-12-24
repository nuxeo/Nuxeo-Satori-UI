/** The control a column's filter box shows. */
export type NxsColumnFilterKind = 'text' | 'options' | 'date-range';

/** One choice in a checkbox-list filter. `value` is what the host filters by, `label` what shows. */
export interface NxsColumnFilterOption {
  readonly value: string;
  /** Already translated. */
  readonly label: string;
}

/** A date range as ISO calendar days (`2026-12-24`). Either end may be `null`: open on that side. */
export interface NxsDateRangeFilterValue {
  readonly from: string | null;
  readonly to: string | null;
}

/**
 * What a filter holds: the text, the chosen option values, or a date range. The table never reads
 * it; it hands it back to the host, which turns it into whatever its endpoint takes.
 */
export type NxsColumnFilterValue = string | readonly string[] | NxsDateRangeFilterValue;

/** One filter a column header offers. A column may offer more than one (the name's header also has Type). */
export interface NxsColumnFilterDefinition {
  /** The filter's own key: what the filters map is keyed by and what `loadFilterOptions` is asked for. */
  readonly key: string;
  readonly kind: NxsColumnFilterKind;
  /** The box's title, already translated. */
  readonly title: string;
  /** The text field's label, already translated. Text filters only. */
  readonly fieldLabel?: string;
  /**
   * A word beside the funnel, already translated ("Type"). Without it the header shows the funnel
   * alone, after the column's label. Its accessible name always says which column it filters.
   */
  readonly buttonLabel?: string;
  /** Adds a Search field over a long list of options. Checkbox lists only. */
  readonly searchable?: boolean;
}

/** Whether a filter value filters anything: an empty string, list or range does not. */
export function nxsColumnFilterActive(value: NxsColumnFilterValue | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  const range = value as NxsDateRangeFilterValue;
  return !!range.from || !!range.to;
}
