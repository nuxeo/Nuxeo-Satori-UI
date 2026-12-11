import { DOCUMENT } from '@angular/common';
import {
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
}

/** The viewer that is open: the files it steps through and the one it opened on. */
export interface NxsViewerSession<T> {
  readonly files: readonly T[];
  readonly index: number;
}

/**
 * Opens and closes the full-screen viewer. Every entry point (the pane's eye button, a file name,
 * the header Preview button, a Filmstrip tile, a citation) calls `open()`; the page that hosts
 * `nxs-viewer` renders it while `session()` is set and calls `close()` on its `closed` event.
 *
 * Closing puts focus back on the first `returnFocus` element that takes it, else on what had
 * focus when the viewer opened. It does so after the next render, once the host has removed the
 * viewer and the viewer has given the page behind back to assistive technology: focus moved while
 * that page is still `aria-hidden` can go unannounced. Ending an AI review and discarding an unsaved property edit are
 * the host's, as they belong to its own state.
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
      })
    | null
  >(null);

  /** The open viewer's files and first file, or `null` when it is closed. */
  readonly session = computed<NxsViewerSession<unknown> | null>(() => {
    const state = this.state();
    return state && { files: state.files, index: state.index };
  });

  /** Whether the viewer is open. */
  readonly isOpen = computed(() => this.state() !== null);

  /** Opens the viewer on `request.file`, stepping through the page's visible files. */
  open<T>(request: NxsViewerOpenRequest<T>): NxsViewerSession<T> {
    const { files, index } = nxsViewerFileList(request.visibleFiles, request.file, request);
    const opener =
      this.document.activeElement instanceof HTMLElement ? this.document.activeElement : null;
    this.state.set({ files, index, returnFocus: [...(request.returnFocus ?? []), opener] });
    return { files, index };
  }

  /**
   * Closes the viewer and, after the render that removes it, puts focus back. Does nothing when it
   * is closed.
   */
  close(): void {
    const state = this.state();
    if (!state) return;
    this.state.set(null);
    afterNextRender(() => nxsViewerReturnFocus(state.returnFocus), { injector: this.injector });
  }
}

/** Lists `NxsViewerLauncher` in `providers`, once for the entry points and the viewer's host. */
export function provideNxsViewerLauncher(): Provider {
  return NxsViewerLauncher;
}
