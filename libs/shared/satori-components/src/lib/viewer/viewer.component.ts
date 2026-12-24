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
import { MatButton } from '@angular/material/button';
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
import { NXS_UNDO_TOAST_DURATION } from '../toast/toast.service';
import { nxsVisibleText } from '../visible-text';
import {
  nxsViewerHideBackground,
  nxsViewerHidesPart,
  nxsViewerHidesReachable,
  nxsViewerKeyAction,
  nxsViewerStepFile,
} from './viewer-math';
import {
  type NxsViewerNoteAction,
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
 * How long a note with a button stays: the UX guide's Undo snackbar's 8 seconds, as the toast's
 * `NXS_UNDO_TOAST_DURATION`. Unlike the prototype's snackbar, it also holds while the pointer is on
 * it or focus is in it (NXSAT-908, WCAG 2.2.1), so a keyboard user who reaches Undo keeps it.
 */
export const NXS_VIEWER_NOTE_ACTION_MS = NXS_UNDO_TOAST_DURATION;

/** The keys that scroll the file area up or down. */
const NXS_VIEWER_SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);

/** Whether keys typed at `target` edit text rather than scroll. */
function nxsViewerIsField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  );
}

/**
 * Whether a page marker has a layout box. One that is `hidden` or `display: none` is not drawn yet:
 * a jump waits for it and scroll tracking leaves it out. `checkVisibility()` asks the browser; a DOM
 * without it (a test DOM, an older browser) is asked about `hidden` and `display` up the path.
 */
function nxsViewerHasBox(element: HTMLElement): boolean {
  if (typeof element.checkVisibility === 'function') return element.checkVisibility();
  const view = element.ownerDocument.defaultView;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || view?.getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** What can take focus with Tab: what decides whether the Properties panel hides a part. */
const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), iframe, audio[controls], video[controls], summary, ' +
  '[contenteditable=""], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** The room the viewer leaves under the file: under the floating controls bar, or without it. */
const NXS_VIEWER_STAGE_BLOCK_END = { controls: '112px', bare: '24px' } as const;

/**
 * The full-screen viewer: a screen over the page with a title bar, the page thumbnails column,
 * the file, the Properties panel and, for paged documents and pictures, the controls bar.
 *
 * It knows nothing about files. The host says how many there are and which is on screen, and
 * projects templates for the title bar, the stage and the Properties panel. The viewer owns what
 * is only the viewer's: the page on screen, the zoom, each page's rotation, the selected pages,
 * whether the thumbnails column is open, browser full screen and the note. Each time `index`
 * changes, whoever changed it, or `sessionId` does (the launcher opened another file over this
 * one, maybe at the same index), those go back to page 1, 100%, no rotations, the column hidden, no
 * note and the file area scrolled to its start. The Properties panel opens with the viewer; it and
 * browser full screen then stay as they were: both belong to the session, not to one file.
 *
 * Escape closes it unless something handled the key first, inside the viewer or in an overlay
 * opened from it (a tooltip, a menu: the first Escape closes only that), Left and Right step through the
 * files, and Tab stays inside. While it is open the page behind it is hidden from assistive
 * technology and inert, all but the overlay container, so a menu or select panel opened from it
 * stays available. Closing leaves the viewer's own full screen (never the host page's), waits
 * until the browser has left it, and emits `closed`; the host discards an unsaved property edit,
 * ends any AI review and puts focus back (`NxsViewerLauncher` does that).
 *
 * The controls bar shows for paged documents, with the Pages column, paging, zoom and rotate, and
 * for a file the host marks `zoomable` (a picture), with zoom, rotate and full screen only: a
 * picture's one rotation is page 1's in `stage.rotations`. Video keeps its own player's controls,
 * so the viewer never shows two toolbars over it (product, 2026-12-12; until then pictures kept
 * their own too). Whenever the bar shows, the file area leaves room under the file for it, and
 * tells the stage how much in `--nxs-viewer-stage-block-end`.
 */
