import { Injectable, computed, signal, type Signal } from '@angular/core';

/**
 * The copied link of the file the full-screen viewer has on screen, at its page:
 * `/view/<uid>?page=5`, or `null` while the viewer is closed or shows a share recipient's file.
 *
 * A page's own address does not always say which file is open: Browse takes `?preview=` off its
 * address once it has opened the file, and stepping to another file or page changes nothing in it.
 * A session expiry reads this to save where the user was, so signing back in as the same user
 * reopens the file at its page rather than only its folder (NXSAT-932, review of PR 892).
 *
 * `ViewerHostComponent` provides it while it is shown; nothing else should.
 */
@Injectable({ providedIn: 'root' })
export class ViewerOpenLink {
  private readonly source = signal<Signal<string | null> | null>(null);

  /** The link of the file on screen and its page, or `null`. */
  readonly address = computed(() => this.source()?.() ?? null);

  /**
   * Makes `address` follow `link` until the returned function is called. For the viewer's host;
   * a later host replaces an earlier one, and releasing an earlier one leaves the later in place.
   */
  provide(link: Signal<string | null>): () => void {
    this.source.set(link);
    return () => {
      if (this.source() === link) this.source.set(null);
    };
  }
}
