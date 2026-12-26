import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { type Subscription } from 'rxjs';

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
  BROWSE_PREVIEW_PARAM,
  VIEW_LINK_ALONE_STATE,
  linkOpensInViewer,
} from '@nuxeo/satori-platform/ui';

/** What the page shows: the link being read, or what became of it. */
export type ViewLinkState = 'reading' | 'alone' | 'denied' | 'missing' | 'failed';

/**
 * Where a copied link lands: `/view/<uid>`, a document named by its id alone. It reads the
 * document, then opens it where it is now, so the link survives a move or a rename.
 *
 * - **A file the viewer can show, in a folder the user can read**: Browse at that folder, which
 *   opens the full-screen viewer on it among the folder's files (`?preview=<uid>`).
 * - **The same file, in a folder the user cannot read**: the viewer on the file alone, with no
 *   Previous or Next file, over this page. Its title bar links the folders the user can read and
 *   shows the others as "…", without their names. Closed, the page offers it again.
 * - **Anything else** (a folder, a collection, a Note, a version, a file in the trash): where every
 *   list opens it.
 * - **A document the user cannot read**: "You do not have access", without its name, which the
 *   server does not give.
 * - **One that no longer exists**: "This file does not exist or was deleted.", and the way home,
 *   not to its folder.
 *
 * Every redirect replaces this page in the history, so Back leaves the link rather than coming
 * back to it and being sent forward again.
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
  private readonly destroyRef = inject(DestroyRef);
  private reading: Subscription | null = null;

  protected readonly state = signal<ViewLinkState>('reading');
  /** The file shown alone, once read; the page offers it again after the viewer closes. */
  protected readonly file = signal<NuxeoDocument | null>(null);
  /** Read again from a server error's Retry. */
  protected readonly retry = (): void => this.read();

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.read());
  }

  /** Opens the file alone in the viewer again, after it was closed. */
  protected openFile(): void {
    const file = this.file();
    if (file) this.openAlone(file);
  }

  protected goToDashboard(): void {
    void this.router.navigateByUrl('/dashboard');
  }

  private read(): void {
    const uid = this.route.snapshot.paramMap.get('uid') ?? '';
    this.reading?.unsubscribe();
    this.file.set(null);
    this.state.set('reading');
    this.reading = this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => this.place(doc),
        error: (error: unknown) => {
          const status = nxsErrorStatus(error);
          this.state.set(status === 403 ? 'denied' : status === 404 ? 'missing' : 'failed');
        },
      });
  }

  private place(doc: NuxeoDocument): void {
    if (!linkOpensInViewer(doc)) {
      void this.router.navigateByUrl(documentNavigationUrl(doc), { replaceUrl: true });
      return;
    }
    const folder = parentNuxeoFolderPath(doc.path);
    if (!this.sentAlone() && folderReadable(doc, folder)) {
      const tree = this.router.parseUrl(toBrowseRouterUrl(folder));
      tree.queryParams = { [BROWSE_PREVIEW_PARAM]: doc.uid };
      void this.router.navigateByUrl(tree, { replaceUrl: true });
      return;
    }
    this.file.set(doc);
    this.state.set('alone');
    this.openAlone(doc);
  }

  /** Whether Browse sent the link back here because it could not list the file's folder. */
  private sentAlone(): boolean {
    const state = this.router.currentNavigation()?.extras?.state ?? history.state;
    return (state as Record<string, unknown> | null)?.[VIEW_LINK_ALONE_STATE] === true;
  }

  private openAlone(doc: NuxeoDocument): void {
    this.launcher.open({ visibleFiles: [doc], file: doc, sameFile: (a, b) => a.uid === b.uid });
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
