import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SearchAggregationService } from './search-aggregation.service';

describe('SearchAggregationService', () => {
  let service: SearchAggregationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SearchAggregationService);
  });

  it('notifies saved-search consumers on consecutive saves without clearing the current search', () => {
    service.selectedSavedSearchId.set('saved-invoices');
    service.selectedSavedSearchTitle.set('Invoices');
    service.drawerFilters.set({ ecm_fulltext: 'invoice' });
    const refreshes: number[] = [];
    TestBed.runInInjectionContext(() => {
      effect(() => refreshes.push(service.savedSearchVersion()));
    });
    TestBed.tick();

    service.markSavedSearchDirty();
    TestBed.tick();
    service.markSavedSearchDirty();
    TestBed.tick();

    expect(refreshes).toEqual([0, 1, 2]);
    expect(service.selectedSavedSearchId()).toBe('saved-invoices');
    expect(service.selectedSavedSearchTitle()).toBe('Invoices');
    expect(service.drawerFilters()).toEqual({ ecm_fulltext: 'invoice' });
  });

  it('allows explicit keyword resynchronization even when the applied term is unchanged', () => {
    service.drawerFilters.set({ ecm_fulltext: 'invoice' });
    const synchronizedTerms: string[] = [];
    TestBed.runInInjectionContext(() => {
      effect(() => {
        service.keywordSyncVersion();
        synchronizedTerms.push(service.drawerFilters()['ecm_fulltext']);
      });
    });
    TestBed.tick();

    service.keywordRequest.set({ term: 'draft purchase order' });
    TestBed.tick();
    expect(synchronizedTerms).toEqual(['invoice']);

    service.keywordSyncVersion.update((version) => version + 1);
    TestBed.tick();
    expect(synchronizedTerms).toEqual(['invoice', 'invoice']);
    expect(service.keywordRequest()).toEqual({ term: 'draft purchase order' });
  });
});
