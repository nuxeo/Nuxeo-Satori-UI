import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { catchError, filter, forkJoin, of } from 'rxjs';

import { NxsViewerLauncher } from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  type NuxeoDocument,
  isCollectionDocument,
  isFolderishDocument,
  toBrowseRouterUrl,
} from '@nuxeo/satori-platform/nuxeo-client';

import { isViewerDocument, viewerNeedsFullDocument, viewerShowsFile } from './viewer-document';

/**
 * A document as a list entry knows it. A listing read with every schema is a full
 * `NuxeoDocument`; a search result or a clipboard entry carries less, down to an id alone.
 */
export interface OpenableDocument {
  readonly uid: string;
  readonly type?: string;
  readonly path?: string;
  readonly title?: string;
  readonly facets?: readonly string[];
  readonly properties?: Record<string, unknown>;
  readonly isTrashed?: boolean;
}

export interface DocumentOpenOptions {
  /**
   * The entries shown beside the one opened, in order, so the viewer's Previous file and Next file
   * step through them. Folders, collections and anything with nothing to view are left out.
   */
  readonly among?: readonly OpenableDocument[];
  /** Where focus goes back when the viewer closes, as `NxsViewerLauncher.open` takes it. */
  readonly returnFocus?: readonly (HTMLElement | null | undefined)[];
  /**
   * How to go to a page (a collection, a folder, a document page). By default the router; the nav
   * drawer passes its own, which keeps the drawer open.
   */
  readonly navigate?: (url: string) => void;
  /**
   * The page the viewer opens the file at, as a copied link names it (`NxsViewerOpenRequest.page`).
   * Ignored for anything that does not open in the viewer.
   */
  readonly page?: number;
}

/**
 * Opens a document from any list in the application, as Browse opens a row: a collection in
 * Collections, a folder in Browse, a file in the full-screen viewer, and a document with nothing to
 * view (a Note, say) or a file in the trash on its document page. A collection or folder goes where
 * the document page sends it whether or not it is in the trash, so it goes there directly.
 *
 * An entry that does not say what it is is read first: an id alone, or a type this list cannot
 * place without the document's facets (a custom folder type, say). One that names a known type but
 * not its file (a search result) goes to the viewer unless its type has no file; the viewer reads
 * it in full and says "No preview for this file type." when there is nothing to show.
 *
 * Entries beside it that cannot be placed without their facets are read too, before the viewer
 * opens, so a custom folder type is left out of Previous file and Next file while a custom file
 * type stays in, in the list's order.
 *
 * Only the latest `open()` counts, and only while the page it was made on is still the page: a read
 * still running when another document is opened (here, or by anything that opens the viewer
 * itself, as Browse does), or when the application goes to another page, is dropped. So it can
 * neither open its document over a newer one or a new page nor navigate away.
 */
