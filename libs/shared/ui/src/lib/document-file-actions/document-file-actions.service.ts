import { DOCUMENT, LocationStrategy } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { type Observable, map } from 'rxjs';

import {
  DocumentDetailService,
  type NuxeoDocument,
  isBrowsableNavNode,
  isCollectionDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

/**
 * What a page does with one document's file wherever it is shown: its address in this application,
 * for Copy link, and its main file saved by the browser, for Download. Browse's row and header
 * actions and the full-screen viewer's title bar share it, so a link copied from either is the same
 * address and a download the same file under the same name.
 */
@Injectable({ providedIn: 'root' })
export class DocumentFileActions {
  private readonly router = inject(Router);
  private readonly locationStrategy = inject(LocationStrategy);
  private readonly document = inject(DOCUMENT);
  private readonly detail = inject(DocumentDetailService);

  /**
   * The address a document opens at in this application, as a full URL: a folder in Browse, a
   * collection in Collections, anything else on its document page — where opening its row leads.
   */
  link(doc: NuxeoDocument): string {
    const commands = isCollectionDocument(doc)
      ? ['/collections', doc.uid]
      : isBrowsableNavNode(doc)
        ? ['/browse', ...doc.path.split('/').filter(Boolean)]
        : ['/doc', doc.uid];
    const internal = this.router.serializeUrl(this.router.createUrlTree(commands));
    return new URL(this.locationStrategy.prepareExternalUrl(internal), this.document.baseURI).href;
  }

  /**
   * Fetches the document's main file through the authenticated client and has the browser save it
   * under the file's own name (else the title). Emits once saved; errors as the request does, so
   * the caller says why in its own words.
   */
  download(doc: NuxeoDocument): Observable<void> {
    return this.detail.fetchBlob(doc.uid, { clientReason: 'download' }).pipe(
      map((blob) => {
        const content = doc.properties?.['file:content'] as { name?: string } | null | undefined;
        const url = URL.createObjectURL(blob);
        const link = this.document.createElement('a');
        link.href = url;
        link.download = content?.name || doc.title || 'download';
        link.click();
        URL.revokeObjectURL(url);
      }),
    );
  }
}
