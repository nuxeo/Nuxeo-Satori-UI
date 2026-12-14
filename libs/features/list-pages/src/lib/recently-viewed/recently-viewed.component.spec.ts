import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CURRENT_USERNAME,
  DocumentService,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';

import { RecentlyViewedComponent } from './recently-viewed.component';

const list = (ids: string[], next = false): NuxeoDocumentList =>
  ({
    entries: ids.map((uid) => ({ uid }) as NuxeoDocument),
    totalSize: 120,
    currentPageSize: ids.length,
    currentPageIndex: 0,
    numberOfPages: 3,
    isNextPageAvailable: next,
  }) as NuxeoDocumentList;

describe('RecentlyViewedComponent', () => {
  const getRecentlyViewed = vi.fn();
  let config: RecentlyViewedComponent['config'];

  beforeEach(() => {
    vi.clearAllMocks();
    getRecentlyViewed.mockReturnValue(of(list(['a', 'b'], true)));
    TestBed.configureTestingModule({
      providers: [
        { provide: DocumentService, useValue: { getRecentlyViewed } },
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
      ],
    });
    config = TestBed.runInInjectionContext(() => new RecentlyViewedComponent()).config;
  });

  it('is worded as the design words it', () => {
    expect(config.subtitleKey).toBe('list-pages.recently-viewed.subtitle');
    expect(config.emptyKey).toBe('list-pages.empty');
    expect(config.leadingAction).toBeUndefined();
    expect(config.hiddenActionIds).toBeUndefined();
  });

  it('reads a page for the user, with each file’s size', async () => {
    const page = await firstValueFrom(config.source.load(25, 2));

    expect(getRecentlyViewed).toHaveBeenCalledWith('jdoe', 25, { pageIndex: 2, withFile: true });
    expect(page).toEqual({
      entries: [{ uid: 'a' }, { uid: 'b' }],
      totalSize: 120,
      hasNextPage: true,
    });
  });

  it('reads every document for "Select all items", page after page, with each file’s size', async () => {
    getRecentlyViewed
      .mockReturnValueOnce(of(list(['a', 'b'], true)))
      .mockReturnValueOnce(of(list(['c'], false)));
    const read = config.source.allDocuments;
    expect(read).toBeDefined();

    const documents = await firstValueFrom(read?.() ?? of([]));

    expect(documents.map((doc) => doc.uid)).toEqual(['a', 'b', 'c']);
    expect(getRecentlyViewed).toHaveBeenNthCalledWith(1, 'jdoe', 1000, {
      pageIndex: 0,
      withFile: true,
    });
    expect(getRecentlyViewed).toHaveBeenNthCalledWith(2, 'jdoe', 1000, {
      pageIndex: 1,
      withFile: true,
    });
  });
});
