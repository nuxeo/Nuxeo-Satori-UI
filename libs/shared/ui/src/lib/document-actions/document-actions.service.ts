import { Clipboard } from '@angular/cdk/clipboard';
import { LocationStrategy } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  DocumentDetailService,
  isCollectionDocument,
  isFolderishDocument,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { map, type Observable } from 'rxjs';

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
   * The address a document opens at in this application, as a full URL: a folder in Browse, a
   * collection in Collections, anything else on its document page.
   */
  documentLink(doc: NuxeoDocument): string {
    const commands = isCollectionDocument(doc)
      ? ['/collections', doc.uid]
      : isFolderishDocument(doc)
        ? ['/browse', ...doc.path.split('/').filter(Boolean)]
        : ['/doc', doc.uid];
    const internal = this.router.serializeUrl(this.router.createUrlTree(commands));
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
