import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  NXS_DONUT_GEOMETRY,
  nxsChartItems,
  nxsChartTooltipShift,
  nxsDonutAnchors,
  nxsDonutArcs,
  nxsDonutRadius,
  type NxsChartColor,
  type NxsChartDatum,
  type NxsChartValueFormatter,
  nxsChartLabel,
} from '../chart/chart-geometry';
import { NxsChartPointer } from '../chart/chart-pointer';
import { injectNxsChartText } from '../chart/chart-text';

/** One slice, as the template draws it. */
interface DonutSlice {
  readonly markClass: string;
  readonly dashArray: string;
  readonly dashOffset: number;
}

/** The tooltip on the slice under the pointer or the keyboard. */
interface DonutTooltip {
  readonly swatchClass: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly shift: string;
}

/** One legend row: swatch colour, name and value as text. */
interface LegendRow {
  readonly swatchClass: string;
  readonly label: string;
  readonly value: string;
}

/**
 * A donut with a legend list (design guide, `components.md`, Administration, Charts): how a whole
 * splits into parts, such as documents by type.
 *
 * It takes plain data — a label and a value per slice, already translated — and knows nothing about
 * what is counted, so any page can use it. Slices run clockwise from 12 o'clock and take Satori's
 * categorical colours in the guide's order (purple, blue, pink, teal, yellow, green, red), unless a
 * datum names its own. Past seven slices the colours repeat, so a page with more groups the rest.
 *
 * The ring is an image with a text description (`role="img"` and an `aria-label` naming every
 * slice and its value), and the legend shows every value on screen. A tooltip names the slice under
 * the pointer; the ring is also one focus stop, where the arrow keys move the tooltip from slice to
 * slice and a screen reader hears each one. A negative or non-finite value is shown and drawn as 0. With nothing above 0 the ring is an
 * empty track; with no slices at all the description says there is no data.
 */
@Component({
  selector: 'nxs-donut-chart',
  standalone: true,
  templateUrl: './donut-chart.component.html',
  styleUrl: './donut-chart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Escape hides a hovered tooltip even while focus is elsewhere (WCAG 1.4.13, dismissible).
  host: { class: 'nxs-donut-chart', '(document:keydown.escape)': 'pointer.dismissFromPage()' },
})
export class NxsDonutChartComponent {
  private readonly text = injectNxsChartText();

  /**
   * What the chart shows, already translated, such as "Documents by type". It starts the text
   * description. The page's own card title usually says the same.
   */
  readonly label = input.required<string>();
  /** The slices, in order: a label, a value and optionally a colour each. */
  readonly data = input<readonly NxsChartDatum[]>([]);
  /**
   * Turns a value into text for the legend, the tooltip and the description. Without one, values
   * are numbers in the application's locale.
   */
  readonly valueFormatter = input<NxsChartValueFormatter | null>(null);

  protected readonly geometry = NXS_DONUT_GEOMETRY;
  protected readonly center = NXS_DONUT_GEOMETRY.size / 2;
  protected readonly radius = nxsDonutRadius();
  protected readonly viewBox = `0 0 ${NXS_DONUT_GEOMETRY.size} ${NXS_DONUT_GEOMETRY.size}`;
  /** Turns the circle a quarter back, so the first slice starts at 12 o'clock. */
  protected readonly rotation = `rotate(-90 ${this.center} ${this.center})`;

  private readonly items = computed(() => nxsChartItems(this.data()));
  private readonly formatted = computed(() => {
    const formatter = this.valueFormatter();
    return this.items().map((item) => this.text.format(item.value, formatter));
  });

  private readonly arcs = computed(() => nxsDonutArcs(this.items().map((item) => item.value)));

  protected readonly slices = computed<DonutSlice[]>(() => {
    const items = this.items();
    return this.arcs().map((arc, i) => ({
      markClass: markClass(items[i].color),
      dashArray: arc.dashArray,
      dashOffset: arc.dashOffset,
    }));
  });
  protected readonly isEmpty = computed(() => this.slices().length === 0);

  protected readonly legend = computed<LegendRow[]>(() => {
    const values = this.formatted();
    return this.items().map((item, i) => ({
      swatchClass: markClass(item.color),
      label: item.label,
      value: values[i],
    }));
  });

  /** The text description: the label, then every slice and its value, or "No data" with none. */
  protected readonly description = computed(() => {
    this.text.translations();
    const values = this.formatted();
    const parts = this.items().map((item, i) =>
      this.text.translate('satori-components.chart.item', { label: item.label, value: values[i] }),
    );
    const summary = parts.length
      ? this.text.list(parts)
      : this.text.translate('satori-components.chart.no-data');
    return this.text.translate('satori-components.chart.description', {
      label: nxsChartLabel(this.label()),
      values: summary,
    });
  });

  /**
   * Slices with nothing on the ring — a zero value, or one too small to show past the gap — have no
   * arc to point at, so the tooltip only visits drawn ones. The legend still lists every slice.
   */
  private readonly drawn = computed(() =>
    this.arcs().flatMap((arc, i) => (arc.length > 0 ? [i] : [])),
  );
  protected readonly pointer = new NxsChartPointer(() => this.drawn().length);
  private readonly anchors = computed(() =>
    nxsDonutAnchors(this.items().map((item) => item.value)),
  );

  /** The pointer is over slice `index` (of all the slices, drawn or not). */
  protected hover(index: number): void {
    this.pointer.hover(this.drawn().indexOf(index));
  }

  protected readonly tooltip = computed<DonutTooltip | null>(() => {
    this.text.translations();
    const active = this.pointer.active();
    if (active === null) return null;
    const index = this.drawn()[active];
    const item = this.items()[index];
    const anchor = this.anchors()[index];
    return {
      swatchClass: markClass(item.color),
      text: this.text.translate('satori-components.chart.item', {
        label: item.label,
        value: this.formatted()[index],
      }),
      x: anchor.x,
      y: anchor.y,
      shift: nxsChartTooltipShift(anchor.x),
    };
  });

  /** What a screen reader hears when the arrow keys move to a slice. */
  protected readonly announcement = computed(() =>
    this.pointer.isFromKeyboard() ? (this.tooltip()?.text ?? '') : '',
  );
}

/** The class that gives a mark, or a legend swatch, its colour. */
function markClass(color: NxsChartColor): string {
  return `nxs-chart-mark--${color}`;
}
