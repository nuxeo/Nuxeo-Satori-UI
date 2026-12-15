import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import {
  CURRENT_USERNAME,
  SearchAggregationService,
  SearchService,
  type SavedSearchOption,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  ConfirmDialogComponent,
  SavedSearchDialogComponent,
  type ConfirmDialogData,
} from '@nuxeo/satori-platform/ui';
import { Subject, catchError, filter, from, map, mergeMap, of, switchMap, toArray } from 'rxjs';

/** The most the collapsed rail's badge shows before it says "99+". */
export const SAVED_SEARCHES_BADGE_MAX = 99;

/** How many permission reads run at once, so a long list does not open a request per search. */
const PERMISSION_READS_AT_ONCE = 4;

/**
 * What the navigation's "Saved searches (N)" group shows and does (NXSAT-887).
 *
 * The list is the user's saved searches for the search page's page provider, read again whenever
 * one is created, renamed or deleted anywhere in the app. Rename and delete are sent from here with
 * the dialogs the search page uses, and are announced through the shared service so an open search
 * page follows.
 */
@Injectable({ providedIn: 'root' })
export class SavedSearchesNav {
  private readonly searchService = inject(SearchService);
  private readonly shared = inject(SearchAggregationService);
  private readonly dialog = inject(MatDialog);
  private readonly translate = inject(TranslateService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  private readonly username = inject(CURRENT_USERNAME);

  /** The list and the identity it was read for. A list is only shown to the identity that read it. */
  private readonly cache = signal<{
    owner: string | null;
    list: readonly SavedSearchOption[];
  }>({ owner: null, list: [] });

  /**
   * The signed-in user's saved searches. Derived from the identity, so it is empty the moment the
   * user changes: this service is root-scoped and outlives a sign-out, and the previous user's
   * names and descriptions must not show while the new user's read is in flight.
   */
  readonly searches = computed<readonly SavedSearchOption[]>(() => {
    const { owner, list } = this.cache();
    return owner === (this.username() ?? null) ? list : [];
  });
  /**
   * The searches the user may rename or delete, and who that was worked out for. The list endpoint
   * carries no permissions, so each is asked of the server; until it answers, and when it cannot,
   * a search is treated as read-only, so a read-only share is never offered an action it will refuse.
   */
  private readonly editable = signal<{ owner: string | null; ids: ReadonlySet<string> }>({
    owner: null,
    ids: new Set(),
  });

  /** Whether Rename and Delete are offered for this search: only once the server has said so. */
  canModify(search: SavedSearchOption): boolean {
    const { owner, ids } = this.editable();
    return owner === (this.username() ?? null) && ids.has(search.id);
  }

  /** True when the last read failed. The list is then what it was before, not an empty one. */
  readonly loadFailed = signal(false);
  readonly expanded = signal(true);
  readonly count = computed(() => this.searches().length);
  /** The collapsed rail's badge: the count, capped. */
  readonly badge = computed(() =>
    this.count() > SAVED_SEARCHES_BADGE_MAX ? `${SAVED_SEARCHES_BADGE_MAX}+` : `${this.count()}`,
  );

  /** One read at a time: a newer read cancels an older one, so a slow GET cannot overwrite a newer list. */
  private readonly reads = new Subject<string>();
  /** Likewise for permissions: a newer list's answers replace an older list's. */
  private readonly permissionReads = new Subject<{
    owner: string;
    ids: readonly string[];
  }>();

  constructor() {
    this.reads
      .pipe(
        switchMap((owner) =>
          this.searchService.fetchSavedSearches().pipe(
            map(
              (list) =>
                ({ owner, list }) as { owner: string; list: readonly SavedSearchOption[] | null },
            ),
            // A failed read keeps the list as it was: the group is a convenience, not an error page.
            catchError(() => of({ owner, list: null })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ owner, list }) => {
        // A response for an identity that has since changed is not this user's list.
        if (owner !== (this.username() ?? null)) return;
        this.loadFailed.set(list === null);
        if (list !== null) {
          this.cache.set({ owner, list });
          this.permissionReads.next({ owner, ids: list.map((s) => s.id) });
        }
      });
  }

  private readonly permissions = this.permissionReads
    .pipe(
      switchMap(({ owner, ids }) =>
        from(ids).pipe(
          mergeMap(
            (id) => this.searchService.canEditSavedSearch(id).pipe(map((ok) => ({ id, ok }))),
            PERMISSION_READS_AT_ONCE,
          ),
          toArray(),
          map((answers) => ({
            owner,
            ids: new Set(answers.filter((a) => a.ok).map((a) => a.id)) as ReadonlySet<string>,
          })),
        ),
      ),
      takeUntilDestroyed(this.destroyRef),
    )
    .subscribe((editable) => {
      if (editable.owner === (this.username() ?? null)) this.editable.set(editable);
    });

  private readonly reload = effect(() => {
    this.shared.savedSearchVersion();
    const owner = this.username() ?? null;
    untracked(() => {
      if (this.cache().owner !== owner) {
        this.cache.set({ owner, list: [] });
        this.loadFailed.set(false);
      }
      this.load();
    });
  });

  load(): void {
    const owner = this.username() ?? null;
    // Signed out: there is nobody to read for, and an unauthenticated read would only fail.
    if (owner !== null) this.reads.next(owner);
  }

  toggle(): void {
    this.expanded.update((open) => !open);
  }

  /** Asks the search page to open this search; the page takes the request when it is there. */
  open(search: SavedSearchOption): void {
    this.shared.openSavedSearchRequest.set({ id: search.id, title: search.title });
  }

  rename(search: SavedSearchOption): void {
    this.dialog
      .open(SavedSearchDialogComponent, {
        data: {
          title: this.translate.instant('ui.edit-saved-search'),
          placeholder: this.translate.instant('saved-search.dialog.name-placeholder'),
          initialValue: search.title,
        },
      })
      .afterClosed()
      .pipe(
        map((name: unknown) => (typeof name === 'string' ? name.trim() : '')),
        filter((name) => name.length > 0 && name !== search.title),
        switchMap((name) =>
          this.searchService.renameSavedSearch(search.id, name).pipe(map(() => name)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (name) => {
          if (this.shared.selectedSavedSearchId() === search.id)
            this.shared.selectedSavedSearchTitle.set(name);
          this.shared.markSavedSearchDirty();
        },
        error: () =>
          this.snackBar.open(
            this.translate.instant('assets.message.failed-to-update-search'),
            undefined,
            { duration: 5000 },
          ),
      });
  }

  remove(search: SavedSearchOption): void {
    this.dialog
      .open(ConfirmDialogComponent, {
        data: {
          title: this.translate.instant('confirm.delete-saved-search'),
          message: this.translate.instant('confirm.delete-saved-search-named', {
            name: search.title,
          }),
          confirmLabel: this.translate.instant('confirm.delete'),
        } as ConfirmDialogData,
      })
      .afterClosed()
      .pipe(
        filter(Boolean),
        switchMap(() => this.searchService.deleteSavedSearch(search.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          // The search page keeps what is on screen but no longer treats it as that saved search.
          if (this.shared.selectedSavedSearchId() === search.id) {
            this.shared.selectedSavedSearchId.set('');
            this.shared.selectedSavedSearchTitle.set('');
          }
          this.shared.markSavedSearchDirty();
        },
        error: () =>
          this.snackBar.open(
            this.translate.instant('search.message.failed-to-delete-saved-search'),
            undefined,
            { duration: 5000 },
          ),
      });
  }
}
