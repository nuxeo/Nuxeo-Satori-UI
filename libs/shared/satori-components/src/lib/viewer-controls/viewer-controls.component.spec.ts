import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIcon } from '@angular/material/icon';
import { By } from '@angular/platform-browser';

import { NxsViewerControlsComponent } from './viewer-controls.component';

@Component({
  standalone: true,
  imports: [NxsViewerControlsComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-viewer-controls
      [page]="page()"
      [pageCount]="pageCount()"
      [zoom]="zoom()"
      [paged]="paged()"
      [thumbnailsOpen]="thumbnailsOpen()"
      [selectedPages]="selectedPages()"
      [fullscreen]="fullscreen()"
      [label]="label()"
      (pageChange)="pages.push($event)"
      (zoomChange)="zooms.push($event)"
      (rotate)="rotations.push($event)"
      (thumbnailsToggle)="thumbnailToggles = thumbnailToggles + 1"
      (fullscreenToggle)="fullscreenToggles = fullscreenToggles + 1"
    />
  `,
})
class HostComponent {
  readonly page = signal(3);
  readonly pageCount = signal(6);
  readonly zoom = signal(100);
  readonly paged = signal(true);
  readonly thumbnailsOpen = signal(false);
  readonly selectedPages = signal<readonly number[]>([]);
  readonly fullscreen = signal(false);
  readonly label = signal('');
  readonly pages: number[] = [];
  readonly zooms: number[] = [];
  readonly rotations: (readonly number[])[] = [];
  thumbnailToggles = 0;
  fullscreenToggles = 0;
}

describe('NxsViewerControlsComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string): T | null => el().querySelector<T>(selector);
  const button = (name: string): HTMLButtonElement | null =>
    q<HTMLButtonElement>(`.nxs-viewer-controls__${name}`);
  const pageField = (): HTMLInputElement => q<HTMLInputElement>('.nxs-viewer-controls__page')!;
  const zoomField = (): HTMLInputElement => q<HTMLInputElement>('.nxs-viewer-controls__zoom')!;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function type(field: HTMLInputElement, text: string, key?: 'Enter'): Promise<void> {
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event('input'));
    if (key) field.dispatchEvent(new KeyboardEvent('keydown', { key }));
    await render();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it('is a named group, and takes the name it is given unless it shows nothing', async () => {
    const toolbar = q('[role="group"]');
    expect(toolbar?.getAttribute('aria-label')).toBe('Viewer controls');

    host.label.set('Controls for Invoice.pdf');
    await render();
    expect(toolbar?.getAttribute('aria-label')).toBe('Controls for Invoice.pdf');

    for (const blank of ['   ', '​']) {
      host.label.set(blank);
      await render();
      expect(toolbar?.getAttribute('aria-label')).toBe('Viewer controls');
    }
  });

  it('scrolls a narrow bar so the focused control shows its whole ring', () => {
    // The phone layout: a 304px bar (12px padding) holding 384px of controls. The button at 272px
    // to 304px shows its own box, so the browser does not scroll, but not its 4px ring.
    const bar = q('.nxs-viewer-controls__bar')!;
    Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 304 });
    Object.defineProperty(bar, 'scrollWidth', { configurable: true, value: 384 });
    bar.getBoundingClientRect = () => ({ left: 0, right: 304 }) as DOMRect;
    const target = button('zoom-out')!;
    // jsdom applies no component styles: the ring the bar's buttons draw, set by hand.
    target.style.outlineStyle = 'solid';
    target.style.outlineWidth = '2px';
    target.style.outlineOffset = '2px';
    let left = 272;
    target.getBoundingClientRect = () => ({ left, right: left + 32 }) as DOMRect;
    bar.scrollLeft = 0;
    let scrolled = 0;
    Object.defineProperty(bar, 'scrollLeft', {
      configurable: true,
      get: () => scrolled,
      set: (value: number) => (scrolled = value),
    });
    target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(scrolled).toBe(4);

    // At the start edge it scrolls back the other way; well inside, it leaves the bar alone.
    left = 2;
    target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(scrolled).toBe(2);
    left = 100;
    target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(scrolled).toBe(2);
  });

  it('names every icon-only button', () => {
    expect(
      [...el().querySelectorAll('button')].map((node) => node.getAttribute('aria-label')),
    ).toEqual([
      'Page thumbnails',
      'Previous page',
      'Next page',
      'Zoom in',
      'Zoom out',
      'Rotate this page',
      'Full screen',
    ]);
    expect(pageField().getAttribute('aria-label')).toBe('Page number, of 6');
    expect(zoomField().getAttribute('aria-label')).toBe('Zoom');
  });

  // The prototype's toolbar (`.pv-toolbar` in the UX prototype), control by control.
  const sequence = (): string[] =>
    [...(q('[role="group"]')?.children ?? [])].map((node) => {
      const element = node as HTMLElement;
      if (element.classList.contains('nxs-viewer-controls__separator')) return '|';
      if (element instanceof HTMLInputElement) return `[${element.value}]`;
      return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
    });

  it('lays the controls out in the prototype order, with its two separators', () => {
    expect(sequence()).toEqual([
      'Page thumbnails',
      '|',
      'Previous page',
      'Next page',
      'Showing',
      '[3]',
      'of 6',
      '|',
      '[100%]',
      'Zoom in',
      'Zoom out',
      'Rotate this page',
      'Full screen',
    ]);
  });

  it('keeps the prototype order for a picture: zoom, rotate, full screen', async () => {
    host.paged.set(false);
    await render();
    // A picture has no pages: Rotate names the image, not "this page".
    expect(sequence()).toEqual(['[100%]', 'Zoom in', 'Zoom out', 'Rotate image', 'Full screen']);
  });

  it('uses the Satori icon whose glyph the prototype draws for each control', () => {
    // Matched by SVG path against @hylandsoftware/satori-icons: the prototype's thumbnails glyph
    // is `grid_view`, not Satori's `thumbnails`. Full screen has no exact Satori match.
    const icons = fixture.debugElement
      .queryAll(By.directive(MatIcon))
      .map((node) => node.injector.get(MatIcon).svgIcon);
    expect(icons).toEqual([
      'grid_view',
      'chevron_up',
      'chevron_down',
      'zoom_in',
      'zoom_out',
      'rotate_right',
      'fullscreen',
    ]);
  });

  it('shows the page, the page count and the zoom', () => {
    expect(pageField().value).toBe('3');
    expect(q('.nxs-viewer-controls__of')?.textContent?.trim()).toBe('of 6');
    expect(zoomField().value).toBe('100%');
  });

  it('asks for the neighbouring page', () => {
    button('next')?.click();
    button('previous')?.click();
    expect(host.pages).toEqual([4, 2]);
  });

  it('disables Previous on the first page and Next on the last', async () => {
    host.page.set(1);
    await render();
    expect(button('previous')?.disabled).toBe(true);
    expect(button('next')?.disabled).toBe(false);

    host.page.set(6);
    await render();
    expect(button('previous')?.disabled).toBe(false);
    expect(button('next')?.disabled).toBe(true);
  });

  it('asks for nothing from a disabled page button', async () => {
    host.page.set(1);
    host.pageCount.set(1);
    await render();
    const bar = fixture.debugElement.children[0].componentInstance as NxsViewerControlsComponent;
    bar.previousPage();
    bar.nextPage();
    expect(host.pages).toEqual([]);
  });

  it('goes to a typed page on Enter, limited to the file', async () => {
    await type(pageField(), '5', 'Enter');
    await type(pageField(), '99', 'Enter');
    await type(pageField(), '0', 'Enter');
    expect(host.pages).toEqual([5, 6, 1]);
  });

  it('shows the limited page in the field after Enter', async () => {
    await type(pageField(), '99', 'Enter');
    expect(pageField().value).toBe('6');
  });

  it('keeps the current page for text that is not a number, and emits nothing', async () => {
    await type(pageField(), 'abc', 'Enter');
    expect(host.pages).toEqual([]);
    expect(pageField().value).toBe('3');
  });

  it('does not move until Enter, and goes back to the page in force on blur', async () => {
    await type(pageField(), '5');
    expect(host.pages).toEqual([]);
    pageField().dispatchEvent(new Event('blur'));
    await render();
    expect(pageField().value).toBe('3');
  });

  it('follows the page the host moves to', async () => {
    host.page.set(4);
    await render();
    expect(pageField().value).toBe('4');
  });

  it('steps the zoom to the next level, and disables each end', async () => {
    button('zoom-in')?.click();
    button('zoom-out')?.click();
    expect(host.zooms).toEqual([125, 75]);

    host.zoom.set(400);
    await render();
    expect(button('zoom-in')?.disabled).toBe(true);
    expect(button('zoom-out')?.disabled).toBe(false);

    host.zoom.set(25);
    await render();
    expect(button('zoom-in')?.disabled).toBe(false);
    expect(button('zoom-out')?.disabled).toBe(true);
  });

  it('asks for nothing from a disabled zoom button', async () => {
    host.zoom.set(400);
    await render();
    const bar = fixture.debugElement.children[0].componentInstance as NxsViewerControlsComponent;
    bar.zoomIn();
    host.zoom.set(25);
    await render();
    bar.zoomOut();
    expect(host.zooms).toEqual([]);
  });

  it('applies a typed zoom on Enter: rounded, limited, with or without the percent sign', async () => {
    await type(zoomField(), '150.6%', 'Enter');
    await type(zoomField(), '1000', 'Enter');
    await type(zoomField(), '10', 'Enter');
    expect(host.zooms).toEqual([151, 400, 25]);
    expect(zoomField().value).toBe('25%');
  });

  it('keeps the zoom for text that is not a number, and resets the field on blur', async () => {
    await type(zoomField(), 'big', 'Enter');
    expect(host.zooms).toEqual([]);
    expect(zoomField().value).toBe('100%');

    await type(zoomField(), '200');
    zoomField().dispatchEvent(new Event('blur'));
    await render();
    expect(host.zooms).toEqual([]);
    expect(zoomField().value).toBe('100%');
  });

  it('rotates the page on screen while the thumbnails column is closed', async () => {
    host.selectedPages.set([1, 2]);
    await render();
    button('rotate')?.click();
    expect(host.rotations).toEqual([[3]]);
    expect(button('rotate')?.getAttribute('aria-label')).toBe('Rotate this page');
  });

  it('rotates the selected pages while the column is open, and says how many', async () => {
    host.thumbnailsOpen.set(true);
    host.selectedPages.set([5, 2]);
    await render();
    expect(button('rotate')?.getAttribute('aria-label')).toBe('Rotate 2 selected pages');
    button('rotate')?.click();
    expect(host.rotations).toEqual([[2, 5]]);

    host.selectedPages.set([4]);
    await render();
    expect(button('rotate')?.getAttribute('aria-label')).toBe('Rotate the selected page');
    button('rotate')?.click();
    expect(host.rotations.at(-1)).toEqual([4]);

    host.selectedPages.set([3]);
    await render();
    expect(button('rotate')?.getAttribute('aria-label')).toBe('Rotate this page');
  });

  it('shows the thumbnails column state and asks to toggle it', async () => {
    expect(button('thumbnails')?.getAttribute('aria-pressed')).toBe('false');
    host.thumbnailsOpen.set(true);
    await render();
    expect(button('thumbnails')?.getAttribute('aria-pressed')).toBe('true');
    button('thumbnails')?.click();
    expect(host.thumbnailToggles).toBe(1);
  });

  it('shows full screen state in the label and pressed state, and asks to toggle it', async () => {
    const full = button('fullscreen');
    const icon = (): string =>
      fixture.debugElement
        .query(By.css('.nxs-viewer-controls__fullscreen'))
        .query(By.directive(MatIcon))
        .injector.get(MatIcon).svgIcon;
    expect(full?.getAttribute('aria-pressed')).toBe('false');
    expect(icon()).toBe('fullscreen');

    host.fullscreen.set(true);
    await render();
    expect(full?.getAttribute('aria-pressed')).toBe('true');
    expect(full?.getAttribute('aria-label')).toBe('Exit full screen');
    expect(icon()).toBe('exit_fullscreen');

    full?.click();
    expect(host.fullscreenToggles).toBe(1);
  });

  it('hides the thumbnails toggle and the page controls for a file without pages', async () => {
    host.paged.set(false);
    host.thumbnailsOpen.set(true);
    host.selectedPages.set([2, 3]);
    await render();
    expect(button('thumbnails')).toBeNull();
    expect(button('previous')).toBeNull();
    expect(q('.nxs-viewer-controls__page')).toBeNull();
    expect(zoomField()).not.toBeNull();
    button('rotate')?.click();
    expect(host.rotations).toEqual([[1]]);
    expect(button('rotate')?.getAttribute('aria-label')).toBe('Rotate image');
  });

  it('treats a broken page count and page as one page', async () => {
    host.pageCount.set(Number.NaN);
    host.page.set(Number.NaN);
    await render();
    expect(pageField().value).toBe('1');
    expect(q('.nxs-viewer-controls__of')?.textContent?.trim()).toBe('of 1');
    expect(button('previous')?.disabled).toBe(true);
    expect(button('next')?.disabled).toBe(true);
  });
});
