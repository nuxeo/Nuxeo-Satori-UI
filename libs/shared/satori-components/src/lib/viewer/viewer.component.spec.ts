import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';

import { NxsViewerPageThumbnailDirective } from '../viewer-pages/viewer-page-thumbnail.directive';
import {
  NXS_VIEWER_NOTE_ACTION_MS,
  NXS_VIEWER_NOTE_MS,
  NxsViewerComponent,
} from './viewer.component';
import {
  NxsViewerBannerDirective,
  NxsViewerPropertiesDirective,
  NxsViewerStageDirective,
  NxsViewerTitleBarDirective,
  type NxsViewerNoteAction,
} from './viewer-slots.directive';

@Component({
  standalone: true,
  imports: [
    NxsViewerComponent,
    NxsViewerTitleBarDirective,
    NxsViewerBannerDirective,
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
        [zoomable]="zoomable()"
        [pageCount]="pageCount()"
        [editing]="editing()"
        [(propertiesOpen)]="propertiesOpen"
        [label]="label()"
        [sessionId]="sessionId()"
        [fileKey]="fileKey()"
        (closed)="closes = closes + 1; lastClosed = $event"
      >
        <ng-template nxsViewerTitleBar let-bar>
          <div class="bar">
            <span class="position">{{ bar.index + 1 }} of {{ bar.count }}</span>
            <span class="bar-page">{{ bar.page }}</span>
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
            <button
              class="note-undo"
              (click)="bar.note('Added “a.pdf” to the clipboard.', undoFor(bar))"
            >
              Add to Clipboard
            </button>
            <button class="close" (click)="bar.close()">Close preview</button>
          </div>
        </ng-template>
        @if (withBanner()) {
          <ng-template nxsViewerBanner>
            @if (bannerText(); as text) {
              <p class="notice">{{ text }}</p>
            }
          </ng-template>
        }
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
        @if (withProperties()) {
          <ng-template nxsViewerProperties let-file>
            <p class="props-body">Properties of file {{ file }}</p>
          </ng-template>
        }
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
  readonly zoomable = signal(false);
  readonly pageCount = signal(4);
  readonly editing = signal(false);
  readonly propertiesOpen = signal(false);
  readonly label = signal('');
  readonly withThumbnail = signal(false);
  readonly withProperties = signal(true);
  readonly withBanner = signal(false);
  readonly bannerText = signal('');
  readonly sessionId = signal<number | null>(null);
  readonly fileKey = signal<string | null>(null);
  /** The pages the stage has drawn; all of them when `null`. */
  readonly drawn = signal<number[] | null>(null);
  /** What a note's Undo runs: here, only counted, and where focus was when it ran. */
  readonly undoRuns: (Element | null)[] = [];
  /** The note's Undo: counted, and followed by a note of its own, as the viewer host's is. */
  undoFor(bar: { note: (text: string) => void }): NxsViewerNoteAction {
    return {
      label: 'Undo',
      accessibleName: 'Undo adding “a.pdf” to the clipboard',
      run: () => {
        this.undoRuns.push(document.activeElement);
        bar.note('Removed “a.pdf” from the clipboard.');
      },
    };
  }
  closes = 0;
  lastClosed: number | string | null | undefined;

  pageNumbers(): number[] {
    return this.drawn() ?? Array.from({ length: this.pageCount() }, (_, at) => at + 1);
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
  /**
   * Runs each animation frame as a microtask: before the spec's next `await`, but never inside a
   * signal's notification, where Angular's zoneless scheduler asks for a frame of its own.
   */
  const framesAtOnce = () =>
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      queueMicrotask(() => run(0));
      return 1;
    });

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
      // Inert too, so nothing behind can take focus, not even from script.
      expect(behind.hasAttribute('inert')).toBe(true);
      expect(overlays.hasAttribute('aria-hidden')).toBe(false);
      expect(overlays.hasAttribute('inert')).toBe(false);
      expect(announcer.hasAttribute('aria-hidden')).toBe(false);
      // The viewer's own path to <body> stays in the tree.
      expect(el().closest('[aria-hidden="true"]')).toBeNull();
      host.open.set(false);
      await render();
      expect(behind.hasAttribute('aria-hidden')).toBe(false);
      expect(behind.hasAttribute('inert')).toBe(false);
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

  const doc = (): HTMLElement => q('.nxs-viewer__doc') as HTMLElement;
  const stageBlockEnd = (): string => doc().style.getPropertyValue('--nxs-viewer-stage-block-end');

  it('shows the controls bar for a paged document, with room under the file for it', async () => {
    expect(q('nxs-viewer-controls')).not.toBeNull();
    expect(doc().classList.contains('nxs-viewer__doc--controls')).toBe(true);
    expect(stageBlockEnd()).toBe('112px');
  });

  it('shows no controls bar for a file without pages that is not zoomable (a video)', async () => {
    host.paged.set(false);
    await render();
    expect(q('nxs-viewer-controls')).toBeNull();
    expect(doc().classList.contains('nxs-viewer__doc--controls')).toBe(false);
    expect(stageBlockEnd()).toBe('24px');
  });

  it('shows zoom and rotate, without paging, for a zoomable file without pages (a picture)', async () => {
    host.paged.set(false);
    host.zoomable.set(true);
    await render();
    expect(q('nxs-viewer-controls')).not.toBeNull();
    expect(controlsButton('Zoom in')).not.toBeNull();
    expect(controlsButton('Rotate image')).not.toBeNull();
    expect(controlsButton('Full screen')).not.toBeNull();
    expect(controlsButton('Page thumbnails')).toBeNull();
    expect(controlsButton('Next page')).toBeNull();
    expect(q('nxs-viewer-controls input[aria-label^="Page number"]')).toBeNull();
    expect(q('nxs-viewer-pages')).toBeNull();
    expect(stageBlockEnd()).toBe('112px');
    // A paged file shows the bar whatever zoomable says.
    host.paged.set(true);
    host.zoomable.set(false);
    await render();
    expect(controlsButton('Page thumbnails')).not.toBeNull();
  });

  it('zooms and turns a picture as page 1, and starts again on the next file', async () => {
    host.paged.set(false);
    host.zoomable.set(true);
    await render();
    controlsButton('Zoom in').click();
    controlsButton('Rotate image').click();
    await render();
    expect(stage().dataset['zoom']).toBe('125');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('90');
    expect(q('[data-nxs-viewer-page="2"]')?.getAttribute('data-rotation')).toBe('0');
    q('.next')?.click();
    await render();
    expect(stage().dataset['zoom']).toBe('100');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('0');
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

  it('opens with the Properties panel open when the host does not say', async () => {
    const own = TestBed.createComponent(NxsViewerComponent);
    own.componentRef.setInput('count', 1);
    own.detectChanges();
    await own.whenStable();
    expect(own.componentInstance.propertiesOpen()).toBe(true);
    own.destroy();
  });

  it('shows no panel without a Properties template, and measures again when one comes', async () => {
    // A 360px phone: the panel, when it shows, lies over all of the file area.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [left, right] = this.matches('.nxs-viewer__properties, .nxs-viewer__canvas')
        ? [0, 360]
        : [0, 0];
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    const canvas = (): HTMLElement => q('.nxs-viewer__canvas') as HTMLElement;
    host.withProperties.set(false);
    host.propertiesOpen.set(true);
    await render();
    expect(q('aside[aria-label="Properties"]')).toBeNull();
    expect(canvas().hasAttribute('inert')).toBe(false);
    // The toggle keeps its state.
    expect(q('.props')?.getAttribute('aria-pressed')).toBe('true');
    host.withProperties.set(true);
    await render();
    expect(q('aside[aria-label="Properties"]')).not.toBeNull();
    expect(canvas().hasAttribute('inert')).toBe(true);
    host.withProperties.set(false);
    await render();
    expect(canvas().hasAttribute('inert')).toBe(false);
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

  it('announces the same note again: it is a new node in the live region', async () => {
    q('.note')?.click();
    await render();
    const first = q('[role="status"] span');
    expect(first?.textContent?.trim()).toBe('Link copied');
    q('.note')?.click();
    await render();
    const second = q('[role="status"] span');
    expect(second?.textContent?.trim()).toBe('Link copied');
    // A screen reader announces what is added to the region; the same text node is never re-added.
    expect(second).not.toBe(first);
  });

  it('lets focus move from control to control when a render runs while focus moves', async () => {
    // With zone.js a control's blur listener (a tooltip's) runs change detection during the move,
    // while the document's active element is momentarily <body>: that is not focus lost.
    const appRef = TestBed.inject(ApplicationRef);
    const previous = q<HTMLButtonElement>('.props') as HTMLButtonElement;
    const next = q<HTMLButtonElement>('.fullscreen') as HTMLButtonElement;
    previous.focus();
    const focusSpy = vi.spyOn(screen(), 'focus');
    const tick = () => appRef.tick();
    previous.addEventListener('focusout', tick);
    try {
      next.focus();
    } finally {
      previous.removeEventListener('focusout', tick);
    }
    await render();
    // Load-bearing: the viewer took no focus during the move. A browser's Tab stops where the
    // viewer puts focus, so taking it there kept Tab on the screen and its first control (jsdom
    // finishes the move whatever happens, so the final element alone would not show it).
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(next);
  });

  it('brings focus back to the screen when an overlay over it closes with focus in it', async () => {
    // A menu item or dialog in the overlay container, outside the viewer: once it is gone, focus
    // falls to <body>, and the keys must reach the viewer again.
    const item = document.createElement('button');
    document.body.append(item);
    item.focus();
    item.remove();
    await render();
    expect(document.activeElement).toBe(screen());
  });

  describe('banner', () => {
    it('draws the host’s notice across the screen, between the title bar and the canvas', async () => {
      host.withBanner.set(true);
      host.bannerText.set('This file is in the trash.');
      await render();
      const banner = q('.nxs-viewer__banner');
      expect(banner?.textContent?.trim()).toBe('This file is in the trash.');
      // In the screen's column: after the title bar, before the body with the canvas and panel.
      expect(banner?.previousElementSibling?.classList).toContain('nxs-viewer__bar');
      expect(banner?.nextElementSibling?.classList).toContain('nxs-viewer__body');
    });

    it('draws no banner area without the slot, and an empty one when the notice has nothing to say', async () => {
      await render();
      expect(q('.nxs-viewer__banner')).toBeNull();

      host.withBanner.set(true);
      await render();
      // The template is there but says nothing: the area holds no element, so it takes no space.
      expect(q('.nxs-viewer__banner')?.children.length).toBe(0);
    });
  });

  describe('a note with an action', () => {
    const undoButton = () => q<HTMLButtonElement>('.nxs-viewer__note-action');
    const noteText = () => q('[role="status"]')?.textContent?.trim();

    it('shows the action as a button named for what it undoes, outside the live region', async () => {
      q('.note-undo')?.click();
      await render();
      expect(noteText()).toBe('Added “a.pdf” to the clipboard.');
      expect(undoButton()?.textContent?.trim()).toBe('Undo');
      expect(undoButton()?.getAttribute('aria-label')).toBe('Undo adding “a.pdf” to the clipboard');
      expect(undoButton()?.type).toBe('button');
      // The status region says the note once; the button is not read into it.
      expect(q('[role="status"] button')).toBeNull();
      expect(q('[role="status"]')?.getAttribute('aria-live')).toBeNull();
      // Inside the dialog, so Tab reaches it while the focus trap holds.
      expect(screen().contains(undoButton())).toBe(true);
    });

    it('stays up for the Undo snackbar’s 8 seconds, not 3.2', async () => {
      vi.useFakeTimers();
      q('.note-undo')?.click();
      await render();
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
      await render();
      expect(undoButton()).not.toBeNull();
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_ACTION_MS - NXS_VIEWER_NOTE_MS);
      await render();
      expect(noteText()).toBe('');
      expect(undoButton()).toBeNull();
    });

    it('stays up while it has focus or the pointer, then gets its full time again', async () => {
      vi.useFakeTimers();
      q('.note-undo')?.click();
      await render();
      const box = q('.nxs-viewer__note') as HTMLElement;
      undoButton()?.focus();
      box.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_ACTION_MS * 3);
      await render();
      expect(undoButton()).not.toBeNull();
      box.dispatchEvent(new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_ACTION_MS * 3);
      await render();
      // Focus still holds it after the pointer has left.
      expect(undoButton()).not.toBeNull();
      screen().focus();
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_ACTION_MS - 1);
      await render();
      expect(undoButton()).not.toBeNull();
      vi.advanceTimersByTime(1);
      await render();
      expect(undoButton()).toBeNull();
    });

    it('closes the note, puts focus back in the viewer, then runs the action once', async () => {
      q('.note-undo')?.click();
      await render();
      undoButton()?.focus();
      undoButton()?.click();
      await render();
      expect(host.undoRuns).toEqual([screen()]);
      expect(undoButton()).toBeNull();
      // The action's own note, in the same place: no button.
      expect(noteText()).toBe('Removed “a.pdf” from the clipboard.');
      expect(document.activeElement).toBe(screen());
    });

    it('closes a note that replaced a focused Undo on time, though no focusout came', async () => {
      // Another note (a failed download, say) replaces the note while Undo has focus: the button
      // goes with focus in it, and a browser fires no focusout for a removed element.
      vi.useFakeTimers();
      q('.note-undo')?.click();
      await render();
      undoButton()?.focus();
      q('.note')?.click(); // a click from script: focus stays where it is
      await render();
      expect(undoButton()).toBeNull();
      // Load-bearing: the hold went with the button, so the replacing note keeps its 3.2 seconds.
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
      await render();
      expect(noteText()).toBe('');
      // And the next note is not held either.
      q('.note')?.click();
      await render();
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
      await render();
      expect(noteText()).toBe('');
    });

    it('keeps the pointer’s hold for the note Undo leads to, until the pointer leaves', async () => {
      vi.useFakeTimers();
      q('.note-undo')?.click();
      await render();
      const box = q('.nxs-viewer__note') as HTMLElement;
      box.dispatchEvent(new MouseEvent('mouseenter'));
      undoButton()?.click();
      await render();
      expect(noteText()).toBe('Removed “a.pdf” from the clipboard.');
      // Load-bearing: the pointer has not left, and no new mouseenter comes for the same box.
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS * 3);
      await render();
      expect(noteText()).toBe('Removed “a.pdf” from the clipboard.');
      box.dispatchEvent(new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
      await render();
      expect(noteText()).toBe('');
    });

    it('a plain note after it drops the action and keeps 3.2 seconds', async () => {
      vi.useFakeTimers();
      q('.note-undo')?.click();
      await render();
      q('.note')?.click();
      await render();
      expect(undoButton()).toBeNull();
      vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS);
      await render();
      expect(noteText()).toBe('');
    });

    it('is dropped with the note when the file changes', async () => {
      q('.note-undo')?.click();
      await render();
      q('.next')?.click();
      await render();
      expect(undoButton()).toBeNull();
      expect(host.undoRuns).toEqual([]);
    });
  });

  it('keeps a plain note up under the pointer, then gives it its 3.2 seconds again', async () => {
    vi.useFakeTimers();
    q('.note')?.click();
    await render();
    const box = q('.nxs-viewer__note') as HTMLElement;
    box.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(NXS_VIEWER_NOTE_MS * 2);
    await render();
    expect(q('[role="status"]')?.textContent?.trim()).toBe('Link copied');
    box.dispatchEvent(new MouseEvent('mouseleave'));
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
    framesAtOnce();
    // Scrolled down the file: not where opening it left the stage, which keeps page 1.
    const canvas = stubCanvas({ scrollTop: 950 });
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
    framesAtOnce();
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

  /**
   * Where Tab goes from `from`: jsdom has no Tab, and user-event's ignores `inert`, so this is the
   * browser's rule, in document order, wrapping as the viewer's focus trap does.
   */
  function tabFrom(from: HTMLElement): HTMLElement | undefined {
    const reachable = [
      ...screen().querySelectorAll<HTMLElement>(
        'button, input, select, textarea, a[href], [tabindex]',
      ),
    ].filter(
      (element) =>
        element.tabIndex >= 0 &&
        !(element as HTMLButtonElement).disabled &&
        !element.closest('[inert]'),
    );
    const at = reachable.indexOf(from);
    return reachable[(at + 1) % reachable.length];
  }

  it('makes inert a part whose every control the panel hides, though a strip of it shows', async () => {
    // 375px: the 368px panel starts at 7px, leaving 7px of the 112px Pages column showing, but
    // every thumbnail button (12px to 100px) under the panel.
    let edges: Record<string, [number, number]> = {
      '.nxs-viewer__properties': [7, 375],
      '.nxs-viewer__canvas': [112, 375],
      '.nxs-viewer__pages': [0, 112],
      'nxs-viewer-pages button': [12, 100],
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const found = Object.entries(edges).find(([selector]) => this.matches(selector));
      const [left, right] = found ? found[1] : [0, 0];
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    controlsButton('Page thumbnails').click();
    host.propertiesOpen.set(true);
    await render();
    expect(q('nxs-viewer-pages')?.hasAttribute('inert')).toBe(true);
    // Tab from the title bar's last control passes over the thumbnails and the file area.
    const next = tabFrom(q('.close') as HTMLElement);
    expect(next?.closest('nxs-viewer-pages')).toBeNull();
    expect(next?.closest('.nxs-viewer__canvas')).toBeNull();
    expect(next?.closest('nxs-viewer-controls')).not.toBeNull();

    // Wider, the panel sits over the page but not all of the file area: the fields on the page
    // (500px to 700px) are under it, so the file area is inert too.
    edges = {
      '.nxs-viewer__properties': [432, 800],
      '.nxs-viewer__canvas': [112, 800],
      '.nxs-viewer__pages': [0, 112],
      'nxs-viewer-pages button': [12, 100],
      '.field': [500, 700],
    };
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(true);
    expect(q('nxs-viewer-pages')?.hasAttribute('inert')).toBe(false);
    expect(tabFrom(q('.close') as HTMLElement)?.closest('nxs-viewer-pages')).not.toBeNull();

    // A field that shows keeps the file area reachable.
    edges = { ...edges, '.field': [200, 400] };
    window.dispatchEvent(new Event('resize'));
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(false);
  });

  it('shows no full-screen refusal that arrives after the file changed or the viewer closed', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    let refuse = (): void => undefined;
    screen().requestFullscreen = () =>
      new Promise<void>((_resolve, reject) => {
        refuse = () => reject(new Error('denied'));
      });
    try {
      q('.fullscreen')?.click();
      host.index.set(1);
      await render();
      refuse();
      await render();
      expect(q('[role="status"]')?.textContent?.trim()).toBe('');
      // After teardown: no note, and no timer started.
      screen().requestFullscreen = () =>
        new Promise<void>((_resolve, reject) => {
          refuse = () => reject(new Error('denied'));
        });
      q('.fullscreen')?.click();
      host.open.set(false);
      await render();
      const timers = vi.spyOn(window, 'setTimeout');
      refuse();
      await render();
      expect(timers.mock.calls.some(([, delay]) => delay === NXS_VIEWER_NOTE_MS)).toBe(false);
    } finally {
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    }
  });

  it('takes each control the panel hides out of the Tab order, and keeps the ones that show', async () => {
    // 800px: the panel covers 432px to 800px. Page 1's field shows (200px to 400px); the other
    // pages' fields lie under the panel (500px to 700px).
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      let edges: [number, number] = [0, 0];
      if (this.matches('.nxs-viewer__properties')) edges = [432, 800];
      else if (this.matches('.nxs-viewer__canvas')) edges = [0, 800];
      else if (this.matches('.field'))
        edges = this.closest('[data-nxs-viewer-page="1"]') ? [200, 400] : [500, 700];
      const [left, right] = edges;
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    const fields = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('.field')];
    const covered = fields()[2];
    covered.setAttribute('inert', '');
    fields()[1].focus();
    host.propertiesOpen.set(true);
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(false);
    expect(fields().map((field) => field.hasAttribute('inert'))).toEqual([false, true, true, true]);
    // Focus was on a field the panel now covers: it moves to the panel.
    expect(document.activeElement).toBe(q('.nxs-viewer__properties'));
    // Tab from the canvas reaches page 1's field and passes over the covered ones.
    const canvas = q('.nxs-viewer__canvas') as HTMLElement;
    expect(tabFrom(canvas)).toBe(fields()[0]);
    expect(tabFrom(fields()[0])?.classList.contains('field')).toBe(false);
    // The panel closes: each field gets back the inert it had.
    host.propertiesOpen.set(false);
    await render();
    expect(fields().map((field) => field.hasAttribute('inert'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  it('measures no control in a region the panel does not reach, render after render', async () => {
    // A wide screen: the panel lies beside the file area (800px to 1168px), not over it.
    let fieldReads = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      let edges: [number, number] = [0, 0];
      if (this.matches('.nxs-viewer__properties')) edges = [800, 1168];
      else if (this.matches('.nxs-viewer__canvas')) edges = [0, 800];
      else if (this.matches('.field')) {
        fieldReads++;
        edges = [200, 400];
      }
      const [left, right] = edges;
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    host.propertiesOpen.set(true);
    await render();
    host.index.set(1);
    await render();
    expect(fieldReads).toBe(0);
    expect(el().querySelectorAll('.field[inert]').length).toBe(0);
  });

  it('closes from its own full screen once the browser has left it, asking to leave once', async () => {
    const own = screen();
    let inFullscreen = true;
    let leave = (): void => undefined;
    const exit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          leave = () => {
            inFullscreen = false;
            resolve();
          };
        }),
    );
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => (inFullscreen ? own : null),
    });
    document.exitFullscreen = exit;
    try {
      q('.close')?.click();
      expect(exit).toHaveBeenCalledTimes(1);
      // Still in full screen: the host must not remove the viewer yet.
      expect(host.closes).toBe(0);
      // The toggle and a second close join the exit under way.
      q('.fullscreen')?.click();
      q('.close')?.click();
      expect(exit).toHaveBeenCalledTimes(1);
      leave();
      await render();
      expect(host.closes).toBe(1);

      // The host removes the viewer while its exit is still pending: teardown asks for no other.
      inFullscreen = true;
      q('.close')?.click();
      expect(exit).toHaveBeenCalledTimes(2);
      host.open.set(false);
      await render();
      expect(exit).toHaveBeenCalledTimes(2);
      leave();
      await render();
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    }
  });

  it('does not close a session opened while the last one’s full-screen exit was pending', async () => {
    const own = screen();
    let inFullscreen = true;
    let leave = (): void => undefined;
    document.exitFullscreen = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          leave = () => {
            inFullscreen = false;
            resolve();
          };
        }),
    );
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => (inFullscreen ? own : null),
    });
    try {
      host.sessionId.set(1);
      await render();
      q('.close')?.click();
      // Session 2 opens over the viewer before the browser has left full screen.
      host.sessionId.set(2);
      await render();
      leave();
      await render();
      expect(host.closes).toBe(0);
      expect(screen()).not.toBeNull();
      // Session 2 closes as any other does.
      q('.close')?.click();
      expect(host.closes).toBe(1);
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    }
  });

  it('says which session a close was asked in, even when the exit ends before the new one binds', async () => {
    const own = screen();
    let inFullscreen = true;
    let leave = (): void => undefined;
    document.exitFullscreen = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          leave = () => {
            inFullscreen = false;
            resolve();
          };
        }),
    );
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => (inFullscreen ? own : null),
    });
    try {
      host.sessionId.set(1);
      await render();
      const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
        .componentInstance as NxsViewerComponent;
      const emitted = new Promise<number | string | null>((resolve) => {
        const subscription = viewer.closed.subscribe((session) => {
          subscription.unsubscribe();
          resolve(session);
        });
      });
      q('.close')?.click();
      expect(host.closes).toBe(0);
      // Session 2 is set on the host, but the host is detached: it cannot bind to the viewer
      // before the exit ends.
      fixture.changeDetectorRef.detach();
      host.sessionId.set(2);
      leave();
      await expect(emitted).resolves.toBe(1);
      expect(host.closes).toBe(1);
      expect(host.lastClosed).toBe(1);
      fixture.changeDetectorRef.reattach();
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    }
  });

  it('closes with its session id, null when it has none', async () => {
    q('.close')?.click();
    expect(host.lastClosed).toBeNull();
    host.sessionId.set(7);
    await render();
    press('Escape');
    expect(host.lastClosed).toBe(7);
  });

  it('leaves keys to an input method that is composing text', () => {
    const escape = press('Escape', q('.field') as HTMLElement, { isComposing: true });
    press('ArrowRight', screen(), { isComposing: true });
    expect(escape.defaultPrevented).toBe(false);
    expect(host.closes).toBe(0);
    expect(host.index()).toBe(0);
  });

  it('measures what the panel hides again when the stage’s content changes', async () => {
    // 800px: the panel lies over the right of the file area. The first file's only control is
    // under it; the next file's shows.
    let field: [number, number] = [500, 700];
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const edges: Record<string, [number, number]> = {
        '.nxs-viewer__properties': [432, 800],
        '.nxs-viewer__canvas': [0, 800],
        '.field': field,
      };
      const found = Object.entries(edges).find(([selector]) => this.matches(selector));
      const [left, right] = found ? found[1] : [0, 0];
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    host.drawn.set([1]);
    host.propertiesOpen.set(true);
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(true);
    // The next file's page draws late, with its control in view: no toggle, no resize.
    field = [100, 300];
    host.drawn.set([1, 2]);
    await render();
    await Promise.resolve();
    await render();
    expect(q('.nxs-viewer__canvas')?.hasAttribute('inert')).toBe(false);
  });

  it('starts the file again when a new session opens at the same index', async () => {
    host.sessionId.set(1);
    await render();
    controlsButton('Page thumbnails').click();
    controlsButton('Zoom in').click();
    controlsButton('Rotate this page').click();
    controlsButton('Next page').click();
    await render();
    expect(stage().dataset['zoom']).toBe('125');
    host.sessionId.set(2);
    await render();
    expect(host.index()).toBe(0);
    expect(stage().dataset['zoom']).toBe('100');
    expect(stage().dataset['page']).toBe('1');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('0');
    expect(q('nxs-viewer-pages')).toBeNull();
  });

  describe('with a fileKey', () => {
    /** Zooms, turns page 1, opens the Pages column and goes to page 2 of the file on screen. */
    async function changeTheView(): Promise<void> {
      controlsButton('Page thumbnails').click();
      controlsButton('Zoom in').click();
      controlsButton('Rotate this page').click();
      controlsButton('Next page').click();
      await render();
      expect(stage().dataset['zoom']).toBe('125');
      expect(stage().dataset['page']).toBe('2');
    }

    it('starts the next file again when the file on screen is removed and it takes the index', async () => {
      // Files a, b, c with b on screen; b is deleted, so c moves up to index 1.
      host.index.set(1);
      host.fileKey.set('b');
      await render();
      await changeTheView();
      const canvas = stubCanvas({ scrollTop: 700 });
      host.count.set(2);
      host.fileKey.set('c');
      await render();
      expect(host.index()).toBe(1);
      expect(stage().dataset['zoom']).toBe('100');
      expect(stage().dataset['page']).toBe('1');
      expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('0');
      expect(q('nxs-viewer-pages')).toBeNull();
      expect(canvas.scrollTop).toBe(0);
    });

    it('keeps the view of the file on screen when an earlier file is removed', async () => {
      // Files a, b, c with b on screen; a is deleted, so b moves down to index 0.
      host.index.set(1);
      host.fileKey.set('b');
      await render();
      await changeTheView();
      host.count.set(2);
      host.index.set(0);
      await render();
      expect(stage().dataset['zoom']).toBe('125');
      expect(stage().dataset['page']).toBe('2');
      expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('90');
      expect(q('nxs-viewer-pages')).not.toBeNull();
    });

    it('still starts the file again for a new session with the same key', async () => {
      host.sessionId.set(1);
      host.fileKey.set('b');
      await render();
      await changeTheView();
      host.sessionId.set(2);
      await render();
      expect(stage().dataset['zoom']).toBe('100');
      expect(stage().dataset['page']).toBe('1');
    });
  });

  it('without a fileKey, a new index is a new file and the same index is the same file', async () => {
    host.index.set(1);
    await render();
    controlsButton('Zoom in').click();
    controlsButton('Rotate this page').click();
    await render();
    expect(stage().dataset['zoom']).toBe('125');
    // The file on screen removed with nothing to tell the viewer: same index, so the view stays.
    host.count.set(2);
    await render();
    expect(stage().dataset['zoom']).toBe('125');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('90');
    // An earlier file removed: a new index, so it starts again.
    host.index.set(0);
    await render();
    expect(stage().dataset['zoom']).toBe('100');
    expect(q('[data-nxs-viewer-page="1"]')?.getAttribute('data-rotation')).toBe('0');
  });

  it('keeps page 1 after a new file, until the user scrolls', async () => {
    const canvas = stubCanvas({ scrollTop: 700 });
    host.index.set(1);
    await render();
    expect(canvas.scrollTop).toBe(0);
    framesAtOnce();
    // The new file's pages are short: page 2's top is already above the reading line (350px).
    const tops = [0, 100, 1200, 2400];
    for (const [at, top] of tops.entries()) {
      const page = q(`[data-nxs-viewer-page="${at + 1}"]`) as HTMLElement;
      page.getBoundingClientRect = () => ({ top }) as DOMRect;
    }
    // The scroll event the reset queued.
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
    canvas.scrollTop = 40;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('2');
  });

  it('leaves focus in an overlay outside the viewer when the file changes', async () => {
    const overlays = document.createElement('div');
    overlays.className = 'cdk-overlay-container';
    const option = document.createElement('button');
    overlays.append(option);
    document.body.append(overlays);
    try {
      option.focus();
      host.index.set(1);
      await render();
      expect(document.activeElement).toBe(option);
    } finally {
      overlays.remove();
    }
  });

  it('goes to a page by its number when the stage has drawn only some', async () => {
    host.drawn.set([1, 3]);
    await render();
    controlsButton('Next page').click();
    await render();
    expect(stage().dataset['page']).toBe('2');
    // Page 3 is not page 2.
    expect(scrolled).not.toContain(q('[data-nxs-viewer-page="3"]'));
  });

  it('scrolls to a page however late the stage draws it', async () => {
    host.drawn.set([1]);
    await render();
    controlsButton('Next page').click();
    await render();
    await render();
    expect(scrolled).toEqual([]);
    // The page arrives renders later, after its fetch.
    host.drawn.set([1, 2]);
    await render();
    expect(scrolled).toContain(q('[data-nxs-viewer-page="2"]'));
  });

  it('scrolls to a waited-for page once an element already drawn gets its marker', async () => {
    const two = q('[data-nxs-viewer-page="2"]') as HTMLElement;
    two.removeAttribute('data-nxs-viewer-page');
    controlsButton('Next page').click();
    await render();
    expect(scrolled).not.toContain(two);
    // The stage marks it without Angular rendering anything.
    two.setAttribute('data-nxs-viewer-page', '2');
    await Promise.resolve();
    expect(scrolled).toContain(two);
  });

  it('gives the title bar the page on screen, for a link to it (NXSAT-936)', async () => {
    await render();
    const barPage = () => el().querySelector('.bar-page')?.textContent?.trim();
    expect(barPage()).toBe('1');
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(3);
    await render();
    // Load-bearing: the old bar had no page, so a link could not name one.
    expect(barPage()).toBe('3');
    // A new file starts at page 1, and so does the bar's.
    host.index.set(1);
    await render();
    expect(barPage()).toBe('1');
  });

  it('tells its host the page on screen, for an address that outlives the session (NXSAT-932)', async () => {
    await render();
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    expect(viewer.currentPage()).toBe(1);
    viewer.goToPage(3);
    await render();
    // Load-bearing: the page was the title bar's alone, so a session expiry could not keep it.
    expect(viewer.currentPage()).toBe(3);
    host.index.set(1);
    await render();
    expect(viewer.currentPage()).toBe(1);
  });

  it('keeps the page, the selection and a waiting jump within a page count that shrinks', async () => {
    host.drawn.set([1, 2, 3]);
    await render();
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(4);
    await render();
    expect(stage().dataset['page']).toBe('4');
    host.pageCount.set(2);
    await render();
    expect(stage().dataset['page']).toBe('2');
    controlsButton('Page thumbnails').click();
    await render();
    const pressed = [...el().querySelectorAll('nxs-viewer-pages button[aria-pressed="true"]')];
    expect(pressed.map((button) => button.getAttribute('aria-label'))).toEqual(['Go to page 2']);
    // The jump to page 4 is gone: scrolling follows the reading line again.
    framesAtOnce();
    const canvas = stubCanvas({ scrollTop: 400 });
    const tops: Record<string, number> = { '1': -50, '2': 900, '3': 1800 };
    for (const [page, top] of Object.entries(tops)) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top }) as DOMRect;
    }
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
  });

  it('gives up a waiting jump when the user scrolls, but not when the layout does', async () => {
    host.drawn.set([1, 2]);
    await render();
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(3);
    await render();
    framesAtOnce();
    const canvas = stubCanvas({ scrollTop: 300 });
    const tops: Record<string, number> = { '1': -900, '2': -50 };
    for (const [page, top] of Object.entries(tops)) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top }) as DOMRect;
    }
    // A scroll the layout caused: page 3 is still the page asked for.
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('3');
    // A scroll key the stage handled itself scrolled nothing: page 3 is still asked for.
    const page = q('[data-nxs-viewer-page="1"]') as HTMLElement;
    page.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    page.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('3');
    // The user turns the wheel: page 3 never loaded, the page on screen is page 2.
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    canvas.scrollTop = 320;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('2');
    // Page 3 arriving later does not pull the user back.
    vi.mocked(window.requestAnimationFrame).mockRestore();
    host.drawn.set([1, 2, 3]);
    await render();
    expect(scrolled).not.toContain(q('[data-nxs-viewer-page="3"]'));
  });

  it('waits for page 1 in a paged stage that has drawn no page yet', async () => {
    host.drawn.set([]);
    await render();
    const canvas = stubCanvas({ scrollTop: 500 });
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(1);
    await render();
    expect(canvas.scrollTop).toBe(500);
    host.drawn.set([1, 2]);
    await render();
    expect(scrolled).toContain(q('[data-nxs-viewer-page="1"]'));
  });

  it('counts a page with no layout box as not drawn, for jumps and for the page on screen', async () => {
    const two = q('[data-nxs-viewer-page="2"]') as HTMLElement;
    two.hidden = true;
    controlsButton('Next page').click();
    await render();
    expect(scrolled).not.toContain(two);
    // Shown later: the jump waiting for it scrolls there.
    two.hidden = false;
    await Promise.resolve();
    expect(scrolled).toContain(two);
    // Hidden, its top past the reading line does not make it the page on screen.
    two.hidden = true;
    framesAtOnce();
    const canvas = stubCanvas({ scrollTop: 400 });
    const tops: Record<string, number> = { '1': -900, '2': -50, '3': 900, '4': 1800 };
    for (const [page, top] of Object.entries(tops)) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top }) as DOMRect;
    }
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
  });

  it('waits for page 1 to be drawn rather than scrolling to the top', async () => {
    host.drawn.set([2, 3]);
    await render();
    const canvas = stubCanvas({ scrollTop: 500 });
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(2);
    await render();
    viewer.goToPage(1);
    await render();
    expect(canvas.scrollTop).toBe(500);
    // Page 1 loads on demand: the viewer scrolls to its marker.
    host.drawn.set([1, 2, 3]);
    await render();
    expect(scrolled.at(-1)).toBe(q('[data-nxs-viewer-page="1"]'));
  });

  it('forgets a page it waited for when the file changes', async () => {
    host.drawn.set([1]);
    await render();
    controlsButton('Next page').click();
    await render();
    host.index.set(1);
    await render();
    // The next file draws its page 2: nothing asked for it.
    host.drawn.set([1, 2]);
    await render();
    expect(scrolled).not.toContain(q('[data-nxs-viewer-page="2"]'));
  });

  it('lets a newer page jump win over an older zoom keeping its page', async () => {
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    controlsButton('Zoom in').click();
    viewer.goToPage(3);
    await render();
    await render();
    expect(stage().dataset['page']).toBe('3');
    expect(scrolled.at(-1)).toBe(q('[data-nxs-viewer-page="3"]'));
    expect(scrolled).not.toContain(q('[data-nxs-viewer-page="1"]'));
  });

  it('scrolls to a page the stage draws only after it is asked for it', async () => {
    host.drawn.set([1]);
    await render();
    controlsButton('Next page').click();
    host.drawn.set([1, 2]);
    await render();
    expect(scrolled).toContain(q('[data-nxs-viewer-page="2"]'));
  });

  it('reads the page on screen by its number when the stage has drawn only some', async () => {
    host.drawn.set([1, 3]);
    await render();
    framesAtOnce();
    const canvas = stubCanvas({});
    let tops: Record<string, number> = { '1': -900, '3': -50 };
    for (const page of ['1', '3']) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top: tops[page] }) as DOMRect;
    }
    canvas.scrollTop = 900;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('3');
    tops = { '1': -50, '3': 2000 };
    canvas.scrollTop = 1000;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
    // Scrolled to the end of what is drawn: the last page drawn, not the document's last page.
    canvas.scrollTop = 3000;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('3');
  });

  it('shows no full-screen refusal from an earlier visit to the same file', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    let refuse = (): void => undefined;
    screen().requestFullscreen = () =>
      new Promise<void>((_resolve, reject) => {
        refuse = () => reject(new Error('denied'));
      });
    try {
      // Asked on file 1, which the user leaves and comes back to before the browser answers.
      q('.fullscreen')?.click();
      host.index.set(1);
      await render();
      host.index.set(0);
      await render();
      refuse();
      await render();
      expect(q('[role="status"]')?.textContent?.trim()).toBe('');
    } finally {
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    }
  });

  it('measures what the panel hides again when a zoomed one-page file pans sideways', async () => {
    host.pageCount.set(1);
    await render();
    const canvas = stubCanvas({ scrollWidth: 1600 });
    // The panel covers 432px to 800px. The page's field starts at 500px, under the panel, and moves
    // left with the stage.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      let edges: [number, number] = [0, 0];
      if (this.matches('.nxs-viewer__properties')) edges = [432, 800];
      else if (this.matches('.nxs-viewer__canvas')) edges = [0, 800];
      else if (this.matches('.field')) edges = [500 - canvas.scrollLeft, 700 - canvas.scrollLeft];
      const [left, right] = edges;
      return { left, right, top: 0, bottom: 600, width: right - left, height: 600 } as DOMRect;
    });
    const field = q('.field') as HTMLElement;
    // Inert itself, or with the whole file area when it is the area's only control.
    host.propertiesOpen.set(true);
    await render();
    expect(!!field.closest('[inert]')).toBe(true);
    framesAtOnce();
    // Panned 300px: the field shows, at 200px to 400px. Only the horizontal scroll changed.
    canvas.scrollLeft = 300;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(!!field.closest('[inert]')).toBe(false);
    // Panned back: under the panel again.
    canvas.scrollLeft = 0;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(!!field.closest('[inert]')).toBe(true);
  });

  it('shows the page on screen again when the user gives up a jump without scrolling', async () => {
    host.drawn.set([1, 2]);
    await render();
    const viewer = fixture.debugElement.query(By.directive(NxsViewerComponent))
      .componentInstance as NxsViewerComponent;
    viewer.goToPage(3);
    await render();
    expect(stage().dataset['page']).toBe('3');
    framesAtOnce();
    stubCanvas({ scrollTop: 300 });
    const tops: Record<string, number> = { '1': -900, '2': -50 };
    for (const [page, top] of Object.entries(tops)) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top }) as DOMRect;
    }
    // The wheel turns at the end of what is drawn: nothing scrolls, so no scroll event follows.
    q('.nxs-viewer__canvas')?.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    await render();
    expect(stage().dataset['page']).toBe('2');
  });

  it('ignores page markers past the file’s page count, on the reading line and at the end', async () => {
    // The stage still shows pages 5 and 6 of a longer file after pages 1 and 2 of this one.
    host.drawn.set([1, 2, 5, 6]);
    await render();
    framesAtOnce();
    const canvas = stubCanvas({});
    const tops: Record<string, number> = { '1': -900, '2': -500, '5': -50, '6': 900 };
    for (const [page, top] of Object.entries(tops)) {
      (q(`[data-nxs-viewer-page="${page}"]`) as HTMLElement).getBoundingClientRect = () =>
        ({ top }) as DOMRect;
    }
    canvas.scrollTop = 900;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('2');
    // Scrolled to the end: the last of this file's pages drawn, page 2, not page 6 clamped to 4.
    host.drawn.set([1, 5, 6]);
    await render();
    canvas.scrollTop = 1000;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
    canvas.scrollTop = 3000;
    canvas.dispatchEvent(new Event('scroll'));
    await render();
    expect(stage().dataset['page']).toBe('1');
  });
});
