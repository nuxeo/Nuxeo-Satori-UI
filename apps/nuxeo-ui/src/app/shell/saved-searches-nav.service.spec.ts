import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideTranslateService } from '@ngx-translate/core';
import {
  CURRENT_USERNAME,
  SearchAggregationService,
  SearchService,
} from '@nuxeo/satori-platform/nuxeo-client';
import { Subject, of, throwError } from 'rxjs';

import { SAVED_SEARCHES_BADGE_MAX, SavedSearchesNav } from './saved-searches-nav.service';

describe('SavedSearchesNav (NXSAT-887)', () => {
  let nav: SavedSearchesNav;
  let shared: SearchAggregationService;
  let searchService: jasmine.SpyObj<SearchService>;
  let dialog: jasmine.SpyObj<MatDialog>;
  let snackBar: jasmine.SpyObj<MatSnackBar>;
  const mine = { id: 'a', title: 'Mine' };
  let user: ReturnType<typeof signal<string | null>>;

  function build(list = [mine, { id: 'b', title: 'Other' }]): void {
    searchService = jasmine.createSpyObj('SearchService', [
      'fetchSavedSearches',
      'canEditSavedSearch',
      'renameSavedSearch',
      'deleteSavedSearch',
    ]);
    searchService.fetchSavedSearches.and.returnValue(of(list));
    searchService.canEditSavedSearch.and.returnValue(of(true));
    user = signal<string | null>('alice');
    searchService.renameSavedSearch.and.returnValue(of({}));
    searchService.deleteSavedSearch.and.returnValue(of({}));
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    snackBar = jasmine.createSpyObj('MatSnackBar', ['open']);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: CURRENT_USERNAME, useValue: () => user() },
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

  it('offers Rename and Delete only for searches the server says the user may change', () => {
    build();
    searchService.canEditSavedSearch.and.callFake((id) => of(id === 'a'));
    nav.load();
    expect(nav.canModify(mine)).toBe(true);
    expect(nav.canModify({ id: 'b', title: 'Other' })).toBe(false);
  });

  it('withholds them for a search whose permission answer has not arrived', () => {
    build();
    const pending = new Subject<boolean>();
    const added = { id: 'c', title: 'New' };
    searchService.fetchSavedSearches.and.returnValue(of([mine, added]));
    searchService.canEditSavedSearch.and.returnValue(pending);
    nav.load();
    expect(nav.canModify(added)).toBe(false);
    pending.next(true);
    pending.complete();
    expect(nav.canModify(added)).toBe(true);
  });

  it('does not offer them to a different user for the same search ids', () => {
    build();
    expect(nav.canModify(mine)).toBe(true);
    user.set('bob');
    searchService.canEditSavedSearch.and.returnValue(of(false));
    TestBed.tick();
    expect(nav.canModify(mine)).toBe(false);
  });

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
    searchService.fetchSavedSearches.calls.reset();
    shared.markSavedSearchDirty();
    TestBed.tick();
    expect(searchService.fetchSavedSearches).toHaveBeenCalledTimes(1);
  });

  it('keeps the list, and says the read failed, when the read fails', () => {
    build();
    searchService.fetchSavedSearches.and.returnValue(throwError(() => new Error('down')));
    nav.load();
    expect(nav.count()).toBe(2);
    expect(nav.loadFailed()).toBe(true);

    searchService.fetchSavedSearches.and.returnValue(of([mine]));
    nav.load();
    expect(nav.loadFailed()).toBe(false);
    expect(nav.count()).toBe(1);
  });

  it('shows an empty list, not the failure, when the user really has none', () => {
    build([]);
    expect(nav.count()).toBe(0);
    expect(nav.loadFailed()).toBe(false);
  });

  it('does not show the previous user their predecessor’s searches, and not while the next read runs', () => {
    build();
    expect(nav.count()).toBe(2);
    const pending = new Subject<never[]>();
    searchService.fetchSavedSearches.and.returnValue(pending);

    user.set('bob');
    // Synchronously, before any effect or response.
    expect(nav.searches()).toEqual([]);
    TestBed.tick();
    expect(nav.searches()).toEqual([]);

    pending.next([]);
    expect(nav.searches()).toEqual([]);
  });

  it('ignores a response that arrives for an identity that has since changed', () => {
    build();
    const slow = new Subject<{ id: string; title: string }[]>();
    searchService.fetchSavedSearches.and.returnValue(slow);
    nav.load();

    user.set(null);
    TestBed.tick();
    slow.next([{ id: 'x', title: 'Alice private' }]);
    user.set('bob');
    searchService.fetchSavedSearches.and.returnValue(of([]));
    TestBed.tick();

    expect(nav.searches()).toEqual([]);
  });

  it('makes no read while nobody is signed in', () => {
    build();
    searchService.fetchSavedSearches.calls.reset();
    user.set(null);
    TestBed.tick();
    expect(searchService.fetchSavedSearches).not.toHaveBeenCalled();
  });

  it('lets a newer read win when an older one finishes last', () => {
    build();
    const older = new Subject<{ id: string; title: string }[]>();
    const newer = new Subject<{ id: string; title: string }[]>();
    searchService.fetchSavedSearches.and.returnValues(older, newer);
    nav.load();
    nav.load();

    newer.next([{ id: 'b', title: 'Renamed' }]);
    older.next([mine, { id: 'b', title: 'Other' }]);

    expect(nav.searches()).toEqual([{ id: 'b', title: 'Renamed' }]);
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
