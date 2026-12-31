/**
 * The data the chart components take, and the pure geometry they draw from.
 *
 * Nothing here knows what is being counted: a chart gets labels and numbers, already translated
 * and already chosen by the page. Every function is pure, so the arithmetic is tested without a
 * component, and the templates only read what `computed()` derived from it.
 *
 * Input is not trusted. Data comes from a server through a page, so at runtime a value can be
 * missing, a string, `NaN` or negative, whatever its TypeScript type says. `nxsChartValue()` reads
 * every number the same way, once, so the drawing, the legend, the description and the tooltip
 * always agree.
 */

/**
 * Satori's categorical colours, in the order the design guide gives them (`components.md`,
 * Administration, Charts): purple, blue, pink, teal, yellow, green, red. A chart takes them in
 * this order and starts again after red.
 */
export const NXS_CHART_COLORS = Object.freeze([
  'purple',
  'blue',
  'pink',
  'teal',
  'yellow',
  'green',
  'red',
] as const);

/** One of the categorical colours. Each is drawn from `--nxs-chart-<colour>`. */
export type NxsChartColor = (typeof NXS_CHART_COLORS)[number];

/** One slice, bar or column: what it is called, how much it is, and optionally its colour. */
export interface NxsChartDatum {
  /** The name shown in the legend, the description and the tooltip, already translated. */
  readonly label: string;
  /** How much. A negative or non-finite value is shown, and drawn, as 0. */
  readonly value: number;
  /** A colour of its own, instead of the next one in the guide's order. */
  readonly color?: NxsChartColor;
}

/** One line of a line chart: its name and one value per category. */
export interface NxsChartSeries {
  /** The name shown in the legend, the description and the tooltip, already translated. */
  readonly label: string;
  /** One value per category, in the categories' order. A missing value reads as 0. */
  readonly values: readonly number[];
  /** A colour of its own, instead of the next one in the guide's order. */
  readonly color?: NxsChartColor;
}

/** Turns a value into the text a chart shows for it: the legend, the axis, the tooltip. */
export type NxsChartValueFormatter = (value: number) => string;

/** A value as every chart reads it: a finite number of zero or more, otherwise 0. */
export function nxsChartValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** A label as text: a missing or non-string label reads as the empty string. */
export function nxsChartLabel(label: unknown): string {
  return typeof label === 'string' ? label : '';
}

/** Whether a value names one of the categorical colours. */
export function nxsIsChartColor(value: unknown): value is NxsChartColor {
  return (NXS_CHART_COLORS as readonly unknown[]).includes(value);
}

/** The colour a mark wears: its own when it names a known colour, else the guide's next. */
export function nxsChartColor(index: number, own?: unknown): NxsChartColor {
  return nxsIsChartColor(own) ? own : NXS_CHART_COLORS[index % NXS_CHART_COLORS.length];
}

/** A datum after reading: label and value checked, colour decided. */
export interface NxsChartItem {
  readonly label: string;
  readonly value: number;
  readonly color: NxsChartColor;
}

/**
 * Reads a chart's data. Anything but an array is no data; an entry that is not an object is
 * skipped.
 *
 * @param fixedColor Every item wears this colour unless it names its own. A donut leaves it out
 *   (each slice takes the next colour); a bar chart, whose bars are one measure, passes the first.
 */
export function nxsChartItems(data: unknown, fixedColor?: NxsChartColor): NxsChartItem[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    .map((entry, index) => ({
      label: nxsChartLabel(entry['label']),
      value: nxsChartValue(entry['value']),
      color:
        fixedColor === undefined
          ? nxsChartColor(index, entry['color'])
          : nxsIsChartColor(entry['color'])
            ? entry['color']
            : fixedColor,
    }));
}

/** A series after reading: exactly one value per category. */
export interface NxsChartLine {
  readonly label: string;
  readonly values: readonly number[];
  readonly color: NxsChartColor;
}

/**
 * Reads a line chart's series against its categories. Each series gets exactly one value per
 * category: values past the last category are dropped, and a missing value reads as 0.
 */
export function nxsChartLines(series: unknown, categoryCount: number): NxsChartLine[] {
  if (!Array.isArray(series)) return [];
  return series
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    .map((entry, index) => {
      const values: unknown[] = Array.isArray(entry['values']) ? entry['values'] : [];
      return {
        label: nxsChartLabel(entry['label']),
        values: Array.from({ length: categoryCount }, (_, i) => nxsChartValue(values[i])),
        color: nxsChartColor(index, entry['color']),
      };
    });
}

