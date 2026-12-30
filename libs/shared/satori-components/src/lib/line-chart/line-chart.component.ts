import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  nxsChartAxisMax,
  nxsChartCategories,
  nxsChartLines,
  nxsChartMax,
  nxsChartPeak,
  nxsChartShares,
  nxsChartTicks,
  nxsChartTooltipShift,
  nxsLinePointX,
  nxsLinePoints,
  type NxsChartSeries,
  type NxsChartValueFormatter,
  nxsChartLabel,
} from '../chart/chart-geometry';
import { NxsChartPointer } from '../chart/chart-pointer';
import { injectNxsChartText } from '../chart/chart-text';

/** One line, as the template draws it. */
interface Line {
  readonly markClass: string;
  readonly points: string;
}

/** One legend row: swatch colour, the series' name, and its latest and highest values. */
interface LegendRow {
  readonly swatchClass: string;
  readonly label: string;
  readonly value: string;
}

/** The tooltip on the category under the pointer or the keyboard, and a marker on each line. */
interface LineTooltip {
  readonly category: string;
  readonly rows: readonly { readonly swatchClass: string; readonly text: string }[];
  readonly markers: readonly { readonly markClass: string; readonly bottom: number }[];
  readonly x: number;
  readonly y: number;
  readonly shift: string;
}

/** One gridline of the value axis, with its label. */
interface Tick {
  readonly percent: number;
  readonly label: string;
}

/**
 * A line chart (design guide, `components.md`, Administration, Charts): how one or more amounts
 * move over a sequence, such as documents created per day.
 *
 * It takes plain data — category labels in order, and one or more series of one value per category,
 * all already translated — and knows nothing about what is measured. The plot has a value axis of
 * four equal steps from 0 with hairline gridlines (the Dashboard's chart rule), the first and last
 * category under it, and a line per series in Satori's categorical colours, in the guide's order.
 *
 * The plot is an image with a text description (`role="img"` and an `aria-label` giving each
 * series' latest and highest value), and the legend shows the same on screen. A tooltip gives every
 * series' value at the category under the pointer; the plot is also one focus stop, where the arrow
 * keys move the tooltip from category to category and a screen reader hears each one. A missing, negative or non-finite value is shown and drawn as 0; a series value past
 * the last category is dropped.
 */
@Component({
  selector: 'nxs-line-chart',
  standalone: true,
  templateUrl: './line-chart.component.html',
  styleUrl: './line-chart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Escape hides a hovered tooltip even while focus is elsewhere (WCAG 1.4.13, dismissible).
  host: { class: 'nxs-line-chart', '(document:keydown.escape)': 'pointer.dismissFromPage()' },
})
export class NxsLineChartComponent {
  private readonly text = injectNxsChartText();

  /**
   * What the chart shows, already translated, such as "Documents created per day". It starts the
   * text description.
   */
  readonly label = input.required<string>();
  /** The categories along the bottom, in order, already translated: days, weeks or months. */
  readonly categories = input<readonly string[]>([]);
  /** The lines: a label, one value per category and optionally a colour each. */
  readonly series = input<readonly NxsChartSeries[]>([]);
  /**
   * Turns a value into text for the axis, the legend, the tooltip and the description. Without
   * one, values are numbers in the application's locale.
   */
  readonly valueFormatter = input<NxsChartValueFormatter | null>(null);

  private readonly categoryLabels = computed(() => nxsChartCategories(this.categories()));
  private readonly lines = computed(() =>
    nxsChartLines(this.series(), this.categoryLabels().length),
  );
  private readonly axisMax = computed(() =>
    nxsChartAxisMax(nxsChartMax(this.lines().map((line) => line.values))),
  );
  private readonly format = (value: number): string =>
    this.text.format(value, this.valueFormatter());

  protected readonly paths = computed<Line[]>(() => {
    const axisMax = this.axisMax();
    return this.lines().map((line) => ({
      markClass: `nxs-chart-mark--${line.color}`,
      points: nxsLinePoints(line.values, axisMax),
    }));
  });

