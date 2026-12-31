import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  NXS_CHART_COLORS,
  nxsChartAxisMax,
  nxsChartColumnCentre,
  nxsChartItems,
  nxsChartPeak,
  nxsChartShares,
  nxsChartTicks,
  nxsChartTooltipShift,
  type NxsChartDatum,
  type NxsChartValueFormatter,
  nxsChartLabel,
} from '../chart/chart-geometry';
import { NxsChartPointer } from '../chart/chart-pointer';
import { injectNxsChartText } from '../chart/chart-text';

/** Which way the bars run: rows across the card, or columns up from an axis. */
export type NxsBarChartOrientation = 'horizontal' | 'vertical';

/** One bar, as the template draws it: its colour class, length and text. */
interface Bar {
  readonly markClass: string;
  readonly share: number;
  readonly label: string;
  readonly value: string;
}

/** The tooltip on the bar under the pointer or the keyboard, placed in percent. */
interface BarTooltip {
  readonly index: number;
  readonly swatchClass: string;
  readonly text: string;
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
 * Bars for comparing amounts (design guide, `components.md`, Administration, Charts: a horizontal
 * bar list and column charts; the Dashboard's chart rule gives the bars' sizes).
 *
 * - `horizontal` (the default) is a list: each row shows its name, a bar scaled to the largest
 *   value, and the value. For rankings such as the top creators.
 * - `vertical` is a column chart: columns up to 24px wide, 2px apart, with a 4px rounded top, on a
 *   value axis of four equal steps from 0 with hairline gridlines. The first and last labels sit
 *   under the plot, and a note names the highest. For a value per period, such as calls per hour.
 *
 * It takes plain data — a label and a value per bar, already translated — and knows nothing about
 * what is measured. Every bar is one measure, so all wear the first categorical colour (purple)
 * unless a datum names its own. The chart is an image with a text description (`role="img"` and an
 * `aria-label` naming every bar and its value). A tooltip names the bar under the pointer; the chart
 * is also one focus stop, where the arrow keys move the tooltip from bar to bar and a screen reader
 * hears each one. A negative or non-finite value is shown and drawn as 0.
 */
@Component({
  selector: 'nxs-bar-chart',
  standalone: true,
  templateUrl: './bar-chart.component.html',
  styleUrl: './bar-chart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Escape hides a hovered tooltip even while focus is elsewhere (WCAG 1.4.13, dismissible).
  host: { class: 'nxs-bar-chart', '(document:keydown.escape)': 'pointer.dismissFromPage()' },
})
export class NxsBarChartComponent {
  private readonly text = injectNxsChartText();

  /**
   * What the chart shows, already translated, such as "Top creators". It starts the text
   * description.
   */
  readonly label = input.required<string>();
  /** The bars, in order: a label, a value and optionally a colour each. */
  readonly data = input<readonly NxsChartDatum[]>([]);
  /** `horizontal` for a bar list (the default), `vertical` for a column chart. */
  readonly orientation = input<NxsBarChartOrientation>('horizontal');
  /**
   * Turns a value into text for the rows, the axis, the tooltip and the description. Without one,
   * values are numbers in the application's locale.
   */
  readonly valueFormatter = input<NxsChartValueFormatter | null>(null);

  /** Anything but `vertical` is the bar list, so a misspelt value still draws a chart. */
  protected readonly isVertical = computed(() => this.orientation() === 'vertical');

  private readonly items = computed(() => nxsChartItems(this.data(), NXS_CHART_COLORS[0]));
  private readonly values = computed(() => this.items().map((item) => item.value));
  private readonly formatted = computed(() => {
    const formatter = this.valueFormatter();
    return this.values().map((value) => this.text.format(value, formatter));
  });
  private readonly peak = computed(() => nxsChartPeak(this.values()));
  /** A list scales to its largest bar; columns scale to the top of their axis. */
  private readonly axisMax = computed(() => nxsChartAxisMax(this.peak().value));

  protected readonly bars = computed<Bar[]>(() => {
    const items = this.items();
    const values = this.formatted();
    const scale = this.isVertical() ? this.axisMax() : this.peak().value;
    return nxsChartShares(this.values(), scale).map((share, i) => ({
      markClass: `nxs-chart-mark--${items[i].color}`,
      share,
      label: items[i].label,
      value: values[i],
    }));
  });

  protected readonly ticks = computed<Tick[]>(() => {
    const formatter = this.valueFormatter();
    return nxsChartTicks(this.axisMax()).map((tick) => ({
      percent: tick.percent,
      label: this.text.format(tick.value, formatter),
    }));
  });
  protected readonly firstLabel = computed(() => this.items()[0]?.label ?? '');
  protected readonly lastLabel = computed(() => {
    const items = this.items();
    return items.length > 1 ? items[items.length - 1].label : '';
  });

  /** "Highest: <label>, <value>" under a column chart; nothing while every value is 0. */
  protected readonly note = computed(() => {
    this.text.translations();
    const peak = this.peak();
    if (peak.index < 0 || peak.value <= 0) return '';
    return this.text.translate('satori-components.chart.highest', {
      label: this.items()[peak.index].label,
      value: this.formatted()[peak.index],
    });
  });

  /** The text description: the label, then every bar and its value, or "No data". */
  protected readonly description = computed(() => {
    this.text.translations();
    const values = this.formatted();
    const items = this.items();
    const summary = items.length
      ? this.text.list(
          items.map((item, i) =>
            this.text.translate('satori-components.chart.item', {
              label: item.label,
              value: values[i],
            }),
          ),
        )
      : this.text.translate('satori-components.chart.no-data');
    return this.text.translate('satori-components.chart.description', {
      label: nxsChartLabel(this.label()),
      values: summary,
    });
  });

  protected readonly pointer = new NxsChartPointer(() => this.items().length);

  /**
   * In a bar list the tooltip sits at the end of its bar (`x` along the bar's track); over columns
   * it sits above its column (`x` across the plot, `y` down from the plot's top).
   */
  protected readonly tooltip = computed<BarTooltip | null>(() => {
    this.text.translations();
    const index = this.pointer.active();
    if (index === null) return null;
    const bar = this.bars()[index];
    const x = this.isVertical() ? nxsChartColumnCentre(index, this.bars().length) : bar.share;
    return {
      index,
      swatchClass: bar.markClass,
      text: this.text.translate('satori-components.chart.item', {
        label: bar.label,
        value: bar.value,
      }),
      x,
      y: this.isVertical() ? 100 - bar.share : 0,
      shift: nxsChartTooltipShift(x),
    };
  });

  /** What a screen reader hears when the arrow keys move to a bar. */
  protected readonly announcement = computed(() =>
    this.pointer.isFromKeyboard() ? (this.tooltip()?.text ?? '') : '',
  );
}
