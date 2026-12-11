import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  type AfterRenderRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterEveryRender,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  numberAttribute,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { NxsViewerControlsComponent } from '../viewer-controls/viewer-controls.component';
import {
  NXS_VIEWER_ZOOM_DEFAULT,
  type NxsViewerRotations,
  nxsClampViewerPage,
  nxsClampViewerZoom,
  nxsRotateViewerPages,
  nxsViewerPageCount,
} from '../viewer-controls/viewer-controls-math';
import { NxsViewerPageThumbnailDirective } from '../viewer-pages/viewer-page-thumbnail.directive';
import { NxsViewerPagesComponent } from '../viewer-pages/viewer-pages.component';
import {
  nxsViewerPageAtReadingLine,
  nxsViewerSelectionForPage,
} from '../viewer-pages/viewer-pages-math';
import { nxsVisibleText } from '../visible-text';
import {
  nxsViewerCovers,
  nxsViewerHideBackground,
  nxsViewerKeyAction,
  nxsViewerStepFile,
} from './viewer-math';
import {
  type NxsViewerPropertiesContext,
  NxsViewerPropertiesDirective,
  type NxsViewerStageContext,
  NxsViewerStageDirective,
  type NxsViewerTitleBarContext,
  NxsViewerTitleBarDirective,
} from './viewer-slots.directive';

/** What can take focus: a control the Properties panel lies over leaves the Tab order. */
const FOCUSABLE =
  'a[href], area[href], button, input, select, textarea, iframe, summary, audio[controls], ' +
  'video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

/** How long a note stays at the bottom of the viewer, as in the prototype. */
export const NXS_VIEWER_NOTE_MS = 3200;

/**
 * The full-screen viewer: a screen over the page with a title bar, the page thumbnails column,
 * the file, the Properties panel and, for paged documents, the controls bar.
 *
 * It knows nothing about files. The host says how many there are and which is on screen, and
 * projects templates for the title bar, the stage and the Properties panel. The viewer owns what
 * is only the viewer's: the page on screen, the zoom, each page's rotation, the selected pages,
 * whether the thumbnails column is open, browser full screen and the note. Each time `index`
 * changes, whoever changed it, those go back to page 1, 100%, no rotations, the column hidden, no
 * note and the file area scrolled to its start. The Properties panel and browser full screen stay
 * as they were: both belong to the session, not to one file.
 *
 * Escape closes it unless something handled the key first, inside the viewer or in an overlay
 * opened from it (a tooltip, a menu: the first Escape closes only that), Left and Right step through the
 * files, and Tab stays inside. While it is open the page behind it is hidden from assistive
 * technology, all but the overlay container, so a menu or select panel opened from it stays
 * available. Closing leaves the viewer's own full screen (never the host page's)
 * and emits `closed`; the host discards an
 * unsaved property edit, ends any AI review and puts focus back (`NxsViewerLauncher` does that).
 *
 * The controls bar shows for paged documents only: pictures and video keep their own player's
 * controls, so the viewer never shows two zoom toolbars.
 */
@Component({
  selector: 'nxs-viewer',
  standalone: true,
  templateUrl: './viewer.component.html',
  styleUrl: './viewer.component.scss',
  imports: [
    CdkTrapFocus,
    NgTemplateOutlet,
    NxsViewerControlsComponent,
    NxsViewerPageThumbnailDirective,
    NxsViewerPagesComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-viewer',
    '(document:fullscreenchange)': 'syncFullscreen()',
    '(document:keydown)': 'onDocumentKeydown($event)',
    '(window:resize)': 'measureCover()',
  },
})
export class NxsViewerComponent {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly translate = inject(TranslateService);

