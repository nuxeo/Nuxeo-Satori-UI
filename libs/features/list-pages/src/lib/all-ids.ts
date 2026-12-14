import { EMPTY, expand, map, reduce, throwError, type Observable } from 'rxjs';

import type { NuxeoDocument, NuxeoDocumentList } from '@nuxeo/satori-platform/nuxeo-client';

/** The most items "Select all items" takes in one go. */
export const SELECT_ALL_LIMIT = 1000;
/** The most pages it will read, so part of a list is never taken for all of it. */
export const SELECT_ALL_PAGES_MAX = 20;

/**
 * The ids of every item of a list that is read a page at a time, for "Select all items". A list
 * longer than `SELECT_ALL_PAGES_MAX` pages fails the request rather than select only a part of it.
 *
 * `remember` gets the documents of each page as it is read, so a page that acts on the selection
 * knows every document it holds, not only the ones on screen.
 */
export function allIdsOf(
  fetchPage: (pageSize: number, pageIndex: number) => Observable<NuxeoDocumentList>,
  remember?: (documents: readonly NuxeoDocument[]) => void,
): Observable<readonly string[]> {
  const read = (pageIndex: number) =>
    fetchPage(SELECT_ALL_LIMIT, pageIndex).pipe(
      map((list) => {
        remember?.(list.entries);
        return { list, pageIndex };
      }),
    );
  return read(0).pipe(
    expand(({ list, pageIndex }) => {
      if (list.isNextPageAvailable !== true) return EMPTY;
      if (pageIndex + 1 >= SELECT_ALL_PAGES_MAX) {
        return throwError(() =>
          Object.assign(new Error('select-all: the list is longer than the limit'), {
            name: 'SelectAllLimitError',
          }),
        );
      }
      return read(pageIndex + 1);
    }),
    reduce((ids, { list }) => [...ids, ...list.entries.map((doc) => doc.uid)], [] as string[]),
  );
}
