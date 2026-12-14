import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, switchMap } from 'rxjs';

import { NuxeoDocument, NuxeoDocumentList } from '../models/document.model';
import { FAVORITES_COLLECTION_QUERY } from '../queries/nxql-queries';
import { NuxeoApiBase } from './nuxeo-api-base';
import { type BrowsePageRequest, withSort } from './browse.service';

/**
 * How many hits the Favorites-collection lookup asks for. A user has one Favorites collection,
 * but the NXQL endpoint answers from the search index and loads each hit afterwards: a hit for a
 * document that no longer exists still takes a slot in the page and is then dropped
 * (`Fail to load 1 documents out of 2`). With a page of one, a single stale hit empties the page
 * and the user's favorites read as "No favorites yet". A wider page leaves room for the real one.
 */
const FAVORITES_COLLECTION_LOOKUP_PAGE_SIZE = 10;

@Injectable({ providedIn: 'root' })
export class CollectionService {
  private readonly api = inject(NuxeoApiBase);
  private readonly http = inject(HttpClient);

  getById(uid: string): Observable<NuxeoDocument> {
    return this.api.get<NuxeoDocument>(`/nuxeo/api/v1/id/${uid}`, undefined, {
      properties: 'dublincore',
      'enrichers.document': 'permissions',
      'fetch-document': 'lock',
    });
  }

  getAll(pageSize = 100): Observable<NuxeoDocumentList> {
    const query =
      `SELECT * FROM Collection WHERE ecm:isTrashed = 0 ` +
      `AND ecm:currentLifeCycleState != 'deleted' ORDER BY dc:modified DESC`;
    return this.api.nxqlSearch(query, pageSize);
  }

  getFavorites(userId: string, pageSize = 10): Observable<NuxeoDocumentList> {
    const collectionQuery = FAVORITES_COLLECTION_QUERY.replace(/\{user\}/g, userId);

    return this.api.nxqlSearch(collectionQuery, FAVORITES_COLLECTION_LOOKUP_PAGE_SIZE).pipe(
      switchMap((res) => {
        const favCollection = res.entries[0];
        if (!favCollection) {
          return of({
            entries: [],
            totalSize: 0,
            currentPageSize: 0,
            currentPageIndex: 0,
            numberOfPages: 0,
          } satisfies NuxeoDocumentList);
        }
        return this.getCollectionMembers(favCollection.uid, pageSize);
      }),
    );
  }

  /**
   * One page of a collection's members, in the order asked for. The page provider counts every
   * member, so `totalSize` is the collection's size on every page.
   */
  getCollectionMembers(
    collectionUid: string,
    pageSize = 50,
    page?: BrowsePageRequest,
  ): Observable<NuxeoDocumentList> {
    const params = withSort(
      new HttpParams()
        .set('queryParams', collectionUid)
        .set('pageSize', pageSize)
        .set('currentPageIndex', page?.currentPageIndex ?? 0),
      page?.sort,
    );

    return this.api.get<NuxeoDocumentList>(
      '/nuxeo/api/v1/search/pp/default_content_collection/execute',
      params,
      { properties: 'dublincore' },
    );
  }

  updateProperties(uid: string, properties: Record<string, unknown>): Observable<NuxeoDocument> {
    return this.api.put<NuxeoDocument>(
      `/nuxeo/api/v1/id/${uid}`,
      { 'entity-type': 'document', properties },
      { 'Content-Type': 'application/json', properties: 'dublincore' },
    );
  }

  /**
   * Triggers a bulk download of all member documents in a collection,
   * returned as a zip file. Uses the Nuxeo `Blob.BulkDownload` automation.
   */
  bulkDownload(collectionUid: string, filename = 'export.zip'): Observable<Blob> {
    return this.http.post(
      this.api.apiUrl('/nuxeo/api/v1/automation/Blob.BulkDownload'),
      { params: { filename }, input: `docs:${collectionUid}` },
      { responseType: 'blob' },
    );
  }
}
