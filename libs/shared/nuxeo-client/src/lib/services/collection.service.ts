import { SYNC_INDEXING_HEADERS } from './sync-indexing';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  concatMap,
  from,
  map,
  of,
  switchMap,
  tap,
  throwError,
  toArray,
} from 'rxjs';

import type { CollectionSummary } from '../models/collection.model';
import { NuxeoDocument, NuxeoDocumentList } from '../models/document.model';
import { FAVORITES_COLLECTION_QUERY } from '../queries/nxql-queries';
import { NuxeoApiBase } from './nuxeo-api-base';
import { type BrowsePageRequest, withSort } from './browse.service';

/** A search is read page by page up to this many pages, so a runaway result cannot loop for ever. */
const MAX_SEARCH_PAGES = 25;

/** How many folders whose name matches the typed text are searched inside, so one search stays small. */
const MAX_MATCHING_FOLDERS = 10;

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

/** How long a deleted collection stays hidden: longer than the search index takes to catch up. */
const REMOVAL_NOTE_MS = 60_000;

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

  private readonly changedTimes = signal<ReadonlyMap<string, number>>(new Map());

  /**
   * When each changed collection was last changed, in milliseconds by the browser's clock, taken
   * after the server answered. A grid opened soon after the change (the person went back from the
   * collection's page) keeps the collection "Just now" and first for a short while, then lets the
   * server's own `dc:modified` decide.
   */
  readonly changedAt = this.changedTimes.asReadonly();

  /** Notes that a collection was just changed. Called after a change succeeds, never before. */
  recordChange(uid: string): void {
    const next = this.changeCounter() + 1;
    this.changeCounter.set(next);
    this.changed.update((current) => new Map(current).set(uid, next));
    this.changedTimes.update((current) => new Map(current).set(uid, Date.now()));
  }

  private readonly removedUids = signal<ReadonlySet<string>>(new Set());

  /**
   * Collections deleted since the page loaded. The listing reads the search index, which can still
   * show a collection for several seconds after it went to the trash, so the grid leaves these out
   * rather than show a collection the person has just deleted.
   */
  readonly removed = this.removedUids.asReadonly();

  /**
   * Notes that a collection was just deleted. Called after the delete succeeds, never before. The
   * note lasts only as long as the index can lag, so a collection restored from the trash later
   * is not hidden for the rest of the session.
   */
  recordRemoval(uid: string): void {
    this.removedUids.update((current) => new Set(current).add(uid));
    setTimeout(() => {
      this.removedUids.update((current) => {
        const next = new Set(current);
        next.delete(uid);
        return next;
      });
    }, REMOVAL_NOTE_MS);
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

  /**
   * One member, read as {@link getCollectionMembers} reads it with `withLocation`: its size and the
   * trail of folders it is in, so a copy held for a member off the page on screen can be replaced
   * after a rename or a move.
   */
  getMemberWithLocation(uid: string): Observable<NuxeoDocument> {
    return this.api.get<NuxeoDocument>(`/nuxeo/api/v1/id/${uid}`, undefined, {
      properties: 'dublincore,file',
      'enrichers.document': 'breadcrumb',
    });
  }

  updateProperties(uid: string, properties: Record<string, unknown>): Observable<NuxeoDocument> {
    return this.api
      .put<NuxeoDocument>(
        `/nuxeo/api/v1/id/${uid}`,
        { 'entity-type': 'document', properties },
        { 'Content-Type': 'application/json', properties: 'dublincore', ...SYNC_INDEXING_HEADERS },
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
    const headers = {
      properties: 'dublincore,collection',
      'enrichers.document': 'acls,permissions',
    };
    // One request per page of `pageSize`, until the server has no next page, so a user who can see
    // more collections than one page holds still gets every one of them.
    const readFrom = (index: number, found: NuxeoDocument[]): Observable<NuxeoDocument[]> =>
      this.api.nxqlSearch(query, pageSize, headers, index).pipe(
        switchMap((res) => {
          const all = [...found, ...res.entries];
          return res.isNextPageAvailable && index + 1 < MAX_SEARCH_PAGES
            ? readFrom(index + 1, all)
            : of(all);
        }),
      );
    return readFrom(0, []).pipe(map((docs) => docs.map(toSummary)));
  }

  /**
   * Files a user can put in a collection: documents that are not folders, not in the trash, not
   * versions, not hidden and of a type that can be a member (collections and favourites cannot),
   * whose title contains `query`, by title. Each comes with the trail of
   * folders it is in (the `breadcrumb` enricher), for the line under its name.
   *
   * A file matches by its own title, or by being inside a folder whose title matches (at most
   * {@link MAX_MATCHING_FOLDERS} folders). Nuxeo cannot match a substring of a path, so it is the
   * folders that are searched by name first. Its `LIKE` is case
   * sensitive and `ILIKE` is not honoured, so a title matches when it contains the text as typed
   * (in the three spellings people use) or when the title's full-text index has every typed word as
   * the start of a word, which ignores case. A `%`, `_` or backslash the user types is matched as
   * itself, not as a wildcard. Documents the user cannot read are not returned, as everywhere
   * else.
   *
   * `exclude` is the ids to leave out, such as a collection's members. They are left out as each page
   * arrives, and pages are read until `pageSize` files are found or the matches run out, so a first
   * page made only of members does not hide the files after it.
   */
  findFiles(
    query: string,
    exclude: ReadonlySet<string> = new Set(),
    pageSize = 100,
  ): Observable<NuxeoDocument[]> {
    const typed = query.trim();
    const spellings = [
      ...new Set([typed, typed.toUpperCase(), typed.charAt(0).toUpperCase() + typed.slice(1)]),
    ];
    // For a quoted string: the backslash and the quote. For a LIKE pattern, `%` and `_` are wildcards
    // until a backslash is put before them, which is done last so that it is not doubled.
    const quote = (text: string): string => text.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const escape = (text: string): string =>
      text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[%_]/g, '\\$&');
    // Words only: the full-text syntax has operators and quotes the user did not mean.
    const words = typed.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    // Every word as typed (the index stems them, so "versions" finds "Version"), and the same with
    // the last word as a prefix, for a word still being typed. A star on a stemmed word that was
    // typed in full finds nothing, which is why the plain form is there as well.
    const plain = words.map(quote).join(' ');
    const prefix = [...words.slice(0, -1).map(quote), `${quote(words.at(-1) ?? '')}*`].join(' ');
    const fullText = words.length
      ? ` OR ecm:fulltext.dc:title = '${plain}' OR ecm:fulltext.dc:title = '${prefix}'`
      : '';
    // A title matches the text as typed, in the spellings people use, or by the full-text index.
    const titleMatches = `(${spellings.map((text) => `dc:title LIKE '%${escape(text)}%'`).join(' OR ')}${fullText})`;
    const headers = { properties: 'dublincore', 'enrichers.document': 'breadcrumb' };

    // The folders whose name matches: files inside them match too, which is what searching "by
    // folder" means. Nuxeo cannot match part of a path, so the folders are found first, by title,
    // and their paths are put in the file search. A failed folder search leaves a name-only search.
    const folderPaths$: Observable<string[]> = typed
      ? this.api
          .nxqlSearch(
            `SELECT * FROM Document WHERE ecm:isTrashed = 0 AND ecm:isVersion = 0 AND ` +
              `ecm:mixinType = 'Folderish' AND ecm:mixinType != 'HiddenInNavigation' AND ` +
              `${titleMatches}`,
            MAX_MATCHING_FOLDERS,
            { properties: 'dublincore' },
          )
          .pipe(
            map((res) => res.entries.map((folder) => folder.path).filter(Boolean)),
            catchError(() => of<string[]>([])),
          )
      : of<string[]>([]);

    return folderPaths$.pipe(
      switchMap((paths) => {
        const inMatchingFolder = paths.map((path) => `ecm:path STARTSWITH '${quote(path)}'`);
        const clauses = [
          'ecm:isTrashed = 0',
          'ecm:isVersion = 0',
          "ecm:mixinType != 'Folderish'",
          "ecm:mixinType != 'HiddenInNavigation'",
          "ecm:mixinType != 'NotCollectionMember'",
          ...(typed ? [`(${[titleMatches, ...inMatchingFolder].join(' OR ')})`] : []),
        ];
        const nxql = `SELECT * FROM Document WHERE ${clauses.join(' AND ')} ORDER BY dc:title`;
        const readFrom = (index: number, found: NuxeoDocument[]): Observable<NuxeoDocument[]> =>
          this.api.nxqlSearch(nxql, pageSize, headers, index).pipe(
            switchMap((res) => {
              const all = [...found, ...res.entries.filter((doc) => !exclude.has(doc.uid))];
              return all.length < pageSize &&
                res.isNextPageAvailable &&
                index + 1 < MAX_SEARCH_PAGES
                ? readFrom(index + 1, all)
                : of(all);
            }),
          );
        return readFrom(0, []);
      }),
    );
  }

  /**
   * Removes the documents from a collection. The documents themselves are never deleted, and one
   * that is not a member is left as it is. Fails as a whole if any removal fails, so a caller never
   * offers Undo for a change that was only partly made. A removal that succeeded before a later one
   * failed is still recorded in `changes`, because the collection did change on the server.
   */
  removeMembers(collectionUid: string, memberUids: readonly string[]): Observable<void> {
    if (memberUids.length === 0) return of(undefined);
    let removedAny = false;
    // One at a time: two changes to one collection at once can conflict on the server, and one fail.
    return from(memberUids).pipe(
      concatMap((uid) =>
        this.api
          .post(`/nuxeo/api/v1/id/${uid}/@op/Collection.RemoveFromCollection`, {
            params: { collection: collectionUid },
            context: {},
          })
          .pipe(tap(() => (removedAny = true))),
      ),
      toArray(),
      tap(() => this.recordChange(collectionUid)),
      map(() => undefined),
      catchError((error: unknown) => {
        if (removedAny) this.recordChange(collectionUid);
        return throwError(() => error);
      }),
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