/** Reads category labels: anything but an array is none; a non-string label is empty. */
export function nxsChartCategories(categories: unknown): string[] {
  return Array.isArray(categories) ? categories.map(nxsChartLabel) : [];
}

// ---- Donut ------------------------------------------------------------------------------------

/**
 * The donut's drawing, in pixels. **Not in the design guide** (a gap flagged to design): the
 * diameter, the ring and the space between slices are proposed on the 4px grid. Declared once
 * here, because the SVG's size and the arcs are computed from the same numbers.
 */
export const NXS_DONUT_GEOMETRY: NxsDonutGeometry = Object.freeze({ size: 128, ring: 24, gap: 2 });

/** A donut's size, ring width and gap between slices, in pixels. */
export interface NxsDonutGeometry {
  readonly size: number;
  readonly ring: number;
  readonly gap: number;
}

/** One slice of the ring, as the stroke of a circle: how much to draw and where to start. */
export interface NxsDonutArc {
  /**
   * The drawn length. 0 for a zero value, and for a slice so small its share is used up by the
   * gap after it: such a slice is in the legend, but there is nothing on the ring to point at.
   */
  readonly length: number;
  /** `stroke-dasharray`: the slice's length, then the rest of the circle. */
  readonly dashArray: string;
  /** `stroke-dashoffset`: minus the length of the slices before it. */
  readonly dashOffset: number;
}

/**
 * The arcs of a donut, one per value, clockwise from 12 o'clock (the circle is turned a quarter
 * back where it is drawn). A zero value has an arc of length 0, so arcs stay index for index with
 * the values. Between two drawn slices there is `gap` of empty ring; a single slice is a whole
 * ring with no gap. With nothing to draw (no values, or all zero) the result is empty.
 */
export function nxsDonutArcs(
  values: readonly number[],
  geometry: {
    readonly size: number;
    readonly ring: number;
    readonly gap: number;
  } = NXS_DONUT_GEOMETRY,
): NxsDonutArc[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  const circumference = 2 * Math.PI * nxsDonutRadius(geometry);
  const drawn = values.filter((value) => value > 0).length;
  const gap = drawn > 1 ? geometry.gap : 0;
  let start = 0;
  return values.map((value) => {
    const share = (value / total) * circumference;
    const length = value > 0 ? Math.max(0, share - gap) : 0;
    const arc = {
      length: round(length),
      dashArray: `${round(length)} ${round(circumference - length)}`,
      dashOffset: round(-start) || 0, // `|| 0`: the first slice starts at 0, not -0
    };
    start += share;
    return arc;
  });
}

/** Where a slice's tooltip points: the middle of its arc, as percentages of the drawing's size. */
export interface NxsChartAnchor {
  readonly x: number;
  readonly y: number;
}

/**
 * The middle of each slice's arc on the ring's centre line, clockwise from 12 o'clock, as
 * percentages of the drawing (0,0 top left). One per value, as `nxsDonutArcs`; empty with nothing
 * to draw.
 */
export function nxsDonutAnchors(
  values: readonly number[],
  geometry: NxsDonutGeometry = NXS_DONUT_GEOMETRY,
): NxsChartAnchor[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  const radius = (nxsDonutRadius(geometry) / geometry.size) * 100;
  let start = 0;
  return values.map((value) => {
    const angle = ((start + value / 2) / total) * 2 * Math.PI;
    start += value;
    return { x: round(50 + radius * Math.sin(angle)), y: round(50 - radius * Math.cos(angle)) };
  });
}

/**
 * The tooltip's `transform` at `x` percent across the plot: centred above its mark in the middle,
 * sliding to start-aligned at the left edge and end-aligned at the right, so it never leaves the
 * chart sideways.
 */
export function nxsChartTooltipShift(x: number): string {
  return `translate(${-round(Math.max(0, Math.min(100, x)))}%, -100%)`;
}

/** Where a column's mark sits: the middle of its share of the plot, in percent. */
export function nxsChartColumnCentre(index: number, count: number): number {
  return count > 0 ? round(((index + 0.5) / count) * 100) : 0;
}

