import { Clipboard } from '@angular/cdk/clipboard';
import { LocationStrategy } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  DocumentDetailService,
  documentNavigationUrl,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { map, type Observable } from 'rxjs';

import { viewerShowsFile } from '../viewer-host/viewer-document';

/**
 * The query parameter Browse takes to open the full-screen viewer on one of its folder's files, as
 * a click on it does; Browse then drops it from the address. A copied link (`/view/<uid>`) lands
 * there once it has found the file's folder.
 */
export const BROWSE_PREVIEW_PARAM = 'preview';

/**
 * The navigation state that sends `/view/<uid>` straight to the viewer on the file alone, rather
 * than to its folder: Browse sets it when it cannot list the folder a link led it to.
 */
export const VIEW_LINK_ALONE_STATE = 'nxsViewLinkAlone';

/**
 * The query parameter a copied link names the viewer's page by: `/view/<uid>?page=5`. A query
 * parameter rather than a `#page=5` fragment, because the application routes on the address's hash
 * (`#/view/<uid>`): the router reads a query inside it, and a second `#` would be a fragment of the
 * route. Copy link adds it from the full-screen viewer only, past page 1.
 */
export const VIEW_LINK_PAGE_PARAM = 'page';

/**
 * The query parameter that carries a link's page to Browse beside `preview`
 * (`?preview=<uid>&previewPage=5`), the page the viewer opens the file at. Browse drops it with
 * `preview`. Not `page`, which would read as a page of the folder's listing.
 */
export const BROWSE_PREVIEW_PAGE_PARAM = 'previewPage';

/**
 * A link's page, from its query parameter: a whole number from 1, else `null` (absent, `0`, `-2`,
 * `2.5`, `abc`). Whether the file has that many pages is known only once the viewer has read it.
 */
export function linkPage(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

/**
 * The address a copied link names a document by: its id alone, so it survives a move or a rename
 * of the document or of any folder above it. The page there reads the document and opens it where
 * it is now. A later repository segment (`/view/<repository>/<uid>`) is left free for several
 * repositories. With `page` past 1, the viewer opens the file at that page (`?page=<n>`).
 */
export function viewLinkUrl(uid: string, page?: number | null): string {
  const url = `/view/${encodeURIComponent(uid)}`;
  return page && page > 1 ? `${url}?${VIEW_LINK_PAGE_PARAM}=${page}` : url;
}

/**
 * Whether a link to `doc` opens it in the full-screen viewer: a file the viewer can show, in a
 * folder, neither a version nor in the trash, and not something the document page sends elsewhere.
 * Anything else opens where every list opens it (`documentNavigationUrl`).
 */
export function linkOpensInViewer(doc: NuxeoDocument): boolean {
  return (
    documentNavigationUrl(doc) === `/doc/${doc.uid}` &&
    !!doc.path &&
    doc.isVersion !== true &&
    doc.isTrashed !== true &&
    viewerShowsFile(doc)
  );
}

/**
 * Whether a link to `doc` opens it in the full-screen viewer on its own, with no folder behind it: a
 * file the viewer can show that is in the trash (NXSAT-933) or a version (NXSAT-934). Neither is in
 * a folder's listing, and the viewer shows either read-only, under a banner that says which.
 */
export function linkOpensAlone(doc: NuxeoDocument): boolean {
  return (
    (doc.isVersion === true || doc.isTrashed === true) &&
    documentNavigationUrl(doc) === `/doc/${doc.uid}` &&
    viewerShowsFile(doc)
  );
}

/**
 * What a page does to a document its list shows, for the header's item actions that are the same
 * everywhere: the address a document opens at, Copy link, Preview and Download. Browse, and the
 * Collections page for the files in a collection, offer them from the same slot, so what they do is
 * here once rather than written for each.
 */
@Injectable({ providedIn: 'root' })
export class DocumentActionsService {
  private readonly router = inject(Router);
  private readonly clipboard = inject(Clipboard);
  private readonly locationStrategy = inject(LocationStrategy);
  private readonly details = inject(DocumentDetailService);

  /**
   * The link Copy link and Share give for a document, as a full URL: `/view/<uid>`, which opens it
   * where it is when the link is opened. A file the viewer can show opens in the full-screen viewer
   * over its folder in Browse, or alone when its folder cannot be read; anything else where every
   * list opens it. With `page` (the full-screen viewer's page on screen) past 1, it opens there.
   */
  documentLink(doc: NuxeoDocument, page?: number | null): string {
    const internal = viewLinkUrl(doc.uid, page);
    return new URL(this.locationStrategy.prepareExternalUrl(internal), document.baseURI).href;
  }

  /** Puts the document's address on the clipboard; whether it got there. */
  copyLink(doc: NuxeoDocument): boolean {
    return this.copyText(this.documentLink(doc));
  }

  /** Puts any text on the clipboard; whether it got there. */
  copyText(text: string): boolean {
    return this.clipboard.copy(text);
  }

  /**
   * Preview. The full-screen viewer arrives with NXSAT-871; until then it opens the document page,
   * whose View tab is today's viewer.
   */
  preview(doc: NuxeoDocument): void {
    void this.router.navigateByUrl(`/doc/${doc.uid}`);
  }

  /** The document's main file, saved by the browser under the file's own name. */
  download(doc: NuxeoDocument): Observable<void> {
    return this.details.fetchBlob(doc.uid, { clientReason: 'download' }).pipe(
      map((blob) => {
        const content = doc.properties?.['file:content'] as { name?: string } | null | undefined;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = content?.name || doc.title || 'download';
        link.click();
        URL.revokeObjectURL(url);
      }),
    );
  }
}
