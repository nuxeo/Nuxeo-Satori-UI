import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  inject,
  input,
  linkedSignal,
  model,
  numberAttribute,
  output,
  signal,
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
import { nxsViewerKeyAction, nxsViewerStepFile } from './viewer-math';
import {
  type NxsViewerPropertiesContext,
  NxsViewerPropertiesDirective,
  type NxsViewerStageContext,
  NxsViewerStageDirective,
  type NxsViewerTitleBarContext,
  NxsViewerTitleBarDirective,
} from './viewer-slots.directive';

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
 * changes those go back to page 1, 100%, no rotations and the column hidden; the Properties
 * panel stays as it was.
 *
 * Escape closes it unless something inside handled the key first, Left and Right step through the
 * files, and Tab stays inside. Closing exits full screen and emits `closed`; the host discards an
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
  },
})
export class NxsViewerComponent {
  private readonly document = inject(DOCUMENT);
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
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');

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
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private trackFrame = 0;

  protected readonly pages = computed(() =>
    this.paged() ? nxsViewerPageCount(this.pageCount()) : 1,
  );
  protected readonly showThumbnails = computed(() => this.paged() && this.thumbnailsOpen());

  protected readonly screenLabel = computed<string>(
    () => nxsVisibleText(this.label()) || this.translate.instant('satori-components.viewer.label'),
  );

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
    afterNextRender(() => this.screen().nativeElement.focus());
    inject(DestroyRef).onDestroy(() => {
      root.style.overflow = overflow;
      clearTimeout(this.noteTimer);
      cancelAnimationFrame(this.trackFrame);
      if (this.document.fullscreenElement === this.screen().nativeElement) {
        this.document.exitFullscreen?.().catch(() => undefined);
      }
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

  /** Exits full screen and asks the host to close the viewer. */
  close(): void {
    if (this.document.fullscreenElement) this.document.exitFullscreen?.().catch(() => undefined);
    this.closed.emit();
  }

  protected setZoom(zoom: number): void {
    const keep = this.page();
    this.zoom.set(nxsClampViewerZoom(zoom));
    // The pages change size, so the page on screen would drift: bring it back once they have.
    if (this.pages() > 1)
      afterNextRender(() => this.scrollToPage(keep), { injector: this.injector });
  }

  protected rotatePages(pages: readonly number[]): void {
    this.rotations.update((rotations) => nxsRotateViewerPages(rotations, pages));
  }

  protected toggleThumbnails(): void {
    this.thumbnailsOpen.update((open) => !open);
  }

  protected toggleFullscreen(): void {
    const screen = this.screen().nativeElement;
    if (this.document.fullscreenElement) {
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
    this.fullscreen.set(this.document.fullscreenElement === this.screen().nativeElement);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const action = nxsViewerKeyAction(event, {
      editing: this.editing(),
      fullscreen: !!this.document.fullscreenElement,
    });
    if (!action) return;
    event.preventDefault();
    if (action === 'close') this.close();
    else this.step(action === 'previous' ? -1 : 1);
  }

  /** On scroll, the page on screen is the last whose top has passed 35% of the stage. */
  protected trackPage(): void {
    if (this.pages() < 2) return;
    cancelAnimationFrame(this.trackFrame);
    this.trackFrame = requestAnimationFrame(() => {
      const canvas = this.canvas().nativeElement;
      const tops = this.pageElements().map((element) => element.getBoundingClientRect().top);
      const current = nxsViewerPageAtReadingLine(
        tops,
        canvas.getBoundingClientRect().top,
        canvas.clientHeight,
      );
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
    this.canvas().nativeElement.scrollTop = 0;
  }

  private scrollToPage(page: number): void {
    const element = this.pageElements()[page - 1];
    if (element) element.scrollIntoView({ block: 'start', inline: 'nearest' });
    else if (page === 1) this.canvas().nativeElement.scrollTop = 0;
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
