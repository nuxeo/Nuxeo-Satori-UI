import { DOCUMENT, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  numberAttribute,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  EMPTY,
  type Observable,
  Subject,
  catchError,
  expand,
  filter,
  finalize,
  from,
  map,
  merge,
  mergeMap,
  of,
  reduce,
  switchMap,
  throwError,
  timer,
  toArray,
} from 'rxjs';

import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import {
  DocTypeLabelPipe,
  PageSizeService,
  TrashService,
  docTypeIcon,
  type NuxeoDocument,
  type TrashFilters,
} from '@nuxeo/satori-platform/nuxeo-client';

import { NxsCardComponent } from '../card/card.component';
import {
  NxsColumnPickerComponent,
  type NxsPickableColumn,
} from '../column-picker/column-picker.component';
import {
  NxsConfirmDialogComponent,
  type NxsConfirmDialogData,
} from '../confirm-dialog/confirm-dialog.component';
import { nxsCsvText, nxsDownloadCsv } from '../csv-export/csv-export';
import { type NxsMenuAction } from '../action-menu/action-menu.component';
import {
  NxsDocumentListComponent,
  fileSizeText,
  type NxsDocumentListColumn,
  type NxsDocumentListRowAction,
  type NxsDocumentListSort,
} from '../document-list/document-list.component';
import { NxsEmptyStateComponent } from '../empty-state/empty-state.component';
import { NxsErrorStateComponent } from '../error-state/error-state.component';
import { nxsErrorStatus, type NxsErrorStatus } from '../error-state/error-status';
import { NxsPagerComponent } from '../pager/pager.component';
import { NXS_PRIMITIVE_IDS } from '../primitives';
import { NxsSpinnerComponent } from '../spinner/spinner.component';
import { NxsTagComponent } from '../tag/tag.component';
import { provideNxsThumbnailCache } from '../thumbnail/thumbnail-cache';
import { NxsThumbnailComponent } from '../thumbnail/thumbnail.component';
import { NxsToastService, provideNxsToast, type NxsToastAction } from '../toast/toast.service';
import { nxsVisibleText } from '../visible-text';

/** The ID the host renders the trash list under, through `lib-extension-outlet`. */
export const NXS_TRASH_LIST_ID = 'nxs.components.trashList';

/** How the trash list lays its documents out. */
export type NxsTrashListView = 'table' | 'grid' | 'list';

/** What the trash list is showing, reported to `resultsHandler` whenever it changes. */
export interface NxsTrashListResults {
  /** Whether a page is being fetched. */
  readonly loading: boolean;
  /** The page on screen. Empty while loading and after a failure. */
  readonly documents: readonly NuxeoDocument[];
  /** Every trashed document matching the filters, across pages, or `-1` when the server did not count them. */
  readonly totalSize: number;
}

/**
 * What a host can ask of the trash list it shows, handed to `controlHandler`: restore or permanently
 * delete documents, by id, exactly as the list's own buttons do — the same Undo, the
 * same confirmation, and a document that fails stays listed and selected. They reach documents
 * checked on other pages too; ids the list has never shown are ignored. A page header that offers the actions itself (`hideSelectionBar`) runs them through it.
 */
export interface NxsTrashListControl {
  /** Restores the documents, with an Undo snackbar that moves them back to the trash. */
  restore(ids: readonly string[]): void;
  /** Asks, with an "I understand" tick, then deletes the documents for good. No Undo. */
  purge(ids: readonly string[]): void;
}

/** Which documents an action ran on, and which of them it failed for. */
interface Outcome {
  readonly done: readonly NuxeoDocument[];
  readonly failed: readonly NuxeoDocument[];
}

const NO_FILTERS: TrashFilters = { fullText: '', path: '/', author: '', sizeRanges: [] };

/** Each column's key in `nxs-document-list`, its NXQL sort field, and its label's key. */
const COLUMNS: readonly { key: string; field: string | null; labelKey: string }[] = [
  { key: 'title', field: 'dc:title', labelKey: 'satori-components.trash-list.column.title' },
  { key: 'type', field: null, labelKey: 'satori-components.trash-list.column.type' },
  {
    key: 'modified',
    field: 'dc:modified',
    labelKey: 'satori-components.trash-list.column.modified',
  },
  { key: 'size', field: null, labelKey: 'satori-components.trash-list.column.size' },
  {
    key: 'lastContributor',
    field: 'dc:lastContributor',
    labelKey: 'satori-components.trash-list.column.last-contributor',
  },
  { key: 'created', field: 'dc:created', labelKey: 'satori-components.trash-list.column.created' },
  { key: 'author', field: 'dc:creator', labelKey: 'satori-components.trash-list.column.author' },
];
const DEFAULT_COLUMNS: readonly string[] = ['title', 'modified', 'size'];
const REQUIRED_COLUMNS: readonly string[] = ['title'];
const DEFAULT_SORT: NxsDocumentListSort = { key: 'created', direction: 'desc' };
const RESTORE = 'restore';
const PURGE = 'purge';
/**
 * How long a document this list restored or deleted stays hidden from its searches. The trash search
 * reads the index, which still lists such a document as trashed for a moment after the request.
 */
