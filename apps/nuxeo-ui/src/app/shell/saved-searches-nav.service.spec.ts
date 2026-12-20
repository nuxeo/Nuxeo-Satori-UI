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

import {
  SAVED_SEARCHES_BADGE_MAX,
  SAVED_SEARCH_UNDO_MS,
  SavedSearchesNav,
} from './saved-searches-nav.service';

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

  it('asks the search page to open a search with its filters ready to edit', () => {
    build();
    nav.editFilters(mine);
    expect(shared.openSavedSearchRequest()).toEqual({ id: 'a', title: 'Mine', editFilters: true });
  });

  it('marks the open saved search as current only while it is unchanged', () => {
    build();
    shared.selectedSavedSearchId.set('a');
    expect(nav.currentId()).toBe('a');
    shared.selectedSavedSearchModified.set(true);
    expect(nav.currentId()).toBe('');
  });

  describe('Rename', () => {
    it('asks for the name only, checked against the other names', () => {
      build();
      closesWith(undefined);
      nav.rename(mine);
      const config = dialog.open.calls.mostRecent().args[1] as { data: unknown };
      expect(config.data).toEqual({
        mode: 'rename',
        existingNames: ['Mine', 'Other'],
        currentName: 'Mine',
      });
    });

    it('renames, follows the open search and confirms', () => {
      build();
      shared.selectedSavedSearchId.set('a');
      closesWith({ action: 'rename', name: 'Renamed', description: '' });
      nav.rename(mine);
      expect(searchService.renameSavedSearch).toHaveBeenCalledWith('a', 'Renamed');
      expect(shared.selectedSavedSearchTitle()).toBe('Renamed');
      expect(snackBar.open).toHaveBeenCalledWith('search.save-dialog.renamed', undefined, {
        duration: SAVED_SEARCH_UNDO_MS,
      });
    });

    it('sends nothing when the rename is dismissed or the name is unchanged', () => {
      build();
      closesWith(undefined);
      nav.rename(mine);
      closesWith({ action: 'rename', name: 'Mine', description: '' });
      nav.rename(mine);
      expect(searchService.renameSavedSearch).not.toHaveBeenCalled();
    });

    it('says so when the rename fails', () => {
      build();
      closesWith({ action: 'rename', name: 'New', description: '' });
      searchService.renameSavedSearch.and.returnValue(throwError(() => new Error('403')));
      nav.rename(mine);
      expect(snackBar.open).toHaveBeenCalledWith(
        'assets.message.failed-to-update-search',
        undefined,
        { duration: 5000 },
      );
    });

    describe('bound to the identity that opened it', () => {
      let closed: Subject<unknown>;
      let close: jasmine.Spy;

      function buildWithDialog(): void {
        build();
        closed = new Subject();
        close = jasmine.createSpy('close').and.callFake(() => {
          closed.next(undefined);
          closed.complete();
        });
        dialog.open.and.returnValue({ afterClosed: () => closed, close } as never);
      }

      it('closes the dialog and sends nothing when the user signs out and another signs in', () => {
        buildWithDialog();
        nav.rename(mine);
        user.set(null);
        TestBed.tick();
        user.set('bob');
        TestBed.tick();
        expect(close).toHaveBeenCalled();
        expect(searchService.renameSavedSearch).not.toHaveBeenCalled();
      });

      it('sends nothing when the dialog answers after the identity changed but before that was noticed', () => {
        buildWithDialog();
        nav.rename(mine);
        user.set('bob');
        closed.next({ action: 'rename', name: 'Renamed', description: '' });
        closed.complete();
        expect(searchService.renameSavedSearch).not.toHaveBeenCalled();
      });

      it('touches nothing of the next user’s when the rename answers after the identity changed', () => {
        buildWithDialog();
        const answer = new Subject<unknown>();
        searchService.renameSavedSearch.and.returnValue(answer as never);
        shared.selectedSavedSearchId.set('a');
        shared.selectedSavedSearchTitle.set('Mine');
        nav.rename(mine);
        closed.next({ action: 'rename', name: 'Renamed', description: '' });
        closed.complete();
        expect(searchService.renameSavedSearch).toHaveBeenCalledWith('a', 'Renamed');
        user.set('bob');
        TestBed.tick();
        const version = shared.savedSearchVersion();
        answer.next({});
        answer.complete();
        expect(shared.selectedSavedSearchTitle()).toBe('Mine');
        expect(shared.savedSearchVersion()).toBe(version);
        expect(snackBar.open).not.toHaveBeenCalledWith(
          'search.save-dialog.renamed',
          undefined,
          jasmine.anything(),
        );
      });

      it('says nothing of the previous user’s failed rename to the next', () => {
        buildWithDialog();
        const answer = new Subject<unknown>();
        searchService.renameSavedSearch.and.returnValue(answer as never);
        nav.rename(mine);
        closed.next({ action: 'rename', name: 'Renamed', description: '' });
        closed.complete();
        user.set('bob');
        TestBed.tick();
        answer.error(new Error('401'));
        expect(snackBar.open).not.toHaveBeenCalledWith(
          'assets.message.failed-to-update-search',
          undefined,
          { duration: 5000 },
        );
      });
    });
  });

  describe('Delete, with Undo', () => {
    let dismissed: Subject<{ dismissedByAction: boolean }>;
    let dismiss: jasmine.Spy;

    function buildWithUndo(): void {
      build();
      dismissed = new Subject();
      dismiss = jasmine.createSpy('dismiss').and.callFake(() => {
        dismissed.next({ dismissedByAction: false });
        dismissed.complete();
      });
      snackBar.open.and.returnValue({ afterDismissed: () => dismissed, dismiss } as never);
    }

    it('takes the row away at once, detaches the open search, and deletes once Undo has gone', () => {
      buildWithUndo();
      shared.selectedSavedSearchId.set('a');
      shared.selectedSavedSearchTitle.set('Mine');
      nav.remove(mine);
      expect(nav.searches().map((s) => s.id)).toEqual(['b']);
      expect(nav.count()).toBe(1);
      expect(shared.selectedSavedSearchId()).toBe('');
      expect(snackBar.open).toHaveBeenCalledWith(
        'search.save-dialog.deleted',
        'search.save-dialog.undo',
        { duration: SAVED_SEARCH_UNDO_MS },
      );
      expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();

      dismissed.next({ dismissedByAction: false });
      dismissed.complete();
      expect(searchService.deleteSavedSearch).toHaveBeenCalledWith('a');
      expect(nav.searches().map((s) => s.id)).toEqual(['b']);
    });

    it('brings the row back, and deletes nothing, on Undo', () => {
      buildWithUndo();
      nav.remove(mine);
      dismissed.next({ dismissedByAction: true });
      dismissed.complete();
      expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();
      expect(nav.searches().map((s) => s.id)).toEqual(['a', 'b']);
    });

    it('leaves another open search alone', () => {
      buildWithUndo();
      shared.selectedSavedSearchId.set('b');
      nav.remove(mine);
      expect(shared.selectedSavedSearchId()).toBe('b');
    });

    it('brings the row back and says so when the server refuses the delete', () => {
      buildWithUndo();
      searchService.deleteSavedSearch.and.returnValue(throwError(() => new Error('403')));
      nav.remove(mine);
      dismissed.next({ dismissedByAction: false });
      dismissed.complete();
      expect(nav.searches().map((s) => s.id)).toEqual(['a', 'b']);
      expect(snackBar.open).toHaveBeenCalledWith(
        'search.message.failed-to-delete-saved-search',
        undefined,
        { duration: 5000 },
      );
    });

    it('calls the delete off, sending nothing, when the user signs out and another signs in first', () => {
      buildWithUndo();
      nav.remove(mine);
      user.set(null);
      TestBed.tick();
      user.set('bob');
      TestBed.tick();
      expect(dismiss).toHaveBeenCalled();
      expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();
      expect(snackBar.open).not.toHaveBeenCalledWith(
        'search.message.failed-to-delete-saved-search',
        undefined,
        { duration: 5000 },
      );
    });

    it('sends nothing when Undo goes after the identity changed but before that was noticed', () => {
      buildWithUndo();
      nav.remove(mine);
      user.set('bob');
      dismissed.next({ dismissedByAction: false });
      dismissed.complete();
      expect(searchService.deleteSavedSearch).not.toHaveBeenCalled();
    });

    it("touches nothing of the next user's when the delete answers after the identity changed", () => {
      buildWithUndo();
      const answer = new Subject<unknown>();
      searchService.deleteSavedSearch.and.returnValue(answer as never);
      nav.remove(mine);
      dismissed.next({ dismissedByAction: false });
      dismissed.complete();
      expect(searchService.deleteSavedSearch).toHaveBeenCalledWith('a');
      user.set('bob');
      TestBed.tick();
      const version = shared.savedSearchVersion();
      answer.error(new Error('401'));
      expect(shared.savedSearchVersion()).toBe(version);
      expect(snackBar.open).not.toHaveBeenCalledWith(
        'search.message.failed-to-delete-saved-search',
        undefined,
        { duration: 5000 },
      );
    });
  });
});
