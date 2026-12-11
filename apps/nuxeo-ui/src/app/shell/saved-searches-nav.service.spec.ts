import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideTranslateService } from '@ngx-translate/core';
import { SearchAggregationService, SearchService } from '@nuxeo/satori-platform/nuxeo-client';
import { of, throwError } from 'rxjs';

import { SAVED_SEARCHES_BADGE_MAX, SavedSearchesNav } from './saved-searches-nav.service';

describe('SavedSearchesNav (NXSAT-887)', () => {
  let nav: SavedSearchesNav;
  let shared: SearchAggregationService;
  let searchService: jasmine.SpyObj<SearchService>;
  let dialog: jasmine.SpyObj<MatDialog>;
  let snackBar: jasmine.SpyObj<MatSnackBar>;
  const mine = { id: 'a', title: 'Mine' };

  function build(list = [mine, { id: 'b', title: 'Other' }]): void {
    searchService = jasmine.createSpyObj('SearchService', [
      'getSavedSearches',
      'renameSavedSearch',
      'deleteSavedSearch',
    ]);
    searchService.getSavedSearches.and.returnValue(of(list));
    searchService.renameSavedSearch.and.returnValue(of({}));
    searchService.deleteSavedSearch.and.returnValue(of({}));
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    snackBar = jasmine.createSpyObj('MatSnackBar', ['open']);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: SearchService, useValue: searchService },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
    nav = TestBed.inject(SavedSearchesNav);
    shared = TestBed.inject(SearchAggregationService);
    TestBed.tick();
  }

  const closesWith = (value: unknown): void => {
    dialog.open.and.returnValue({ afterClosed: () => of(value) } as never);
  };

  it('lists the saved searches and counts them', () => {
    build();
    expect(nav.searches().map((s) => s.title)).toEqual(['Mine', 'Other']);
    expect(nav.count()).toBe(2);
    expect(nav.badge()).toBe('2');
  });

  it('caps the rail badge at 99+', () => {
    build(
      Array.from({ length: SAVED_SEARCHES_BADGE_MAX + 1 }, (_, i) => ({
        id: `${i}`,
        title: `S${i}`,
      })),
    );
    expect(nav.badge()).toBe('99+');
  });

  it('reads the list again when a saved search is created or changed anywhere', () => {
    build();
    searchService.getSavedSearches.calls.reset();
    shared.markSavedSearchDirty();
    TestBed.tick();
    expect(searchService.getSavedSearches).toHaveBeenCalledTimes(1);
  });

  it('keeps the list when the read fails', () => {
    build();
    searchService.getSavedSearches.and.returnValue(throwError(() => new Error('down')));
    nav.load();
    expect(nav.count()).toBe(2);
  });

  it('asks the search page to open a search', () => {
    build();
    nav.open(mine);
    expect(shared.openSavedSearchRequest()).toEqual({ id: 'a', title: 'Mine' });
  });

  it('renames, and follows the open search', () => {
    build();
    shared.selectedSavedSearchId.set('a');
    closesWith('  Renamed ');
    nav.rename(mine);
    expect(searchService.renameSavedSearch).toHaveBeenCalledWith('a', 'Renamed');
    expect(shared.selectedSavedSearchTitle()).toBe('Renamed');
  });

  it('does nothing when the rename is dismissed, blank or unchanged', () => {
    build();
    for (const answer of [undefined, '   ', 'Mine']) {
      closesWith(answer);
      nav.rename(mine);
    }
    expect(searchService.renameSavedSearch).not.toHaveBeenCalled();
  });

  it('says so when the rename fails', () => {
    build();
    closesWith('New');
    searchService.renameSavedSearch.and.returnValue(throwError(() => new Error('403')));
    nav.rename(mine);
    expect(snackBar.open).toHaveBeenCalled();
  });

  it('deletes after confirmation and detaches the open search', () => {
    build();
    shared.selectedSavedSearchId.set('a');
    shared.selectedSavedSearchTitle.set('Mine');
    closesWith(true);
    nav.remove(mine);
    expect(searchService.deleteSavedSearch).toHaveBeenCalledWith('a');
    expect(shared.selectedSavedSearchId()).toBe('');
  });

  it('leaves another open search alone when one is deleted', () => {
    build();
    shared.selectedSavedSearchId.set('b');
    closesWith(true);
    nav.remove(mine);
    expect(shared.selectedSavedSearchId()).toBe('b');
  });

  it('does not delete when the confirmation is declined', () => {
    build();
    closesWith(false);
    nav.remove(mine);
    expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();
  });

  it('says so when the delete fails', () => {
    build();
    closesWith(true);
    searchService.deleteSavedSearch.and.returnValue(throwError(() => new Error('403')));
    nav.remove(mine);
    expect(snackBar.open).toHaveBeenCalled();
  });
});
