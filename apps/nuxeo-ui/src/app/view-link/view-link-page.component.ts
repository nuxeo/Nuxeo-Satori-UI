import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  type UrlTree,
} from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { distinctUntilChanged, filter, map, merge, type Subscription } from 'rxjs';

import {
  NxsErrorStateComponent,
  NxsSpinnerComponent,
  NxsViewerLauncher,
  nxsErrorStatus,
} from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  documentNavigationUrl,
  normalizeNuxeoPath,
  parentNuxeoFolderPath,
  toBrowseRouterUrl,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  BROWSE_PREVIEW_PAGE_PARAM,
  BROWSE_PREVIEW_PARAM,
  VIEW_LINK_ALONE_STATE,
  VIEW_LINK_PAGE_PARAM,
  linkOpensAlone,
  linkOpensInViewer,
  linkPage,
  viewerPreviewsFile,
} from '@nuxeo/satori-platform/ui';

import { AuthService } from '../auth/auth.service';
import { readEndedShareLink } from '../auth/share-token.util';

/**
 * What the page shows: the link being read, or what became of it. `held` is a link read after the
 * user opened something else in the viewer meanwhile: it waits to be opened rather than replace that.
 */
export type ViewLinkState =
  'reading' | 'alone' | 'held' | 'denied' | 'missing' | 'ended' | 'failed';

/**
 * Where a copied link lands: `/view/<uid>`, a document named by its id alone. It reads the
 * document, then opens it where it is now, so the link survives a move or a rename.
 *
 * - **A file the viewer can show, in a folder the user can read**: Browse at that folder, which
 *   opens the full-screen viewer on it among the folder's files (`?preview=<uid>`).
 * - **The same file, in a folder the user cannot read**: the viewer on the file alone, with no
 *   Previous or Next file, over this page. Its title bar links the folders the user can read and
 *   shows the others as "…", without their names. Closed, the page offers it again.
 * - **A file the viewer can show that is in the trash, or a version**: the viewer on it alone, as
 *   above, read-only, under a banner that says so: "This file is in the trash", with Restore for a
 *   user who may change it (NXSAT-933), or which version it is (NXSAT-934).
 * - **Anything else** (a folder, a collection, a Note, a file with no content): where every list
 *   opens it.
 * - **A document the user cannot read**: "You do not have access", without its name, which the
 *   server does not give.
 * - **One that no longer exists**: "This file does not exist or was deleted.", and the way home,
 *   not to its folder.
 * - **Either, to an external share recipient** (a `transient/` user), or after a share link that
 *   signed no one in: the share ended or was removed, as the document page says it (NXSAT-931).
 *   Nuxeo gives neither its end date nor its sender. A file the viewer has no preview for (a ZIP,
 *   a PDF over its size limit) opens on its document page, as there, not in a viewer the recipient
 *   cannot close.
 *
 * A link from the viewer names its page (`?page=5`): the viewer opens the file there, over its
 * folder (`?preview=<uid>&previewPage=5`) or alone. Anything else ignores it.
 *
 * Every redirect replaces this page in the history, so Back leaves the link rather than coming
 * back to it and being sent forward again. A read that ends after the viewer was opened on something
 * else (from the Clipboard or Favorites drawer, which open it without leaving this page) neither
 * redirects nor opens: the page offers the link's document instead. Leaving for another page drops
 * a read still running, so it cannot redirect over that page while it loads; if that navigation fails
 * or is cancelled, the read starts again. Its own redirect failing offers Retry instead.
 */
