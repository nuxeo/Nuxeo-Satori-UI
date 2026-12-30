import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import type { NxsChartSeries, NxsChartValueFormatter } from '../chart/chart-geometry';
import { NxsLineChartComponent } from './line-chart.component';

@Component({
  standalone: true,
  imports: [NxsLineChartComponent],
  template: `
    <nxs-line-chart
      [label]="label()"
      [categories]="categories()"
      [series]="series()"
      [valueFormatter]="formatter()"
    />
  `,
})
class HostComponent {
  readonly label = signal('Documents per day');
  readonly categories = signal<readonly string[]>([]);
  readonly series = signal<readonly NxsChartSeries[]>([]);
  readonly formatter = signal<NxsChartValueFormatter | null>(null);
}

const DAYS = ['1 Mar', '2 Mar', '3 Mar'];
const SERIES: readonly NxsChartSeries[] = [
  { label: 'Created', values: [10, 40, 20] },
  { label: 'Modified', values: [0, 5, 30] },
];

describe('NxsLineChartComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const image = (): HTMLElement => host().querySelector('[role="img"]') as HTMLElement;
  const lines = (): Element[] => [...host().querySelectorAll('polyline')];
  const tooltip = (): HTMLElement | null => host().querySelector('.nxs-chart-tooltip');
  const tooltipLines = (): string[] =>
    [...(tooltip()?.children ?? [])].map((el) => el.textContent?.trim() ?? '');
  const live = (): string => host().querySelector('.nxs-chart-live')?.textContent?.trim() ?? '';
  /** Focus from the keyboard: jsdom reports a dispatched focus as not `:focus-visible`. */
  const keyboardFocus = (): void => {
    const target = image();
    Object.defineProperty(target, 'matches', {
      configurable: true,
      value: (selector: string): boolean =>
        selector === ':focus-visible' || Element.prototype.matches.call(target, selector),
    });
    target.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
  };
  const press = (name: string): void => {
    image().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    fixture.detectChanges();
  };
  const texts = (selector: string): string[] =>
    [...host().querySelectorAll(selector)].map((el) => el.textContent?.trim() ?? '');

  async function render(series: unknown = SERIES, categories: unknown = DAYS): Promise<void> {
    fixture.componentInstance.series.set(series as readonly NxsChartSeries[]);
    fixture.componentInstance.categories.set(categories as readonly string[]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  it('is an image whose description gives each line’s latest and highest value', async () => {
    await render();
    expect(image().getAttribute('aria-label')).toBe(
      'Documents per day: Created: latest 20, highest 40 in 2 Mar, ' +
        'Modified: latest 30, highest 30 in 3 Mar',
    );
  });

  it('draws one line per series, in the guide’s colour order, on a four-step axis', async () => {
    await render();
    expect(lines().map((line) => line.getAttribute('class'))).toEqual([
      'nxs-line-chart__line nxs-chart-mark--purple',
      'nxs-line-chart__line nxs-chart-mark--blue',
    ]);
    expect(texts('.nxs-chart-plot__tick')).toEqual(['0', '10', '20', '30', '40']);
    expect(lines()[0].getAttribute('points')).toBe('0,75 50,0 100,50');
    expect(lines()[0].getAttribute('vector-effect')).toBe('non-scaling-stroke');
  });

  it('labels the first and last category under the plot', async () => {
    await render();
    expect(texts('.nxs-chart-plot__categories span')).toEqual(['1 Mar', '3 Mar']);
  });

  it('shows each line’s latest and highest value in the legend', async () => {
    await render();
    expect(texts('.nxs-chart-legend__label')).toEqual(['Created', 'Modified']);
    expect(texts('.nxs-chart-legend__value')).toEqual([
      'Latest 20, highest 40',
      'Latest 30, highest 30',
    ]);
  });

  it('formats every value with the page’s formatter', async () => {
    fixture.componentInstance.formatter.set((value) => `${value}d`);
    await render([{ label: 'Average', values: [1, 2] }], ['Jan', 'Feb']);
    expect(texts('.nxs-chart-legend__value')).toEqual(['Latest 2d, highest 2d']);
    expect(texts('.nxs-chart-plot__tick').at(-1)).toBe('2d');
  });

  it('gives each series exactly one value per category', async () => {
    await render([{ label: 'Created', values: [1, 2, 3, 4, 5] }], ['a', 'b']);
    expect(lines()[0].getAttribute('points')).toBe('0,50 100,0');
    await render([{ label: 'Created', values: [4] }], ['a', 'b']);
    expect(lines()[0].getAttribute('points')).toBe('0,0 100,100');
  });

  it('offers no marks to the keyboard with categories but no series', async () => {
    await render([], DAYS);
    expect(image().getAttribute('aria-label')).toBe('Documents per day: No data');
    keyboardFocus();
    press('ArrowRight');
    expect(tooltip()).toBeNull();
    expect(live()).toBe('');
  });

  it('says there is no data without categories, and reads bad input without throwing', async () => {
    await render(SERIES, []);
    expect(image().getAttribute('aria-label')).toBe('Documents per day: No data');
    // No "Latest 0, highest 0" beside "No data": without categories there is nothing to sum up.
    expect(host().querySelectorAll('.nxs-chart-legend__item')).toHaveLength(0);
    await render(null, 'not a list');
    expect(image().getAttribute('aria-label')).toBe('Documents per day: No data');
    expect(lines()).toHaveLength(0);
  });

  it('leaves Escape to the rest of the page while no tooltip shows', async () => {
    await render();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);
    // A document listener returning false would make Angular cancel the key for every control.
    expect(escape.defaultPrevented).toBe(false);
  });

  it('is one focus stop with no button', async () => {
    await render();
    expect(image().getAttribute('tabindex')).toBe('0');
    expect(host().querySelector('button')).toBeNull();
  });

  it('shows every series’ value at the category nearest the pointer, with a marker on each line', async () => {
    await render();
    const area = host().querySelector('.nxs-chart-plot__area') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 160 }) as DOMRect;
    area.dispatchEvent(new MouseEvent('mousemove', { clientX: 110 }));
    fixture.detectChanges();
    expect(tooltipLines()).toEqual(['2 Mar', 'Created: 40', 'Modified: 5']);
    const markers = [...host().querySelectorAll<HTMLElement>('.nxs-line-chart__point')];
    expect(markers.map((m) => [m.style.left, m.style.bottom])).toEqual([
      ['50%', '100%'],
      ['50%', '12.5%'],
    ]);
    expect(live()).toBe('');
    image().dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(tooltip()).toBeNull();
  });

  it('keeps its category while the pointer moves over the tooltip itself', async () => {
    await render();
    const area = host().querySelector('.nxs-chart-plot__area') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 160 }) as DOMRect;
    area.dispatchEvent(new MouseEvent('mousemove', { clientX: 110 }));
    fixture.detectChanges();
    // Over the tooltip, whose box spills over the next category: it must not jump there.
    tooltip()?.dispatchEvent(new MouseEvent('mousemove', { clientX: 190, bubbles: true }));
    fixture.detectChanges();
    expect(tooltipLines()[0]).toBe('2 Mar');
  });

  it('moves between categories with the keyboard and announces each', async () => {
    await render();
    keyboardFocus();
    expect(tooltipLines()[0]).toBe('1 Mar');
    press('End');
    expect(live()).toBe('3 Mar: Created: 20, Modified: 30');
    expect(tooltip()?.style.transform).toBe('translate(-100%, -100%)');
  });

  it('shows no tooltip without categories', async () => {
    await render(SERIES, []);
    keyboardFocus();
    press('ArrowRight');
    expect(tooltip()).toBeNull();
  });
});
