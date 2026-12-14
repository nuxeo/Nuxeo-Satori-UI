import { firstValueFrom, of, type Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { NuxeoDocument, NuxeoDocumentList } from '@nuxeo/satori-platform/nuxeo-client';

import { SELECT_ALL_PAGES_MAX, allDocumentsOf } from './all-documents';

const page = (ids: string[], next: boolean): NuxeoDocumentList =>
  ({
    entries: ids.map((uid) => ({ uid }) as NuxeoDocument),
    totalSize: ids.length,
    currentPageSize: ids.length,
    currentPageIndex: 0,
    numberOfPages: 1,
    isNextPageAvailable: next,
  }) as NuxeoDocumentList;

const uids = (docs: readonly NuxeoDocument[]): string[] => docs.map((doc) => doc.uid);

describe('allDocumentsOf', () => {
  it('gives the documents of a list that fits one page', async () => {
    const fetchPage = vi.fn((): Observable<NuxeoDocumentList> => of(page(['a', 'b'], false)));

    expect(uids(await firstValueFrom(allDocumentsOf(fetchPage)))).toEqual(['a', 'b']);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(1000, 0);
  });

  it('reads every page while another is on offer', async () => {
    const fetchPage = vi.fn((_size: number, index: number) =>
      of(page([`p${index}-1`, `p${index}-2`], index < 2)),
    );

    expect(uids(await firstValueFrom(allDocumentsOf(fetchPage)))).toEqual([
      'p0-1',
      'p0-2',
      'p1-1',
      'p1-2',
      'p2-1',
      'p2-2',
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('fails rather than select only part of a list longer than the limit', async () => {
    const fetchPage = vi.fn(() => of(page(['x'], true)));

    await expect(firstValueFrom(allDocumentsOf(fetchPage))).rejects.toMatchObject({
      name: 'SelectAllLimitError',
    });
    expect(fetchPage).toHaveBeenCalledTimes(SELECT_ALL_PAGES_MAX);
  });
});
