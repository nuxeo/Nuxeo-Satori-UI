import { describe, expect, it } from 'vitest';

import type { NuxeoDocument, NuxeoDocumentList } from '@nuxeo/satori-platform/nuxeo-client';

import { toListPageResult } from './list-page.types';

const list = (extra: Partial<NuxeoDocumentList>): NuxeoDocumentList =>
  ({
    entries: [{ uid: 'a' }, { uid: 'b' }] as NuxeoDocument[],
    totalSize: 7,
    currentPageSize: 2,
    currentPageIndex: 0,
    numberOfPages: 4,
    ...extra,
  }) as NuxeoDocumentList;

describe('toListPageResult', () => {
  it('takes the rows, the total and whether another page exists', () => {
    expect(toListPageResult(list({ isNextPageAvailable: true }))).toEqual({
      entries: [{ uid: 'a' }, { uid: 'b' }],
      totalSize: 7,
      hasNextPage: true,
    });
  });

  it('says there is no next page unless the server said so', () => {
    expect(toListPageResult(list({})).hasNextPage).toBe(false);
    expect(toListPageResult(list({ isNextPageAvailable: false })).hasNextPage).toBe(false);
  });
});