  /** How many files the viewer steps through. */
  readonly count = input(1, { transform: numberAttribute });
  /** The file on screen, from 0. Previous and Next file change it. */
  readonly index = model(0);
  /** Whether the file on screen has pages (a document): shows the thumbnails column and controls bar. */
  readonly paged = input(false, { transform: booleanAttribute });
  /** How many pages the file on screen has, once the stage knows. */
  readonly pageCount = input(1, { transform: numberAttribute });
  /** Whether a property is being edited: Previous and Next file wait until it is saved or cancelled. */
  readonly editing = input(false, { transform: booleanAttribute });
  /** Whether the Properties panel is open. It stays as it is when the file changes. */
  readonly propertiesOpen = model(false);
  /** The screen's accessible name, already translated, usually the file name. Blank: "Document preview". */
  readonly label = input('');

  /** The viewer asks to close: Close preview or Escape. The host removes it and restores focus. */
  readonly closed = output<void>();

  protected readonly titleBar = contentChild(NxsViewerTitleBarDirective);
  protected readonly stage = contentChild(NxsViewerStageDirective);
  protected readonly properties = contentChild(NxsViewerPropertiesDirective);
  protected readonly pageThumbnail = contentChild(NxsViewerPageThumbnailDirective);

  private readonly screen = viewChild.required<ElementRef<HTMLElement>>('screen');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly propertiesPanel = viewChild<ElementRef<HTMLElement>>('propertiesPanel');
  private readonly pagesColumn = viewChild('pagesColumn', { read: ElementRef });

  /** Each of these starts again whenever the file changes. */
  protected readonly page = linkedSignal({ source: this.index, computation: () => 1 });
  protected readonly zoom = linkedSignal({
    source: this.index,
    computation: () => NXS_VIEWER_ZOOM_DEFAULT,
  });
  protected readonly rotations = linkedSignal<number, NxsViewerRotations>({
    source: this.index,
    computation: () => new Map(),
  });
  protected readonly selectedPages = linkedSignal<number, readonly number[]>({
    source: this.index,
    computation: () => [1],
  });
  protected readonly thumbnailsOpen = linkedSignal({
    source: this.index,
    computation: () => false,
  });

  protected readonly fullscreen = signal(false);
  protected readonly noteText = signal('');
  /**
   * The Properties panel, lying over the page below 900px, hides all of the file area or all of the
   * Pages column. Each is measured on its own: at 400px with the column open the panel hides the
   * file area but not the column. What it hides leaves the Tab order and the accessibility tree.
   * Over part of a region, it can still hide single controls (a field at the right of a page):
   * those leave on their own, in `obscured`.
   */
  protected readonly canvasCovered = signal(false);
  protected readonly pagesCovered = signal(false);
  /** The controls the panel hides that the viewer made inert, and only those. */
  private obscured = new Set<HTMLElement>();
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private trackFrame = 0;
  private coverFrame = 0;
  private pendingZoomScroll: AfterRenderRef | undefined;
  /**
   * The page the viewer last scrolled to, and where that left the file area. The scroll event that
   * follows must not replace it: at a low zoom the next page's top is past the reading line too.
   */
  private pinned: { readonly page: number; readonly scrollTop: number } | null = null;

  protected readonly pages = computed(() =>
    this.paged() ? nxsViewerPageCount(this.pageCount()) : 1,
  );
  protected readonly showThumbnails = computed(() => this.paged() && this.thumbnailsOpen());

  /**
   * The host's name for the screen, or blank. The template falls back to "Document preview"
   * through the translate pipe, which follows a catalogue that loads late or a language change; a
   * `translate.instant()` here would keep whatever it found the first time.
   */
  protected readonly screenLabel = computed<string>(() => nxsVisibleText(this.label()));

  private readonly canStep = computed(() => ({
    previous: !this.editing() && nxsViewerStepFile(this.index(), this.count(), -1) !== null,
    next: !this.editing() && nxsViewerStepFile(this.index(), this.count(), 1) !== null,
  }));

