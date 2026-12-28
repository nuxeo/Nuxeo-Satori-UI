import { DOCUMENT } from '@angular/common';
import {
  type AfterRenderRef,
  Injectable,
  Injector,
  type Provider,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';

import { nxsViewerFileList, nxsViewerReturnFocus } from './viewer-math';

/** How a page opens the full-screen viewer. */
export interface NxsViewerOpenRequest<T> {
  /** The files visible on the page, in order. Folders are left out with `isFolder`. */
  readonly visibleFiles: readonly T[];
  /** The file to show first. Added at the end when it is not among the visible files. */
  readonly file: T;
  /** Which entries are folders, which the viewer skips. */
  readonly isFolder?: (file: T) => boolean;
  /** When two entries are one file (the same document id, say). By default, the same object. */
  readonly sameFile?: (a: T, b: T) => boolean;
  /**
   * Where focus goes back on close, in order of preference: the first still on the page wins.
   * The preview pane passes its eye button, then the file's list row. Whatever had focus when the
   * viewer opened is always tried last.
   */
  readonly returnFocus?: readonly (HTMLElement | null | undefined)[];
  /**
   * The page to show `file` at, from 1, as a copied link names it. The host goes there once the
   * file's page count is known; a page past the last, or a file without pages, opens at page 1.
   * Only the first file: stepping to another starts it at page 1, as always.
   */
  readonly page?: number;
}

/** The viewer that is open: the files it steps through and the one it opened on. */
export interface NxsViewerSession<T> {
  /**
   * Which opening this is, new on every `open()`. Bind it to the viewer's `sessionId`: a second
   * `open()` while the viewer shows keeps it mounted, and the id is how it knows the file is new.
   */
  readonly id: number;
  readonly files: readonly T[];
  readonly index: number;
  /** The page the request asked to show its file at (`NxsViewerOpenRequest.page`), if any. */
  readonly page?: number;
}

/**
 * Opens and closes the full-screen viewer. Every entry point (the pane's eye button, a file name,
 * the header Preview button, a Filmstrip tile, a citation) calls `open()`; the page that hosts
 * `nxs-viewer` renders it while `session()` is set and calls `close($event)` on its `closed` event,
 * passing on the session the close was asked for.
 *
 * Closing puts focus back on the first `returnFocus` element that takes it, else on what had
 * focus when the viewer opened. It does so once the viewer has been removed and the page behind it
 * is no longer hidden and inert, so an eye button disabled while the viewer was open takes focus
 * again. Opening again before that cancels it. Ending an AI review and discarding an unsaved
 * property edit are the host's, as they belong to its own state.
 *
 * Opening while the viewer is open (a citation inside it, say) replaces the session with a new
 * `id`, and the viewer starts the new file at page 1. So does opening again after a close, before
 * the viewer has been removed. Focus still goes back, on close, to where it was before the first
 * opening: the new request's `returnFocus` is tried first, then the first
 * opening's targets; what has focus inside the viewer is never recorded, as it goes with it.
 *
 * One launcher serves every entry point, so it cannot know the file type: `session().files` is
 * `unknown[]`. The host narrows each file to its own type (a type guard, say) rather than the
 * launcher casting it unchecked. `open()` returns the session typed as it was opened.
 *
 * List `provideNxsViewerLauncher()` once, where the entry points and the page hosting the viewer
 * both see it (a route's or the app's providers), so they share one launcher.
 */
@Injectable()
export class NxsViewerLauncher {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly state = signal<
    | (NxsViewerSession<unknown> & {
        readonly returnFocus: readonly (HTMLElement | null | undefined)[];
        /** The first opening's targets, which every session opened over it falls back to. */
        readonly first: readonly (HTMLElement | null | undefined)[];
        readonly page?: number;
      })
    | null
  >(null);
  private lastId = 0;
  private pendingFocus: AfterRenderRef | undefined;
  /** The closed session's first-opening targets, while focus has not gone back to one yet. */
  private closingTargets: readonly (HTMLElement | null | undefined)[] | null = null;

  /** The open viewer's id, files and first file, or `null` when it is closed. */
  readonly session = computed<NxsViewerSession<unknown> | null>(() => {
    const state = this.state();
    if (!state) return null;
    const session = { id: state.id, files: state.files, index: state.index };
    return state.page === undefined ? session : { ...session, page: state.page };
  });

  /** Whether the viewer is open. */
  readonly isOpen = computed(() => this.state() !== null);

  /**
   * How many times the viewer has been opened, by any entry point. It grows on every `open()` and
   * a close leaves it as it is, so work begun before an opening can tell one happened even after
   * that viewer has closed again, when `session()` is `null` as it was before.
   */
  get openings(): number {
    return this.lastId;
  }

  /** Opens the viewer on `request.file`, stepping through the page's visible files. */
  open<T>(request: NxsViewerOpenRequest<T>): NxsViewerSession<T> {
    const { files, index } = nxsViewerFileList(request.visibleFiles, request.file, request);
    this.pendingFocus?.destroy();
    this.pendingFocus = undefined;
    // Opened over an open viewer, or over one closed but not yet removed, focus is inside it and
    // goes with it: keep the first opener rather than record what has focus now.
    // Only the first opening's targets carry over: a session in between (B, between A and C) does
    // not leave its own behind.
    const inherited = this.state()?.first ?? this.closingTargets;
    this.closingTargets = null;
    const opener =
      this.document.activeElement instanceof HTMLElement ? this.document.activeElement : null;
    const first = inherited ?? [...(request.returnFocus ?? []), opener];
    const returnFocus = inherited ? [...(request.returnFocus ?? []), ...inherited] : first;
    const id = ++this.lastId;
    const page = request.page;
    this.state.set({
      id,
      files,
      index,
      first,
      returnFocus,
      ...(page === undefined ? {} : { page }),
    });
    return page === undefined ? { id, files, index } : { id, files, index, page };
  }

  /**
   * Closes the viewer and, once it has been removed, puts focus back. Does nothing when it is
   * closed, or when `sessionId` (the viewer's `closed` payload) names a session that is no longer
   * the open one: a close the old session asked for, finishing after another opened over it.
   * Without an id (or with `null`, a viewer given no `sessionId`), it closes whatever is open.
   */
  close(sessionId?: number | string | null): void {
    const state = this.state();
    if (!state) return;
    if (sessionId !== undefined && sessionId !== null && sessionId !== state.id) return;
    this.state.set(null);
    this.pendingFocus?.destroy();
    this.closingTargets = state.first;
    this.pendingFocus = afterNextRender(
      () => {
        this.pendingFocus = undefined;
        this.closingTargets = null;
        nxsViewerReturnFocus(state.returnFocus);
      },
      { injector: this.injector },
    );
  }
}

/** Lists `NxsViewerLauncher` in `providers`, once for the entry points and the viewer's host. */
export function provideNxsViewerLauncher(): Provider {
  return NxsViewerLauncher;
}
