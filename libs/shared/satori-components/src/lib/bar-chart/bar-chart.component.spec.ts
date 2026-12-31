import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import type { NxsChartDatum, NxsChartValueFormatter } from '../chart/chart-geometry';
import { NxsBarChartComponent, type NxsBarChartOrientation } from './bar-chart.component';

@Component({
  standalone: true,
  imports: [NxsBarChartComponent],
  template: `
    <nxs-bar-chart
      [label]="label()"
      [data]="data()"
      [orientation]="orientation()"
      [valueFormatter]="formatter()"
    />
  `,
})
class HostComponent {
  readonly label = signal('Top creators');
  readonly data = signal<readonly NxsChartDatum[]>([]);
  readonly orientation = signal<NxsBarChartOrientation>('horizontal');
  readonly formatter = signal<NxsChartValueFormatter | null>(null);
}

const CREATORS: readonly NxsChartDatum[] = [
  { label: 'Ana', value: 40 },
  { label: 'Bo', value: 20 },
  { label: 'Cy', value: 10 },
];

describe('NxsBarChartComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const image = (): HTMLElement => host().querySelector('[role="img"]') as HTMLElement;
  const tooltip = (): HTMLElement | null => host().querySelector('.nxs-chart-tooltip');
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
  const styles = (selector: string, property: 'width' | 'height' | 'bottom'): string[] =>
    [...host().querySelectorAll<HTMLElement>(selector)].map((el) => el.style[property]);

  async function render(
    data: unknown = CREATORS,
    orientation: NxsBarChartOrientation = 'horizontal',
  ): Promise<void> {
    fixture.componentInstance.data.set(data as readonly NxsChartDatum[]);
    fixture.componentInstance.orientation.set(orientation);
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

  describe('as a bar list (the default)', () => {
    it('is an image whose description names every bar and its value', async () => {
      await render();
      expect(image().classList).toContain('nxs-bar-chart__list');
      expect(image().getAttribute('aria-label')).toBe('Top creators: Ana: 40, Bo: 20, Cy: 10');
    });

    it('shows each name and value as text, and scales bars to the largest', async () => {
      await render();
      expect(texts('.nxs-bar-chart__label')).toEqual(['Ana', 'Bo', 'Cy']);
      expect(texts('.nxs-bar-chart__value')).toEqual(['40', '20', '10']);
      expect(styles('.nxs-bar-chart__bar', 'width')).toEqual(['100%', '50%', '25%']);
    });

    it('draws every bar in the first colour unless a bar names its own', async () => {
      await render([...CREATORS, { label: 'Di', value: 5, color: 'red' }]);
      expect(
        [...host().querySelectorAll('.nxs-bar-chart__bar')].map((bar) => bar.classList[1]),
      ).toEqual([
        'nxs-chart-mark--purple',
        'nxs-chart-mark--purple',
        'nxs-chart-mark--purple',
        'nxs-chart-mark--red',
      ]);
      for (const label of host().querySelectorAll('.nxs-bar-chart__label, .nxs-bar-chart__value')) {
        expect(label.className).not.toMatch(/nxs-chart-mark--/);
      }
    });

    it('draws no bar length when every value is 0, and says there is no data with none', async () => {
      await render([{ label: 'Ana', value: 0 }]);
      expect(styles('.nxs-bar-chart__bar', 'width')).toEqual(['0%']);
      await render([]);
      expect(image().getAttribute('aria-label')).toBe('Top creators: No data');
    });

    it('treats an orientation it does not know as the bar list', async () => {
      await render(CREATORS, 'diagonal' as NxsBarChartOrientation);
      expect(host().querySelector('.nxs-bar-chart__list')).not.toBeNull();
    });
  });

  describe('as columns', () => {
    it('is an image whose description names every column and its value', async () => {
      await render(CREATORS, 'vertical');
      expect(image().classList).toContain('nxs-chart-plot');
      expect(image().getAttribute('aria-label')).toBe('Top creators: Ana: 40, Bo: 20, Cy: 10');
    });

    it('scales columns to an axis of four equal steps from 0', async () => {
      await render(CREATORS, 'vertical');
      expect(texts('.nxs-chart-plot__tick')).toEqual(['0', '10', '20', '30', '40']);
      expect(styles('.nxs-chart-plot__gridline', 'bottom')).toEqual([
        '0%',
        '25%',
        '50%',
        '75%',
        '100%',
      ]);
      expect(styles('.nxs-bar-chart__column', 'height')).toEqual(['100%', '50%', '25%']);
    });

    it('labels the first and last column, and names the highest in a note', async () => {
      await render(CREATORS, 'vertical');
      expect(texts('.nxs-chart-plot__categories span')).toEqual(['Ana', 'Cy']);
      expect(texts('.nxs-chart-note')).toEqual(['Highest: Ana, 40']);
    });

    it('formats the axis and the note with the page’s formatter', async () => {
      fixture.componentInstance.formatter.set((value) => `${value}h`);
      await render(CREATORS, 'vertical');
      expect(texts('.nxs-chart-plot__tick').at(-1)).toBe('40h');
      expect(texts('.nxs-chart-note')).toEqual(['Highest: Ana, 40h']);
    });

    it('reads a small fraction as itself, not 0, on the axis and in the description', async () => {
      await render([{ label: 'Errors', value: 0.0002 }], 'vertical');
      expect(texts('.nxs-chart-plot__tick')).toEqual([
        '0',
        '0.00005',
        '0.0001',
        '0.00015',
        '0.0002',
      ]);
      expect(image().getAttribute('aria-label')).toBe('Top creators: Errors: 0.0002');
      expect(texts('.nxs-chart-note')).toEqual(['Highest: Errors, 0.0002']);
    });

    it('sizes the axis from every label, not only the top one', async () => {
      await render([{ label: 'Share', value: 1 }], 'vertical');
      // "0.75" is wider than the top label "1": each label has an invisible copy that sizes the axis.
      expect(texts('.nxs-chart-plot__axis-sizer')).toEqual(['0', '0.25', '0.5', '0.75', '1']);
    });

    it('shows no note while every value is 0, and keeps a four-step axis', async () => {
      await render([{ label: 'Mon', value: 0 }], 'vertical');
      expect(host().querySelector('.nxs-chart-note')).toBeNull();
      expect(texts('.nxs-chart-plot__tick')).toEqual(['0', '1', '2', '3', '4']);
      expect(texts('.nxs-chart-plot__categories span')).toEqual(['Mon', '']);
    });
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

  it('shows a bar’s tooltip at the end of its bar on hover', async () => {
    await render();
    const rows = host().querySelectorAll('.nxs-bar-chart__row');
    rows[1].dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(tooltip()?.textContent?.trim()).toBe('Bo: 20');
    expect(tooltip()?.closest('.nxs-bar-chart__row')).toBe(rows[1]);
    // Placed from the inline start, not the left, so it follows the bar in a right-to-left page.
    expect(tooltip()?.style.getPropertyValue('--nxs-bar-chart-at')).toBe('50');
    expect(tooltip()?.style.left).toBe('');
    image().dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(tooltip()).toBeNull();
  });

  it('moves between bars with the keyboard and announces each', async () => {
    await render();
    keyboardFocus();
    expect(tooltip()?.textContent?.trim()).toBe('Ana: 40');
    press('ArrowDown');
    expect(live()).toBe('Bo: 20');
    press('Home');
    expect(live()).toBe('Ana: 40');
  });

  it('places a column’s tooltip above its column', async () => {
    await render(CREATORS, 'vertical');
    const slots = host().querySelectorAll('.nxs-bar-chart__slot');
    slots[2].dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(tooltip()?.textContent?.trim()).toBe('Cy: 10');
    // The third of three columns is centred at 5/6 of the plot; 10 of 40 leaves 75% above it.
    expect(parseFloat(tooltip()!.style.left)).toBeCloseTo(83.333, 2);
    expect(tooltip()?.style.top).toBe('75%');
  });
});
