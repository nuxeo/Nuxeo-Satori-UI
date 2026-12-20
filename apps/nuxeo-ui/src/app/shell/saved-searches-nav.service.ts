import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import {
  MatSnackBar,
  type MatSnackBarRef,
  type TextOnlySnackBar,
} from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import {
  CURRENT_USERNAME,
  SearchAggregationService,
  SearchService,
  type SavedSearchOption,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  SaveSearchDialogComponent,
  type SaveSearchDialogData,
  type SaveSearchDialogResult,
} from '@nuxeo/satori-platform/ui';
import {
  Subject,
  catchError,
  filter,
  from,
  map,
  mergeMap,
  of,
  switchMap,
  takeUntil,
  toArray,
} from 'rxjs';

/** The most the collapsed rail's badge shows before it says "99+". */
export const SAVED_SEARCHES_BADGE_MAX = 99;

/** How long the Deleted message, and with it Undo, stays: the delete is sent when it goes. */
export const SAVED_SEARCH_UNDO_MS = 8000;

/** How many permission reads run at once, so a long list does not open a request per search. */
const PERMISSION_READS_AT_ONCE = 4;

/**
 * What the navigation's "Saved searches (N)" group shows and does (NXSAT-887, after the prototype).
 *
 * The list is the user's saved searches, read again whenever one is created, renamed or deleted
 * anywhere in the app. Open and Edit filters are handed to the search page through the shared
 * service; Rename and Delete are sent from here and announced the same way, so an open search page
 * follows. Delete is undoable: the row goes at once and the request is sent only once the Deleted
 * message has gone without Undo being pressed, and only for the identity that asked: a sign-out or
 * another sign-in before then calls it off. A rename likewise belongs to the identity that opened its
 * dialog.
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

  /** Searches deleted but still undoable: hidden now, deleted on the server once Undo has gone. */
  private readonly pendingDeletes = signal<ReadonlySet<string>>(new Set());

  /**
   * Who asked for each undoable delete, its Deleted message, and how to call it off. A delete is
   * sent with whatever credentials are current when Undo goes, so it belongs to the identity that
   * asked: when that identity signs out or another signs in first, it is called off, never sent.
   */
  private readonly undoable = new Map<
    string,
    {
      readonly owner: string | null;
      readonly ref: MatSnackBarRef<TextOnlySnackBar>;
      readonly cancel: Subject<void>;
    }
  >();

  /**
   * The signed-in user's saved searches. Derived from the identity, so it is empty the moment the
   * user changes: this service is root-scoped and outlives a sign-out, and the previous user's
   * names and descriptions must not show while the new user's read is in flight.
   */
  readonly searches = computed<readonly SavedSearchOption[]>(() => {
    const { owner, list } = this.cache();
    if (owner !== (this.username() ?? null)) return [];
    const pending = this.pendingDeletes();
    return pending.size ? list.filter((search) => !pending.has(search.id)) : list;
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
  /** Whether the group's list is open; it starts open, as in the prototype. */
  readonly expanded = signal(true);
  readonly count = computed(() => this.searches().length);
  /** The collapsed rail's badge: the count, capped. */
  readonly badge = computed(() =>
    this.count() > SAVED_SEARCHES_BADGE_MAX ? `${SAVED_SEARCHES_BADGE_MAX}+` : `${this.count()}`,
  );

  /**
   * The saved search the search page is showing, unchanged — the one the navigation marks as
   * current. Changing its filters, or opening another search, takes the mark away.
   */
  readonly currentId = computed(() =>
    this.shared.selectedSavedSearchModified() ? '' : this.shared.selectedSavedSearchId(),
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

  /** Rename dialogs still open, and who opened them: as with deletes, another identity calls them off. */
  private readonly renames = new Set<{
    readonly owner: string | null;
    readonly cancel: Subject<void>;
    readonly close: () => void;
  }>();

  /**
   * A change of identity calls off the previous identity's undoable deletes and open renames: nothing
   * is sent for them.
   */
  private readonly cancelOnIdentityChange = effect(() => {
    const owner = this.username() ?? null;
    untracked(() => {
      for (const pending of [...this.renames]) {
        if (pending.owner === owner) continue;
        this.renames.delete(pending);
        pending.cancel.next();
        pending.cancel.complete();
        pending.close();
      }
      for (const [id, pending] of [...this.undoable]) {
        if (pending.owner === owner) continue;
        this.undoable.delete(id);
        pending.cancel.next();
        pending.cancel.complete();
        pending.ref.dismiss();
        this.settle(id);
      }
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

  /** Asks the search page to open this search, and run it; the page takes the request when it is there. */
  open(search: SavedSearchOption): void {
    this.shared.openSavedSearchRequest.set({ id: search.id, title: search.title });
  }

  /** As {@link open}, with the search page's filters open and focused, ready to change. */
  editFilters(search: SavedSearchOption): void {
    this.shared.openSavedSearchRequest.set({
      id: search.id,
      title: search.title,
      editFilters: true,
    });
  }

  /** Rename saved search: the name only, checked against the other searches' names. */
  rename(search: SavedSearchOption): void {
    const owner = this.username() ?? null;
    const stillOwner = () => (this.username() ?? null) === owner;
    const ref = this.dialog.open<
      SaveSearchDialogComponent,
      SaveSearchDialogData,
      SaveSearchDialogResult
    >(SaveSearchDialogComponent, {
      data: {
        mode: 'rename',
        existingNames: this.searches().map((s) => s.title),
        currentName: search.title,
      },
    });
    const pending = { owner, cancel: new Subject<void>(), close: () => ref.close() };
    this.renames.add(pending);
    ref
      .afterClosed()
      .pipe(
        // Signed out, or someone else signed in, while the dialog was open: nothing is sent.
        takeUntil(pending.cancel),
        map((result) => {
          this.renames.delete(pending);
          return result?.name ?? '';
        }),
        // Checked again as it is sent, in case the identity changed before the effect above ran.
        filter((name) => name.length > 0 && stillOwner()),
        switchMap((name) =>
          name === search.title
            ? of(name)
            : this.searchService.renameSavedSearch(search.id, name).pipe(map(() => name)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (name) => {
          // An answer that lands after the identity changed touches nothing of the next user's.
          if (!stillOwner()) return;
          if (this.shared.selectedSavedSearchId() === search.id)
            this.shared.selectedSavedSearchTitle.set(name);
          this.shared.markSavedSearchDirty();
          this.snackBar.open(
            this.translate.instant('search.save-dialog.renamed', { name }),
            undefined,
            {
              duration: SAVED_SEARCH_UNDO_MS,
            },
          );
        },
        error: () => {
          if (stillOwner()) this.failed('assets.message.failed-to-update-search');
        },
      });
  }

  /**
   * Delete, with Undo instead of a confirmation (the prototype's). The row goes at once; the delete is
   * sent when the Deleted message goes without Undo, and the row comes back if the server refuses.
   */
  remove(search: SavedSearchOption): void {
    const owner = this.username() ?? null;
    const stillOwner = () => (this.username() ?? null) === owner;
    this.pendingDeletes.update((ids) => new Set(ids).add(search.id));
    // The search page keeps what is on screen but no longer treats it as that saved search.
    if (this.shared.selectedSavedSearchId() === search.id) {
      this.shared.selectedSavedSearchId.set('');
      this.shared.selectedSavedSearchTitle.set('');
    }
    const ref = this.snackBar.open(
      this.translate.instant('search.save-dialog.deleted', { name: search.title }),
      this.translate.instant('search.save-dialog.undo'),
      { duration: SAVED_SEARCH_UNDO_MS },
    );
    const cancel = new Subject<void>();
    this.undoable.set(search.id, { owner, ref, cancel });
    ref
      .afterDismissed()
      .pipe(
        // Signed out, or someone else signed in, while Undo was showing: the delete is called off.
        takeUntil(cancel),
        switchMap(({ dismissedByAction }) => {
          if (this.undoable.get(search.id)?.cancel === cancel) this.undoable.delete(search.id);
          // Checked again as it is sent, in case the identity changed before the effect above ran.
          return dismissedByAction || !stillOwner()
            ? of(false)
            : this.searchService.deleteSavedSearch(search.id).pipe(map(() => true));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (deleted) => {
          this.settle(search.id);
          // An answer that lands after the identity changed touches nothing of the next user's.
          if (!stillOwner()) return;
          if (deleted) {
            // Gone from the list now, so it does not show again while the list is read anew.
            this.cache.update((cache) => ({
              ...cache,
              list: cache.list.filter((s) => s.id !== search.id),
            }));
            this.shared.markSavedSearchDirty();
          }
        },
        error: () => {
          this.settle(search.id);
          if (stillOwner()) this.failed('search.message.failed-to-delete-saved-search');
        },
      });
  }

  private settle(id: string): void {
    this.pendingDeletes.update((ids) => {
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  }

  private failed(key: string): void {
    this.snackBar.open(this.translate.instant(key), undefined, { duration: 5000 });
  }
}
