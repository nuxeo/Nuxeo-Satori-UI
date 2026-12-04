import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, concatMap, from, map, of, switchMap, tap, toArray } from 'rxjs';

import type { CollectionSummary } from '../models/collection.model';
import { NuxeoDocument, NuxeoDocumentList } from '../models/document.model';
import { FAVORITES_COLLECTION_QUERY } from '../queries/nxql-queries';
import { NuxeoApiBase } from './nuxeo-api-base';
import { type BrowsePageRequest, withSort } from './browse.service';

function toSummary(doc: NuxeoDocument): CollectionSummary {
  const props = doc.properties ?? {};
  const memberIds = (props['collection:documentIds'] as string[] | null | undefined) ?? [];
  return {
    uid: doc.uid,
    title: doc.title ?? (props['dc:title'] as string | undefined) ?? doc.uid,
    itemCount: memberIds.length,
    memberIds,
    modified: (props['dc:modified'] as string | undefined) ?? doc.lastModified,
    creator: (props['dc:creator'] as string | undefined) ?? '',
    doc,
  };
}

@Injectable({ providedIn: 'root' })
export class CollectionService {
  private readonly api = inject(NuxeoApiBase);
  private readonly http = inject(HttpClient);

  private readonly changeCounter = signal(0);
  private readonly changed = signal<ReadonlyMap<string, number>>(new Map());

  /**
   * Collections changed since the page loaded, each mapped to a counter that grows with every
   * change. The grid reads it to put a just-changed collection first and call it "Just now" before
   * the server's own `dc:modified` has been read back. Collection changes made through
   * `DocumentDetailService` (create, add) report here too, through `recordChange`.
   */
  readonly changes = this.changed.asReadonly();

  /** Notes that a collection was just changed. Called after a change succeeds, never before. */
  recordChange(uid: string): void {
    const next = this.changeCounter() + 1;
    this.changeCounter.set(next);
    this.changed.update((current) => new Map(current).set(uid, next));
  }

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

    return this.api.nxqlSearch(collectionQuery, 1).pipe(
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
    options?: { readonly withLocation?: boolean },
  ): Observable<NuxeoDocumentList> {
    const params = withSort(
      new HttpParams()
        .set('queryParams', collectionUid)
        .set('pageSize', pageSize)
        .set('currentPageIndex', page?.currentPageIndex ?? 0),
      page?.sort,
    );

    // With `withLocation`, each member also carries its size (the `file` schema) and the trail of
    // folders it is in (the `breadcrumb` enricher), which the collection page shows under the name.
    const headers: Record<string, string> = options?.withLocation
      ? { properties: 'dublincore,file', 'enrichers.document': 'breadcrumb' }
      : { properties: 'dublincore' };

    return this.api.get<NuxeoDocumentList>(
      '/nuxeo/api/v1/search/pp/default_content_collection/execute',
      params,
      headers,
    );
  }

  updateProperties(uid: string, properties: Record<string, unknown>): Observable<NuxeoDocument> {
    return this.api
      .put<NuxeoDocument>(
        `/nuxeo/api/v1/id/${uid}`,
        { 'entity-type': 'document', properties },
        { 'Content-Type': 'application/json', properties: 'dublincore' },
      )
      .pipe(tap(() => this.recordChange(uid)));
  }

  /**
   * Every collection the user can see, newest change first, with each one's member ids and ACLs.
   *
   * One request for all of them: `collection:documentIds` comes with the `collection` schema and
   * the ACLs with the `acls` enricher, so the grid needs no request per card for a count or for its
   * "Shared" label. Thumbnails are the one thing fetched per card.
   */
  getSummaries(pageSize = 200): Observable<CollectionSummary[]> {
    const query =
      `SELECT * FROM Collection WHERE ecm:isTrashed = 0 ` +
      `AND ecm:currentLifeCycleState != 'deleted' ORDER BY dc:modified DESC`;
    return this.api
      .nxqlSearch(query, pageSize, {
        properties: 'dublincore,collection',
        'enrichers.document': 'acls,permissions',
      })
      .pipe(map((res) => res.entries.map(toSummary)));
  }

  /**
   * Files a user can put in a collection: documents that are not folders, not in the trash, not
   * versions, not hidden and of a type that can be a member (collections and favourites cannot),
   * whose title contains `query`, by title. Each comes with the trail of
   * folders it is in (the `breadcrumb` enricher), for the line under its name.
   *
   * Nuxeo cannot match a substring of a path, so a search is by title only. Its `LIKE` is case
   * sensitive and `ILIKE` is not honoured, so the text is matched as typed, in capitals, and with a
   * capital first letter: how titles are usually written. Documents the user cannot read are not
   * returned, as everywhere else.
   */
  findFiles(query: string, pageSize = 100): Observable<NuxeoDocument[]> {
    const typed = query.trim();
    const spellings = [
      ...new Set([typed, typed.toUpperCase(), typed.charAt(0).toUpperCase() + typed.slice(1)]),
    ];
    const escape = (text: string): string => text.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const clauses = [
      'ecm:isTrashed = 0',
      'ecm:isVersion = 0',
      "ecm:mixinType != 'Folderish'",
      "ecm:mixinType != 'HiddenInNavigation'",
      "ecm:mixinType != 'NotCollectionMember'",
      ...(typed
        ? [`(${spellings.map((text) => `dc:title LIKE '%${escape(text)}%'`).join(' OR ')})`]
        : []),
    ];
    return this.api
      .nxqlSearch(
        `SELECT * FROM Document WHERE ${clauses.join(' AND ')} ORDER BY dc:title`,
        pageSize,
        {
          properties: 'dublincore',
          'enrichers.document': 'breadcrumb',
        },
      )
      .pipe(map((res) => res.entries));
  }

  /**
   * Removes the documents from a collection. The documents themselves are never deleted, and one
   * that is not a member is left as it is. Fails as a whole if any removal fails, so a caller never
   * offers Undo for a change that was only partly made.
   */
  removeMembers(collectionUid: string, memberUids: readonly string[]): Observable<void> {
    if (memberUids.length === 0) return of(undefined);
    // One at a time: two changes to one collection at once can conflict on the server, and one fail.
    return from(memberUids).pipe(
      concatMap((uid) =>
        this.api.post(`/nuxeo/api/v1/id/${uid}/@op/Collection.RemoveFromCollection`, {
          params: { collection: collectionUid },
          context: {},
        }),
      ),
      toArray(),
      tap(() => this.recordChange(collectionUid)),
      map(() => undefined),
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
