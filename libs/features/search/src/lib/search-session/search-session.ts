import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  type Observable,
  catchError,
  combineLatest,
  finalize,
  identity,
  map,
  of,
  shareReplay,
  startWith,
  switchMap,
  tap,
  throwError,
} from 'rxjs';

import {
  NXS_EMPTY_SEARCH_FILTERS,
  nxsHasSearchFilters,
  nxsSameSearchFilters,
  nxsSavedParamsToClear,
  nxsSearchFiltersFromParams,
  nxsSearchFiltersToQuery,
  nxsSearchFiltersToRecord,
  nxsSearchFiltersToSavedParams,
  type NxsSearchFilters,
} from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  DEFAULT_PAGE_SIZE,
  PageSizeService,
  SearchAggregationService,
  SearchService,
  type SearchAggregations,
  type SearchQueryParams,
  type SearchResultItem,
} from '@nuxeo/satori-platform/nuxeo-client';

/** The page provider every search here runs, and every saved search is saved against. */
export const SEARCH_PAGE_PROVIDER = 'default_search';

/** The part of the query the search page keeps in its URL. */
export interface SearchPageQuery {
  readonly quickFilters: string;
  readonly sortBy: string | null;
  readonly sortOrder: 'asc' | 'desc' | null;
}

/**
 * Where the search for the current query is: not run yet, running, answered, or failed.
 *
 * `idle` is the prototype's search before it runs: the page shows "Enter a keyword and apply
 * filters to show search results." and lists nothing; one small request (a single result) fetches
 * only the aggregates the filter menus offer. See {@link SearchSession.showNotSearched}.
 */
/** What saving a search as a new one did. The search is saved in every result. */
export interface SaveAsResult {
  /** False when a description was given and the server refused it; the search itself is saved. */
  readonly descriptionSaved: boolean;
}

export interface SearchResultsState {
  readonly status: 'idle' | 'loading' | 'loaded' | 'failed';
  readonly items: readonly SearchResultItem[];
  readonly aggregations: SearchAggregations;
  /** Every match across every page; negative when the server did not count them. */
  readonly totalSize: number;
  /** Whether the server has a page after this one. */
  readonly hasNextPage: boolean;
  /** The request's error, when it failed. */
  readonly error: unknown;
}

/** How many results one page of the search holds until another size is chosen: the shared default. */
export const SEARCH_PAGE_SIZE = DEFAULT_PAGE_SIZE;

const LOADING: SearchResultsState = {
  status: 'loading',
  items: [],
  aggregations: {},
  totalSize: -1,
  hasNextPage: false,
  error: null,
};
const IDLE: SearchResultsState = {
  status: 'idle',
  items: [],
  aggregations: {},
  totalSize: 0,
  hasNextPage: false,
  error: null,
};

/** The criteria of a request, as one comparable string. */
const criteriaKey = (request: SearchQueryParams): string => JSON.stringify(request);

const EMPTY_PAGE_QUERY: SearchPageQuery = { quickFilters: '', sortBy: null, sortOrder: null };

const samePageQuery = (a: SearchPageQuery, b: SearchPageQuery) =>
  a.quickFilters === b.quickFilters && a.sortBy === b.sortBy && a.sortOrder === b.sortOrder;

/**
 * The one search for the current query, and the saved search it came from.
 *
 * The search page, the filters drawer and its queue all show the same results, so they share this
 * rather than each sending the query: one change of the filters is one request. The results carry
 * the server's aggregates, which give the filters their counts, so the drawer sends no request of
 * its own. The request runs while something subscribes to {@link results$}, and is shared by
 * everything that does.
 */
@Injectable({ providedIn: 'root' })
export class SearchSession {
  private readonly searchService = inject(SearchService);
  private readonly shared = inject(SearchAggregationService);
  private readonly username = inject(CURRENT_USERNAME);

  /** The filters, kept in `SearchAggregationService.drawerFilters` as before. */
  readonly filters = computed<NxsSearchFilters>(() =>
    nxsSearchFiltersFromParams(this.shared.drawerFilters()),
  );
  readonly hasFilters = computed(() => nxsHasSearchFilters(this.filters()));

  /**
   * What a saved search would hold, for the Save dialog's summary: the keyword, and how many other
   * filters are applied. `q`, which no field edits, is not a filter the user set.
   */
  readonly saveSummary = computed(() => {
    const filters = this.filters();
    const applied = Object.keys(nxsSearchFiltersToRecord(filters)).filter(
      (key) => key !== 'ecm_fulltext' && key !== 'q',
    );
    return { keyword: filters.fulltext.trim(), filterCount: applied.length };
  });