  protected readonly ticks = computed<Tick[]>(() => {
    return nxsChartTicks(this.axisMax()).map((tick) => ({
      percent: tick.percent,
      label: this.format(tick.value),
    }));
  });
  protected readonly firstLabel = computed(() => this.categoryLabels()[0] ?? '');
  protected readonly lastLabel = computed(() => {
    const labels = this.categoryLabels();
    return labels.length > 1 ? labels[labels.length - 1] : '';
  });

  /** Each series' latest value, and its highest with where it was. */
  private readonly summaries = computed(() => {
    const categories = this.categoryLabels();
    // Without categories a series has no values, so there is no latest or highest to give.
    if (categories.length === 0) return [];
    return this.lines().map((line) => {
      const peak = nxsChartPeak(line.values);
      return {
        label: line.label,
        latest: this.format(line.values.at(-1) ?? 0),
        highest: this.format(peak.value),
        highestAt: categories[peak.index] ?? '',
      };
    });
  });

  protected readonly legend = computed<LegendRow[]>(() => {
    this.text.translations();
    const lines = this.lines();
    return this.summaries().map((summary, i) => ({
      swatchClass: `nxs-chart-mark--${lines[i].color}`,
      label: summary.label,
      value: this.text.translate('satori-components.chart.latest-highest', summary),
    }));
  });

  /**
   * The text description: the label, then each series' latest and highest value and where the
   * highest was, or "No data" without categories or series. Every other value is reachable with
   * the arrow keys, which announce each category.
   */
  protected readonly description = computed(() => {
    this.text.translations();
    const summaries = this.summaries();
    const values = summaries.length
      ? this.text.list(
          summaries.map((summary) =>
            this.text.translate('satori-components.chart.series-summary', summary),
          ),
        )
      : this.text.translate('satori-components.chart.no-data');
    return this.text.translate('satori-components.chart.description', {
      label: nxsChartLabel(this.label()),
      values,
    });
  });

  /** Without a line there is no value to point at, whatever the categories: "No data". */
  protected readonly pointer = new NxsChartPointer(() =>
    this.lines().length ? this.categoryLabels().length : 0,
  );

  /** The pointer is over the plot: the tooltip goes to the nearest category. */
  protected hover(event: MouseEvent): void {
    const count = this.categoryLabels().length;
    const area = event.currentTarget;
    if (count === 0 || !(area instanceof Element)) return;
    const box = area.getBoundingClientRect();
    const ratio = box.width > 0 ? (event.clientX - box.left) / box.width : 0;
    this.pointer.hover(Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1)))));
  }

  protected readonly tooltip = computed<LineTooltip | null>(() => {
    this.text.translations();
    const index = this.pointer.active();
    if (index === null) return null;
    const lines = this.lines();
    const values = lines.map((line) => line.values[index]);
    const shares = nxsChartShares(values, this.axisMax());
    const x = nxsLinePointX(index, this.categoryLabels().length);
    return {
      category: this.categoryLabels()[index],
      rows: lines.map((line, i) => ({
        swatchClass: `nxs-chart-mark--${line.color}`,
        text: this.text.translate('satori-components.chart.item', {
          label: line.label,
          value: this.format(values[i]),
        }),
      })),
      markers: lines.map((line, i) => ({
        markClass: `nxs-chart-mark--${line.color}`,
        bottom: shares[i],
      })),
      x,
      y: 100 - shares.reduce((max, share) => Math.max(max, share), 0),
      shift: nxsChartTooltipShift(x),
    };
  });

  /** What a screen reader hears when the arrow keys move to a category. */
  protected readonly announcement = computed(() => {
    const tooltip = this.tooltip();
    if (!tooltip || !this.pointer.isFromKeyboard()) return '';
    return this.text.translate('satori-components.chart.point', {
      category: tooltip.category,
      values: this.text.list(tooltip.rows.map((row) => row.text)),
    });
  });
}