/** Where a line's point sits across the plot, in percent: as `nxsLinePoints` places it. */
export function nxsLinePointX(index: number, count: number): number {
  return count > 1 ? round((index / (count - 1)) * 100) : 50;
}

/** The radius of the ring's centre line: half the size, less half the ring. */
export function nxsDonutRadius(
  geometry: { readonly size: number; readonly ring: number } = NXS_DONUT_GEOMETRY,
): number {
  return (geometry.size - geometry.ring) / 2;
}

// ---- Value axis -------------------------------------------------------------------------------

/** How many equal steps the value axis has from 0: four (design guide, `components.md`, Charts). */
export const NXS_CHART_AXIS_STEPS = 4;

/**
 * The top of the value axis: the smallest round number at or above `max` that splits into four
 * equal, round steps (1, 2, 2.5 or 5 times a power of ten each). 2.5 is used only where it stays
 * whole (25, 250…) or the values are fractions anyway, so a count never gets a 7.5 gridline. With
 * nothing above zero the axis still has four steps, from 0 to 4.
 */
export function nxsChartAxisMax(max: number): number {
  if (!(max > 0) || !Number.isFinite(max)) return NXS_CHART_AXIS_STEPS;
  const rawStep = max / NXS_CHART_AXIS_STEPS;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const factors = magnitude >= 10 || magnitude < 1 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  const step =
    factors.map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep) ??
    10 * magnitude;
  return precise(step * NXS_CHART_AXIS_STEPS);
}

/** One gridline: its value, and how far up the plot it is, from 0 (bottom) to 100 (top). */
export interface NxsChartTick {
  readonly value: number;
  readonly percent: number;
}

/** The axis' five gridlines, from 0 to `axisMax`, bottom first. */
export function nxsChartTicks(axisMax: number): NxsChartTick[] {
  return Array.from({ length: NXS_CHART_AXIS_STEPS + 1 }, (_, i) => ({
    value: precise((axisMax / NXS_CHART_AXIS_STEPS) * i),
    percent: (100 / NXS_CHART_AXIS_STEPS) * i,
  }));
}

// ---- Bars and columns -------------------------------------------------------------------------

/** Each value as a percentage of `max`, from 0 to 100. With `max` at 0 every share is 0. */
export function nxsChartShares(values: readonly number[], max: number): number[] {
  return values.map((value) => (max > 0 ? round(Math.min(100, (value / max) * 100)) : 0));
}

// ---- Line -------------------------------------------------------------------------------------

/**
 * A line's points for an SVG `polyline` in a 100 by 100 view box: the first value at the left
 * edge, the last at the right, 0 at the bottom and `axisMax` at the top. A single value is drawn
 * as a level line across the plot, since a point alone draws nothing. No values, no points.
 */
export function nxsLinePoints(values: readonly number[], axisMax: number): string {
  if (values.length === 0) return '';
  const y = (value: number): number =>
    round(100 - (axisMax > 0 ? Math.min(100, (value / axisMax) * 100) : 0));
  if (values.length === 1) return `0,${y(values[0])} 100,${y(values[0])}`;
  return values
    .map((value, i) => `${round((i / (values.length - 1)) * 100)},${y(value)}`)
    .join(' ');
}

/**
 * The largest value across several lists, 0 with none above it. A loop, not `Math.max(...values)`:
 * spreading a long series passes one argument per value, and past the engine's limit (about
 * 130,000 in Node, less in some browsers) that throws a `RangeError`.
 */
export function nxsChartMax(lists: readonly (readonly number[])[]): number {
  let max = 0;
  for (const values of lists) for (const value of values) if (value > max) max = value;
  return max;
}

/** The largest value, and the first category where it occurs. `-1` with no values. */
export function nxsChartPeak(values: readonly number[]): { value: number; index: number } {
  return values.reduce(
    (peak, value, index) => (value > peak.value || peak.index < 0 ? { value, index } : peak),
    { value: 0, index: -1 },
  );
}

/**
 * Drops float noise (0.30000000000000004) from an axis value without changing its scale: rounding
 * to decimals would turn an axis for 0.0002 into 0.
 */
function precise(value: number): number {
  return Number(value.toPrecision(12));
}

/** Rounds to three decimals, so SVG attributes and test expectations do not carry float noise. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