  protected readonly titleBarContext = computed<NxsViewerTitleBarContext>(() => ({
    $implicit: {
      index: this.index(),
      count: this.count(),
      canPrevious: this.canStep().previous,
      canNext: this.canStep().next,
      propertiesOpen: this.propertiesOpen(),
      fullscreen: this.fullscreen(),
      previous: () => this.step(-1),
      next: () => this.step(1),
      toggleProperties: () => this.propertiesOpen.update((open) => !open),
      toggleFullscreen: () => this.toggleFullscreen(),
      close: () => this.close(),
      note: (text) => this.note(text),
    },
  }));

  protected readonly stageContext = computed<NxsViewerStageContext>(() => ({
    $implicit: {
      index: this.index(),
      page: this.page(),
      zoom: this.zoom(),
      rotations: this.rotations(),
    },
  }));

  protected readonly propertiesContext = computed<NxsViewerPropertiesContext>(() => ({
    $implicit: this.index(),
    index: this.index(),
  }));

  constructor() {
    // The page behind the screen must not scroll under it.
    const root = this.document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    // Once the viewer is in the page, the page behind it leaves the accessibility tree.
    let showBackground: (() => void) | undefined;
    afterNextRender(() => {
      showBackground = nxsViewerHideBackground(this.host.nativeElement);
      this.screen().nativeElement.focus();
    });
    // A control can disable itself under focus: Next page on the last page, Zoom out at 25%. The
    // browser then drops focus to <body>, outside the viewer, where Escape and the arrows no longer
    // reach it. After every render, focus that fell out like that comes back to the screen. Focus
    // in an overlay outside the viewer (the title bar's More menu) is left where it is.
    // A render can add controls under the Properties panel (the stage loading the file), so while it
    // is open what it hides is measured again.
    afterEveryRender(() => {
      this.keepFocusInside();
      if (this.propertiesOpen()) this.measureCover();
    });
    // Scrolling the file area or the Pages column moves controls under the panel and out again.
    // Scroll does not bubble, so the viewer listens in the capture phase, once a frame.
    const onScroll = () => {
      if (!this.propertiesOpen()) return;
      cancelAnimationFrame(this.coverFrame);
      this.coverFrame = requestAnimationFrame(() => this.measureCover());
    };
    this.host.nativeElement.addEventListener('scroll', onScroll, { capture: true, passive: true });
    // A new file, however `index` changed: what belonged to the old one goes.
    effect(() => {
      this.index();
      untracked(() => this.leaveFile());
    });
    // The panel opening or closing, or the Pages column, changes what the panel hides.
    effect(() => {
      this.propertiesOpen();
      this.showThumbnails();
      afterNextRender(() => this.measureCover(), { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => {
      root.style.overflow = overflow;
      showBackground?.();
      clearTimeout(this.noteTimer);
      cancelAnimationFrame(this.trackFrame);
      cancelAnimationFrame(this.coverFrame);
      this.host.nativeElement.removeEventListener('scroll', onScroll, { capture: true });
      for (const control of this.obscured) control.removeAttribute('inert');
      this.pendingZoomScroll?.destroy();
      if (this.ownsFullscreen()) this.document.exitFullscreen?.().catch(() => undefined);
    });
  }

  /** Goes to `page` and scrolls the stage to it. A single selection follows the page. */
  goToPage(page: number): void {
    const target = nxsClampViewerPage(page, this.pages());
    this.page.set(target);
    this.selectedPages.update((selected) =>
      nxsViewerSelectionForPage(selected, target, this.pages()),
    );
    this.scrollToPage(target);
  }

  /** Shows `text` at the bottom of the viewer for 3.2 seconds. */
  note(text: string): void {
    clearTimeout(this.noteTimer);
    this.noteText.set(text);
    this.noteTimer = setTimeout(() => this.noteText.set(''), NXS_VIEWER_NOTE_MS);
  }

  /** Leaves the viewer's own full screen and asks the host to close the viewer. */
  close(): void {
    if (this.ownsFullscreen()) this.document.exitFullscreen?.().catch(() => undefined);
    this.closed.emit();
  }

  /**
   * What the Properties panel hides: all of the file area, all of the Pages column, either or both,
   * and in a region it hides only part of, each control it lies wholly over. What it hides is
   * inert, and focus that was in it moves to the panel.
   */
  protected measureCover(): void {
    const panel = this.propertiesPanel()?.nativeElement;
    const open = this.propertiesOpen() && !!panel;
    const edges = open ? panel.getBoundingClientRect() : null;
    const hides = (element: Element | undefined) =>
      !!edges && !!element && nxsViewerCovers(edges, element.getBoundingClientRect());
    const canvas = this.canvas().nativeElement;
    const pages: HTMLElement | undefined = this.pagesColumn()?.nativeElement;
    const canvasCovered = hides(canvas);
    const pagesCovered = hides(pages);
    const obscured = new Set<HTMLElement>();
    for (const [region, covered] of [
      [canvas, canvasCovered],
      [pages, pagesCovered],
    ] as const) {
      if (!edges || !region || covered) continue;
      for (const control of region.querySelectorAll<HTMLElement>(FOCUSABLE)) {
        // Inert already, and not by the viewer: the host's, left as it is.
        if (control.hasAttribute('inert') && !this.obscured.has(control)) continue;
        if (hides(control)) obscured.add(control);
      }
    }
    for (const control of this.obscured)
      if (!obscured.has(control)) control.removeAttribute('inert');
    for (const control of obscured) control.setAttribute('inert', '');
    this.obscured = obscured;
    const active = this.document.activeElement;
    const hidden =
      active instanceof Node &&
      !panel?.contains(active) &&
      ((canvasCovered && canvas.contains(active)) ||
        (pagesCovered && !!pages?.contains(active)) ||
        [...obscured].some((control) => control.contains(active)));
    this.canvasCovered.set(canvasCovered);
    this.pagesCovered.set(pagesCovered);
    if (hidden) panel?.focus();
  }

  protected setZoom(zoom: number): void {
    const keep = this.page();
    this.zoom.set(nxsClampViewerZoom(zoom));
    // The pages change size, so the page on screen would drift: bring it back once they have.
    this.pendingZoomScroll?.destroy();
    this.pendingZoomScroll =
      this.pages() > 1
        ? afterNextRender(() => this.scrollToPage(keep), { injector: this.injector })
        : undefined;
  }

  protected rotatePages(pages: readonly number[]): void {
    this.rotations.update((rotations) => nxsRotateViewerPages(rotations, pages));
  }

  protected toggleThumbnails(): void {
    this.thumbnailsOpen.update((open) => !open);
  }

  /**
   * Full screen for the viewer, or out of it. When the host page is in full screen of its own, the
   * viewer asks for its own on top rather than ending the host's.
   */
  protected toggleFullscreen(): void {
    const screen = this.screen().nativeElement;
    if (this.ownsFullscreen()) {
      this.document.exitFullscreen?.().catch(() => undefined);
      return;
    }
    const unavailable = () =>
      this.note(this.translate.instant('satori-components.viewer.fullscreen-unavailable'));
    if (!this.document.fullscreenEnabled || typeof screen.requestFullscreen !== 'function') {
      unavailable();
      return;
    }
    screen.requestFullscreen().catch(unavailable);
  }

  protected syncFullscreen(): void {
    this.fullscreen.set(this.ownsFullscreen());
  }

  /** Left and Right step through the files. Escape is left to `onDocumentKeydown`. */
  protected onKeydown(event: KeyboardEvent): void {
    const action = this.keyAction(event);
    if (!action || action === 'close') return;
    event.preventDefault();
    this.step(action === 'previous' ? -1 : 1);
  }

  /**
   * Escape closes the viewer once it reaches the document. An overlay opened from the viewer (a
   * controls bar tooltip) handles Escape on `<body>`, after the viewer's own section but before the
   * document, and stops or marks it there; closing in the section would close the viewer as well as
   * the tooltip on the first press.
   */
  protected onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    const target = event.target;
    if (!(target instanceof Node) || !this.screen().nativeElement.contains(target)) return;
    if (this.keyAction(event) !== 'close') return;
    event.preventDefault();
    this.close();
  }

  private keyAction(event: KeyboardEvent): ReturnType<typeof nxsViewerKeyAction> {
    const canvas = this.canvas().nativeElement;
    return nxsViewerKeyAction(event, {
      editing: this.editing(),
      fullscreen: !!this.document.fullscreenElement,
      pansSideways:
        event.target instanceof Node &&
        canvas.contains(event.target) &&
        canvas.scrollWidth > canvas.clientWidth,
    });
  }

  /**
   * On scroll, the page on screen is the last whose top has passed 35% of the stage, or the last
   * page once the stage is scrolled to its end (a short last page's top may never reach the line).
   * While the stage is still where the viewer scrolled it, the page it scrolled to stays.
   */
  protected trackPage(): void {
    if (this.pages() < 2) return;
    cancelAnimationFrame(this.trackFrame);
    this.trackFrame = requestAnimationFrame(() => {
      const canvas = this.canvas().nativeElement;
      if (this.pinned && Math.abs(canvas.scrollTop - this.pinned.scrollTop) < 1) return;
      this.pinned = null;
      const atEnd =
        canvas.scrollTop > 0 && canvas.scrollTop + canvas.clientHeight >= canvas.scrollHeight - 1;
      const tops = this.pageElements().map((element) => element.getBoundingClientRect().top);
      const current = atEnd
        ? this.pages()
        : nxsViewerPageAtReadingLine(tops, canvas.getBoundingClientRect().top, canvas.clientHeight);
      if (current === this.page()) return;
      this.page.set(current);
      this.selectedPages.update((selected) =>
        nxsViewerSelectionForPage(selected, current, this.pages()),
      );
    });
  }

  private step(offset: number): void {
    if (this.editing()) return;
    const next = nxsViewerStepFile(this.index(), this.count(), offset);
    if (next === null) return;
    this.index.set(next);
  }

  /**
   * What belonged to the file that was on screen goes: its note, a pending scroll or zoom, and its
   * scroll position on both axes. Focus that was on something the change removed (a thumbnail
   * once the Pages column closes) comes back to the screen, so Escape and the arrows still reach it.
   * Focus in an overlay opened from the viewer (the More menu, a select panel) stays there.
   */
  private leaveFile(): void {
    clearTimeout(this.noteTimer);
    this.noteText.set('');
    cancelAnimationFrame(this.trackFrame);
    this.pendingZoomScroll?.destroy();
    this.pendingZoomScroll = undefined;
    this.pinned = null;
    afterNextRender(
      () => {
        const canvas = this.canvas().nativeElement;
        canvas.scrollTop = 0;
        canvas.scrollLeft = 0;
        this.pinned = null;
        this.keepFocusInside();
      },
      { injector: this.injector },
    );
  }

  private keepFocusInside(): void {
    const screen = this.screen().nativeElement;
    const active = this.document.activeElement;
    const lost =
      !active ||
      active === this.document.body ||
      (screen.contains(active) && (active as HTMLButtonElement).disabled === true);
    if (lost) screen.focus();
  }

  private ownsFullscreen(): boolean {
    return this.document.fullscreenElement === this.screen().nativeElement;
  }

  private scrollToPage(page: number): void {
    const canvas = this.canvas().nativeElement;
    const element = this.pageElements()[page - 1];
    if (element) element.scrollIntoView({ block: 'start', inline: 'nearest' });
    else if (page === 1) canvas.scrollTop = 0;
    this.pinned = { page, scrollTop: canvas.scrollTop };
  }

  /** The stage's pages, in page order. */
  private pageElements(): HTMLElement[] {
    const found = [
      ...this.canvas().nativeElement.querySelectorAll<HTMLElement>('[data-nxs-viewer-page]'),
    ];
    return found.sort(
      (a, b) => Number(a.dataset['nxsViewerPage']) - Number(b.dataset['nxsViewerPage']),
    );
  }
}