@Component({
  selector: 'nxs-viewer',
  standalone: true,
  templateUrl: './viewer.component.html',
  styleUrl: './viewer.component.scss',
  imports: [
    CdkTrapFocus,
    MatButton,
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
    '(document:focusin)': 'recordFocus($event)',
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
  /**
   * Whether the viewer's zoom and rotate apply to a file without pages (a picture): shows the
   * controls bar without its Pages column toggle and page controls. Leave it `false` for video,
   * whose own player has the controls. A paged file shows the bar whatever this says.
   */
  readonly zoomable = input(false, { transform: booleanAttribute });
  /** How many pages the file on screen has, once the stage knows. */
  readonly pageCount = input(1, { transform: numberAttribute });
  /** Whether a property is being edited: Previous and Next file wait until it is saved or cancelled. */
  readonly editing = input(false, { transform: booleanAttribute });
  /**
   * Whether the Properties panel is open. It is open when the viewer opens (product, 2026-12-11)
   * and then stays as it is when the file changes.
   */
  readonly propertiesOpen = model(true);
  /** The screen's accessible name, already translated, usually the file name. Blank: "Document preview". */
  readonly label = input('');
  /**
   * Which viewer session this is: `NxsViewerLauncher`'s `session().id`. A new one means another
   * file was opened over this viewer, so the file's state starts again even when `index` is the
   * same (two citation previews, both at index 0).
   */
  readonly sessionId = input<number | string | null>(null);
  /**
   * The file on screen's own identity, such as its document's uid. Optional; when given, it is
   * what tells one file from another, not `index`: a new key starts the file's view again (page,
   * zoom, rotations, selected pages, the Pages column, scroll) even at the same index, as when the
   * file on screen is removed and the next one takes its place, while an index change with the
   * same key (a file before it removed) keeps them. A new `sessionId` starts it again either way.
   * Left `null`, a new index is a new file, as before.
   */
  readonly fileKey = input<string | number | null>(null);

  /**
   * The viewer asks to close: Close preview or Escape. The host removes it and restores focus.
   * The payload is the `sessionId` the close was asked in, so a close that finishes after another
   * session opened (it waited for full screen to end) can be told apart: pass it on to
   * `NxsViewerLauncher.close($event)`. A host that ignores it closes on every event, as before.
   */
  readonly closed = output<number | string | null>();

  protected readonly titleBar = contentChild(NxsViewerTitleBarDirective);
  protected readonly stage = contentChild(NxsViewerStageDirective);
  protected readonly properties = contentChild(NxsViewerPropertiesDirective);
  protected readonly pageThumbnail = contentChild(NxsViewerPageThumbnailDirective);

  private readonly screen = viewChild.required<ElementRef<HTMLElement>>('screen');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly doc = viewChild.required<ElementRef<HTMLElement>>('doc');
  private readonly noteBox = viewChild.required<ElementRef<HTMLElement>>('note');
  private readonly propertiesPanel = viewChild<ElementRef<HTMLElement>>('propertiesPanel');
  private readonly pagesColumn = viewChild('pagesColumn', { read: ElementRef });
  private readonly controlsBar = viewChild(NxsViewerControlsComponent, { read: ElementRef });
  /**
   * Whether the floating controls bar reaches across into the Properties panel, measured with what
   * the panel hides. Only then does the panel keep room under the bar, so a field can't scroll or
   * take focus underneath it. A fixed breakpoint guessed the bar's width and the panel's, and
   * guessed wrong: the paged bar is wider than the UX guide's 240px, and a deployment can set
   * `--nxs-properties-panel-width`.
   */
  private readonly controlsReach = signal(false);
  protected readonly controlsReachPanel = computed(() => this.controlsReach());

  /**
   * The file on screen: a new session is a new file, and so is a new `fileKey` when the host gives
   * one, else a new index.
   */
  private readonly file = computed(
    () => {
      const key = this.fileKey();
      return {
        session: this.sessionId(),
        key,
        // With a key, the index is not the file's identity: it shifts when an earlier file goes.
        index: key === null ? this.index() : null,
      };
    },
    { equal: (a, b) => a.session === b.session && a.key === b.key && a.index === b.index },
  );

  /** Each of these starts again whenever the file changes. */
  protected readonly page = linkedSignal({ source: this.file, computation: () => 1 });
  protected readonly zoom = linkedSignal({
    source: this.file,
    computation: () => NXS_VIEWER_ZOOM_DEFAULT,
  });
  protected readonly rotations = linkedSignal<unknown, NxsViewerRotations>({
    source: this.file,
    computation: () => new Map(),
  });
  protected readonly selectedPages = linkedSignal<unknown, readonly number[]>({
    source: this.file,
    computation: () => [1],
  });
  protected readonly thumbnailsOpen = linkedSignal({
    source: this.file,
    computation: () => false,
  });

  protected readonly fullscreen = signal(false);
  protected readonly noteText = signal('');
  /** Counts the notes shown, so a note repeating the last one's text still replaces its node. */
  protected readonly noteSeq = signal(0);
  /** The note's button, if it has one. */
  protected readonly noteAction = signal<NxsViewerNoteAction | null>(null);
  /** Whether the pointer is on the note or focus is in it: it stays until both have left. */
  private notePointer = false;
  /**
   * What last took focus, in the viewer or in an overlay over it (a menu, a dialog), so a render can
   * tell focus lost from focus moving.
   */
  private focused: Element | null = null;
  /**
   * The Properties panel, lying over the page below 900px, hides all of the file area or all of the
   * Pages column. Each is measured on its own: at 400px with the column open the panel hides the
   * file area but not the column. What it hides leaves the Tab order and the accessibility tree.
   * Over part of a region, it can still hide single controls (a field at the right of a page):
   * those leave on their own, in `coveredParts`, applied by `coverParts()`.
   */
  protected readonly canvasCovered = signal(false);
  protected readonly pagesCovered = signal(false);
  /** The controls the panel covers on their own, each with whether it was inert already. */
  private readonly coveredParts = new Map<HTMLElement, boolean>();
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private trackFrame = 0;
  private coverFrame = 0;
  /**
   * The one page the stage still has to be scrolled to, from a page jump or from a zoom keeping the
   * page on screen. A newer request replaces it; it waits, render after render, until the stage
   * has drawn that page, and goes with the file or the viewer.
   */
  private scrollTarget: number | null = null;
  private scrollWatch: AfterRenderRef | undefined;
  /**
   * The viewer's exit from its own full screen, while the browser has not finished it. Close,
   * the full screen toggle and teardown share it: a second `exitFullscreen()` while the first is
   * pending would leave the next layer down, the host page's own full screen.
   */
  private pendingExit: Promise<void> | null = null;
  /** The session whose close waits for the full-screen exit, if one does. */
  private closing: { readonly session: number | string | null } | null = null;
  private destroyed = false;
  /**
   * The page the viewer last scrolled to, and where that left the file area. The scroll event that
   * follows must not replace it: at a low zoom the next page's top is past the reading line too.
   */
  private pinned: { readonly page: number; readonly scrollTop: number } | null = null;

  protected readonly pages = computed(() =>
    this.paged() ? nxsViewerPageCount(this.pageCount()) : 1,
  );
  protected readonly showThumbnails = computed(() => this.paged() && this.thumbnailsOpen());
  /** The controls bar: for a paged document, and for a file without pages the host marks zoomable. */
  protected readonly showControls = computed(() => this.paged() || this.zoomable());
  /**
   * The room under the file, as `--nxs-viewer-stage-block-end` on the page area: 112px under the
   * floating bar, 24px without it. A stage fits a picture to what the bar leaves with it.
   */
  protected readonly stageBlockEnd = computed(() =>
    this.showControls() ? NXS_VIEWER_STAGE_BLOCK_END.controls : NXS_VIEWER_STAGE_BLOCK_END.bare,
  );
  /**
   * The panel shows while it is open and the host gave it a template. With no template there is
   * nothing to show, and an empty panel would only cover the file on a phone; `propertiesOpen`
   * keeps its value for the Properties toggle.
   */
  protected readonly showProperties = computed(() => this.propertiesOpen() && !!this.properties());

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
      note: (text, action) => this.note(text, action),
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
    // The stage's content changes without a toggle: a file switch, a page or a picture that loads
    // late. What the panel hides is measured again, and a page waited for may have arrived.
    let stageWatch: (() => void) | undefined;
    afterNextRender(() => {
      const doc = this.doc().nativeElement;
      const changed = () => {
        this.measureCover();
        this.flushScroll();
      };
      const mutations = new MutationObserver(changed);
      mutations.observe(doc, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'data-nxs-viewer-page',
          'disabled',
          'tabindex',
          'hidden',
          'style',
          'class',
          'contenteditable',
        ],
      });
      const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(changed) : null;
      sizes?.observe(doc);
      // What the user does to scroll the file area: a page jump still waiting gives way to it.
      const canvas = this.canvas().nativeElement;
      const userScroll = () => this.yieldToUserScroll();
      const scrollbar = (event: PointerEvent) => {
        if (event.target === canvas) userScroll();
      };
      const scrollKey = (event: KeyboardEvent) => {
        // A key the stage handled itself (a control's own Space or ArrowUp) scrolled nothing.
        if (event.defaultPrevented) return;
        if (NXS_VIEWER_SCROLL_KEYS.has(event.key) && !nxsViewerIsField(event.target)) userScroll();
      };
      canvas.addEventListener('wheel', userScroll, { passive: true });
      canvas.addEventListener('touchmove', userScroll, { passive: true });
      canvas.addEventListener('pointerdown', scrollbar);
      canvas.addEventListener('keydown', scrollKey);
      stageWatch = () => {
        mutations.disconnect();
        sizes?.disconnect();
        canvas.removeEventListener('wheel', userScroll);
        canvas.removeEventListener('touchmove', userScroll);
        canvas.removeEventListener('pointerdown', scrollbar);
        canvas.removeEventListener('keydown', scrollKey);
      };
    });
    // A control can disable itself under focus: Next page on the last page, Zoom out at 25%. The
    // browser then drops focus to <body>, outside the viewer, where Escape and the arrows no longer
    // reach it. After every render, focus that fell out like that comes back to the screen. Focus
    // in an overlay outside the viewer (the title bar's More menu) is left where it is.
    // A render can add controls under the Properties panel (the stage loading the file), so while it
    // shows what it hides is measured again.
    afterEveryRender(() => {
      this.keepFocusInside();
      if (this.showProperties()) this.measureCover();
    });
    // Scrolling the Pages column moves its thumbnails under the panel and out again (the file area
    // has its own handler, onStageScroll). Scroll does not bubble, so the viewer listens in the
    // capture phase, once a frame.
    const onScroll = () => {
      if (!this.showProperties()) return;
      cancelAnimationFrame(this.coverFrame);
      this.coverFrame = requestAnimationFrame(() => this.measureCover());
    };
    this.host.nativeElement.addEventListener('scroll', onScroll, { capture: true, passive: true });
    // A new file, however `index` changed, or a new session: what belonged to the old one goes.
    effect(() => {
      this.file();
      untracked(() => this.leaveFile());
    });
    // Fewer pages than before (the count corrected once the file is known): the page on screen,
    // the selection and a jump still waiting stay within the file.
    effect(() => {
      const last = this.pages();
      untracked(() => {
        if (this.page() > last) this.page.set(last);
        const kept = this.selectedPages().filter((page) => page <= last);
        if (kept.length !== this.selectedPages().length) {
          this.selectedPages.set(kept.length ? kept : [this.page()]);
        }
        if (this.scrollTarget !== null && this.scrollTarget > last) this.clearScroll();
      });
    });
    // The panel opening or closing, its slot coming or going, or the Pages column, changes what
    // the panel hides.
    effect(() => {
      this.showProperties();
      this.showThumbnails();
      afterNextRender(() => this.measureCover(), { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      root.style.overflow = overflow;
      showBackground?.();
      clearTimeout(this.noteTimer);
      cancelAnimationFrame(this.trackFrame);
      cancelAnimationFrame(this.coverFrame);
      this.host.nativeElement.removeEventListener('scroll', onScroll, { capture: true });
      stageWatch?.();
      this.clearScroll();
      this.coverParts(new Set());
      // Teardown joins an exit already under way rather than asking for a second one.
      void this.exitOwnFullscreen();
    });
  }

  /** Goes to `page` and scrolls the stage to it. A single selection follows the page. */
  goToPage(page: number): void {
    const target = nxsClampViewerPage(page, this.pages());
    this.page.set(target);
    this.selectedPages.update((selected) =>
      nxsViewerSelectionForPage(selected, target, this.pages()),
    );
    this.requestScroll(target);
  }

  /**
   * Shows `text` at the bottom of the viewer for 3.2 seconds, or with `action`'s button for 8
   * seconds, as the Undo toast stays. A note with a button stays while the pointer is on it or focus
   * is in it. The same text again is announced again: each note is a new node in the live region.
   */
  note(text: string, action?: NxsViewerNoteAction): void {
    this.noteSeq.update((seq) => seq + 1);
    this.noteText.set(text);
    this.noteAction.set(action ?? null);
    this.scheduleNoteEnd();
  }

  /** The pointer or focus came onto the note (`pointer`) or into it: it stays meanwhile. */
  protected holdNote(by: 'pointer' | 'focus'): void {
    if (by === 'pointer') this.notePointer = true;
    clearTimeout(this.noteTimer);
  }

  /** The pointer or focus left the note: it goes after its time, from now. */
  protected releaseNote(by: 'pointer' | 'focus'): void {
    if (by === 'pointer') this.notePointer = false;
    if (this.noteText()) this.scheduleNoteEnd();
  }

  /**
   * The note's button was pressed: the note closes, focus returns to the viewer (the button is
   * gone), and the action runs, which may show a note of its own ("Removed …").
   */
  protected runNoteAction(action: NxsViewerNoteAction): void {
    this.clearNote();
    this.screen().nativeElement.focus({ preventScroll: true });
    action.run();
  }

  /**
   * Starts the note's time. Held by the pointer or focus when it is up, any note waits (WCAG 2.2.1),
   * and its full time starts again when they leave. Whether focus holds it is read then, not kept:
   * a button removed with focus in it (another note replacing this one) fires no `focusout`, and a
   * kept flag would hold every note after it. The pointer's hold is kept, changed only by
   * `mouseenter` and `mouseleave`: a note replaced under a still pointer gets neither.
   */
  private scheduleNoteEnd(): void {
    clearTimeout(this.noteTimer);
    const ms = this.noteAction() ? NXS_VIEWER_NOTE_ACTION_MS : NXS_VIEWER_NOTE_MS;
    this.noteTimer = setTimeout(() => {
      if (!this.noteHeld()) this.clearNote();
    }, ms);
  }

  private noteHeld(): boolean {
    return this.notePointer || this.noteBox().nativeElement.contains(this.document.activeElement);
  }

  private clearNote(): void {
    clearTimeout(this.noteTimer);
    this.noteText.set('');
    this.noteAction.set(null);
  }

  /**
   * Leaves the viewer's own full screen and asks the host to close the viewer. In full screen
   * `closed` waits until the browser has left it, so the host never removes the viewer while its
   * full screen is still ending. A second close while the first waits does nothing more. The
   * request belongs to the session that made it: when another session opens over the viewer while
   * the exit is pending, the new session stays open.
   */
  close(): void {
    const session = this.sessionId();
    if (this.closing?.session === session) return;
    const exit = this.exitOwnFullscreen();
    if (!exit) {
      this.closed.emit(session);
      return;
    }
    const closing = { session };
    this.closing = closing;
    void exit.then(() => {
      if (this.closing === closing) this.closing = null;
      // Another session opened meanwhile: this close was not its.
      if (this.destroyed || this.sessionId() !== session) return;
      this.closed.emit(session);
    });
  }

  /**
   * What the Properties panel hides: all of the file area, all of the Pages column, either or both,
   * and in a region it hides only part of, each control it lies wholly over. What it hides is
   * inert, and focus that was in it moves to the panel.
   */
  protected measureCover(): void {
    const panel = this.propertiesPanel()?.nativeElement;
    const edges = panel ? panel.getBoundingClientRect() : null;
    const canvas = this.canvas().nativeElement;
    const pages: HTMLElement | undefined = this.pagesColumn()?.nativeElement;
    // A region the panel does not reach has nothing under it, so its controls are not measured:
    // this runs after every render while the panel shows, and a long PDF has a thumbnail per page.
    const reached = (element: HTMLElement | undefined): DOMRect | null => {
      if (!edges || !element) return null;
      const box = element.getBoundingClientRect();
      const overlaps =
        edges.left < box.right &&
        edges.right > box.left &&
        edges.top < box.bottom &&
        edges.bottom > box.top;
      return overlaps ? box : null;
    };
    const bar: HTMLElement | undefined = this.controlsBar()?.nativeElement;
    const barBox = edges && bar ? bar.getBoundingClientRect() : null;
    this.controlsReach.set(
      !!edges && !!barBox && barBox.right > edges.left && barBox.left < edges.right,
    );
    const canvasBox = reached(canvas);
    const pagesBox = reached(pages);
    // Hidden when the panel covers all of it, or every control in it: at 375px a 7px strip of the
    // Pages column shows, but not one thumbnail button.
    const hides = (element: HTMLElement | undefined, box: DOMRect | null) =>
      !!edges &&
      !!element &&
      !!box &&
      nxsViewerHidesReachable(
        edges,
        box,
        [...element.querySelectorAll<HTMLElement>(FOCUSABLE)].map((part) =>
          part.getBoundingClientRect(),
        ),
      );
    const canvasCovered = hides(canvas, canvasBox);
    const pagesCovered = hides(pages, pagesBox);
    // Partly covered, the part that shows stays usable, but each control under the panel leaves
    // the Tab order and the accessibility tree on its own.
    const parts = new Set<HTMLElement>();
    for (const [container, box, whole] of [
      [canvas, canvasBox, canvasCovered],
      [pages, pagesBox, pagesCovered],
    ] as const) {
      if (!edges || !container || !box || whole) continue;
      for (const part of container.querySelectorAll<HTMLElement>(FOCUSABLE)) {
        if (nxsViewerHidesPart(edges, box, part.getBoundingClientRect())) parts.add(part);
      }
    }
    this.coverParts(parts);
    const active = this.document.activeElement;
    const hidden =
      active instanceof Node &&
      !panel?.contains(active) &&
      ((canvasCovered && !this.canvasCovered() && canvas.contains(active)) ||
        (pagesCovered && !this.pagesCovered() && !!pages?.contains(active)) ||
        [...parts].some((part) => part.contains(active)));
    this.canvasCovered.set(canvasCovered);
    this.pagesCovered.set(pagesCovered);
    if (hidden) panel?.focus();
  }

  /**
   * Makes `parts` inert and gives every control it made inert before, and no longer covered, the
   * `inert` it had. Called with nothing, it gives them all back.
   */
  private coverParts(parts: ReadonlySet<HTMLElement>): void {
    for (const [part, hadInert] of this.coveredParts) {
      if (parts.has(part) && part.isConnected) continue;
      if (!hadInert) part.removeAttribute('inert');
      this.coveredParts.delete(part);
    }
    for (const part of parts) {
      if (this.coveredParts.has(part)) continue;
      this.coveredParts.set(part, part.hasAttribute('inert'));
      part.setAttribute('inert', '');
    }
  }

  protected setZoom(zoom: number): void {
    const keep = this.page();
    this.zoom.set(nxsClampViewerZoom(zoom));
    // The pages change size, so the page on screen would drift: bring it back once they have.
    if (this.pages() > 1) this.requestScroll(keep);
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
    if (this.pendingExit || this.ownsFullscreen()) {
      void this.exitOwnFullscreen();
      return;
    }
    // A refusal that arrives after the file changed or the viewer closed is no longer news. The
    // visit is compared, not its index: going to another file and back is a new visit, and the
    // refusal belongs to the one that asked.
    const visit = this.file();
    const unavailable = () => {
      if (this.destroyed || this.file() !== visit) return;
      this.note(this.translate.instant('satori-components.viewer.fullscreen-unavailable'));
    };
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
    // Escape or an arrow while an input method composes text belongs to the composition.
    if (event.isComposing) return null;
    const canvas = this.canvas().nativeElement;
    return nxsViewerKeyAction(event, {
      editing: this.editing(),
      fullscreen: !!this.document.fullscreenElement,
      pansSideways:
        event.target instanceof Node &&
        canvas.contains(event.target) &&
        canvas.scrollWidth > canvas.clientWidth,
      // Read as laid out now: the app turns the page's direction when its language changes.
      rtl: this.document.defaultView?.getComputedStyle(canvas).direction === 'rtl',
    });
  }

  /**
   * The stage scrolled, on either axis and in a file of any length: panning a zoomed page sideways
   * moves its controls under the Properties panel or out from under it, so what the panel hides is
   * measured again, once a frame. Then the page on screen follows.
   */
  protected onStageScroll(): void {
    cancelAnimationFrame(this.coverFrame);
    this.coverFrame = requestAnimationFrame(() => this.measureCover());
    this.trackPage();
  }

  /**
   * On scroll, the page on screen is the last whose top has passed 35% of the stage, or the last
   * page the stage has drawn once it is scrolled to its end (a short last page's top may never
   * reach the line). Pages are known by their `data-nxs-viewer-page` number, not their place: a
   * stage that draws pages as they come may have drawn 1 and 3 but not 2. While the stage is still
   * where the viewer scrolled it, the page it scrolled to stays.
   */
  protected trackPage(): void {
    if (this.pages() < 2) return;
    cancelAnimationFrame(this.trackFrame);
    this.trackFrame = requestAnimationFrame(() => {
      const canvas = this.canvas().nativeElement;
      // A page waited for keeps its place until the stage has been scrolled to it.
      if (this.scrollTarget !== null) return;
      if (this.pinned && Math.abs(canvas.scrollTop - this.pinned.scrollTop) < 1) return;
      this.pinned = null;
      const atEnd =
        canvas.scrollTop > 0 && canvas.scrollTop + canvas.clientHeight >= canvas.scrollHeight - 1;
      const drawn = this.pageElements();
      if (!drawn.length) return;
      const at = atEnd
        ? drawn.length
        : nxsViewerPageAtReadingLine(
            drawn.map(({ element }) => element.getBoundingClientRect().top),
            canvas.getBoundingClientRect().top,
            canvas.clientHeight,
          );
      const current = nxsClampViewerPage(drawn[at - 1].page, this.pages());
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
   * scroll position on both axes. Page 1 stays pinned at the start until the user scrolls: the
   * scroll event the reset queues must not report page 2 because a short page 2 already crosses
   * the reading line. Focus that was on something the change removed (a thumbnail once the Pages
   * column closes) comes back to the screen, so Escape and the arrows still reach it; focus in an
   * overlay outside the viewer (an open menu or select panel) stays there.
   */
  private leaveFile(): void {
    this.clearNote();
    cancelAnimationFrame(this.trackFrame);
    this.clearScroll();
    this.pinned = null;
    afterNextRender(
      () => {
        const canvas = this.canvas().nativeElement;
        canvas.scrollTop = 0;
        canvas.scrollLeft = 0;
        this.pinned = { page: 1, scrollTop: canvas.scrollTop };
        this.keepFocusInside();
        this.measureCover();
      },
      { injector: this.injector },
    );
  }

  /** Records what took focus (`keepFocusInside`). */
  protected recordFocus(event: FocusEvent): void {
    this.focused = event.target instanceof Element ? event.target : null;
  }

  /**
   * Puts focus back on the screen when what had it is gone: removed (a thumbnail, as the Pages
   * column closes; a menu item or dialog over the viewer, once it closes), disabled under focus
   * (Next page on the last page), made inert or no longer drawn. `<body>` alone is not enough: while the browser moves focus with Tab it is the active
   * element between the old control's blur and the new one's focus, and a render then (with zone.js
   * a tooltip's blur listener runs one) taking focus stopped Tab on the screen (NXSAT-908).
   */
  private keepFocusInside(): void {
    const screen = this.screen().nativeElement;
    const active = this.document.activeElement;
    const atBody = !active || active === this.document.body;
    const last = this.focused;
    const gone =
      !last ||
      !last.isConnected ||
      (last as HTMLButtonElement).disabled === true ||
      last.closest('[inert]') !== null ||
      (typeof last.checkVisibility === 'function' && !last.checkVisibility());
    const lost =
      (atBody && gone) ||
      (!!active && screen.contains(active) && (active as HTMLButtonElement).disabled === true);
    if (lost) screen.focus();
  }

  private ownsFullscreen(): boolean {
    return this.document.fullscreenElement === this.screen().nativeElement;
  }

  /**
   * Leaves the viewer's own full screen, or joins the exit already under way. `null` when the
   * viewer is not in full screen and no exit is pending.
   */
  private exitOwnFullscreen(): Promise<void> | null {
    if (this.pendingExit) return this.pendingExit;
    if (!this.ownsFullscreen() || typeof this.document.exitFullscreen !== 'function') return null;
    const exit = this.document
      .exitFullscreen()
      .catch(() => undefined)
      .finally(() => {
        if (this.pendingExit === exit) this.pendingExit = null;
      });
    this.pendingExit = exit;
    return exit;
  }

  /**
   * Asks for the stage to be scrolled to `page` after the next render, when the pages have their
   * new size. It replaces any request still waiting: a newer page jump wins over an older zoom.
   */
  private requestScroll(page: number): void {
    this.scrollTarget = page;
    this.scrollWatch ??= afterEveryRender(() => this.flushScroll(), { injector: this.injector });
  }

  /**
   * Scrolls the stage to the page waited for, found by its `data-nxs-viewer-page` number. A stage
   * that draws pages as they come may not have drawn it yet: the request then waits for a later
   * render, or for the stage's content to change.
   */
  private flushScroll(): void {
    const page = this.scrollTarget;
    if (page === null) return;
    const canvas = this.canvas().nativeElement;
    const drawn = this.pageElements();
    const element = drawn.find((each) => each.page === page)?.element;
    if (element) element.scrollIntoView({ block: 'start', inline: 'nearest' });
    // In a paged document page 1 waits for its marker like any page, drawn yet or not; only a file
    // without pages goes back to the top.
    else if (page === 1 && !this.paged()) canvas.scrollTop = 0;
    else return;
    this.clearScroll();
    this.pinned = { page, scrollTop: canvas.scrollTop };
  }

  /**
   * The user scrolls (the wheel, a touch, the scroll bar or a scroll key in the file area): a page
   * jump still waiting for its page gives way, and the page on screen follows the reading line
   * again. Scrolling that only follows the layout (a page drawn above) keeps the request.
   */
  private yieldToUserScroll(): void {
    if (this.scrollTarget === null) return;
    this.clearScroll();
    this.pinned = null;
    // The toolbar showed the page waited for. A gesture that scrolls nothing (a wheel at the end of
    // the file) sends no scroll event, so the page actually on screen is read here.
    this.trackPage();
  }

  private clearScroll(): void {
    this.scrollTarget = null;
    this.scrollWatch?.destroy();
    this.scrollWatch = undefined;
  }

  /**
   * The pages the stage has drawn, in page order, each with its `data-nxs-viewer-page` number. A
   * marker without a layout box (`hidden`, `display: none`) is not drawn yet, and one past the
   * file's `pageCount` (a stage still showing a longer file's pages) is not one of its pages.
   */
  private pageElements(): { readonly element: HTMLElement; readonly page: number }[] {
    const last = this.pages();
    return [...this.canvas().nativeElement.querySelectorAll<HTMLElement>('[data-nxs-viewer-page]')]
      .map((element) => ({ element, page: Number(element.dataset['nxsViewerPage']) }))
      .filter(
        ({ element, page }) =>
          Number.isInteger(page) && page >= 1 && page <= last && nxsViewerHasBox(element),
      )
      .sort((a, b) => a.page - b.page);
  }
}