@Injectable({ providedIn: 'root' })
export class DocumentOpener {
  private readonly router = inject(Router);
  private readonly detail = inject(DocumentDetailService);
  private readonly launcher = inject(NxsViewerLauncher, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  /**
   * Counts `open()` calls and navigations, so a read for an earlier one knows it was overtaken,
   * whether by another document or by another page.
   */
  private opening = 0;

  /** A navigation overtakes any read too: its document is no longer the page's. */
  private readonly navigations = this.router.events
    .pipe(
      filter((event) => event instanceof NavigationStart),
      takeUntilDestroyed(),
    )
    .subscribe(() => (this.opening += 1));

  open(doc: OpenableDocument, options: DocumentOpenOptions = {}): void {
    const navigate = options.navigate ?? ((url: string) => void this.router.navigateByUrl(url));
    const ticket = ++this.opening;
    // How often the viewer has been opened so far: anything that opens it meanwhile (Browse, the
    // header's Preview, a citation) calls the launcher directly, so the ticket alone would not see
    // it. A count rather than the session, which is `null` again once that viewer has closed.
    const openings = this.viewerOpenings();
    const current = () => ticket === this.opening && openings === this.viewerOpenings();
    if (!doc.uid) return;
    if (needsReading(doc)) {
      this.detail
        .getFullDocument(doc.uid)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (full) => {
            if (current()) this.open(full, options);
          },
          error: () => {
            if (current()) navigate(`/doc/${doc.uid}`);
          },
        });
      return;
    }
    const page = documentPageUrl(doc);
    if (page) {
      navigate(page);
      return;
    }
    if (!this.launcher || !opensInViewer(doc)) {
      navigate(`/doc/${doc.uid}`);
      return;
    }
    const among = options.among ?? [];
    const unplaced = among.filter((entry) => entry.uid !== doc.uid && needsReading(entry));
    if (unplaced.length === 0) {
      this.launch(doc, among, options);
      return;
    }
    // One read each, together. An entry that cannot be read stays as the list has it: the viewer
    // reads it again when it is reached.
    forkJoin(
      unplaced.map((entry) =>
        this.detail.getFullDocument(entry.uid).pipe(catchError(() => of(entry))),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((read) => {
        if (!current()) return;
        const byUid = new Map<string, OpenableDocument>(read.map((entry) => [entry.uid, entry]));
        this.launch(
          doc,
          among.map((entry) => byUid.get(entry.uid) ?? entry),
          options,
        );
      });
  }

  /** How many times the viewer has been opened; a close does not take one back. */
  private viewerOpenings(): number {
    return this.launcher?.openings ?? 0;
  }

  private launch(
    doc: OpenableDocument,
    among: readonly OpenableDocument[],
    options: DocumentOpenOptions,
  ): void {
    if (!this.launcher) return;
    const files = among.filter(opensInViewer).map(asViewerDocument);
    const file = files.find((entry) => entry.uid === doc.uid) ?? asViewerDocument(doc);
    this.launcher.open({
      visibleFiles: files,
      file,
      sameFile: (a, b) => a.uid === b.uid,
      returnFocus: options.returnFocus,
      ...(options.page === undefined ? {} : { page: options.page }),
    });
  }
}

/** Types with no file of their own: a list opens them on their document page. */
const PAGE_ONLY_TYPES = new Set(['Note']);

/** The packaged types that hold a file, which a list can place by type alone. */
const FILE_TYPES = new Set(['File', 'Picture', 'Video', 'Audio']);

function isFolder(doc: OpenableDocument): boolean {
  const entry = { type: doc.type ?? '', facets: doc.facets as string[] | undefined };
  return isFolderishDocument(entry) || doc.type === 'Favorites';
}

/**
 * Whether an entry must be read before it can be placed: it names no type, or, read without its
 * facets, a type that is neither a packaged file type nor a known container. A custom folder type
 * is folderish only by its facet, which the document page used to read before sending it to Browse.
 */
function needsReading(doc: OpenableDocument): boolean {
  if (!doc.type) return true;
  if (doc.facets || isViewerDocument(doc)) return false;
  if (FILE_TYPES.has(doc.type) || PAGE_ONLY_TYPES.has(doc.type)) return false;
  return !documentPageUrl(doc);
}

/** Where a collection or a folder opens, as the document page sends one; `null` for anything else. */
function documentPageUrl(doc: OpenableDocument): string | null {
  if (isCollectionDocument({ type: doc.type ?? '', facets: doc.facets as string[] | undefined })) {
    return `/collections/${doc.uid}`;
  }
  if (isFolder(doc)) return doc.path ? toBrowseRouterUrl(doc.path) : `/doc/${doc.uid}`;
  return null;
}

/**
 * Whether an entry opens in the viewer: a file, not in the trash. Read with everything the stage
 * decides by (`viewerNeedsFullDocument`), whether the viewer has something to show; read with less
 * (a collection's members lack a Picture's views), whether its type can have a file at all, and the
 * viewer reads the rest.
 */
export function opensInViewer(doc: OpenableDocument): boolean {
  if (!doc.uid || !doc.type || doc.isTrashed) return false;
  if (documentPageUrl(doc)) return false;
  if (isViewerDocument(doc) && !viewerNeedsFullDocument(doc)) return viewerShowsFile(doc);
  return !PAGE_ONLY_TYPES.has(doc.type);
}

/** The entry as the viewer takes it; one read with fewer schemas is read again in full there. */
function asViewerDocument(doc: OpenableDocument): NuxeoDocument {
  if (isViewerDocument(doc)) return doc;
  return {
    uid: doc.uid,
    type: doc.type ?? '',
    path: doc.path ?? '',
    title: doc.title ?? '',
    lastModified: '',
    properties: { ...(doc.properties ?? {}) },
    ...(doc.facets ? { facets: [...doc.facets] } : {}),
  } as NuxeoDocument;
}