@Component({
  standalone: true,
  imports: [MatButtonModule, TranslatePipe, NxsErrorStateComponent, NxsSpinnerComponent],
  templateUrl: './view-link-page.component.html',
  styleUrl: './view-link-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewLinkPageComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly detail = inject(DocumentDetailService);
  private readonly launcher = inject(NxsViewerLauncher);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private reading: Subscription | null = null;
  /** Set while this page starts its own redirect, which is not the user leaving it. */
  private redirecting = false;
  /** The viewer's openings when the link's read began: what a later opening is newer than. */
  private openedBefore = 0;
  /** Open file, where focus goes back when the viewer opened on the file alone closes. */
  private readonly openButton = viewChild('openButton', { read: ElementRef<HTMLButtonElement> });
  /** A file to open alone once Open file is drawn, to give focus back to. */
  private readonly toOpen = signal<NuxeoDocument | null>(null);
  /** The viewer's openings when the file was queued to open alone. */
  private queuedAt = 0;

  protected readonly state = signal<ViewLinkState>('reading');
  /** The document read, once read, when the page offers it: shown alone, or held. */
  protected readonly file = signal<NuxeoDocument | null>(null);
  /** Read again from a server error's Retry. */
  protected readonly retry = (): void => this.read();

  constructor() {
    // Leaving for another page drops a read still running, and a file waiting to open: while a lazy
    // page loads this one stays, and its answer would otherwise redirect over the user's choice.
    // Another link (`/view/b`) is a navigation too: its own read starts once it is activated. A
    // navigation that then fails or is cancelled (a guard says no, a bundle does not load) leaves
    // this page on screen, so what it dropped starts again. So does one that keeps this link, only
    // another parameter or the fragment changing: it reuses this page and starts no read of its own
    // (review of PR 892).
    let dropped = false;
    this.router.events
      .pipe(
        filter(
          (event) =>
            event instanceof NavigationStart ||
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        if (event instanceof NavigationStart) {
          // This page's own redirect drops nothing: its read has answered. If it does not open, the
          // page offers Retry (`redirect`), rather than read again and redirect again with no way out.
          dropped =
            !this.redirecting && ((!!this.reading && !this.reading.closed) || !!this.toOpen());
          this.redirecting = false;
          this.reading?.unsubscribe();
          this.reading = null;
          this.toOpen.set(null);
        } else if (dropped) {
          dropped = false;
          // Still against the openings when the link was first read: a file opened since, while
          // the user was leaving, is newer than the link.
          this.read(this.openedBefore);
        }
      });
    // The link's document and its page, read again when either changes. A link with another page
    // (`/view/a?page=2` to `?page=5`) reuses this component and changes only the query, so the
    // id alone would miss it, and a read still running when it began would stay dropped (review of
    // PR 892). Other parameters do not read it again.
    // Read from the snapshot, which the router has updated before either map emits: a navigation
    // that changes both (`/view/a?page=2` to `/view/b`) is then one change, not two reads.
    merge(this.route.paramMap, this.route.queryParamMap)
      .pipe(
        map(() => [this.route.snapshot.paramMap.get('uid'), this.linkPage()] as const),
        distinctUntilChanged(
          ([uid, page], [nextUid, nextPage]) => uid === nextUid && page === nextPage,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        // Another link, or another page: its own read, so the dropped one is not started as well.
        dropped = false;
        this.read();
      });
    // Once Open file is drawn, so closing the viewer puts focus there rather than on the page's body:
    // on a link just loaded, nothing on the page had focus to go back to.
    effect(() => {
      const doc = this.toOpen();
      if (!doc || !this.openButton()) return;
      untracked(() => {
        this.toOpen.set(null);
        // A drawer opened a file before Open file was drawn: that is newer, so the link waits.
        if (this.launcher.openings !== this.queuedAt) this.state.set('held');
        else this.openAlone(doc);
      });
    });
  }

  /** Opens the file alone in the viewer again, after it was closed. */
  protected openFile(): void {
    const file = this.file();
    if (file) this.openAlone(file);
  }

  /** Opens a held link's document where the link would have opened it. */
  protected openHeld(): void {
    const doc = this.file();
    if (doc) this.place(doc);
  }

  protected goToDashboard(): void {
    void this.router.navigateByUrl('/dashboard');
  }

  /** Reads the link; a viewer opened after `openings` was counted is newer, and holds the link. */
  private read(openings = this.launcher.openings): void {
    const uid = this.route.snapshot.paramMap.get('uid') ?? '';
    this.reading?.unsubscribe();
    this.toOpen.set(null);
    this.file.set(null);
    this.state.set('reading');
    // The viewer opened meanwhile, by anything, is the user's newer choice.
    this.openedBefore = openings;
    this.reading = this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (this.launcher.openings === openings) {
            this.place(doc);
          } else {
            this.file.set(doc);
            this.state.set('held');
          }
        },
        error: (error: unknown) => {
          const status = nxsErrorStatus(error);
          const refused = status === 403 || status === 404;
          if (refused && this.shareEnded()) this.state.set('ended');
          else this.state.set(status === 403 ? 'denied' : status === 404 ? 'missing' : 'failed');
        },
      });
  }

  private place(doc: NuxeoDocument): void {
    // A recipient's viewer cannot be closed: a file it has no preview for opens on its page instead.
    if (this.externalRecipient() && !viewerPreviewsFile(doc)) {
      this.redirect(documentNavigationUrl(doc));
      return;
    }
    // A trashed file or a version: the viewer on it alone, read-only, under its banner.
    if (linkOpensAlone(doc)) {
      this.showAlone(doc);
      return;
    }
    if (!linkOpensInViewer(doc)) {
      this.redirect(documentNavigationUrl(doc));
      return;
    }
    const folder = parentNuxeoFolderPath(doc.path);
    // A recipient's share is that one file: never its folder's files around it in the viewer, which
    // its arrow keys would step through even with Previous and Next hidden (review of PR 892).
    if (!this.externalRecipient() && !this.sentAlone() && folderReadable(doc, folder)) {
      const tree = this.router.parseUrl(toBrowseRouterUrl(folder));
      const page = this.linkPage();
      tree.queryParams = {
        [BROWSE_PREVIEW_PARAM]: doc.uid,
        ...(page === null ? {} : { [BROWSE_PREVIEW_PAGE_PARAM]: String(page) }),
      };
      this.redirect(tree);
      return;
    }
    this.showAlone(doc);
  }

  /** Shows the file alone in the viewer, once Open file is drawn to give focus back to. */
  private showAlone(doc: NuxeoDocument): void {
    this.file.set(doc);
    this.state.set('alone');
    this.queuedAt = this.launcher.openings;
    this.toOpen.set(doc);
  }

  /**
   * Sends the link where its document opens, replacing this page in the history. A redirect that does
   * not open (a guard says no, a bundle does not load) leaves this page on screen: it offers Retry.
   */
  private redirect(url: string | UrlTree): void {
    this.redirecting = true;
    this.router.navigateByUrl(url, { replaceUrl: true }).then(
      (opened) => {
        if (!opened) this.state.set('failed');
      },
      () => this.state.set('failed'),
    );
  }

  /** A `transient/` user: the one Nuxeo signs an external share recipient in as. */
  private externalRecipient(): boolean {
    return (this.auth.username() ?? '').startsWith('transient/');
  }

  /**
   * Whether a refused or missing document is a share that ended or was removed: refused to an
   * external recipient, or after a share link that signed no one in (Nuxeo then answers as for no
   * token: Anonymous on a server with anonymous access). As the document page decides it.
   */
  private shareEnded(): boolean {
    return this.externalRecipient() || readEndedShareLink();
  }

  /** Whether Browse sent the link back here because it could not list the file's folder. */
  private sentAlone(): boolean {
    const state = this.router.currentNavigation()?.extras?.state ?? history.state;
    return (state as Record<string, unknown> | null)?.[VIEW_LINK_ALONE_STATE] === true;
  }

  /** The page the link names (`?page=5`), if it names a valid one. */
  private linkPage(): number | null {
    return linkPage(this.route.snapshot.queryParamMap.get(VIEW_LINK_PAGE_PARAM));
  }

  private openAlone(doc: NuxeoDocument): void {
    const page = this.linkPage();
    this.launcher.open({
      visibleFiles: [doc],
      file: doc,
      sameFile: (a, b) => a.uid === b.uid,
      returnFocus: [this.openButton()?.nativeElement],
      ...(page === null ? {} : { page }),
    });
  }
}

/**
 * Whether the user can read the folder a file is in, from the file's `breadcrumb` enricher: Nuxeo's
 * trail names each ancestor the user can read, up to the first one they cannot.
 */
function folderReadable(doc: NuxeoDocument, folder: string): boolean {
  if (normalizeNuxeoPath(folder) === '/') return false;
  return (doc.contextParameters?.breadcrumb?.entries ?? []).some(
    (entry) => !!entry?.path && normalizeNuxeoPath(entry.path) === normalizeNuxeoPath(folder),
  );
}