const HANDLED_TTL_MS = 30_000;
/** How often, and how far apart, a refresh after an action tries again while its page is all hidden. */
const SETTLE_ATTEMPTS = 3;
const SETTLE_DELAY_MS = 1_500;

/**
 * The trash: the documents moved to it, with restore and permanent delete for one document or for a
 * selection, in a table, a grid of cards or a list.
 *
 * It searches through `TrashService` with the `filters` it is given, a page at a time in the
 * server's order, and restores with `Document.Untrash` and purges with a `DELETE`. A restore says so
 * in a snackbar with Undo, which moves the documents back with `Document.Trash`; a permanent delete
 * asks first, with an "I understand this cannot be undone." tick, and has no Undo. A document an
 * action succeeded for leaves the page, and one it failed for stays listed and stays selected, so it
 * can be tried again.
 *
 * Its selection is two-way (`[(selectedIds)]`, or `selectionHandler` for a host that renders it by
 * ID), and like `nxs-document-list` it can have an active row (`activatable`, read with `(activeIdChange)` or
 * `activeHandler`), in the table. A host whose page header offers the selection's actions takes
 * them off the list's selection bar with `hideSelectionBar`, which keeps the count and Clear
 * selection, and runs Restore and Delete permanently through the `NxsTrashListControl` handed to
 * `controlHandler`.
 *
 * It does not navigate. Opening a document calls `openHandler`, and every change to what is shown
 * is reported to `resultsHandler`, so a host can mirror it elsewhere — a drawer's result list.
 * Nuxeo checks each permission on the request: a user who may not restore or delete a document is
 * refused by the server, and the refusal is reported.
 */
/** The most items "Select all items" takes from the trash in one go. */
const SELECT_ALL_LIMIT = 1000;
const SELECT_ALL_PAGES_MAX = 20;
/** How many restore or delete requests a bulk action keeps in flight at once. */
const BULK_CONCURRENCY = 6;