  private readonly pageQuery = signal<SearchPageQuery>(EMPTY_PAGE_QUERY, { equal: samePageQuery });
  private urlFilesOnly: boolean | undefined;
  /**
   * Bumped to run the query again. `quiet` for {@link refresh}: the results shown stay until the
   * answer arrives, rather than giving way to the loading state.
   */
  private readonly attempt = signal<{ readonly count: number; readonly quiet: boolean }>({
    count: 0,
    quiet: false,
  });
  /** The last attempt the results were asked for, so a quiet one is quiet only for its own run. */
  private seenAttempt = 0;
  private readonly pageIndexSignal = signal(0);
  /** The page size every list shares: a size chosen elsewhere is the size here. */
  private readonly pageSizes = inject(PageSizeService);
  /** The page on screen, from zero. */
  readonly pageIndex = this.pageIndexSignal.asReadonly();
  /** How many results a page holds: the shared size, `SEARCH_PAGE_SIZE` until one is chosen. */
  readonly pageSize = this.pageSizes.size.asReadonly();

  /** The request the current filters, quick filters, sort and page make. */
  readonly request = computed<SearchQueryParams>(() => ({
    ...nxsSearchFiltersToQuery(this.filters(), this.pageQuery()),
    pageIndex: this.pageIndexSignal(),
    pageSize: this.pageSizes.size(),
  }));

  /**
   * The request's criteria when the search was last put back to "not searched yet", or `null` once
   * it runs. Starts as `null`, so everything that does not ask for the prototype's empty start —
   * the filters drawer, the queue, a deep link — searches as it always did.
   */
  private readonly resetCriteria = signal<string | null>(null);

  /**
   * Whether the search runs. False only after {@link showNotSearched}, until the user runs it ({@link start})
   * or changes anything in the request: a filter, a quick filter, the sort or the page.
   */
  readonly started = computed(() => {
    const criteria = this.resetCriteria();
    return criteria === null || criteria !== criteriaKey(this.request());
  });

  /** Runs the search, even with no keyword and no filter: the prototype's Search button. */
  start(): void {
    this.resetCriteria.set(null);
  }

  /**
   * Back to "not searched yet", as the prototype opens a search and as its Clear leaves it: no
   * results listed — only the filters' options are fetched, see {@link filterOptions} — and an
   * empty state that asks for a keyword or a filter. The filters stay as they are; changing any of
   * them runs the search again.
   */
  showNotSearched(): void {
    this.resetCriteria.set(criteriaKey(this.request()));
  }

  /**
   * Once anything in the request changes after {@link showNotSearched}, the search stays started:
   * removing the filter again, or going back to what Clear left, shows those results instead of
   * returning to the empty start. Only another {@link showNotSearched} goes back to it.
   */
  private readonly latchStarted = effect(() => {
    const criteria = this.resetCriteria();
    if (criteria !== null && criteria !== criteriaKey(this.request()))
      untracked(() => this.resetCriteria.set(null));
  });

  /**
   * While the search waits to be run, the filters still need their options: People, Categories,
   * Coverage and the like list the buckets of the server's aggregates. So the waiting state asks for
   * one result and keeps only the aggregates — the page still lists nothing. Without an answer the
   * menus are empty, as before; the empty state does not depend on it.
   */
  private filterOptions(request: SearchQueryParams): Observable<SearchResultsState> {
    return this.searchService.search({ ...request, pageIndex: 0, pageSize: 1 }).pipe(
      map((response): SearchResultsState => ({ ...IDLE, aggregations: response.aggregations })),
      catchError(() => of(IDLE)),
      startWith(IDLE),
    );
  }

  /** The request and whether it runs, read together so one change sends at most one request. */
  private readonly query = computed(() => ({ request: this.request(), started: this.started() }));

