import { Injectable, signal } from '@angular/core';
import type { SearchAggregations, SearchResultItem } from '../models/search.model';

@Injectable({ providedIn: 'root' })
export class SearchAggregationService {
  /**
   * Header submissions are consumed by the search page's existing search session. `clear` is the
   * header's Clear: the keywords go and the page returns to its "not searched yet" state instead of
   * running an empty search.
   */
  readonly keywordRequest = signal<{ term: string; clear?: boolean } | null>(null);
  /**
   * Whether the search page has run its search (with or without a keyword), rather than waiting in
   * its "not searched yet" state. The header offers Clear while it is true, even with no keyword.
   */
  readonly searchRun = signal(false);
  /** Explicit reset/open actions resynchronize keyword drafts even if the applied term is unchanged. */
  readonly keywordSyncVersion = signal(0);
  readonly aggregations = signal<SearchAggregations>({});
  readonly items = signal<SearchResultItem[]>([]);
  readonly drawerFilters = signal<Record<string, string>>({});
  readonly selectedSavedSearchId = signal('');
  readonly selectedSavedSearchTitle = signal('');
  /** Incremented whenever a saved search is created so the drawer can refresh its list. */
  readonly savedSearchVersion = signal(0);

  /**
   * A saved search the navigation asked the search page to open (NXSAT-887). The page takes it and
   * clears it, whether it was already open or is still being created by the navigation.
   */
  readonly openSavedSearchRequest = signal<{
    id: string;
    title: string;
    /** Open the search page's filters, focused, once the search is open (the Edit filters action). */
    editFilters?: boolean;
  } | null>(null);

  /**
   * Whether the search filters differ from the open saved search's (NXSAT-887). The root-scoped
   * search session keeps it, so it stays right after the search page is left; the navigation marks
   * the open saved search as current only while it is false.
   */
  readonly selectedSavedSearchModified = signal(false);

  /**
   * Forgets the signed-out user's search (NXSAT-887): the open saved search, its filters, results and
   * any request not yet taken. This service is root-scoped and outlives a sign-out, so without this
   * the next user would start on the previous one's saved search and criteria.
   */
  clearUserState(): void {
    this.keywordRequest.set(null);
    this.openSavedSearchRequest.set(null);
    this.selectedSavedSearchId.set('');
    this.selectedSavedSearchTitle.set('');
    this.selectedSavedSearchModified.set(false);
    this.drawerFilters.set({});
    this.items.set([]);
    this.aggregations.set({});
  }

  markSavedSearchDirty(): void {
    this.savedSearchVersion.update((v) => v + 1);
  }
}
