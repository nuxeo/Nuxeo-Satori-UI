import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, firstValueFrom, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';

import { NXS_EMPTY_SEARCH_FILTERS } from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  PageSizeService,
  SearchAggregationService,
  SearchService,
  type SearchResponse,
  type SearchResultItem,
} from '@nuxeo/satori-platform/nuxeo-client';

import { SearchSession, type SearchResultsState } from './search-session';

/** A saved search's params with no filter set: every parameter written, empty. */
const EMPTY_SAVED_PARAMS: Record<string, string> = {
  ecm_fulltext: '',
  dc_modified_agg: '[]',
  dc_creator_agg: '[]',
  ecm_collections: '[]',
  ecm_tags: '[]',
  dc_nature_agg: '[]',
  dc_subjects_agg: '[]',
  dc_coverage_agg: '[]',
  common_size_agg: '[]',
};

const item = (id: string): SearchResultItem =>
  ({ id, title: id, type: 'File', tags: [], icon: 'description' }) as unknown as SearchResultItem;

describe('SearchSession', () => {
  let session: SearchSession;
  const search = vi.fn((_request?: unknown): Observable<SearchResponse> =>
    of({ items: [], aggregations: {}, totalSize: -1, hasNextPage: false }),
  );
  const searchService = {
    search,
    getSavedSearchById: vi.fn((_id?: string): Observable<Record<string, string>> => of({})),
    saveSavedSearch: vi.fn((_request?: unknown): Observable<unknown> => of({ id: 'ss-new' })),
    setSavedSearchDescription: vi.fn((_id: string, _text: string): Observable<unknown> => of({})),
    updateSavedSearch: vi.fn((_id?: string, _request?: unknown): Observable<unknown> => of({})),
    renameSavedSearch: vi.fn((_id?: string, _title?: string): Observable<unknown> => of({})),
    deleteSavedSearch: vi.fn((_id?: string): Observable<unknown> => of(undefined)),
  };
  const shared = {
    keywordSyncVersion: signal(0),
    searchRun: signal(false),
    drawerFilters: signal<Record<string, string>>({}),
    items: signal<SearchResultItem[]>([]),
    aggregations: signal({}),
    selectedSavedSearchId: signal(''),
    selectedSavedSearchTitle: signal(''),
    savedSearchVersion: signal(0),
    selectedSavedSearchModified: signal(false),
    markSavedSearchDirty: vi.fn(),
  };

  const user = signal<string | null>('alice');

  beforeEach(() => {
    vi.clearAllMocks();
    user.set('alice');
    search.mockReturnValue(of({ items: [], aggregations: {}, totalSize: -1, hasNextPage: false }));
    shared.drawerFilters.set({});
    shared.items.set([]);
    shared.selectedSavedSearchId.set('');
    shared.selectedSavedSearchTitle.set('');
    shared.selectedSavedSearchModified.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: SearchService, useValue: searchService },
        { provide: SearchAggregationService, useValue: shared },
        { provide: CURRENT_USERNAME, useValue: () => user() },
      ],
    });
    session = TestBed.inject(SearchSession);
  });

  /** Subscribes to the results and collects every state, until `stop` is called. */
  function watch(): { states: SearchResultsState[]; stop: () => void } {
    const states: SearchResultsState[] = [];
    const subscription = session.results$.subscribe((state) => states.push(state));
    return { states, stop: () => subscription.unsubscribe() };
  }

  const flush = () => TestBed.tick();

  it('saves Files scope as view state, restores it and clears it on update', async () => {
    session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, filesOnly: true });
    expect(session.hasFilters()).toBe(true);
    expect(session.request().quickFilters).toBe('noFolder');
    await firstValueFrom(session.saveAs('Files'));
    expect(searchService.saveSavedSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        contentViewData: JSON.stringify({ nxsFilesOnly: true }),
      }),
    );
    searchService.getSavedSearchById.mockReturnValue(
      of({
        ...EMPTY_SAVED_PARAMS,
        contentViewData: JSON.stringify({ unrelated: 'kept', nxsFilesOnly: true }),
      }),
    );
    await firstValueFrom(session.openSavedSearch('scope', 'Files'));
    expect(session.filters().filesOnly).toBe(true);
    session.setFilters(NXS_EMPTY_SEARCH_FILTERS);
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch).toHaveBeenCalledWith(
      'scope',
      expect.objectContaining({
        contentViewData: JSON.stringify({ unrelated: 'kept', nxsFilesOnly: false }),
      }),
    );
    expect(session.request().quickFilters).toBeUndefined();
    session.reset();
    expect(session.hasFilters()).toBe(false);
  });

  it('runs a saved search it opens, even when its filters match what Clear left on screen', async () => {
    session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'contract' });
    session.showNotSearched();
    expect(session.started()).toBe(false);
    searchService.getSavedSearchById.mockReturnValue(
      of({ ...EMPTY_SAVED_PARAMS, ecm_fulltext: 'contract' }),
    );
    await firstValueFrom(session.openSavedSearch('same', 'Same filters'));
    expect(session.filters().fulltext).toBe('contract');
    expect(session.started()).toBe(true);
  });

  it('stays started once the request changes after the empty start, until asked again', () => {
    session.showNotSearched();
    expect(session.started()).toBe(false);
    session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'contract' });
    expect(session.started()).toBe(true);
    flush();
    // Back to the criteria the empty start recorded: still started, so the results show.
    session.setFilters(NXS_EMPTY_SEARCH_FILTERS);
    flush();
    expect(session.started()).toBe(true);
    session.showNotSearched();
    expect(session.started()).toBe(false);
  });

  it('changes page size and returns to the first page, ignoring unsupported sizes', () => {
    session.setPageIndex(3);
    session.setPageSize(25);
    expect(session.request()).toEqual(expect.objectContaining({ pageSize: 25, pageIndex: 0 }));
    session.setPageSize(0);
    expect(session.pageSize()).toBe(25);
  });

  it('leaves unrelated legacy view data untouched when only metadata filters change', async () => {
    searchService.getSavedSearchById.mockReturnValue(
      of({ ...EMPTY_SAVED_PARAMS, contentViewData: 'legacy opaque state' }),
    );
    await firstValueFrom(session.openSavedSearch('legacy', 'Legacy search'));
    session.setFilters({ ...session.filters(), authors: ['alice'] });
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch.mock.calls.at(-1)?.[1]).not.toHaveProperty(
      'contentViewData',
    );
  });

  it.each(['legacy opaque state', '["legacy"]', '"legacy"', 'null', 'false', '42'])(
    'rejects Files persistence without replacing unsupported view data: %s',
    async (contentViewData) => {
      searchService.getSavedSearchById.mockReturnValueOnce(
        of({ ...EMPTY_SAVED_PARAMS, contentViewData }),
      );
      await firstValueFrom(session.openSavedSearch('legacy', 'Legacy search'));
      session.setFilters({ ...session.filters(), filesOnly: true });

      await expect(firstValueFrom(session.save())).rejects.toThrow(
        'Unsupported saved-search view data',
      );
      expect(searchService.updateSavedSearch).not.toHaveBeenCalled();
      expect(session.savedSearchId()).toBe('legacy');
      expect(session.dirty()).toBe(true);

      session.setFilters({ ...session.filters(), filesOnly: false, authors: ['alice'] });
      await firstValueFrom(session.save());
      expect(searchService.updateSavedSearch.mock.calls.at(-1)?.[1]).not.toHaveProperty(
        'contentViewData',
      );
      expect(session.dirty()).toBe(false);

      session.setFilters({ ...session.filters(), filesOnly: true });
      await expect(firstValueFrom(session.save())).rejects.toThrow(
        'Unsupported saved-search view data',
      );
      expect(searchService.updateSavedSearch).toHaveBeenCalledTimes(1);
    },
  );

  it('retains presentation settings across a metadata save followed by a Files-only save', async () => {
    const presentation = { layout: 'grid', columns: ['title', 'type'] };
    searchService.getSavedSearchById.mockReturnValue(
      of({ ...EMPTY_SAVED_PARAMS, contentViewData: JSON.stringify(presentation) }),
    );
    await firstValueFrom(session.openSavedSearch('view', 'My view'));
    session.setFilters({ ...session.filters(), authors: ['alice'] });
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch.mock.calls.at(-1)?.[1]).not.toHaveProperty(
      'contentViewData',
    );
    session.setFilters({ ...session.filters(), filesOnly: true });
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch).toHaveBeenLastCalledWith(
      'view',
      expect.objectContaining({
        contentViewData: JSON.stringify({ ...presentation, nxsFilesOnly: true }),
      }),
    );
  });

  it.each([false, true])(
    'keeps Save As presentation state separate from its source with Files initially %s',
    async (filesOnly) => {
      searchService.getSavedSearchById.mockReturnValueOnce(
        of({
          ...EMPTY_SAVED_PARAMS,
          contentViewData: JSON.stringify({ layout: 'grid', columns: ['title', 'type'] }),
        }),
      );
      await firstValueFrom(session.openSavedSearch('source', 'Source search'));
      session.setFilters({ ...session.filters(), authors: ['alice'], filesOnly });
      searchService.saveSavedSearch.mockReturnValueOnce(of({ id: 'copy', title: 'New search' }));
      await firstValueFrom(session.saveAs('New search'));
      expect(searchService.saveSavedSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: 'New search',
          params: expect.objectContaining({ dc_creator_agg: '["alice"]' }),
          ...(filesOnly ? { contentViewData: JSON.stringify({ nxsFilesOnly: true }) } : {}),
        }),
      );
      if (!filesOnly)
        expect(searchService.saveSavedSearch.mock.calls.at(-1)?.[0]).not.toHaveProperty(
          'contentViewData',
        );
      session.setFilters({ ...session.filters(), filesOnly: !filesOnly });
      await firstValueFrom(session.save());
      expect(searchService.updateSavedSearch).toHaveBeenLastCalledWith(
        'copy',
        expect.objectContaining({
          contentViewData: JSON.stringify({ nxsFilesOnly: !filesOnly }),
        }),
      );
    },
  );

  describe('Save As description (NXSAT-887)', () => {
    it('stores the description on the new search', async () => {
      const result = await firstValueFrom(session.saveAs('Q3', 'Quarterly'));
      expect(searchService.setSavedSearchDescription).toHaveBeenCalledWith('ss-new', 'Quarterly');
      expect(result.descriptionSaved).toBe(true);
    });

    it('announces the list changed again once the description is stored, not only before', () => {
      const write = new Subject<unknown>();
      searchService.setSavedSearchDescription.mockReturnValueOnce(write);
      let result: { descriptionSaved: boolean } | undefined;
      session.saveAs('Q3', 'Quarterly').subscribe((r) => (result = r));

      // The create has landed and the list refresh may start, but the description is not stored.
      expect(shared.markSavedSearchDirty).toHaveBeenCalledTimes(1);
      expect(result).toBeUndefined();

      write.next({});
      write.complete();

      // A read started by the second announcement finds the description.
      expect(shared.markSavedSearchDirty).toHaveBeenCalledTimes(2);
      expect(result?.descriptionSaved).toBe(true);
    });

    it('announces once when there is no description, or when storing it fails', async () => {
      await firstValueFrom(session.saveAs('Q3'));
      expect(shared.markSavedSearchDirty).toHaveBeenCalledTimes(1);

      shared.markSavedSearchDirty.mockClear();
      searchService.setSavedSearchDescription.mockReturnValueOnce(
        throwError(() => new Error('403')),
      );
      await firstValueFrom(session.saveAs('Q3', 'Quarterly'));
      expect(shared.markSavedSearchDirty).toHaveBeenCalledTimes(1);
    });

    it('makes no second call without a description', async () => {
      const result = await firstValueFrom(session.saveAs('Q3'));
      expect(searchService.setSavedSearchDescription).not.toHaveBeenCalled();
      expect(result.descriptionSaved).toBe(true);
    });

    it('keeps the saved search and reports the description as lost when the second call fails', async () => {
      searchService.setSavedSearchDescription.mockReturnValueOnce(
        throwError(() => new Error('403')),
      );
      const result = await firstValueFrom(session.saveAs('Q3', 'Quarterly'));
      expect(result.descriptionSaved).toBe(false);
      expect(session.savedSearchId()).toBe('ss-new');
    });
  });

  it('preserves the source search cache when Save As fails', async () => {
    const presentation = { layout: 'grid', columns: ['title', 'type'] };
    searchService.getSavedSearchById.mockReturnValueOnce(
      of({ ...EMPTY_SAVED_PARAMS, contentViewData: JSON.stringify(presentation) }),
    );
    await firstValueFrom(session.openSavedSearch('source', 'Source search'));
    searchService.saveSavedSearch.mockReturnValueOnce(throwError(() => new Error('Save failed')));
    await expect(firstValueFrom(session.saveAs('New search'))).rejects.toThrow('Save failed');
    expect(session.savedSearchId()).toBe('source');
    session.setFilters({ ...session.filters(), filesOnly: true });
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch).toHaveBeenLastCalledWith(
      'source',
      expect.objectContaining({
        contentViewData: JSON.stringify({ ...presentation, nxsFilesOnly: true }),
      }),
    );
  });

  it('does not update the source search when Save As returns no saved ID', async () => {
    searchService.getSavedSearchById.mockReturnValueOnce(of({ ...EMPTY_SAVED_PARAMS }));
    await firstValueFrom(session.openSavedSearch('source', 'Source search'));
    searchService.saveSavedSearch.mockReturnValueOnce(of({}));
    await firstValueFrom(session.saveAs('New search'));
    expect(session.savedSearchId()).toBe('');
    session.setFilters({ ...session.filters(), filesOnly: true });
    await firstValueFrom(session.save());
    expect(searchService.updateSavedSearch).not.toHaveBeenCalled();
  });

  it('tracks No Containers removal across page recreation after reopening a Files saved search', async () => {
    const query = { quickFilters: 'noFolder', sortBy: null, sortOrder: null };
    session.setPageQuery(query);
    expect(session.filters().filesOnly).toBe(true);
    session.setPageQuery({ ...query, quickFilters: '' });
    expect(session.filters().filesOnly).toBeFalsy();
    expect(session.request().quickFilters).toBeUndefined();
    session.setPageQuery(query);
    searchService.getSavedSearchById.mockReturnValueOnce(
      of({
        ...EMPTY_SAVED_PARAMS,
        contentViewData: JSON.stringify({ nxsFilesOnly: true }),
      }),
    );
    await firstValueFrom(session.openSavedSearch('files', 'Files'));
    session.setPageQuery({ ...query, quickFilters: '' });
    expect(session.filters().filesOnly).toBeFalsy();
    expect(session.request().quickFilters).toBeUndefined();
    expect(session.dirty()).toBe(true);
  });

  it('preserves a newly opened Files saved scope before its first URL synchronization', async () => {
    const query = { quickFilters: '', sortBy: null, sortOrder: null };
    session.setPageQuery(query);
    searchService.getSavedSearchById.mockReturnValueOnce(
      of({
        ...EMPTY_SAVED_PARAMS,
        contentViewData: JSON.stringify({ nxsFilesOnly: true }),
      }),
    );
    await firstValueFrom(session.openSavedSearch('files', 'Files'));
    session.setPageQuery(query);
    expect(session.filters().filesOnly).toBe(true);
    expect(session.request().quickFilters).toBe('noFolder');
  });

  it('requests keyword draft synchronization on reset and opening identical saved criteria', async () => {
    const version = shared.keywordSyncVersion();
    session.reset();
    expect(shared.keywordSyncVersion()).toBe(version + 1);
    searchService.getSavedSearchById.mockReturnValue(of({ ...EMPTY_SAVED_PARAMS }));
    await firstValueFrom(session.openSavedSearch('empty', 'Empty search'));
    expect(shared.keywordSyncVersion()).toBe(version + 2);
  });

  describe('the one search', () => {
    it('sends nothing until something subscribes, then one request shared by every subscriber', () => {
      flush();
      expect(search).not.toHaveBeenCalled();

      const first = watch();
      const second = watch();
      flush();

      expect(search).toHaveBeenCalledTimes(1);
      expect(second.states.at(-1)?.status).toBe('loaded');
      first.stop();
      second.stop();
    });

    it('builds the request from the filters and the page’s quick filters and sort', () => {
      const { stop } = watch();
      session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'contract', size: ['tiny'] });
      session.setPageQuery({ quickFilters: 'noFolder', sortBy: 'dc:title', sortOrder: 'asc' });
      flush();

      expect(search).toHaveBeenCalledTimes(1);
      expect(search.mock.calls[0][0]).toEqual({
        ecmFulltext: 'contract',
        size: '["tiny"]',
        quickFilters: 'noFolder',
        sortBy: 'dc:title',
        sortOrder: 'asc',
        pageIndex: 0,
        pageSize: 50,
      });
      stop();
    });

    it('uses the page size every list shares, and sets it when the user picks another', () => {
      const shared = TestBed.inject(PageSizeService);
      shared.set(25);
      const { stop } = watch();
      flush();
      expect(search.mock.calls[0][0]).toEqual(expect.objectContaining({ pageSize: 25 }));

      session.setPageSize(100);
      flush();

      expect(shared.size()).toBe(100);
      expect(search.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ pageSize: 100 }));
      stop();
    });

    it('sends nothing more for the same page query set again', () => {
      const { stop } = watch();
      session.setPageQuery({ quickFilters: '', sortBy: null, sortOrder: null });
      flush();
      session.setPageQuery({ quickFilters: '', sortBy: null, sortOrder: null });
      flush();
      expect(search).toHaveBeenCalledTimes(1);
      stop();
    });

    it('runs the search again for each change of the filters, Enter on the same term included', () => {
      const { stop } = watch();
      flush();
      session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'a' });
      flush();
      session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'a' });
      flush();
      expect(search).toHaveBeenCalledTimes(3);
      stop();
    });

    it('reports loading, then the answer, and publishes it to the shared state', () => {
      const answer = new Subject<SearchResponse>();
      search.mockReturnValue(answer.asObservable());
      const { states, stop } = watch();
      flush();
      expect(states.at(-1)?.status).toBe('loading');

      answer.next({
        items: [item('a')],
        aggregations: { dc_nature_agg: { buckets: [{ key: 'x', docCount: 1 }] } },
        totalSize: 25,
        hasNextPage: true,
      });
      expect(states.at(-1)).toMatchObject({
        status: 'loaded',
        error: null,
        totalSize: 25,
        hasNextPage: true,
      });
      expect(shared.items().map((entry) => entry.id)).toEqual(['a']);
      expect(shared.aggregations()).toEqual({
        dc_nature_agg: { buckets: [{ key: 'x', docCount: 1 }] },
      });
      stop();
    });

    it('reports a failure with its error, and clears the shared state', () => {
      shared.items.set([item('stale')]);
      search.mockReturnValue(throwError(() => ({ status: 403 })));
      const { states, stop } = watch();
      flush();
      expect(states.at(-1)).toEqual({
        status: 'failed',
        items: [],
        aggregations: {},
        totalSize: -1,
        hasNextPage: false,
        error: { status: 403 },
      });
      expect(shared.items()).toEqual([]);
      stop();
    });

    it('runs the same request again on retry', () => {
      const { stop } = watch();
      flush();
      session.retry();
      flush();
      expect(search).toHaveBeenCalledTimes(2);
      expect(search.mock.calls[1][0]).toEqual(search.mock.calls[0][0]);
      stop();
    });

    // NXSAT-867: a result changed from the full-screen viewer; the list catches up without blanking.
    it('runs the same request again on refresh, keeping the results shown until it answers', () => {
      const answer = new Subject<SearchResponse>();
      search.mockReturnValue(
        of({ items: [item('a')], aggregations: {}, totalSize: 1, hasNextPage: false }),
      );
      const { states, stop } = watch();
      flush();
      expect(states.at(-1)?.status).toBe('loaded');
      search.mockReturnValue(answer.asObservable());
      const before = states.length;

      session.refresh();
      flush();
      expect(search).toHaveBeenCalledTimes(2);
      expect(search.mock.calls[1][0]).toEqual(search.mock.calls[0][0]);
      // Load-bearing: no loading state between the two answers.
      expect(states.slice(before).map((state) => state.status)).toEqual([]);

      answer.next({ items: [], aggregations: {}, totalSize: 0, hasNextPage: false });
      expect(states.slice(before).map((state) => state.status)).toEqual(['loaded']);
      expect(shared.items()).toEqual([]);
      stop();
    });

    it('shows loading again for the next change of the filters after a refresh', () => {
      const { states, stop } = watch();
      flush();
      session.refresh();
      flush();
      const before = states.length;
      search.mockReturnValue(new Subject<SearchResponse>().asObservable());
      session.setFilters({ ...NXS_EMPTY_SEARCH_FILTERS, fulltext: 'b' });
      flush();
      expect(states.slice(before).map((state) => state.status)).toEqual(['loading']);
      stop();
    });
  });

  describe('saved searches', () => {
    it('opens one: reads its filters, applies them, and is not dirty', async () => {
      searchService.getSavedSearchById.mockReturnValue(
        of({ ecm_fulltext: 'invoice', dc_nature_agg: '["contract"]' }),
      );
      await firstValueFrom(session.openSavedSearch('ss-1', 'Mine'), { defaultValue: undefined });

      expect(session.savedSearchId()).toBe('ss-1');
      expect(session.savedSearchTitle()).toBe('Mine');
      expect(session.filters()).toMatchObject({ fulltext: 'invoice', nature: ['contract'] });
      expect(session.dirty()).toBe(false);

      session.setFilters({ ...session.filters(), nature: [] });
      expect(session.dirty()).toBe(true);
    });

    it('starts an open saved search from the first page, even when its filters already match', async () => {
      const params = { ecm_fulltext: 'invoice', dc_nature_agg: '["contract"]' };
      searchService.getSavedSearchById.mockReturnValue(of(params));
      await firstValueFrom(session.openSavedSearch('ss-1', 'Mine'), { defaultValue: undefined });
      session.setPageIndex(2);

      // The filters on screen already match the saved search: `setFilters` alone would keep page 3.
      shared.drawerFilters.set(params);
      await firstValueFrom(session.openSavedSearch('ss-1', 'Mine'), { defaultValue: undefined });

      expect(session.pageIndex()).toBe(0);
    });

    it('starts again from the first page when the page size changes, and asks for that size', () => {
      session.setPageIndex(2);
      session.setPageSize(100);

      expect(session.pageSize()).toBe(100);
      expect(session.pageIndex()).toBe(0);
      expect(session.request().pageSize).toBe(100);
    });

    it('ignores a page size that is the same, not a number, or below one', () => {
      session.setPageIndex(2);
      session.setPageSize(session.pageSize());
      session.setPageSize(0);
      session.setPageSize(Number.NaN);

      expect(session.pageIndex()).toBe(2);
    });

    it('is not dirty while the saved search is still being read', () => {
      searchService.getSavedSearchById.mockReturnValue(new Subject<Record<string, string>>());
      session.openSavedSearch('ss-1', 'Mine').subscribe();
      shared.drawerFilters.set({ ecm_fulltext: 'anything' });
      expect(session.dirty()).toBe(false);
    });

    it('fails, closing the saved search and keeping the filters, when it cannot be read', async () => {
      shared.drawerFilters.set({ ecm_fulltext: 'kept' });
      searchService.getSavedSearchById.mockReturnValue(of({}));

      await expect(firstValueFrom(session.openSavedSearch('ss-1', 'Mine'))).rejects.toThrow();
      expect(session.savedSearchId()).toBe('');
      expect(session.filters().fulltext).toBe('kept');
    });

    describe('while a saved search is being opened', () => {
      let read: Subject<Record<string, string>>;

      beforeEach(() => {
        shared.drawerFilters.set({ ecm_fulltext: 'previous' });
        read = new Subject();
        searchService.getSavedSearchById.mockReturnValueOnce(read.asObservable());
      });

      it('says so until its filters are on screen', () => {
        session.openSavedSearch('ss-2', 'Second').subscribe();
        expect(session.savedSearchLoading()).toBe(true);
        read.next({ ecm_fulltext: 'second' });
        read.complete();
        expect(session.savedSearchLoading()).toBe(false);
        expect(session.filters().fulltext).toBe('second');
      });

      it('refuses to write the previous filters into it, or into a new search', async () => {
        session.openSavedSearch('ss-2', 'Second').subscribe();
        await expect(firstValueFrom(session.update('Second', ''))).rejects.toThrow();
        await expect(firstValueFrom(session.saveAs('Copy'))).rejects.toThrow();
        expect(searchService.updateSavedSearch).not.toHaveBeenCalled();
        expect(searchService.saveSavedSearch).not.toHaveBeenCalled();
      });

      it('stops saying so when the read fails, and leaves no search open', () => {
        session.openSavedSearch('ss-2', 'Second').subscribe({ error: () => undefined });
        read.error(new Error('404'));
        expect(session.savedSearchLoading()).toBe(false);
        expect(session.savedSearchId()).toBe('');
      });

      it('finishes opening it when the caller goes first, instead of leaving the previous filters', () => {
        const opening = session.openSavedSearch('ss-2', 'Second').subscribe();
        opening.unsubscribe();
        expect(session.savedSearchLoading()).toBe(true);
        read.next({ ecm_fulltext: 'second' });
        read.complete();
        expect(session.savedSearchLoading()).toBe(false);
        expect(session.savedSearchId()).toBe('ss-2');
        expect(session.filters().fulltext).toBe('second');
      });

      it('stops saying so when the search is left before it answers', () => {
        session.openSavedSearch('ss-2', 'Second').subscribe();
        // As the navigation's Delete does: the id goes without the session being asked.
        shared.selectedSavedSearchId.set('');
        read.next({ ecm_fulltext: 'second' });
        read.complete();
        expect(session.savedSearchLoading()).toBe(false);
        expect(session.filters().fulltext).toBe('previous');
      });
    });

    it('lets only the latest of overlapping opens of one search apply, fail, or end the loading', () => {
      const first = new Subject<Record<string, string>>();
      const latest = new Subject<Record<string, string>>();
      searchService.getSavedSearchById
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(of({ ecm_fulltext: 'second' }))
        .mockReturnValueOnce(latest.asObservable());
      session.openSavedSearch('ss-1', 'First').subscribe({ error: () => undefined });
      session.openSavedSearch('ss-2', 'Second').subscribe();
      session.openSavedSearch('ss-1', 'First').subscribe();

      first.next({ ecm_fulltext: 'stale' });
      first.complete();
      expect(session.savedSearchLoading()).toBe(true);
      expect(session.filters().fulltext).toBe('second');

      latest.next({ ecm_fulltext: 'first' });
      latest.complete();
      expect(session.savedSearchLoading()).toBe(false);
      expect(session.filters().fulltext).toBe('first');
    });

    it('does not let an older open’s failure close the latest open of the same search', () => {
      const first = new Subject<Record<string, string>>();
      const latest = new Subject<Record<string, string>>();
      searchService.getSavedSearchById
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(latest.asObservable());
      session.openSavedSearch('ss-1', 'First').subscribe({ error: () => undefined });
      session.openSavedSearch('ss-1', 'First').subscribe();

      first.error(new Error('500'));
      expect(session.savedSearchId()).toBe('ss-1');
      expect(session.savedSearchLoading()).toBe(true);
    });

    describe('across a change of user', () => {
      it('forgets the previous user’s search, and drops the answer to their open', () => {
        const read = new Subject<Record<string, string>>();
        searchService.getSavedSearchById.mockReturnValueOnce(read.asObservable());
        shared.drawerFilters.set({ ecm_fulltext: 'alice criteria' });
        TestBed.tick();
        session.openSavedSearch('ss-1', 'Alice').subscribe();

        user.set(null);
        TestBed.tick();
        user.set('bob');
        TestBed.tick();
        expect(session.savedSearchId()).toBe('');
        expect(session.savedSearchLoading()).toBe(false);
        expect(session.hasFilters()).toBe(false);

        read.next({ ecm_fulltext: 'alice saved' });
        read.complete();
        expect(session.savedSearchId()).toBe('');
        expect(session.hasFilters()).toBe(false);
      });

      it('drops the answer even before the change of user has been noticed', () => {
        const read = new Subject<Record<string, string>>();
        searchService.getSavedSearchById.mockReturnValueOnce(read.asObservable());
        TestBed.tick();
        session.openSavedSearch('ss-1', 'Alice').subscribe();
        user.set('bob');
        read.next({ ecm_fulltext: 'alice saved' });
        read.complete();
        expect(session.filters().fulltext).toBe('');
      });
    });

    it('drops a late answer for a search the user has left', () => {
      const late = new Subject<Record<string, string>>();
      searchService.getSavedSearchById.mockReturnValueOnce(late.asObservable());
      session.openSavedSearch('ss-1', 'First').subscribe();
      searchService.getSavedSearchById.mockReturnValueOnce(of({ ecm_fulltext: 'second' }));
      session.openSavedSearch('ss-2', 'Second').subscribe();

      late.next({ ecm_fulltext: 'first' });
      expect(session.savedSearchId()).toBe('ss-2');
      expect(session.filters().fulltext).toBe('second');
    });

    it('tells the navigation an open search was changed, with no search page there to do it', () => {
      searchService.getSavedSearchById.mockReturnValueOnce(of({ ecm_fulltext: 'invoice' }));
      session.openSavedSearch('ss-1', 'Mine').subscribe();
      TestBed.tick();
      expect(shared.selectedSavedSearchModified()).toBe(false);

      shared.drawerFilters.set({ ecm_fulltext: 'invoice', size: 'tiny' });
      TestBed.tick();
      expect(shared.selectedSavedSearchModified()).toBe(true);

      // Filters changed with no saved search open are not a changed saved search.
      session.closeSavedSearch();
      TestBed.tick();
      expect(shared.selectedSavedSearchModified()).toBe(false);
    });

    it('with none open, is dirty exactly when a filter is set', () => {
      expect(session.dirty()).toBe(false);
      shared.drawerFilters.set({ size: 'tiny' });
      expect(session.dirty()).toBe(true);
    });

    it('saves as: writes the page provider’s names, opens the new search, refreshes the list', async () => {
      shared.drawerFilters.set({ subjects: '["art"]' });
      searchService.saveSavedSearch.mockReturnValue(of({ id: 'ss-9', title: 'Kept title' }));

      await firstValueFrom(session.saveAs('Typed title'));

      expect(searchService.saveSavedSearch).toHaveBeenCalledWith({
        title: 'Typed title',
        params: { ...EMPTY_SAVED_PARAMS, dc_subjects_agg: '["art"]' },
        pageProviderName: 'default_search',
      });
      expect(session.savedSearchId()).toBe('ss-9');
      expect(session.savedSearchTitle()).toBe('Kept title');
      expect(session.dirty()).toBe(false);
      expect(shared.markSavedSearchDirty).toHaveBeenCalled();
    });

    it('saves as with the typed title when the answer has none, and opens nothing without an id', async () => {
      searchService.saveSavedSearch.mockReturnValue(of('created'));
      shared.drawerFilters.set({ ecm_fulltext: 'x' });
      await firstValueFrom(session.saveAs('Typed'));
      expect(session.savedSearchId()).toBe('');
      expect(session.savedSearchTitle()).toBe('Typed');
      // No id to compare against, so whether to offer Save falls back to "is anything set".
      expect(session.dirty()).toBe(true);
    });

    it('saves into the open search, then is not dirty', async () => {
      shared.selectedSavedSearchId.set('ss-1');
      shared.selectedSavedSearchTitle.set('Mine');
      shared.drawerFilters.set({ ecm_fulltext: 'new' });

      await firstValueFrom(session.save());

      expect(searchService.updateSavedSearch).toHaveBeenCalledWith('ss-1', {
        title: 'Mine',
        params: { ...EMPTY_SAVED_PARAMS, ecm_fulltext: 'new' },
        pageProviderName: 'default_search',
      });
      expect(session.dirty()).toBe(false);
    });

    it('clears the old names a search was saved under, so a removed author stays removed', async () => {
      searchService.getSavedSearchById.mockReturnValue(
        of({ author: 'alice', ecm_fulltext: 'x', dc_creator_agg: '' }),
      );
      await firstValueFrom(session.openSavedSearch('ss-1', 'Old'), { defaultValue: undefined });
      expect(session.filters().authors).toEqual(['alice']);

      session.setFilters({ ...session.filters(), authors: [] });
      await firstValueFrom(session.save());

      const sent = searchService.updateSavedSearch.mock.calls.at(-1)?.[1] as {
        params: Record<string, string>;
      };
      expect(sent.params['dc_creator_agg']).toBe('[]');
      expect(sent.params['author']).toBe('');
      expect(session.dirty()).toBe(false);
    });

    it('renames, deletes and saves nothing with no search open', async () => {
      await firstValueFrom(session.save(), { defaultValue: undefined });
      await firstValueFrom(session.rename('x'), { defaultValue: undefined });
      await firstValueFrom(session.deleteSavedSearch(), { defaultValue: undefined });
      expect(searchService.updateSavedSearch).not.toHaveBeenCalled();
      expect(searchService.renameSavedSearch).not.toHaveBeenCalled();
      expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();
    });

    it('renames without touching the stored filters, and refreshes the list', async () => {
      shared.selectedSavedSearchId.set('ss-1');
      shared.selectedSavedSearchTitle.set('Old');

      await firstValueFrom(session.rename('New'));

      expect(searchService.renameSavedSearch).toHaveBeenCalledWith('ss-1', 'New', 'default_search');
      expect(session.savedSearchTitle()).toBe('New');
      expect(shared.markSavedSearchDirty).toHaveBeenCalled();
    });

    it('deletes the open search and clears its filters', async () => {
      shared.selectedSavedSearchId.set('ss-1');
      shared.drawerFilters.set({ ecm_fulltext: 'x' });

      await firstValueFrom(session.deleteSavedSearch());

      expect(searchService.deleteSavedSearch).toHaveBeenCalledWith('ss-1');
      expect(session.savedSearchId()).toBe('');
      expect(shared.drawerFilters()).toEqual({});
    });

    it('keeps the search the user moved to when an earlier delete answers', () => {
      const answer = new Subject<unknown>();
      searchService.deleteSavedSearch.mockReturnValue(answer.asObservable());
      shared.selectedSavedSearchId.set('ss-1');
      session.deleteSavedSearch().subscribe();
      shared.selectedSavedSearchId.set('ss-2');
      shared.drawerFilters.set({ ecm_fulltext: 'other' });

      answer.next(undefined);
      expect(session.savedSearchId()).toBe('ss-2');
      expect(session.filters().fulltext).toBe('other');
    });

    it('resets: no saved search, no filter', () => {
      shared.selectedSavedSearchId.set('ss-1');
      shared.drawerFilters.set({ ecm_fulltext: 'x' });
      session.reset();
      expect(session.savedSearchId()).toBe('');
      expect(shared.drawerFilters()).toEqual({});
    });
  });
});