  readonly results$: Observable<SearchResultsState> = combineLatest([
    toObservable(this.query),
    toObservable(this.attempt),
  ]).pipe(
    switchMap(([{ request, started }, attempt]) => {
      const quiet = attempt.quiet && attempt.count !== this.seenAttempt;
      this.seenAttempt = attempt.count;
      return !started
        ? this.filterOptions(request)
        : this.searchService.search(request).pipe(
            map((response): SearchResultsState => ({
              status: 'loaded',
              items: response.items,
              aggregations: response.aggregations,
              totalSize: response.totalSize,
              hasNextPage: response.hasNextPage,
              error: null,
            })),
            catchError((error: unknown) =>
              of<SearchResultsState>({
                status: 'failed',
                items: [],
                aggregations: {},
                totalSize: -1,
                hasNextPage: false,
                error,
              }),
            ),
            quiet ? identity : startWith(LOADING),
          );
    }),
    tap((state) => {
      if (state.status === 'loading') return;
      this.shared.searchRun.set(state.status !== 'idle');
      this.shared.items.set([...state.items]);
      this.shared.aggregations.set(state.aggregations);
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly savedSearchId = this.shared.selectedSavedSearchId;
  readonly savedSearchTitle = this.shared.selectedSavedSearchTitle;
  /** Bumped whenever the list of saved searches changes. */
  readonly savedSearchesVersion = this.shared.savedSearchVersion;
  /** The open saved search's filters as the server holds them. */
  private readonly savedFilters = signal<NxsSearchFilters | null>(null);
  /**
   * Counts the opens of a saved search. Only the latest open may apply its answer, handle its failure
   * or end the loading state: opening A, then B, then A again leaves the first A's answer with the
   * right id but an old count. Closing the search, or a change of user, counts too.
   */
  private openGeneration = 0;
  private readonly loading = signal(false);
  /**
   * Whether a saved search is being opened: its id is already the open one, but the filters on screen
   * are still the previous ones. Nothing may be saved meanwhile — an Update would write those
   * previous filters into the search being opened.
   */
  readonly savedSearchLoading = this.loading.asReadonly();
  /** The params the open saved search was read with, so Save can clear the old names it carries. */
  private loadedParams: Record<string, string> = {};

  /**
   * Whether the filters differ from the open saved search's — or, with none open, whether any is
   * set. What Web UI calls dirty: the navigation stops marking a changed search as current.
   */
  readonly dirty = computed(() => {
    const saved = this.savedFilters();
    if (!this.savedSearchId().trim()) return this.hasFilters();
    // Still being read: nothing to compare against yet.
    return saved !== null && !nxsSameSearchFilters(saved, this.filters());
  });

  /**
   * Tells the navigation whether the open saved search has been changed (NXSAT-887): it marks the
   * search as current only while it has not. Kept here, beside {@link dirty}, rather than by the
   * search page: this session outlives the page, and so do the open search and its changed filters,
   * so leaving the page must not make a changed search look current again.
   */
  private readonly publishModified = effect(() => {
    const modified = !!this.savedSearchId().trim() && this.dirty();
    untracked(() => this.shared.selectedSavedSearchModified.set(modified));
  });

  /**
   * A change of user forgets the previous user's search: the open saved search, its filters and any
   * open still being read, whose answer would otherwise land in the next user's session. This
   * session is root-scoped and outlives a sign-out.
   */
  private lastUser: string | null | undefined;
  private readonly forgetPreviousUser = effect(() => {
    const user = this.username() ?? null;
    untracked(() => {
      const changed = this.lastUser !== undefined && this.lastUser !== user;
      this.lastUser = user;
      if (changed) this.reset();
    });
  });

  /** A change of filters starts again from the first page: the old page may not exist any more. */
  setFilters(filters: NxsSearchFilters): void {
    if (!nxsSameSearchFilters(this.filters(), filters)) this.pageIndexSignal.set(0);
    this.shared.drawerFilters.set(nxsSearchFiltersToRecord(filters));
  }

  /** A search or queue URL changed: its quick filters and sort are part of the query. */
  setPageQuery(query: SearchPageQuery): void {
    const filesOnly = query.quickFilters.split(',').some((value) => value.trim() === 'noFolder');
    // The session outlives the search page while the document queue is open.
    if ((filesOnly || this.urlFilesOnly === true) && filesOnly !== !!this.filters().filesOnly) {
      this.setFilters({ ...this.filters(), filesOnly });
    }
    this.urlFilesOnly = filesOnly;
    this.pageQuery.set(query);
  }

  /** The page the URL or the pager asks for, from zero. */
  setPageIndex(pageIndex: number): void {
    this.pageIndexSignal.set(Math.max(0, Math.floor(pageIndex)));
  }

  /** Another page size starts again from the first page: page three of 25 is not page three of 100. */
  setPageSize(size: number): void {
    if (!Number.isFinite(size) || size < 1 || size === this.pageSizes.size()) return;
    this.pageSizes.set(size);
    this.setPageIndex(0);
  }

  /** Runs the current query again. */
  retry(): void {
    this.attempt.update((attempt) => ({ count: attempt.count + 1, quiet: false }));
  }

  /**
   * Runs the current query again without clearing what is shown: a document listed changed
   * elsewhere (renamed, locked, moved to the trash from the full-screen viewer), so the list catches
   * up with it.
   */
  refresh(): void {
    this.attempt.update((attempt) => ({ count: attempt.count + 1, quiet: true }));
  }

  /** Clears the filters and closes the open saved search. */
  reset(): void {
    this.urlFilesOnly = undefined;
    this.closeSavedSearch();
    this.setFilters(NXS_EMPTY_SEARCH_FILTERS);
    this.shared.keywordSyncVersion.update((version) => version + 1);
  }

  /** Forgets the open saved search, keeping the filters. */
  closeSavedSearch(): void {
    this.openGeneration++;
    this.loading.set(false);
    this.savedSearchId.set('');
    this.savedSearchTitle.set('');
    this.savedFilters.set(null);
    this.loadedParams = {};
  }

  /**
   * Opens a saved search: reads its filters from the server and applies them. Fails, leaving the
   * filters as they were and no saved search open, when the search cannot be read.
   */
  openSavedSearch(id: string, title: string): Observable<void> {
    this.savedSearchId.set(id);
    this.savedSearchTitle.set(title);
    this.savedFilters.set(null);
    this.loadedParams = {};
    const generation = ++this.openGeneration;
    const owner = this.username() ?? null;
    // Still the latest open, for the user who asked for it.
    const latest = () => this.openGeneration === generation && (this.username() ?? null) === owner;
    this.loading.set(true);
    const opening = this.searchService.getSavedSearchById(id).pipe(
      map((params) => {
        // `getSavedSearchById` answers a failed read with no parameters at all, and a saved
        // search always has some: the server returns every one of its page provider's.
        if (Object.keys(params).length === 0)
          throw new Error(`Saved search ${id} could not be read`);
        return params;
      }),
      map((params) => {
        // A late answer for a search the user has already left, or opened again since, is dropped.
        if (!latest() || this.savedSearchId() !== id) return;
        let filesOnly = false;
        try {
          filesOnly = JSON.parse(params['contentViewData'] || '{}').nxsFilesOnly === true;
        } catch {
          /* Older searches may carry opaque view data. */
        }
        const filters = nxsSearchFiltersFromParams({
          ...params,
          ...(filesOnly ? { filesOnly: 'true' } : {}),
        });
        this.loadedParams = params;
        this.savedFilters.set(filters);
        this.loading.set(false);
        // Opening a search starts it from the first page, even when its filters match the ones on
        // screen, which `setFilters` alone would not reset.
        this.setPageIndex(0);
        this.setFilters(filters);
        // Opening a saved search runs it, even with the filters a Clear left on screen.
        this.start();
        this.shared.keywordSyncVersion.update((version) => version + 1);
      }),
      catchError((error: unknown) => {
        if (latest() && this.savedSearchId() === id) this.closeSavedSearch();
        throw error;
      }),
      // Answered, failed or left: this search is no longer being opened — unless a later open is.
      finalize(() => {
        if (this.openGeneration === generation) this.loading.set(false);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    // The open runs to the end even when the caller goes first (the page closing, say): left half
    // done, the search would stay open over the previous filters, which Update would then write.
    opening.subscribe({ error: () => undefined });
    return opening;
  }

  /**
   * Saves the filters as a new saved search, and opens it.
   *
   * A description is stored in a second request, because the create request ignores it. The search
   * is saved either way: when only the description fails, the result says so and the caller tells
   * the user, instead of this undoing a save that worked.
   */
  saveAs(title: string, description = ''): Observable<SaveAsResult> {
    if (this.savedSearchLoading()) return this.refuseWhileLoading();
    const filters = this.filters();
    const params = nxsSearchFiltersToSavedParams(filters);
    const viewState: Record<string, string> = filters.filesOnly
      ? { contentViewData: JSON.stringify({ nxsFilesOnly: true }) }
      : {};
    return this.searchService
      .saveSavedSearch({
        title,
        params,
        pageProviderName: SEARCH_PAGE_PROVIDER,
        ...viewState,
      })
      .pipe(
        map((saved) => {
          const record = (saved ?? {}) as Record<string, unknown>;
          const id = typeof record['id'] === 'string' ? record['id'] : '';
          this.savedSearchId.set(id);
          this.savedSearchTitle.set(
            typeof record['title'] === 'string' && record['title'] ? record['title'] : title,
          );
          this.savedFilters.set(id ? filters : null);
          this.loadedParams = id ? { ...params, ...viewState } : {};
          this.shared.markSavedSearchDirty();
          return id;
        }),
        switchMap((id): Observable<SaveAsResult> => {
          const text = description.trim();
          if (!text) return of({ descriptionSaved: true });
          if (!id) return of({ descriptionSaved: false });
          return this.searchService.setSavedSearchDescription(id, text).pipe(
            map(() => {
              // The refresh announced above may have read the list before this write landed, and
              // cached the search without its description. Announce again now it is stored; the
              // first announcement stays so the search is listed even if the caller is gone.
              this.shared.markSavedSearchDirty();
              return { descriptionSaved: true };
            }),
            catchError(() => of({ descriptionSaved: false })),
          );
        }),
      );
  }

  /** Saves the filters into the open saved search, under `title` (by default, its own). */
  save(title: string = this.savedSearchTitle()): Observable<void> {
    const id = this.savedSearchId().trim();
    if (!id) return of(undefined);
    if (this.savedSearchLoading()) return this.refuseWhileLoading();
    const filters = this.filters();
    const params = {
      ...nxsSavedParamsToClear(this.loadedParams),
      ...nxsSearchFiltersToSavedParams(filters),
    };
    let viewData: Record<string, unknown> | null = null;
    try {
      const stored: unknown = JSON.parse(this.loadedParams['contentViewData'] || '{}');
      if (stored && typeof stored === 'object' && !Array.isArray(stored))
        viewData = stored as Record<string, unknown>;
    } catch {
      /* Opaque legacy view data must not be overwritten with our scope flag. */
    }
    const writesScope =
      filters.filesOnly ||
      this.savedFilters()?.filesOnly ||
      (viewData !== null && 'nxsFilesOnly' in viewData);
    if (writesScope && viewData === null)
      return throwError(() => new Error('Unsupported saved-search view data'));
    const contentViewData = writesScope
      ? JSON.stringify({ ...viewData, nxsFilesOnly: !!filters.filesOnly })
      : undefined;
    return this.searchService
      .updateSavedSearch(id, {
        title,
        params,
        pageProviderName: SEARCH_PAGE_PROVIDER,
        ...(contentViewData !== undefined ? { contentViewData } : {}),
      })
      .pipe(
        map(() => {
          if (this.savedSearchId() !== id) return;
          this.savedSearchTitle.set(title);
          this.savedFilters.set(filters);
          this.loadedParams = {
            ...this.loadedParams,
            ...params,
            ...(contentViewData !== undefined ? { contentViewData } : {}),
          };
        }),
      );
  }

  /**
   * Updates the open saved search (NXSAT-887's Update saved search): its filters, its name and, when
   * it changed, its description. As with {@link saveAs}, the description is a second request, and the
   * update stands when only that request fails: the result says so.
   */
  update(title: string, description: string, previousDescription = ''): Observable<SaveAsResult> {
    const id = this.savedSearchId().trim();
    if (!id) return of({ descriptionSaved: true });
    const text = description.trim();
    return this.save(title).pipe(
      tap(() => this.shared.markSavedSearchDirty()),
      switchMap((): Observable<SaveAsResult> => {
        if (text === previousDescription.trim()) return of({ descriptionSaved: true });
        return this.searchService.setSavedSearchDescription(id, text).pipe(
          map(() => {
            this.shared.markSavedSearchDirty();
            return { descriptionSaved: true };
          }),
          catchError(() => of({ descriptionSaved: false })),
        );
      }),
    );
  }

  /** A save while a saved search is being opened: the filters on screen are not yet its own. */
  private refuseWhileLoading(): Observable<never> {
    return throwError(() => new Error('A saved search is still being opened'));
  }

  /** Renames the open saved search; its stored filters are left as they are. */
  rename(title: string): Observable<void> {
    const id = this.savedSearchId().trim();
    if (!id) return of(undefined);
    return this.searchService.renameSavedSearch(id, title, SEARCH_PAGE_PROVIDER).pipe(
      map(() => {
        if (this.savedSearchId() === id) this.savedSearchTitle.set(title);
        this.shared.markSavedSearchDirty();
      }),
    );
  }

  /** Deletes the open saved search, and clears the filters it had applied. */
  deleteSavedSearch(): Observable<void> {
    const id = this.savedSearchId().trim();
    if (!id) return of(undefined);
    return this.searchService.deleteSavedSearch(id).pipe(
      map(() => {
        if (this.savedSearchId() === id) this.reset();
        this.shared.markSavedSearchDirty();
      }),
    );
  }
}