@Component({
  selector: 'nxs-trash-list',
  standalone: true,
  templateUrl: './trash-list.component.html',
  styleUrl: './trash-list.component.scss',
  imports: [
    DatePipe,
    DocTypeLabelPipe,
    ExtensionOutletComponent,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    NxsCardComponent,
    NxsColumnPickerComponent,
    NxsDocumentListComponent,
    NxsEmptyStateComponent,
    NxsErrorStateComponent,
    NxsPagerComponent,
    NxsSpinnerComponent,
    NxsTagComponent,
    NxsThumbnailComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-trash-list' },
})
export class NxsTrashListComponent {
  private readonly trash = inject(TrashService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(NxsToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  /** Changes with the language or the catalogue, so labels read through `instant()` follow it. */
  private readonly translations = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange),
    { initialValue: null },
  );

  /** What to search the trash for. A new value goes back to the first page. */
  readonly filters = input<TrashFilters>(NO_FILTERS);
  /**
   * How many documents a page holds. `0`, the default, is the page size every list shares
   * (`PageSizeService`), which the "Items per page" select changes.
   */
  readonly pageSize = input(0, { transform: numberAttribute });
  protected readonly pageSizes = inject(PageSizeService);
  /** A size the user chose over a fixed `pageSize`; `null` follows the input. */
  private readonly chosenSize = linkedSignal<number, number | null>({
    source: () => this.pageSize(),
    computation: () => null,
  });
  /** The size in use: the user's choice, else the one the page passed, else the shared one. */
  protected readonly size = computed(
    () => this.chosenSize() ?? (this.pageSize() > 0 ? this.pageSize() : this.pageSizes.size()),
  );

  /** The "Items per page" select: a fixed `pageSize` is changed here, the shared size elsewhere. */
  protected setSize(size: number): void {
    if (this.pageSize() > 0) this.chosenSize.set(size);
    else this.pageSizes.set(size);
  }
  /** The layout shown first; the user can switch. */
  readonly initialView = input<NxsTrashListView>('table');
  /** Called with a document when the user opens it. Without it, documents do not open. */
  readonly openHandler = input<((document: NuxeoDocument) => void) | null>(null);
  /** Called with what is shown whenever it changes: loading, then the page and the total. */
  readonly resultsHandler = input<((results: NxsTrashListResults) => void) | null>(null);
  /**
   * The checked documents' ids. Two-way: `[(selectedIds)]`. The selection reaches across pages; it
   * ends with another search or order, an action, or Clear selection. Optional: the list keeps its
   * own selection when nothing is bound.
   */
  readonly selectedIds = model<readonly string[]>([]);
  /**
   * Called with the checked ids whenever the user or the list changes them — the same values as
   * `selectedIdsChange`, for a host rendering the list by ID, which binds no outputs.
   */
  readonly selectionHandler = input<((ids: readonly string[]) => void) | null>(null);
  /**
   * Gives the table an active row, as `nxs-document-list`'s `activeRow`: with nothing checked a
   * click on a row, or focus on it, makes it active rather than opening it — its name still opens
   * it — and a page header's actions apply to it. On by default, as the list has had since
   * NXSAT-865; `[activatable]="false"` makes a click anywhere on a row open it. The grid and list
   * views have no active row.
   */
  readonly activatable = input(true, { transform: booleanAttribute });
  /**
   * The active row's document id, or `null`, written by the list while `activatable`. The table takes
   * its active row from clicks and focus alone, so a value bound in is not shown: read it with
   * `(activeIdChange)` or `activeHandler`.
   */
  readonly activeId = model<string | null>(null);
  /** Called with the active row's id whenever it changes, for a host rendering the list by ID. */
  readonly activeHandler = input<((id: string | null) => void) | null>(null);
  /**
   * Hides the selection bar's Restore and Delete permanently, for a host whose page header offers
   * those actions instead. The count and Clear selection stay, as the selection can reach rows on
   * other pages. Off by default. Accepts a bare attribute.
   */
  readonly hideSelectionBar = input(false, { transform: booleanAttribute });
  /**
   * Called with the list's {@link NxsTrashListControl} once it is created, and with `null` when it is
   * destroyed, so a host can run Restore and Delete permanently from its own controls.
   */
  readonly controlHandler = input<((control: NxsTrashListControl | null) => void) | null>(null);

  protected readonly tagId = NXS_PRIMITIVE_IDS.tag;
  protected readonly cardId = NXS_PRIMITIVE_IDS.card;
  protected readonly views: readonly NxsTrashListView[] = ['table', 'grid', 'list'];
  protected readonly sortChoices = COLUMNS.filter((column) => column.field !== null);

  protected readonly view = linkedSignal(() => this.initialView());
  protected readonly sort = signal<NxsDocumentListSort>(DEFAULT_SORT);
  /** Back to the first page whenever the filters or the order change. */
  protected readonly pageIndex = linkedSignal<unknown, number>({
    source: () => [this.filters(), this.sort()],
    computation: () => 0,
  });
  protected readonly documents = signal<readonly NuxeoDocument[]>([]);
  protected readonly totalSize = signal(0);
  protected readonly loading = signal(true);
  protected readonly error = signal<NxsErrorStatus | null>(null);
  /** Documents with a request in flight; their actions are disabled until it answers. */
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  protected readonly visibleColumns = signal<readonly string[]>(DEFAULT_COLUMNS);
  protected readonly pickerOpen = signal(false);
  protected readonly requiredColumns = REQUIRED_COLUMNS;
  protected readonly defaultColumns = DEFAULT_COLUMNS;

  /** Whether the server has another page: its own flag when it sends one, else from the count. */
  protected readonly hasNextPage = signal(false);
  protected readonly selectedCount = computed(() => this.selectedIds().length);
  /**
   * "The trash is empty", unless documents remain: on other pages, or counted but not shown yet
   * while the index catches up. Then only this page has none.
   */
  protected readonly emptyHeading = computed(() => {
    this.translations();
    return this.translate.instant(
      this.hasNextPage() || this.pageIndex() > 0 || this.totalSize() > 0
        ? 'satori-components.trash-list.page-empty'
        : 'satori-components.trash-list.empty',
    );
  });
  protected readonly selected = computed(() => new Set(this.selectedIds()));
  /** Selection actions wait for any request on the selection, and for a page being fetched. */
  protected readonly selectionBusy = computed(
    () => this.loading() || this.selectedIds().some((id) => this.busy().has(id)),
  );
  protected readonly columns = computed<readonly NxsDocumentListColumn[]>(() => {
    this.translations();
    return COLUMNS.filter((column) => this.visibleColumns().includes(column.key)).map((column) => ({
      key: column.key,
      label: this.translate.instant(column.labelKey),
      sortable: column.field !== null,
    }));
  });
  protected readonly pickerColumns = computed<readonly NxsPickableColumn[]>(() => {
    this.translations();
    return COLUMNS.map((column) => ({
      key: column.key,
      label: this.translate.instant(column.labelKey),
      visible: this.visibleColumns().includes(column.key),
    }));
  });
  protected readonly rowActions = computed(() => {
    this.translations();
    const busy = this.busy();
    const actions: Record<string, readonly NxsMenuAction[]> = {};
    for (const doc of this.documents()) {
      const disabled = busy.has(doc.uid);
      actions[doc.uid] = [
        {
          id: RESTORE,
          label: this.translate.instant('satori-components.trash-list.restore'),
          icon: 'restore',
          disabled,
        },
        {
          id: PURGE,
          label: this.translate.instant('satori-components.trash-list.purge'),
          icon: 'trash_x',
          disabled,
        },
      ];
    }
    return actions;
  });
  /** Each card's callbacks, made once per page so the outlet is not handed new ones every check. */
  protected readonly cardHandlers = computed(() => {
    const handlers = new Map<
      string,
      { open: (() => void) | null; select: (on: boolean) => void }
    >();
    const opener = this.openHandler();
    for (const doc of this.documents()) {
      handlers.set(doc.uid, {
        open: opener ? () => opener(doc) : null,
        select: (on: boolean) => this.setSelected(doc.uid, on),
      });
    }
    return handlers;
  });

  /**
   * A trashed folder is not in the Browse tree, so its name is plain text: there is no folder to
   * open it in. A trashed file still opens its preview.
   */
  protected readonly folderOpens = (): boolean => false;

  /** The ids of everything in the trash that matches, across pages, for "Select all items". */
  protected readonly selectEveryItem = (): Observable<readonly string[]> => {
    const request = this.request();
    const field = COLUMNS.find((column) => column.key === request.sort.key)?.field;
    const fetchPage = (pageIndex: number) =>
      this.trash
        .searchTrash({
          fullText: request.filters.fullText,
          path: request.filters.path,
          author: request.filters.author,
          sizeRanges: request.filters.sizeRanges,
          sortBy: field ?? 'dc:created',
          sortOrder: request.sort.direction,
          pageSize: SELECT_ALL_LIMIT,
          currentPageIndex: pageIndex,
        })
        .pipe(map((list) => ({ list, pageIndex })));
    // Every page is read; a trash past SELECT_ALL_PAGES_MAX pages fails the request rather than
    // selecting a part of it and calling it all.
    return fetchPage(0).pipe(
      expand(({ list, pageIndex }) => {
        if (!list.isNextPageAvailable) return EMPTY;
        // The search or the order changed: another result set. Moving between pages of this one
        // does not, so a Next while the ids are being read leaves the read alone.
        const now = this.request();
        if (now.filters !== request.filters || now.sort !== request.sort) {
          return throwError(() =>
            Object.assign(new Error('select-all: results changed'), {
              name: 'SelectAllStaleError',
            }),
          );
        }
        if (pageIndex + 1 >= SELECT_ALL_PAGES_MAX) {
          return throwError(() =>
            Object.assign(new Error('select-all: the trash is larger than the limit'), {
              name: 'SelectAllLimitError',
            }),
          );
        }
        return fetchPage(pageIndex + 1);
      }),
      reduce((all, { list }) => [...all, ...(list.entries ?? [])], [] as NuxeoDocument[]),
      map((docs) => {
        // Not what this list just restored or deleted: the index lags, and a restored document
        // that came back into "all items" would be purged while live.
        const hidden = this.stillHandled();
        const shown = docs.filter((doc) => !hidden.has(doc.uid));
        this.remember(shown);
        return shown.map((doc) => doc.uid);
      }),
    );
  };

  /** Every document seen, by id, so an action reaches the selection on pages no longer on screen. */
  private readonly seen = new Map<string, NuxeoDocument>();
  private remember(docs: readonly NuxeoDocument[]): void {
    for (const doc of docs) this.seen.set(doc.uid, doc);
  }

  /** `true` searches again without the loader, after an action, so the rows do not flash. */
  private readonly reload$ = new Subject<boolean>();
  /** Documents this list restored or deleted, by id, with when to stop hiding them. */
  private readonly handled = new Map<string, number>();
  /**
   * Documents an Undo moved back to the trash, by id, with when to stop waiting for them. Until the
   * index lists them again a refresh without them is tried again rather than shown.
   */
  private readonly returning = new Map<string, number>();
  /** What the host is handed through `controlHandler`. */
  private readonly control: NxsTrashListControl = {
    restore: (ids) => this.restore(this.documentsWithIds(ids)),
    purge: (ids) => this.purge(this.documentsWithIds(ids)),
  };
  /** Refreshes left for a page emptied only by hidden documents to fill as the index catches up. */
  private settleAttempts = 0;
  private readonly request = computed(() => ({
    filters: this.filters(),
    sort: this.sort(),
    pageIndex: this.pageIndex(),
    pageSize: this.size(),
  }));

  constructor() {
    let handedTo: ((control: NxsTrashListControl | null) => void) | null = null;
    effect(() => {
      const handler = this.controlHandler();
      untracked(() => {
        if (handler === handedTo) return;
        handedTo?.(null);
        handedTo = handler;
        handler?.(this.control);
      });
    });
    this.destroyRef.onDestroy(() => handedTo?.(null));

    // Turning activation off ends the active row, as leaving the table does.
    effect(() => {
      if (!this.activatable()) untracked(() => this.writeActive(null));
    });

    // Another search or order is another set of rows: what was selected in the last one is not. The
    // first run only notes them, so a selection the host binds in (`[(selectedIds)]`) survives.
    let searched: unknown[] | null = null;
    effect(() => {
      const now = [this.filters(), this.sort()];
      const before = searched;
      searched = now;
      if (before && now.some((value, index) => value !== before[index])) {
        untracked(() => this.writeSelection([]));
      }
    });
    merge(
      toObservable(this.request).pipe(map((request) => ({ request, quiet: false }))),
      // Quiet only when nothing is loading: a refresh that arrives during a filter or page search
      // replaces it, so it has to show the loader and its failure as that search would.
      this.reload$.pipe(
        map((quiet) => ({ request: this.request(), quiet: quiet && !this.loading() })),
      ),
    )
      .pipe(
        switchMap(({ request, quiet }) => {
          if (!quiet) {
            this.loading.set(true);
            this.error.set(null);
            this.report();
          }
          const field = COLUMNS.find((column) => column.key === request.sort.key)?.field;
          return this.trash
            .searchTrash({
              fullText: request.filters.fullText,
              path: request.filters.path,
              author: request.filters.author,
              sizeRanges: request.filters.sizeRanges,
              sortBy: field ?? 'dc:created',
              sortOrder: request.sort.direction,
              pageSize: request.pageSize,
              currentPageIndex: request.pageIndex,
            })
            .pipe(
              map((list) => ({ list, failure: null as NxsErrorStatus | null, quiet })),
              catchError((error: unknown) =>
                of({ list: null, failure: nxsErrorStatus(error), quiet }),
              ),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ list, failure, quiet }) => {
        this.loading.set(false);
        if (!list && quiet) {
          // A refresh after an action keeps what is shown, so a document an action failed for
          // stays listed and selected to try again.
          this.toast.error(this.translate.instant('satori-components.trash-list.refresh-failed'), {
            retry: () => this.reload$.next(true),
          });
          return;
        }
        if (!list) {
          this.documents.set([]);
          this.totalSize.set(0);
          this.hasNextPage.set(false);
          this.writeSelection([]);
          this.error.set(failure);
          this.report();
          return;
        }
        const hidden = this.stillHandled();
        const all = list.entries ?? [];
        // An Undo's documents are on screen already; a refresh the index has not caught up with is
        // tried again, a few times, rather than taking them away.
        const listed = new Set(all.map((doc) => doc.uid));
        const awaited = [...this.stillReturning()].filter((uid) => !listed.has(uid));
        for (const uid of this.returning.keys()) if (listed.has(uid)) this.returning.delete(uid);
        if (quiet && awaited.length > 0 && this.settleAttempts > 0) {
          this.settleAttempts -= 1;
          timer(SETTLE_DELAY_MS)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.reload$.next(true));
          return;
        }
        const entries = all.filter((doc) => !hidden.has(doc.uid));
        const counted = [list.resultsCount, list.totalSize].find(
          (count): count is number => typeof count === 'number' && count >= 0,
        );
        const total =
          counted === undefined
            ? -1
            : Math.max(entries.length, counted - (all.length - entries.length));
        if (!quiet) this.settleAttempts = 0;
        if (quiet && entries.length === 0 && all.length > 0 && this.settleAttempts > 0) {
          this.settleAttempts -= 1;
          timer(SETTLE_DELAY_MS)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.reload$.next(true));
        }
        // A page past the end — its documents restored or deleted elsewhere since — shows the one
        // before it rather than an empty page.
        if (entries.length === 0 && this.pageIndex() > 0 && total > 0) {
          this.pageIndex.update((index) => index - 1);
          return;
        }
        this.error.set(null);
        this.documents.set(entries);
        this.totalSize.set(total);
        this.hasNextPage.set(
          list.isNextPageAvailable ??
            (total >= 0 ? (this.pageIndex() + 1) * this.size() < total : all.length >= this.size()),
        );
        // The selection reaches across pages, so a new page keeps it; it ends with a different
        // search (see the effect in the constructor), an action, or Clear selection.
        this.remember(entries);
        this.report();
      });
  }

  /** Fetches the page on screen again. */
  reload(): void {
    this.reload$.next(false);
  }

  protected setView(view: NxsTrashListView): void {
    this.view.set(view);
    this.pickerOpen.set(false);
    // Only the table has an active row: leaving it ends the row's, or a host's header would go on
    // acting on a row nothing marks.
    if (view !== 'table') this.writeActive(null);
  }

  protected viewLabel(view: NxsTrashListView): string {
    return this.translate.instant(`satori-components.trash-list.view.${view}`);
  }

  protected viewIcon(view: NxsTrashListView): string {
    return view === 'grid' ? 'grid_view' : 'bullet_list';
  }

  protected onSortChange(sort: NxsDocumentListSort | null): void {
    this.sort.set(sort ?? DEFAULT_SORT);
  }

  protected onSortKey(key: string): void {
    this.sort.update((sort) => ({ key, direction: sort.direction }));
  }

  protected toggleDirection(): void {
    this.sort.update((sort) => ({
      key: sort.key,
      direction: sort.direction === 'asc' ? 'desc' : 'asc',
    }));
  }

  protected goToPage(index: number): void {
    this.pageIndex.set(index);
  }

  protected applyColumns(keys: readonly string[]): void {
    this.visibleColumns.set(keys);
    this.pickerOpen.set(false);
  }

  protected open(doc: NuxeoDocument): void {
    this.openHandler()?.(doc);
  }

  protected title(doc: NuxeoDocument): string {
    return nxsVisibleText(doc.title) || doc.path || doc.uid;
  }

  protected icon(doc: NuxeoDocument): string {
    return docTypeIcon(doc.type);
  }

  protected isSelected(uid: string): boolean {
    return this.selected().has(uid);
  }

  protected setSelected(uid: string, on: boolean): void {
    const ids = this.selectedIds();
    if (!on) this.writeSelection(ids.filter((id) => id !== uid));
    else if (!ids.includes(uid)) this.writeSelection([...ids, uid]);
  }

  /** Writes the selection, and tells `selectionHandler`, only when it changes. */
  protected writeSelection(ids: readonly string[]): void {
    const current = this.selectedIds();
    if (current.length === ids.length && current.every((id, index) => id === ids[index])) return;
    this.selectedIds.set(ids);
    this.selectionHandler()?.(ids);
  }

  /** Writes the active row, and tells `activeHandler`, only when it changes. */
  protected writeActive(id: string | null): void {
    if (this.activeId() === id) return;
    this.activeId.set(id);
    this.activeHandler()?.(id);
  }

  protected allSelected(): boolean {
    const docs = this.documents();
    return docs.length > 0 && docs.every((doc) => this.selected().has(doc.uid));
  }

  /** Checks or unchecks this page's rows; what is selected on other pages stays as it is. */
  protected toggleAll(on: boolean): void {
    const page = new Set(this.documents().map((doc) => doc.uid));
    const ids = this.selectedIds();
    this.writeSelection(
      on
        ? [...ids, ...[...page].filter((id) => !ids.includes(id))]
        : ids.filter((id) => !page.has(id)),
    );
  }

  /**
   * Whether the list shows its own selection message: it does in the table view, once there is more
   * than one page. The grid and list views have no document list, so this bar keeps the count.
   */
  protected readonly listShowsMessage = computed(
    () =>
      this.view() === 'table' &&
      (this.pageIndex() > 0 || this.hasNextPage() || this.totalSize() > this.size()),
  );

  protected clearSelection(): void {
    this.writeSelection([]);
  }

  protected onRowAction({ action, document }: NxsDocumentListRowAction): void {
    if (action.id === RESTORE) this.restore([document]);
    else if (action.id === PURGE) this.purge([document]);
  }

  protected restoreSelected(): void {
    this.restore(this.selectedDocuments());
  }

  protected purgeSelected(): void {
    this.purge(this.selectedDocuments());
  }

  /** Puts the documents back where they were deleted from. */
  protected restore(docs: readonly NuxeoDocument[]): void {
    const ready = docs.filter((doc) => !this.busy().has(doc.uid));
    if (ready.length === 0) return;
    // Where each was, and on which page of which search, so an Undo can put it back in the same
    // place while that page is still the one on screen.
    const positions = new Map(this.documents().map((doc, index) => [doc.uid, index]));
    const origin = this.request();
    this.run(ready, (doc) => this.trash.restoreDocument(doc.uid)).subscribe((outcome) => {
      const undo: NxsToastAction | undefined =
        outcome.failed.length === 0
          ? {
              label: this.translate.instant('satori-components.trash-list.undo'),
              run: () => this.undoRestore(outcome.done, positions, origin),
            }
          : undefined;
      this.announce(outcome, 'restored', 'restore-failed', { undo });
    });
  }

  /**
   * Undo for a restore: moves the documents back to the trash with `Document.Trash`. While the page
   * the restore ran on is still the one on screen (same search, order, page and size), the ones that
   * were on it go back where they were; the rest, checked on other pages, are left to the refresh.
   * After a new search or another page nothing is put in by hand: the refresh shows what that page
   * has. One that fails stays restored, and says so.
   */
  private undoRestore(
    docs: readonly NuxeoDocument[],
    positions: ReadonlyMap<string, number>,
    origin: unknown,
  ): void {
    this.run(docs, (doc) => this.trash.moveToTrash(doc.uid)).subscribe(({ done, failed }) => {
      const samePage = this.request() === origin;
      const back = samePage
        ? done
            .filter((doc) => positions.has(doc.uid))
            .sort((a, b) => (positions.get(a.uid) ?? 0) - (positions.get(b.uid) ?? 0))
        : [];
      const until = Date.now() + HANDLED_TTL_MS;
      for (const doc of done) this.handled.delete(doc.uid);
      // Only what is put back is waited for: a refresh is not held for one this page cannot list.
      for (const doc of back) this.returning.set(doc.uid, until);
      if (back.length > 0) {
        const next = [...this.documents()];
        let added = 0;
        for (const doc of back) {
          if (next.some((shown) => shown.uid === doc.uid)) continue;
          next.splice(Math.min(positions.get(doc.uid) ?? 0, next.length), 0, doc);
          added += 1;
        }
        this.documents.set(next);
        if (this.totalSize() >= 0) this.totalSize.update((total) => total + added);
        this.report();
        this.settleAttempts = SETTLE_ATTEMPTS;
      }
      if (done.length > 0) this.reload$.next(true);
      if (failed.length > 0) {
        const total = done.length + failed.length;
        this.toast.error(
          this.translate.instant(
            `satori-components.trash-list.undo-failed-${total === 1 ? 'one' : 'many'}`,
            { title: this.title(failed[0]), count: total, failed: failed.length },
          ),
        );
      }
    });
  }

  /** Deletes the documents for good, once the user confirms. */
  protected purge(docs: readonly NuxeoDocument[]): void {
    const ready = docs.filter((doc) => !this.busy().has(doc.uid));
    if (ready.length === 0) return;
    const one = ready.length === 1;
    const data: NxsConfirmDialogData = {
      title: this.translate.instant('satori-components.trash-list.confirm-purge-title'),
      message: one
        ? this.translate.instant('satori-components.trash-list.confirm-purge-one', {
            title: this.title(ready[0]),
          })
        : this.translate.instant('satori-components.trash-list.confirm-purge-many', {
            count: ready.length,
          }),
      confirmLabel: this.translate.instant('satori-components.trash-list.purge'),
      // UX guide, Components, "Expired Records dialogs", Delete permanently: the Trash's own is not
      // designed, so it takes that one's tick and error-filled button. 480px wide, as the guide's.
      acknowledgement: this.translate.instant('satori-components.trash-list.purge-acknowledge'),
      destructive: true,
    };
    this.dialog
      .open<NxsConfirmDialogComponent, NxsConfirmDialogData, true | undefined>(
        NxsConfirmDialogComponent,
        { data, width: '480px' },
      )
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        switchMap(() => this.run(ready, (doc) => this.trash.permanentlyDelete(doc.uid))),
        takeUntilDestroyed(this.destroyRef),
      )
      // The guide's snackbar, as Restore's, but with no Undo: nothing can bring the documents back.
      .subscribe((outcome) => this.announce(outcome, 'purged', 'purge-failed', { plain: true }));
  }

  /** Writes the page on screen as CSV, with the columns shown, and downloads it. */
  protected exportCsv(): void {
    const columns = this.columns();
    const rows = [
      columns.map((column) => column.label),
      ...this.documents().map((doc) => columns.map((column) => this.cellText(doc, column.key))),
    ];
    nxsDownloadCsv('trash.csv', nxsCsvText(rows), this.document);
  }

  protected cellText(doc: NuxeoDocument, key: string): string {
    const properties = doc.properties ?? {};
    const read = (name: string): string => {
      const value = properties[name];
      return typeof value === 'string' ? value : '';
    };
    switch (key) {
      case 'title':
        return this.title(doc);
      case 'type':
        return doc.type ?? '';
      case 'modified':
        return read('dc:modified');
      case 'size': {
        const content = properties['file:content'];
        const length =
          typeof content === 'object' && content !== null
            ? Number((content as { length?: unknown }).length)
            : NaN;
        return fileSizeText(length);
      }
      case 'lastContributor':
        return read('dc:lastContributor');
      case 'created':
        return read('dc:created');
      case 'author':
        return read('dc:creator');
      default:
        return '';
    }
  }

  /**
   * The documents with these ids that the list has shown, on this page or an earlier one: the
   * selection reaches across pages (NXSAT-865), so the header's actions must too.
   */
  private documentsWithIds(ids: readonly string[]): NuxeoDocument[] {
    return [...new Set(ids)]
      .map((id) => this.seen.get(id))
      .filter((doc): doc is NuxeoDocument => doc !== undefined);
  }

  private selectedDocuments(): NuxeoDocument[] {
    return this.selectedIds()
      .map((id) => this.seen.get(id))
      .filter((doc): doc is NuxeoDocument => doc !== undefined);
  }

  /** Runs `step` for every document at once and reports which succeeded, never failing itself. */
  private run(
    docs: readonly NuxeoDocument[],
    step: (doc: NuxeoDocument) => Observable<unknown>,
  ): Observable<Outcome> {
    const ids = docs.map((doc) => doc.uid);
    this.busy.update((busy) => new Set([...busy, ...ids]));
    // At most BULK_CONCURRENCY requests in flight: a selection across pages can be thousands, and
    // one request each, all at once, would queue them in the browser. Each result keeps its own
    // success or failure, in the order of `docs`.
    return from(docs.map((doc, index) => ({ doc, index }))).pipe(
      mergeMap(
        ({ doc, index }) =>
          step(doc).pipe(
            map(() => ({ index, ok: true })),
            catchError(() => of({ index, ok: false })),
          ),
        BULK_CONCURRENCY,
      ),
      toArray(),
      map((results) => {
        const ok = new Set(results.filter((result) => result.ok).map((result) => result.index));
        return {
          done: docs.filter((_, index) => ok.has(index)),
          failed: docs.filter((_, index) => !ok.has(index)),
        };
      }),
      finalize(() =>
        this.busy.update((busy) => new Set([...busy].filter((id) => !ids.includes(id)))),
      ),
      takeUntilDestroyed(this.destroyRef),
    );
  }

  /**
   * Says how an action went. With `undo`, or `plain`, the message is the UX guide's snackbar
   * (Components, "Snackbar"): no Dismiss button, closing itself after `NXS_UNDO_TOAST_DURATION`, and
   * an Undo text button when there is an `undo`.
   */
  private announce(
    outcome: Outcome,
    done: string,
    failed: string,
    { undo, plain = false }: { undo?: NxsToastAction; plain?: boolean } = {},
  ): void {
    const total = outcome.done.length + outcome.failed.length;
    const key = (base: string) =>
      `satori-components.trash-list.${base}-${total === 1 ? 'one' : 'many'}`;
    const removed = new Set(outcome.done.map((doc) => doc.uid));
    this.writeSelection(this.selectedIds().filter((id) => !removed.has(id)));
    if (outcome.failed.length === 0) {
      const message = this.translate.instant(key(done), {
        title: this.title(outcome.done[0]),
        count: total,
      });
      if (undo) this.toast.show(message, { action: undo, dismissible: false });
      else if (plain) this.toast.show(message, { dismissible: false });
      else this.toast.show(message);
    } else {
      this.toast.error(
        this.translate.instant(key(failed), {
          title: this.title(outcome.failed[0]),
          count: total,
          failed: outcome.failed.length,
        }),
      );
    }
    if (outcome.done.length > 0) this.remove(removed);
  }

  /**
   * Takes restored and deleted documents off the page at once, then fetches the page again without
   * the loader, so later documents move up and the pager stays right. The search reads the index,
   * which still lists them as trashed for a moment, so they stay hidden from this list's searches
   * for a while, and a page they leave empty is fetched again a few times as the index catches up.
   * If that refresh fails, what is shown stays and a toast offers to retry.
   */
  private remove(uids: ReadonlySet<string>): void {
    const until = Date.now() + HANDLED_TTL_MS;
    for (const uid of uids) this.handled.set(uid, until);
    const before = this.documents().length;
    this.documents.update((docs) => docs.filter((doc) => !uids.has(doc.uid)));
    const gone = before - this.documents().length;
    if (this.totalSize() >= 0) this.totalSize.update((total) => Math.max(0, total - gone));
    this.report();
    this.settleAttempts = SETTLE_ATTEMPTS;
    this.reload$.next(true);
  }

  /** The documents an Undo put back that the index may not list yet; forgets the ones whose time is up. */
  private stillReturning(): ReadonlySet<string> {
    const now = Date.now();
    for (const [uid, until] of this.returning) if (until <= now) this.returning.delete(uid);
    return new Set(this.returning.keys());
  }

  /** The handled documents still to hide; forgets the ones whose time is up. */
  private stillHandled(): ReadonlySet<string> {
    const now = Date.now();
    for (const [uid, until] of this.handled) if (until <= now) this.handled.delete(uid);
    return new Set(this.handled.keys());
  }

  private report(): void {
    const loading = this.loading();
    this.resultsHandler()?.({
      loading,
      documents: loading ? [] : this.documents(),
      totalSize: this.totalSize(),
    });
  }
}
