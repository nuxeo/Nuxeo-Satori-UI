import { Injectable, inject } from '@angular/core';
import { Observable, map, of } from 'rxjs';

import { NuxeoDocument, NuxeoDocumentList } from '../models/document.model';
import {
  RECENTLY_EDITED_QUERY,
  RECENTLY_VIEWED_QUERY,
  EXPIRED_DOCUMENTS_QUERY,
} from '../queries/nxql-queries';
import { NuxeoApiBase } from './nuxeo-api-base';

@Injectable({ providedIn: 'root' })
export class DocumentService {
  private readonly api = inject(NuxeoApiBase);

  getRecentlyEdited(pageSize = 10): Observable<NuxeoDocumentList> {
    return this.api.nxqlSearch(RECENTLY_EDITED_QUERY, pageSize);
  }

  /**
   * The documents the user opened most recently. `page` asks for another page, and for the `file`
   * schema, which carries each document's size: a list that shows Size needs it.
   */
  getRecentlyViewed(
    userId: string,
    pageSize = 10,
    page?: { readonly pageIndex?: number; readonly withFile?: boolean },
  ): Observable<NuxeoDocumentList> {
    const query = RECENTLY_VIEWED_QUERY.replace(/\{user\}/g, userId);
    return this.api.nxqlSearch(
      query,
      pageSize,
      { properties: page?.withFile ? 'dublincore,file' : 'dublincore' },
      page?.pageIndex ?? 0,
    );
  }

  /**
   * The documents with these ids, in the order given, with the `file` schema. An id that no longer
   * resolves is left out. Used by a list that holds only ids, such as the Clipboard.
   */
  getByIds(ids: readonly string[]): Observable<NuxeoDocument[]> {
    if (ids.length === 0) return of([]);
    const quoted = ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(', ');
    return this.api
      .nxqlSearch(`SELECT * FROM Document WHERE ecm:uuid IN (${quoted})`, ids.length, {
        properties: 'dublincore,file',
      })
      .pipe(
        map((list) => {
          const byId = new Map(list.entries.map((doc) => [doc.uid, doc]));
          return ids.flatMap((id) => {
            const doc = byId.get(id);
            return doc ? [doc] : [];
          });
        }),
      );
  }

  getExpiredDocuments(pageSize = 20): Observable<NuxeoDocumentList> {
    const now = new Date()
      .toISOString()
      .replace('T', ' ')
      .replace(/\.\d+Z$/, '');
    const query = EXPIRED_DOCUMENTS_QUERY.replace('{now}', now);
    return this.api.nxqlSearch(query, pageSize);
  }

  getById(docId: string): Observable<NuxeoDocument> {
    return this.api.get<NuxeoDocument>(`/nuxeo/api/v1/id/${docId}`);
  }
}
