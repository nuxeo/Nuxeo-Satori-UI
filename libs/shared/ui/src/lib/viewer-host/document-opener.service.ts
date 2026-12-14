import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';

import { NxsViewerLauncher } from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  FOLDERISH_TYPES,
  type NuxeoDocument,
  isCollectionDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { isViewerDocument, viewerShowsFile } from './viewer-document';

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
}

/**
 * Opens a document from any list in the application, as Browse opens a row: a collection in
 * Collections, a folder in Browse, a file in the full-screen viewer, and a document with nothing to
 * view (a Note, say) or in the trash on its document page.
 *
 * An entry that does not say what it is (an id alone) is read first. One that names its type but
 * not its file (a search result) goes to the viewer unless its type has no file; the viewer reads
 * it in full and says "No preview for this file type." when there is nothing to show.
 */
@Injectable({ providedIn: 'root' })
export class DocumentOpener {
  private readonly router = inject(Router);
  private readonly detail = inject(DocumentDetailService);
  private readonly launcher = inject(NxsViewerLauncher, { optional: true });

  open(doc: OpenableDocument, options: DocumentOpenOptions = {}): void {
    const navigate = options.navigate ?? ((url: string) => void this.router.navigateByUrl(url));
    if (!doc.uid) return;
    if (!doc.type) {
      this.detail.getFullDocument(doc.uid).subscribe({
        next: (full) => this.open(full, options),
        error: () => navigate(`/doc/${doc.uid}`),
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
    const files = (options.among ?? []).filter(opensInViewer).map(asViewerDocument);
    const file = files.find((entry) => entry.uid === doc.uid) ?? asViewerDocument(doc);
    this.launcher.open({
      visibleFiles: files,
      file,
      sameFile: (a, b) => a.uid === b.uid,
      returnFocus: options.returnFocus,
    });
  }
}

/** Types with no file of their own: a list opens them on their document page. */
const PAGE_ONLY_TYPES = new Set(['Note']);

function isFolder(doc: OpenableDocument): boolean {
  return (
    doc.facets?.includes('Folderish') === true ||
    (!!doc.type && (FOLDERISH_TYPES.has(doc.type) || doc.type === 'Favorites'))
  );
}

/** Where a collection or a folder opens; `null` for anything else. */
function documentPageUrl(doc: OpenableDocument): string | null {
  if (isCollectionDocument({ type: doc.type ?? '', facets: doc.facets as string[] | undefined })) {
    return `/collections/${doc.uid}`;
  }
  if (isFolder(doc)) return doc.path ? `/browse${doc.path}` : `/doc/${doc.uid}`;
  return null;
}

/**
 * Whether an entry opens in the viewer: a file, not in the trash. With its file read, whether the
 * viewer has something to show; without, whether its type can have a file at all.
 */
export function opensInViewer(doc: OpenableDocument): boolean {
  if (!doc.uid || !doc.type || doc.isTrashed) return false;
  if (documentPageUrl(doc)) return false;
  if (isViewerDocument(doc) && 'file:content' in doc.properties) return viewerShowsFile(doc);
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
