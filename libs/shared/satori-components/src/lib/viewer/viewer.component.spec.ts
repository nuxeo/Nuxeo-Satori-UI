import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';

import { NxsViewerPageThumbnailDirective } from '../viewer-pages/viewer-page-thumbnail.directive';
import { NXS_VIEWER_NOTE_MS, NxsViewerComponent } from './viewer.component';
import {
  NxsViewerPropertiesDirective,
  NxsViewerStageDirective,
  NxsViewerTitleBarDirective,
} from './viewer-slots.directive';

@Component({
  standalone: true,
  imports: [
    NxsViewerComponent,
    NxsViewerTitleBarDirective,
    NxsViewerStageDirective,
    NxsViewerPropertiesDirective,
    NxsViewerPageThumbnailDirective,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (open()) {
      <nxs-viewer
        [count]="count()"
        [(index)]="index"
        [paged]="paged()"
        [pageCount]="pageCount()"
        [editing]="editing()"
        [(propertiesOpen)]="propertiesOpen"
        [label]="label()"
        (closed)="closes = closes + 1"
      >
        <ng-template nxsViewerTitleBar let-bar>
          <div class="bar">
            <span class="position">{{ bar.index + 1 }} of {{ bar.count }}</span>
            <button class="previous" [disabled]="!bar.canPrevious" (click)="bar.previous()">
              Previous file
            </button>
            <button class="next" [disabled]="!bar.canNext" (click)="bar.next()">Next file</button>
            <button
              class="props"
              [attr.aria-pressed]="bar.propertiesOpen"
              (click)="bar.toggleProperties()"
            >
              Properties
            </button>
            <button class="fullscreen" (click)="bar.toggleFullscreen()">Full screen</button>
            <button class="note" (click)="bar.note('Link copied')">Copy link</button>
            <button class="close" (click)="bar.close()">Close preview</button>
          </div>
        </ng-template>
        <ng-template nxsViewerStage let-stage>
          <div class="stage" [attr.data-zoom]="stage.zoom" [attr.data-page]="stage.page">
            @for (p of pageNumbers(); track p) {
              <div
                class="page"
                [attr.data-nxs-viewer-page]="p"
                [attr.data-rotation]="stage.rotations.get(p) ?? 0"
              >
                <input class="field" aria-label="Field" />
              </div>
            }
          </div>
        </ng-template>
        <ng-template nxsViewerProperties let-file>
          <p class="props-body">Properties of file {{ file }}</p>
        </ng-template>
        @if (withThumbnail()) {
          <ng-template nxsViewerPageThumbnail let-page>
            <span class="thumb-image">p{{ page }}</span>
          </ng-template>
        }
      </nxs-viewer>
    }
  `,
})
class HostComponent {
  readonly open = signal(true);
  readonly count = signal(3);
  readonly index = signal(0);
  readonly paged = signal(true);
  readonly pageCount = signal(4);
  readonly editing = signal(false);
  readonly propertiesOpen = signal(false);
  readonly label = signal('');
  readonly withThumbnail = signal(false);
  closes = 0;

  pageNumbers(): number[] {
    return Array.from({ length: this.pageCount() }, (_, at) => at + 1);
  }
}

describe('NxsViewerComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let scrolled: Element[];

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const q = <T extends Element = HTMLElement>(selector: string): T | null =>
    el().querySelector<T>(selector);
  const screen = (): HTMLElement => q('[role="dialog"]') as HTMLElement;
  const stage = (): HTMLElement => q('.stage') as HTMLElement;
  const press = (
    key: string,
    target: Element = screen(),
    init: KeyboardEventInit = {},
  ): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const controlsButton = (name: string): HTMLButtonElement =>
    q(`nxs-viewer-controls button[aria-label="${name}"]`) as HTMLButtonElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    scrolled = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  afterEach(() => {
    vi.useRealTimers();
    // A failing test must not leave its requestAnimationFrame stub to the next one.
    vi.restoreAllMocks();
  });

  it('is a dialog, named for the file or "Document preview", and takes focus', async () => {
    // No aria-modal: it would make a menu or select panel in the overlay container unavailable.
    expect(screen().hasAttribute('aria-modal')).toBe(false);
    expect(screen().getAttribute('aria-label')).toBe('Document preview');
    expect(document.activeElement).toBe(screen());
    host.label.set('Invoice.pdf');
    await render();
    expect(screen().getAttribute('aria-label')).toBe('Invoice.pdf');
  });

  it('hides the page behind from assistive technology, but not the overlay container', async () => {
    host.open.set(false);
    await render();
    const make = (setup: (element: HTMLElement) => void): HTMLElement => {
      const element = document.createElement('div');
      setup(element);
      document.body.append(element);
      return element;
    };
    const behind = make(() => undefined);
    const overlays = make((element) => element.classList.add('cdk-overlay-container'));
    const announcer = make((element) => element.setAttribute('aria-live', 'polite'));
    const hiddenBefore = make((element) => element.setAttribute('aria-hidden', 'true'));
    try {
      host.open.set(true);
      await render();
      expect(behind.getAttribute('aria-hidden')).toBe('true');
      expect(overlays.hasAttribute('aria-hidden')).toBe(false);
      expect(announcer.hasAttribute('aria-hidden')).toBe(false);
      // The viewer's own path to <body> stays in the tree.
      expect(el().closest('[aria-hidden="true"]')).toBeNull();
      host.open.set(false);
      await render();
      expect(behind.hasAttribute('aria-hidden')).toBe(false);
      // What was hidden before the viewer opened stays hidden.
      expect(hiddenBefore.getAttribute('aria-hidden')).toBe('true');
    } finally {
      for (const element of [behind, overlays, announcer, hiddenBefore]) element.remove();
    }
  });

  it('makes inert what the Properties panel hides, the file area and the Pages column apart', async () => {
    // A 400px viewport with the Pages column open: the 368px panel lies over the page from 32px,
    // hiding the file area (112px to 400px) but only part of the 112px column.
    let edges: Record<string, [number, number]> = {
      '.nxs-viewer__properties': [32, 400],
      '.nxs-viewer__canvas': [112, 400],
      '.nxs-viewer__pages': [0, 112],
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const found = Object.entries(edges).find(([selector]) => this.matches(selector));
      const [left, right] = found ? found[1] : [0, 0];
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    const canvas = (): HTMLElement => q('.nxs-viewer__canvas') as HTMLElement;
    const pages = (): HTMLElement => q('nxs-viewer-pages') as HTMLElement;
    controlsButton('Page thumbnails').click();
    await render();
    (q('.field') as HTMLElement).focus();
    host.propertiesOpen.set(true);
    await render();
    expect(canvas().hasAttribute('inert')).toBe(true);
    expect(pages().hasAttribute('inert')).toBe(false);
    // Focus was in the file area the panel now hides: it moves to the panel.
    expect(document.activeElement).toBe(q('.nxs-viewer__properties'));

    // Narrower still, the panel hides the column too.
    edges = { ...edges, '.nxs-viewer__properties': [0, 320], '.nxs-viewer__canvas': [112, 320] };
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(pages().hasAttribute('inert')).toBe(true);

    // Wide enough that the panel sits beside the file area: nothing is hidden.
    edges = {
      '.nxs-viewer__properties': [832, 1200],
      '.nxs-viewer__canvas': [112, 832],
      '.nxs-viewer__pages': [0, 112],
    };
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(canvas().hasAttribute('inert')).toBe(false);
    expect(pages().hasAttribute('inert')).toBe(false);

    // Closing the panel never leaves anything inert.
    edges = { ...edges, '.nxs-viewer__properties': [32, 400], '.nxs-viewer__canvas': [112, 400] };
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(canvas().hasAttribute('inert')).toBe(true);
    host.propertiesOpen.set(false);
    await render();
    expect(canvas().hasAttribute('inert')).toBe(false);
  });

  it('makes inert a control the panel wholly hides in a region it only partly hides', async () => {
    // An 800px viewport: the panel lies over 432px to 800px. The file area (0 to 800px) is only
    // partly under it, but the field on page 1, at 600px to 700px, is wholly under it.
    let fieldOne: [number, number] = [600, 700];
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const edges: [number, number] = this.matches('.nxs-viewer__properties')
        ? [432, 800]
        : this.matches('.nxs-viewer__canvas')
          ? [0, 800]
          : this.matches('.field')
            ? this.closest('[data-nxs-viewer-page="1"]')
              ? fieldOne
              : [100, 200]
            : [0, 0];
      const [left, right] = edges;
      return { left, right, top: 0, bottom: 40, width: right - left, height: 40 } as DOMRect;
    });
    const fields = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('.field')];
    fields()[0].focus();
    host.propertiesOpen.set(true);
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(false);
    expect(fields().map((field) => field.hasAttribute('inert'))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Focus was on the field the panel now hides: it moves to the panel.
    expect(document.activeElement).toBe(q('.nxs-viewer__properties'));

    // Scrolled sideways, the field comes out from under the panel and back into the Tab order.
    fieldOne = [300, 400];
    // Only the viewer's own frame runs at once; Angular's scheduler keeps its real one.
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 1;
    });
    q('.nxs-viewer__canvas')?.dispatchEvent(new Event('scroll'));
    frame.mockRestore();
    expect(fields()[0].hasAttribute('inert')).toBe(false);
    await render();
    expect(fields()[0].hasAttribute('inert')).toBe(false);

    // A field the host made inert is the host's: closing the panel leaves it so.
    fieldOne = [600, 700];
    fields()[1].setAttribute('inert', '');
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(fields()[0].hasAttribute('inert')).toBe(true);
    host.propertiesOpen.set(false);
    await render();
    expect(fields().map((field) => field.hasAttribute('inert'))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it('follows a language change in its fallback name', async () => {
    const translate = TestBed.inject(TranslateService);
    const before = translate.getCurrentLang() ?? 'en';
    translate.setTranslation(
      'fr',
      { 'satori-components.viewer.label': 'Aperçu du document' },
      true,
    );
    translate.use('fr');
    await render();
    expect(screen().getAttribute('aria-label')).toBe('Aperçu du document');
    translate.use(before);
    await render();
    expect(screen().getAttribute('aria-label')).toBe('Document preview');
  });

  it('brings focus back to the screen when the focused control disables itself', async () => {
    const next = controlsButton('Next page');
    next.focus();
    for (let step = 0; step < 3; step += 1) {
      next.click();
      await render();
    }
    expect(next.disabled).toBe(true);
    expect(document.activeElement).toBe(screen());
    press('Escape', document.activeElement as HTMLElement);
    expect(host.closes).toBe(1);
  });

  it('stops the page behind from scrolling while open, and gives it back on close', async () => {
    expect(document.documentElement.style.overflow).toBe('hidden');
    host.open.set(false);
    await render();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('gives the title bar the file position, and steps without wrapping', async () => {
    expect(q('.position')?.textContent).toBe('1 of 3');
    expect(q<HTMLButtonElement>('.previous')?.disabled).toBe(true);
    q('.next')?.click();
    q('.next')?.click();
    await render();
    expect(host.index()).toBe(2);
    expect(q('.position')?.textContent).toBe('3 of 3');
    expect(q<HTMLButtonElement>('.next')?.disabled).toBe(true);
  });

  it('steps files with Left and Right, but not from a field', async () => {
    press('ArrowRight');
    await render();
    expect(host.index()).toBe(1);
    press('ArrowLeft', q('.field') as HTMLElement);
    await render();
    expect(host.index()).toBe(1);
    press('ArrowLeft');
    await render();
    expect(host.index()).toBe(0);
  });

  it('does not step files while a property is being edited', async () => {
    host.editing.set(true);
    await render();
    expect(q<HTMLButtonElement>('.next')?.disabled).toBe(true);
    press('ArrowRight');
    q('.next')?.click();
    await render();
    expect(host.index()).toBe(0);
  });

  it('closes on Escape and on Close preview', async () => {
    const escape = press('Escape');
    expect(escape.defaultPrevented).toBe(true);
    expect(host.closes).toBe(1);
    q('.close')?.click();
    expect(host.closes).toBe(2);
  });

  it('leaves Escape to whatever inside handled it first', () => {
    q('.field')?.addEventListener('keydown', (event) => event.preventDefault());
    press('Escape', q('.field') as HTMLElement);
    expect(host.closes).toBe(0);
  });

  it('lets an overlay take the first Escape: a tooltip closes, the viewer stays', () => {
    // The CDK's overlay keyboard dispatcher listens on <body>; a visible tooltip handles Escape
    // there, after the viewer's own section has seen the key.
    const tooltip = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.body.addEventListener('keydown', tooltip);
    try {
      press('Escape', controlsButton('Zoom in'));
      expect(host.closes).toBe(0);
    } finally {
      document.body.removeEventListener('keydown', tooltip);
    }
    // With the tooltip gone, the next Escape closes the viewer.
    press('Escape', controlsButton('Zoom in'));
    expect(host.closes).toBe(1);
  });

  it('leaves focus in an open overlay when the host changes the file', async () => {
    // The title bar's More menu, open in the overlay container outside the viewer.
    const overlays = document.createElement('div');
    overlays.className = 'cdk-overlay-container';
    const item = document.createElement('button');
    overlays.append(item);
    document.body.append(overlays);
    try {
      item.focus();
      host.index.set(1);
      await render();
      expect(document.activeElement).toBe(item);
    } finally {
      overlays.remove();
    }
  });

  it('shows the controls bar for paged documents only', async () => {
    expect(q('nxs-viewer-controls')).not.toBeNull();
    host.paged.set(false);
    await render();
    expect(q('nxs-viewer-controls')).toBeNull();
    expect(q('.nxs-viewer__doc--paged')).toBeNull();
  });

  it('zooms and turns pages through the stage', async () => {
    expect(stage().dataset['zoom']).toBe('100');
    controlsButton('Zoom in').click();
    controlsButton('Rotate this page').click();
    await render();
    expect(stage().dataset['zoom']).toBe('125');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('90');
  });

  it('goes to a page and scrolls the stage to it', async () => {
    controlsButton('Next page').click();
    await render();
    expect(stage().dataset['page']).toBe('2');
    expect(scrolled).toContain(q('[data-nxs-viewer-page="2"]'));
  });

  it('opens the Pages column, and rotates the selected pages', async () => {
    expect(q('nxs-viewer-pages')).toBeNull();
    controlsButton('Page thumbnails').click();
    await render();
    expect(q('nxs-viewer-pages')).not.toBeNull();
    const thumb = (n: number) =>
      q(`nxs-viewer-pages button[aria-label="Go to page ${n}"]`) as HTMLElement;
    thumb(3).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await render();
    expect(controlsButton('Rotate 2 selected pages')).not.toBeNull();
    controlsButton('Rotate 2 selected pages').click();
    await render();
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('90');
    expect(q('[data-nxs-viewer-page="3"]')?.getAttribute('data-rotation')).toBe('90');
    expect(q('[data-nxs-viewer-page="2"]')?.getAttribute('data-rotation')).toBe('0');
  });

  it('passes the host page thumbnail template to the Pages column', async () => {
    host.withThumbnail.set(true);
    controlsButton('Page thumbnails').click();
    await render();
    expect([...el().querySelectorAll('.thumb-image')].map((node) => node.textContent)).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
    ]);
  });

  it('starts each file again at page 1, 100%, upright, with the Pages column hidden', async () => {
    controlsButton('Page thumbnails').click();
    controlsButton('Zoom in').click();
    controlsButton('Rotate this page').click();
    controlsButton('Next page').click();
    await render();
    q('.next')?.click();
    await render();
    expect(stage().dataset['zoom']).toBe('100');
    expect(stage().dataset['page']).toBe('1');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('0');
    expect(q('nxs-viewer-pages')).toBeNull();
  });

  it('keeps the Properties panel open or closed between files', async () => {
    expect(q('aside[aria-label="Properties"]')).toBeNull();
    q('.props')?.click();
    await render();
    expect(host.propertiesOpen()).toBe(true);
    expect(q('.props')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('.props-body')?.textContent).toBe('Properties of file 0');
    q('.next')?.click();
    await render();
    expect(q('.props-body')?.textContent).toBe('Properties of file 1');
  });

  it('shows a note for 3.2 seconds', async () => {
    vi.useFakeTimers();
    q('.note')?.click();
    await render();
    expect(q('[role="status"]')?.textContent?.trim()).toBe('Link copied');
    vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
    await render();
    expect(q('[role="status"]')?.textContent?.trim()).toBe('');
  });

  it('says so when the browser has no full screen', async () => {
    q('.fullscreen')?.click();
    await render();
    expect(q('[role="status"]')?.textContent?.trim()).toBe('Full screen is not available here.');
  });

  it('enters full screen on the screen when the browser allows it', async () => {
    const request = vi.fn(() => Promise.resolve());
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    screen().requestFullscreen = request;
    q('.fullscreen')?.click();
    expect(request).toHaveBeenCalled();
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
  });

  it('follows the page on screen as the stage scrolls', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 1;
    });
    const canvas = q('.nxs-viewer__canvas') as HTMLElement;
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 1000 });
    const tops = [-900, -50, 400, 1200];
    for (const [at, top] of tops.entries()) {
      const page = q(`[data-nxs-viewer-page="${at + 1}"]`) as HTMLElement;
      page.getBoundingClientRect = () => ({ top }) as DOMRect;
    }
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('2');
    vi.restoreAllMocks();
  });

  /** jsdom does not lay out: the canvas's scroll box, stubbed. */
  function stubCanvas(
    box: Partial<
      Record<'scrollTop' | 'scrollLeft' | 'scrollHeight' | 'scrollWidth' | 'clientWidth', number>
    >,
  ) {
    const canvas = q('.nxs-viewer__canvas') as HTMLElement;
    for (const [name, value] of Object.entries({
      scrollTop: 0,
      scrollLeft: 0,
      clientHeight: 1000,
      scrollHeight: 4000,
      clientWidth: 800,
      scrollWidth: 800,
      ...box,
    })) {
      Object.defineProperty(canvas, name, { configurable: true, writable: true, value });
    }
    return canvas;
  }

  it('keeps the page it scrolled to, until the user scrolls; the end of the file is the last page', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 1;
    });
    const canvas = stubCanvas({});
    // At a low zoom page 3's top is past the reading line too once page 2 is at the top.
    const tops = [-900, 0, 300, 600];
    for (const [at, top] of tops.entries()) {
      const page = q(`[data-nxs-viewer-page="${at + 1}"]`) as HTMLElement;
      page.getBoundingClientRect = () => ({ top }) as DOMRect;
      page.scrollIntoView = () => {
        canvas.scrollTop = 900;
      };
    }
    controlsButton('Next page').click();
    await render();
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('2');
    canvas.scrollTop = 950;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('3');
    // Scrolled to the end: page 4's top never reached the line, it is still the page on screen.
    canvas.scrollTop = 3000;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('4');
    vi.restoreAllMocks();
  });

  it('clears the note and scrolls the new file to its start, whoever changes index', async () => {
    q('.note')?.click();
    await render();
    const canvas = stubCanvas({ scrollTop: 700, scrollLeft: 120 });
    host.index.set(2);
    await render();
    expect(q('[role="status"]')?.textContent?.trim()).toBe('');
    expect([canvas.scrollTop, canvas.scrollLeft]).toEqual([0, 0]);
  });

  it('brings focus back to the screen when a step removes the focused thumbnail', async () => {
    controlsButton('Page thumbnails').click();
    await render();
    const thumb = q('nxs-viewer-pages button[aria-label="Go to page 2"]') as HTMLElement;
    thumb.focus();
    press('ArrowRight', thumb);
    await render();
    expect(host.index()).toBe(1);
    expect(q('nxs-viewer-pages')).toBeNull();
    expect(document.activeElement).toBe(screen());
    press('Escape', document.activeElement as HTMLElement);
    expect(host.closes).toBe(1);
  });

  it('leaves Left and Right to the file area when it scrolls sideways', async () => {
    const canvas = stubCanvas({ scrollWidth: 1600 });
    const event = press('ArrowRight', canvas);
    await render();
    expect(event.defaultPrevented).toBe(false);
    expect(host.index()).toBe(0);
    stubCanvas({ scrollWidth: 800 });
    press('ArrowRight', canvas);
    await render();
    expect(host.index()).toBe(1);
  });

  it('never ends the host page’s own full screen', async () => {
    const hostFullscreen = document.createElement('div');
    const exit = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve());
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => hostFullscreen,
    });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    document.exitFullscreen = exit;
    screen().requestFullscreen = request;
    q('.fullscreen')?.click();
    q('.close')?.click();
    expect(request).toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
    // Its own full screen it does leave on close.
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => screen(),
    });
    q('.close')?.click();
    expect(exit).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
  });
});
