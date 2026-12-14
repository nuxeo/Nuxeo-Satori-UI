import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CURRENT_USERNAME,
  CollectionService,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';

import { FavoritesComponent } from './favorites.component';

const list = (ids: string[], next = false): NuxeoDocumentList =>
  ({
    entries: ids.map((uid) => ({ uid }) as NuxeoDocument),
    totalSize: 3,
    currentPageSize: ids.length,
    currentPageIndex: 0,
    numberOfPages: 1,
    isNextPageAvailable: next,
  }) as NuxeoDocumentList;

describe('FavoritesComponent', () => {
  const getFavorites = vi.fn();
  let config: FavoritesComponent['config'];

  beforeEach(() => {
    vi.clearAllMocks();
    getFavorites.mockReturnValue(of(list(['a', 'b', 'c'])));
    TestBed.configureTestingModule({
      providers: [
        { provide: CollectionService, useValue: { getFavorites } },
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
      ],
    });
    config = TestBed.runInInjectionContext(() => new FavoritesComponent()).config;
  });

  it('is worded as the design words it', () => {
    expect(config.subtitleKey).toBe('list-pages.favorites.subtitle');
    expect(config.emptyKey).toBe('list-pages.empty');
    expect(config.leadingAction).toBeUndefined();
  });

  it('reads a page of the user’s favourites, with each file’s size', async () => {
    const page = await firstValueFrom(config.source.load(50, 0));

    expect(getFavorites).toHaveBeenCalledWith('jdoe', 50, { pageIndex: 0, withFile: true });
    expect(page.totalSize).toBe(3);
    expect(page.hasNextPage).toBe(false);
  });

  it('reads every document for "Select all items", with each file’s size', async () => {
    const read = config.source.allDocuments;
    expect(read).toBeDefined();

    const documents = await firstValueFrom(read?.() ?? of([]));

    expect(documents.map((doc) => doc.uid)).toEqual(['a', 'b', 'c']);
    expect(getFavorites).toHaveBeenCalledWith('jdoe', 1000, { pageIndex: 0, withFile: true });
  });
});
