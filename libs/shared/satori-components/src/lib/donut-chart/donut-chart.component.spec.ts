import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';

import type { NxsChartDatum, NxsChartValueFormatter } from '../chart/chart-geometry';
import { NxsDonutChartComponent } from './donut-chart.component';

@Component({
  standalone: true,
  imports: [NxsDonutChartComponent],
  template: `
    <nxs-donut-chart [label]="label()" [data]="data()" [valueFormatter]="formatter()" />
  `,
})
class HostComponent {
  readonly label = signal('Documents by type');
  readonly data = signal<readonly NxsChartDatum[]>([]);
  readonly formatter = signal<NxsChartValueFormatter | null>(null);
}

const TYPES: readonly NxsChartDatum[] = [
  { label: 'Note', value: 1204 },
  { label: 'File', value: 300 },
  { label: 'Picture', value: 96 },
];

describe('NxsDonutChartComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const ring = (): SVGElement => host().querySelector('svg.nxs-donut-chart__ring') as SVGElement;
  const image = (): HTMLElement => host().querySelector('[role="img"]') as HTMLElement;
  const tooltip = (): string | undefined =>
    host().querySelector('.nxs-chart-tooltip')?.textContent?.trim();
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
  const slices = (): Element[] => [...host().querySelectorAll('.nxs-donut-chart__slice')];
  const legendTexts = (): string[][] =>
    [...host().querySelectorAll('.nxs-chart-legend__item')].map((item) => [
      item.querySelector('.nxs-chart-legend__label')?.textContent?.trim() ?? '',
      item.querySelector('.nxs-chart-legend__value')?.textContent?.trim() ?? '',
    ]);

  async function render(data: unknown = TYPES): Promise<void> {
    fixture.componentInstance.data.set(data as readonly NxsChartDatum[]);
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

  it('is an image whose description names every slice and its value', async () => {
    await render();
    expect(image().getAttribute('aria-label')).toBe(
      'Documents by type: Note: 1,204, File: 300, Picture: 96',
    );
  });

  it('draws one slice per value, in the guide’s colour order', async () => {
    await render();
    expect(slices().map((slice) => slice.getAttribute('class'))).toEqual([
      'nxs-donut-chart__slice nxs-chart-mark--purple',
      'nxs-donut-chart__slice nxs-chart-mark--blue',
      'nxs-donut-chart__slice nxs-chart-mark--pink',
    ]);
    expect(host().querySelector('.nxs-donut-chart__track')).toBeNull();
  });

  it('starts at 12 o’clock and sizes the drawing from its geometry', async () => {
    await render();
    expect(ring().getAttribute('width')).toBe('128');
    expect(ring().getAttribute('viewBox')).toBe('0 0 128 128');
    expect(slices()[0].getAttribute('transform')).toBe('rotate(-90 64 64)');
    expect(slices()[0].getAttribute('stroke-dashoffset')).toBe('0');
  });

  it('keeps a colour a slice names', async () => {
    await render([{ label: 'Done', value: 1, color: 'teal' }]);
    expect(slices()[0].classList).toContain('nxs-chart-mark--teal');
  });

  it('shows every value in the legend, the names without a series colour', async () => {
    await render();
    expect(legendTexts()).toEqual([
      ['Note', '1,204'],
      ['File', '300'],
      ['Picture', '96'],
    ]);
    const label = host().querySelector('.nxs-chart-legend__label') as HTMLElement;
    expect(label.className).not.toMatch(/nxs-chart-mark--/);
    const swatch = host().querySelector('.nxs-chart-legend__swatch') as HTMLElement;
    expect(swatch.classList).toContain('nxs-chart-mark--purple');
    expect(swatch.getAttribute('aria-hidden')).toBe('true');
  });

  it('formats values with the page’s formatter everywhere', async () => {
    fixture.componentInstance.formatter.set((value) => `${value} docs`);
    await render([{ label: 'Note', value: 2 }]);
    expect(legendTexts()).toEqual([['Note', '2 docs']]);
    expect(image().getAttribute('aria-label')).toBe('Documents by type: Note: 2 docs');
  });

  it('says there is no data, and draws only the track, with no slices', async () => {
    await render([]);
    expect(image().getAttribute('aria-label')).toBe('Documents by type: No data');
    expect(slices()).toHaveLength(0);
    expect(host().querySelector('.nxs-donut-chart__track')).not.toBeNull();
  });

  it('draws the track, and lists each slice at 0, when every value is 0', async () => {
    await render([
      { label: 'Note', value: 0 },
      { label: 'File', value: 0 },
    ]);
    expect(slices()).toHaveLength(0);
    expect(host().querySelector('.nxs-donut-chart__track')).not.toBeNull();
    expect(legendTexts()).toEqual([
      ['Note', '0'],
      ['File', '0'],
    ]);
  });

  it('reads data that is not an array, or bad values, without throwing', async () => {
    await render(null);
    expect(image().getAttribute('aria-label')).toBe('Documents by type: No data');
    await render([{ label: 'Note', value: Number.NaN }, null, { label: 'File', value: -4 }]);
    expect(legendTexts()).toEqual([
      ['Note', '0'],
      ['File', '0'],
    ]);
  });

  it('is one focus stop, and hides the ring itself from assistive technology', async () => {
    await render();
    expect(image().getAttribute('tabindex')).toBe('0');
    expect(ring().getAttribute('aria-hidden')).toBe('true');
    expect(host().querySelector('button')).toBeNull();
  });

  it('shows a slice’s name and value in a tooltip while the pointer is over it', async () => {
    await render();
    expect(tooltip()).toBeUndefined();
    slices()[1].dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(tooltip()).toBe('File: 300');
    expect(live()).toBe('');
    image().dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(tooltip()).toBeUndefined();
  });

  it('leaves Escape to the rest of the page while no tooltip shows', async () => {
    await render();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);
    // A document listener returning false would make Angular cancel the key for every control.
    expect(escape.defaultPrevented).toBe(false);
  });

  it('hides a hovered tooltip on Escape with focus elsewhere on the page', async () => {
    await render();
    slices()[1].dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(tooltip()).toBe('File: 300');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);
    fixture.detectChanges();
    expect(tooltip()).toBeUndefined();
    expect(escape.defaultPrevented).toBe(false); // left for a dialog or menu that also wants it
    slices()[2].dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(tooltip()).toBe('Picture: 96');
  });

  it('moves the tooltip from slice to slice with the keyboard, and announces each', async () => {
    await render();
    keyboardFocus();
    expect(tooltip()).toBe('Note: 1,204');
    press('ArrowRight');
    expect(tooltip()).toBe('File: 300');
    expect(live()).toBe('File: 300');
    press('End');
    expect(tooltip()).toBe('Picture: 96');
    press('Escape');
    expect(tooltip()).toBeUndefined();
    image().dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();
    expect(live()).toBe('');
  });

  it('skips slices at 0, which have no arc to point at', async () => {
    await render([
      { label: 'Note', value: 2 },
      { label: 'File', value: 0 },
      { label: 'Picture', value: 1 },
    ]);
    keyboardFocus();
    press('ArrowRight');
    expect(tooltip()).toBe('Picture: 1');
  });

  it('skips a slice too small to show past the gap, which the legend still lists', async () => {
    await render([
      { label: 'Note', value: 10000 },
      { label: 'File', value: 3 },
    ]);
    keyboardFocus();
    press('ArrowRight');
    expect(tooltip()).toBe('Note: 10,000');
    expect(legendTexts()).toEqual([
      ['Note', '10,000'],
      ['File', '3'],
    ]);
  });

  it('keeps the tooltip of the slice under the pointer when it is clicked', async () => {
    await render();
    slices()[1].dispatchEvent(new MouseEvent('mousemove'));
    image().dispatchEvent(new FocusEvent('focus')); // jsdom: not :focus-visible, as a click
    fixture.detectChanges();
    expect(tooltip()).toBe('File: 300');
    image().dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(tooltip()).toBeUndefined();
    expect(live()).toBe('');
  });

  it('describes the chart without a placeholder when the page passes no label', async () => {
    fixture.componentInstance.label.set(undefined as unknown as string);
    await render([{ label: 'Note', value: 1 }]);
    expect(image().getAttribute('aria-label')).not.toContain('{{');
  });

  it('places the first slice’s tooltip on its arc, inside the drawing', async () => {
    await render([
      { label: 'Note', value: 1 },
      { label: 'File', value: 1 },
    ]);
    keyboardFocus();
    const tip = host().querySelector('.nxs-chart-tooltip') as HTMLElement;
    // Half the ring clockwise from 12 o'clock: the first slice's middle is at 3 o'clock.
    expect(parseFloat(tip.style.left)).toBeGreaterThan(90);
    expect(parseFloat(tip.style.top)).toBeCloseTo(50, 0);
    expect(tip.style.transform).toMatch(/^translate\(-9\d(\.\d+)?%, -100%\)$/);
  });

  it('shows no tooltip on focus with nothing drawn', async () => {
    await render([{ label: 'Note', value: 0 }]);
    keyboardFocus();
    press('ArrowRight');
    expect(tooltip()).toBeUndefined();
  });

  it('follows a change of catalogue', async () => {
    await render([{ label: 'Note', value: 1 }]);
    TestBed.inject(TranslateService).setTranslation(
      'en',
      { 'satori-components': { chart: { description: '{{ label }} — {{ values }}' } } },
      true,
    );
    fixture.detectChanges();
    expect(image().getAttribute('aria-label')).toBe('Documents by type — Note: 1');
  });
});
