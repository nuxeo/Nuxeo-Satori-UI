import {
  NXS_PRIMITIVE_IDS,
  NxsCommentsComponent,
  NxsDetailsPanelComponent,
  NxsDocumentListComponent,
  NxsDocumentToolbarComponent,
  NxsEmptyStateComponent,
  NxsRichTooltipComponent,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  NxsToastService,
  NxsPropertiesPanelComponent,
  nxsVersionLabel,
  provideNxsToast,
  type NxsBreadcrumbItem,
  type NxsColumnFilterOption,
  type NxsColumnFilterValue,
  type NxsPickableColumn,
  type NxsDetailsPanelTab,
  type NxsDocumentListColumn,
  type NxsDocumentListSort,
  type NxsErrorStatus,
  type NxsToolbarAction,
  nxsHeaderActionEntries,
} from '@nuxeo/satori-platform/components';

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  LOCALE_ID,
  ElementRef,
  effect,
  inject,
  signal,
  computed,
  untracked,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  debounceTime,
  EMPTY,
  expand,
  finalize,
  from,
  map,
  Observable,
  of,
  reduce,
  Subject,
  switchMap,
  type Subscription,
  throwError,
  toArray,
} from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';

import {
  NuxeoDocument,
  BrowseService,
  CollectionService,
  DirectoryService,
  DocumentChanges,
  UserService,
  browseFolderFiltersActive,
  type BrowseFolderFilters,
  DocumentDetailService,
  avatarColor,
  canWriteDocument,
  canRemoveDocument,
  canShowWriteDocumentAction,
  canShowRemoveDocumentAction,
  hasDocumentPermissionsEnricher,
  PERMISSION_DENIED_KEY,
  isPermissionDeniedError,
  addClipboardDocs,
  readClipboardDocs,
  removeClipboardDoc,
  watchClipboard,
  type ClipboardDoc,
  CURRENT_USERNAME,
  ADMIN_ACCESS_CHECKS,
  shouldShowUserWorkspaceBreadcrumbs,
  BrowseContextService,
  decodeNuxeoPathSegment,
  PageSizeService,
  SelectionService,
  isFolderishDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  ShareDialogComponent,
  ShareDialogData,
  DocumentActionsService,
  ExportService,
  EditCollectionDialogComponent,
  EditCollectionDialogData,
  CollectionDetailsComponent,
  PageIntroComponent,
  SelectionClearComponent,
  bindPageHeader,
  DocumentOpener,
} from '@nuxeo/satori-platform/ui';
import {
  AppExtensionsService,
  COLLECTION_ACTIONS,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionOutletComponent,
  ExtensionRuleContextService,
  descriptorLabel,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  AddItemsDialogComponent,
  type AddItemsDialogData,
} from '../add-items-dialog/add-items-dialog';
import { CollectionTitleComponent } from '../collection-title/collection-title';
import { formatFileSize, itemsText, updatedText, whenText } from '../collection-format';
import {
  DEFAULT_MEMBER_COLUMN_KEYS,
  MEMBER_COLUMN_KEYS,
  REQUIRED_MEMBER_COLUMN_KEYS,
  loadMemberFilterOptions,
  memberColumnLabels,
  memberFilterDefinitions,
  memberFiltersOf,
} from './collection-member-columns';
import { sharedWith } from '../collection-shared';
import { confirmCollectionDelete } from '../collection-delete';

/**
 * The property each member column sorts by on the server: the columns that can be, each of which
 * Nuxeo Web UI's collection view also sorts, and `default_content_collection` was checked to accept.
 * Size has no such property, so it does not sort.
 */
/** How long a changed filter waits before the members are read again. */
const FILTER_DEBOUNCE_MS = 250;
/** The most members "Select all items" takes from a collection in one go. */
const SELECT_ALL_LIMIT = 1000;
/** The most pages "Select all items" will read, so a part of a collection is never taken for all. */
const SELECT_ALL_PAGES_MAX = 20;

const MEMBER_SORT_FIELDS: Readonly<Record<string, string>> = {
  title: 'dc:title',
  modified: 'dc:modified',
};

/** The actions that change the collection, which wait while another is in flight. */
const BUSY_GATED: ReadonlySet<string> = new Set([
  COLLECTION_ACTIONS.edit,
  COLLECTION_ACTIONS.notify,
  COLLECTION_ACTIONS.lock,
  COLLECTION_ACTIONS.delete,
]);

/** Where each of the page's actions sits in the action bar: a divider separates the groups. */
const COLLECTION_ACTION_GROUPS: Readonly<Record<string, string>> = {
  [COLLECTION_ACTIONS.edit]: 'row',
  [COLLECTION_ACTIONS.notify]: 'row',
  [COLLECTION_ACTIONS.details]: 'panel',
  [COLLECTION_ACTIONS.permissions]: 'manage',
  [COLLECTION_ACTIONS.history]: 'manage',
  [COLLECTION_ACTIONS.lock]: 'manage',
  [COLLECTION_ACTIONS.export]: 'manage',
  [COLLECTION_ACTIONS.delete]: 'danger',
};

@Component({
  selector: 'lib-collection-detail',
  standalone: true,
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  imports: [
    CollectionDetailsComponent,
    CollectionTitleComponent,
    ExtensionOutletComponent,
    NxsCommentsComponent,
    NxsDetailsPanelComponent,
    NxsDocumentListComponent,
    NxsDocumentToolbarComponent,
    NxsEmptyStateComponent,
    NxsPropertiesPanelComponent,
    NxsRichTooltipComponent,
    PageIntroComponent,
    SelectionClearComponent,
    TranslatePipe,
    MatIconModule,
    MatButtonModule,
  ],
  templateUrl: './collection-detail.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './collection-detail.scss',
})
export class CollectionDetailComponent {
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LOCALE_ID);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly opener = inject(DocumentOpener);
  private readonly documentChanges = inject(DocumentChanges);
  private readonly collectionService = inject(CollectionService);
  private readonly browseService = inject(BrowseService);
  private readonly directoryService = inject(DirectoryService);
  private readonly userService = inject(UserService);
  private readonly detailService = inject(DocumentDetailService);
  private readonly toast = inject(NxsToastService);
  private readonly exports = inject(ExportService);
  private readonly documentActions = inject(DocumentActionsService);
  private readonly selection = inject(SelectionService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly currentUsername = inject(CURRENT_USERNAME);
  private readonly adminAccess = inject(ADMIN_ACCESS_CHECKS);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The title the page puts in the app header: back arrow, name, pencil. */
  private readonly headerTitle = viewChild<TemplateRef<unknown>>('headerTitle');
  /** The page's actions, drawn in the app header while the page is on screen. */
  private readonly headerActions = viewChild<TemplateRef<unknown>>('headerActions');

  readonly collection = signal<NuxeoDocument | null>(null);
  /**
   * Whether the collection itself resolved, kept separate from `collection` because a null
   * document has three different meanings — still loading, gone, and unreachable — and the page
   * must not offer actions in the last two. Before this existed, a failed load left `collection`
   * at null and the template's `collection()?.title ?? 'Collection'` rendered the full surface,
   * tabs and actions included, for a collection that did not exist.
   */
  readonly loadState = signal<'loading' | 'loaded' | 'not-found' | 'error'>('loading');
  readonly members = signal<NuxeoDocument[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Which error state `error` shows: the status of the member request that failed. */
  readonly errorStatus = signal<NxsErrorStatus>(500);
  readonly totalSize = signal(0);
  /**
   * How many members the collection has with no filter on, from the last unfiltered read. A
   * filtered `totalSize` counts only what matched, which is not what the subtitle or the "hidden
   * members" note is about.
   */
  private readonly collectionTotal = signal(0);
  /**
   * True while another page or a changed filter is on its way: the rows on screen stay, dimmed,
   * instead of the whole table giving way to the loader.
   */
  readonly refreshing = signal(false);
  private readonly pageSizes = inject(PageSizeService);
  /** The page size every list shares: a size chosen on another list is the size here. */
  readonly memberPageSize = this.pageSizes.size;
  readonly memberPageSizes = this.pageSizes.options;
  readonly memberPageIndex = signal(0);
  readonly membersHaveNextPage = signal(false);
  readonly memberSort = signal<NxsDocumentListSort | null>(null);
  /** The active language as a signal, so the column names follow a language change. */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );
  /**
   * The column filters as the list holds them, by filter key. They belong to the collection on
   * screen: another collection starts without any.
   */
  readonly columnFilters = signal<Readonly<Record<string, NxsColumnFilterValue>>>({});
  /** The columns shown, in the list's order; Name is always among them. */
  readonly visibleMemberColumns = signal<readonly string[]>(DEFAULT_MEMBER_COLUMN_KEYS);
  readonly requiredMemberColumns = REQUIRED_MEMBER_COLUMN_KEYS;
  readonly defaultMemberColumns = DEFAULT_MEMBER_COLUMN_KEYS;

  /**
   * The filter key the members on screen were read with. A changed key is a real change; the
   * `Date` objects behind a range are new instances on every recompute, so the filter object
   * itself cannot tell.
   */
  private loadedFilterKey = JSON.stringify({});
  private readonly filterChanges$ = new Subject<void>();
  private readonly reloadWhenFiltersChange = effect(() => {
    const key = this.filterKey();
    untracked(() => {
      if (this.loadedFilterKey === key) return;
      this.loadedFilterKey = key;
      // Marked now, not when the debounced read starts: for that quarter second the list still holds
      // the last answer, and clearing a filter that matched nothing must not read as an empty
      // collection meanwhile.
      this.refreshing.set(true);
      // An answer for the last filter is already stale, and it would land inside the debounce: a
      // zero-match one would write its empty page and clear `refreshing`, and the page would read as
      // an empty collection for the moment before the next read starts.
      this.memberGeneration += 1;
      this.filterChanges$.next();
    });
  });

  /** The filters as the server takes them, and as one comparable string. */
  private readonly currentFilters = computed(() => memberFiltersOf(this.columnFilters()));
  private readonly filterKey = computed(() => JSON.stringify(this.columnFilters()));
  readonly filtersActive = computed(() => browseFolderFiltersActive(this.currentFilters()));

  /** Each column's name in the active language; Name, Modified and Size keep this page's own words. */
  private readonly columnLabels = computed(() => {
    this.currentLang();
    const labels = new Map(memberColumnLabels((key) => this.translate.instant(key)));
    labels.set('title', this.translate.instant('collections.collection-detail.column-name'));
    labels.set('modified', this.translate.instant('collections.collection-detail.modified'));
    labels.set('size', this.translate.instant('collections.collection-detail.column-size'));
    return labels;
  });

  /** The member columns, as the list takes them: translated, each with the filters its header offers. */
  readonly memberColumns = computed<readonly NxsDocumentListColumn[]>(() => {
    const labels = this.columnLabels();
    const visible = this.visibleMemberColumns();
    const definitions = memberFilterDefinitions(
      (field) => labels.get(field) ?? field,
      (key) => this.translate.instant(`collections.collection-detail.${key}`),
    );
    return MEMBER_COLUMN_KEYS.filter((key) => visible.includes(key)).map((key) => ({
      key,
      label: labels.get(key) ?? key,
      sortable: false,
      filters: definitions[key],
    }));
  });

  /** Every column as the picker offers it. */
  readonly memberPickerColumns = computed<readonly NxsPickableColumn[]>(() => {
    const labels = this.columnLabels();
    const visible = this.visibleMemberColumns();
    return MEMBER_COLUMN_KEYS.map((key) => ({
      key,
      label: labels.get(key) ?? key,
      visible: visible.includes(key),
    }));
  });

  /** The user applied a set of columns in the picker. */
  onColumnsApplied(keys: readonly string[]): void {
    this.visibleMemberColumns.set(
      MEMBER_COLUMN_KEYS.filter(
        (key) => keys.includes(key) || REQUIRED_MEMBER_COLUMN_KEYS.includes(key),
      ),
    );
  }

  /** What a checkbox-list filter offers, read when its box opens. */
  readonly loadFilterOptions = (key: string): Observable<readonly NxsColumnFilterOption[]> =>
    loadMemberFilterOptions(key, {
      browse: this.browseService,
      users: this.userService,
      directory: this.directoryService,
      collectionPath: this.collection()?.path ?? '',
      lang: this.currentLang(),
      text: (name) => this.translate.instant(`collections.collection-detail.${name}`),
      listText: (name) => this.translate.instant(`satori-components.document-list.${name}`),
    });
  /** Request token for the members load — see `loadMembers`. */
  private memberGeneration = 0;
  /**
   * Request token for the collection read and its fallback. Without it a read for a collection
   * navigated away from could land later and install its lock state, and `toggleLock()` would then
   * send the wrong operation to the collection now on screen.
   */
  private collectionGeneration = 0;
  /** Tokens of the latest Undo of a lock and of a follow, kept apart from the requests above. */
  private lockUndo = 0;
  private subscribeUndo = 0;
  /** Token of the follow request that owns `actionInProgress`; navigation invalidates it. */
  private subscribeRequest = 0;
  /** Token of the details save that owns `savingDetails`; navigation invalidates it. */
  private detailsSave = 0;
  /** Token of the lock request that owns `actionInProgress`; navigation invalidates it. */
  private lockRequest = 0;

  readonly isLocked = signal(false);
  readonly lockOwner = signal<string | null>(null);
  readonly lockCreated = signal<string | null>(null);
  readonly isSubscribed = signal(false);
  readonly actionInProgress = signal<string | null>(null);
  readonly clipboardDocs = signal<ClipboardDoc[]>(readClipboardDocs());

  private collectionUid = '';
  /** The uid the route asks for, as a signal, for what must follow it. */
  protected readonly requestedUid = signal('');
  /**
   * Whether the details panel may be drawn: the collection held is the one the route asks for. While
   * another collection loads it is still the previous one, which must not be editable; a refresh of
   * the same collection keeps it, so an unsaved draft survives adding or removing members.
   */
  protected readonly detailsReady = computed(
    () => this.collection()?.uid === this.requestedUid() && this.requestedUid() !== '',
  );
  private readonly extensions = inject(AppExtensionsService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  private readonly ruleContext = inject(ExtensionRuleContextService);

  private breadcrumbPathCache: string | null = null;
  private breadcrumbItemsCache: NxsBreadcrumbItem[] = [];
  /** Rendered by ID, so the product shows Satori's and a host without it the built-in one. */
  readonly breadcrumbsId = NXS_PRIMITIVE_IDS.breadcrumbs;
  /** A member's avatar, by ID likewise. */
  readonly avatarId = NXS_PRIMITIVE_IDS.avatar;
  /** Rendered by ID, so the product shows Satori's status tag and a host without it the built-in one. */
  readonly statusTagId = NXS_PRIMITIVE_IDS.statusTag;
  /** The empty collection's state, by ID likewise: Satori's draws the illustration. */
  readonly emptyStateId = NXS_PRIMITIVE_IDS.emptyState;
  protected readonly emptyInputs = computed(() => {
    this.currentLang();
    return {
      heading: this.translate.instant('collections.collection-detail.this-collection-is-empty'),
      message: this.translate.instant(
        'collections.collection-detail.this-collection-is-empty-body',
      ),
      icon: 'bookmark',
    };
  });

  readonly isInClipboard = computed(() =>
    this.clipboardDocs().some((d) => d.uid === this.collectionUid),
  );

  /** Rendered by ID, so the product shows Satori's action bar and a host without it the built-in one. */
  readonly actionBarId = NXS_PRIMITIVE_IDS.actionBar;
  /** What the action bar rendered by ID calls in place of `(selected)`. */
  readonly toolbarActionHandler = (entry: NxsToolbarAction): void => this.runToolbarEntry(entry);

  readonly canEditCollection = computed(() => canShowWriteDocumentAction(this.collection()));
  readonly canDeleteCollection = computed(() => canShowRemoveDocumentAction(this.collection()));
  /**
   * Write holders may lock; anyone who can read a locked collection sees that it is, and by whom.
   * Nuxeo's default lock policy takes Write on a locked document away from everyone but its owner
   * and administrators, so `canEditCollection` also decides who may unlock. Never offered on a
   * version, an immutable document or the repository root, as in Web UI.
   */
  readonly showsLockAction = computed(() => {
    // Until the current read lands, `collection()` still holds the previous document.
    if (this.loadState() !== 'loaded') return false;
    const col = this.collection();
    if (col?.facets?.includes('Immutable') || col?.type === 'Root') return false;
    return this.isLocked() || this.canEditCollection();
  });

  private readonly browseContext = inject(BrowseContextService);

  readonly breadcrumbItems = computed<NxsBreadcrumbItem[]>(() => {
    const col = this.collection();
    if (!col?.path) return [];

    if (col.path === this.breadcrumbPathCache) {
      return this.breadcrumbItemsCache;
    }

    const segments = col.path.split('/').filter(Boolean);
    segments.pop();
    this.breadcrumbPathCache = col.path;
    let accumulated = '/browse';
    this.breadcrumbItemsCache = segments.map((s) => {
      accumulated += `/${s}`;
      return { label: decodeNuxeoPathSegment(s), routerLink: accumulated };
    });
    return this.breadcrumbItemsCache;
  });

  readonly showBreadcrumbs = computed(() => {
    const col = this.collection();
    if (!col?.path) return false;
    return shouldShowUserWorkspaceBreadcrumbs(
      col.path,
      this.currentUsername(),
      this.adminAccess.isAdministrator(),
    );
  });

  /** The last tree-refresh count seen: a change means something outside this page changed documents. */
  private lastTreeRefresh = this.browseContext.treeRefreshTick();

  constructor() {
    // The details panel reads the ticked file in full while it is open, and drops it when none is
    // ticked. A read that fails leaves the panel with nothing to show for that file, not the previous
    // one's properties; switchMap drops a read a newer tick has overtaken.
    // A change to the shown file elsewhere (an edit or rename in the full-screen viewer) reads it
    // again: its uid stays the same, so the tick is what tells this stream.
    toObservable(
      computed(() =>
        this.detailsOpen()
          ? { uid: this.detailsMember()?.uid ?? null, tick: this.detailsRefresh() }
          : { uid: null, tick: 0 },
      ),
    )
      .pipe(
        switchMap(({ uid }) => {
          // The previous file's properties never stand for another file, but the same file's stay
          // up while they are read again, so a refresh does not flash an empty panel.
          if (this.detailsFile()?.uid !== uid) this.detailsFile.set(null);
          if (!uid) return of(null);
          return this.detailService.getFullDocument(uid).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((doc) => this.detailsFile.set(doc));
    // The viewer over this page, another page or another tab can change the clipboard: Add to
    // clipboard on the header shows, and writes, what is on it now.
    this.destroyRef.onDestroy(watchClipboard(() => this.clipboardDocs.set(readClipboardDocs())));
    // A member changed by an action elsewhere — the full-screen viewer opened from this list, most
    // often: the members are read again, so a new name, or a member gone to the trash, shows here.
    // Any member seen, not only this page's: the selection reaches across pages, and what Remove
    // and Undo act on is the retained copy, which must not keep a trashed member or an old name.
    this.documentChanges.changes.pipe(takeUntilDestroyed()).subscribe((change) => {
      const cache = this.memberCache();
      if (!cache.has(change.uid) && !this.members().some((m) => m.uid === change.uid)) return;
      if (this.detailsMember()?.uid === change.uid) this.detailsRefresh.update((n) => n + 1);
      if (change.kind === 'removed') {
        this.cachedMemberReads.get(change.uid)?.unsubscribe();
        this.memberCache.update((members) => {
          const next = new Map(members);
          next.delete(change.uid);
          return next;
        });
      } else if (cache.has(change.uid)) {
        // Read on its own as well as with the page below: a rename can sort it off this page, and
        // then the page read does not bring it back. Its held copy is what Export names the file
        // after and where Open original location goes, so it must follow a rename or a move.
        this.rereadCachedMember(change.uid);
      }
      this.loadMembers();
    });
    // The app's selection bar acts on the members ticked here (Delete, for one), and tells the app
    // it has by asking for a refresh. Members deleted that way, and the count, are read again. A
    // refresh that comes with leaving the page (the collection was trashed) is not.
    effect(() => {
      const tick = this.browseContext.treeRefreshTick();
      untracked(() => {
        if (tick === this.lastTreeRefresh) return;
        this.lastTreeRefresh = tick;
        if (!this.collectionUid || this.router.getCurrentNavigation()) return;
        this.loadMembers();
      });
    });
    // The title and the actions go in the app header while this page is on screen, and the header
    // goes back to the section's name when it leaves, or when the collection did not load.
    bindPageHeader({
      title: this.headerTitle,
      actions: this.headerActions,
      // Clear selection is in the intro row and the item actions are in the header, so the shell's
      // selection bar stays out while this page is on screen.
      ownsSelection: true,
    });
    // Publishes which page the selection is on, so a registered action's rule can be about it
    // ("only in a collection") without the page knowing the action.
    const ruleContext = this.ruleContext;
    this.registerHandlers();
    // The collection in focus, for the rules and handlers of its actions, as a document page does.
    effect(() => ruleContext.document.set(this.collection()));
    this.destroyRef.onDestroy(() => ruleContext.document.set(null));
    ruleContext.flags.update((flags) => ({ ...flags, 'page.collection': true }));
    this.destroyRef.onDestroy(() =>
      ruleContext.flags.update(({ 'page.collection': _gone, ...rest }) => rest),
    );

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.releaseLockRequest();
      this.detailsSave += 1;
      this.savingDetails.set(false);
      this.collectionUid = params.get('uid') ?? '';
      this.requestedUid.set(this.collectionUid);
      this.selection.clear();
      this.editingDetails.set(false);
      this.detailsSaved.set(false);
      this.memberCache.set(new Map());
      this.memberPageIndex.set(0);
      // Filters belong to the collection on screen. The key is reset with them, so clearing is not
      // seen as a change that asks for the same page again.
      this.loadedFilterKey = JSON.stringify({});
      this.columnFilters.set({});
      if (this.collectionUid) {
        this.loadCollection();
        this.loadMembers();
        this.loadOtherNames(this.collectionUid);
      }
    });

    // A changed filter reads the members again from their first page: page three of one filter is
    // not page three of the next. Debounced, so typing in the name filter is one request, not one
    // per key; the loader's `memberGeneration` makes a superseded answer harmless.
    this.filterChanges$
      .pipe(debounceTime(FILTER_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe(() => {
        this.memberPageIndex.set(0);
        // What was ticked may not be among the members now shown.
        this.selection.clear();
        this.loadMembers(true);
      });
  }

  /** Retry after a transport or permission failure. Not offered for `not-found`, which retrying cannot change. */
  retryLoad(): void {
    this.loadCollection();
  }

  /** Edit: the details panel, open, with its fields ready. */
  private openDetailsForEdit(): void {
    this.detailsSaved.set(false);
    this.detailsOpen.set(true);
    this.editingDetails.set(true);
  }

  /** Writes the Dublin Core fields the panel gives, and says how it went through the panel. */
  saveDetails(properties: Record<string, unknown>): void {
    const doc = this.collection();
    // Not while another collection loads: `collection()` is still the previous one until it lands.
    // A refresh of this same collection does not stop it.
    if (!doc || this.savingDetails() || doc.uid !== this.collectionUid) return;
    const uid = doc.uid;
    const save = ++this.detailsSave;
    this.savingDetails.set(true);
    this.collectionService
      .updateProperties(uid, properties)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          // Navigating away invalidates the save, so A, then B, then back to A cannot take an
          // answer meant for the first visit.
          if (save !== this.detailsSave) return;
          this.savingDetails.set(false);
          if (uid !== this.collectionUid) return;
          this.collection.update((current) =>
            current
              ? {
                  ...current,
                  properties: { ...current.properties, ...properties, ...updated.properties },
                }
              : current,
          );
          this.editingDetails.set(false);
          this.detailsSaved.set(true);
          // A read begun before the write (adding or removing files) must not land over it, and
          // show the collection as it was before the save. Starting a newer one invalidates it and,
          // unlike discarding it, still ends in `loaded` with the lock state read back.
          if (this.loadState() === 'loading') this.loadCollection();
        },
        error: (err: unknown) => {
          if (save !== this.detailsSave) return;
          this.savingDetails.set(false);
          this.toast.error(
            isPermissionDeniedError(err)
              ? this.translate.instant(PERMISSION_DENIED_KEY)
              : this.translate.instant('collections.collection-detail.details-save-failed', {
                  name: doc.title,
                }),
          );
        },
      });
  }

  /** Permissions or History: a full screen of this collection, Back returning here. */
  private openScreen(screen: 'permissions' | 'history'): void {
    if (this.collectionUid)
      void this.router.navigateByUrl(`/collections/${this.collectionUid}/${screen}`);
  }

  goToCollections(): void {
    void this.router.navigateByUrl('/collections');
  }

  private loadCollection(): void {
    const generation = ++this.collectionGeneration;
    const requestedUid = this.collectionUid;
    const isCurrent = (): boolean =>
      generation === this.collectionGeneration && requestedUid === this.collectionUid;
    this.loadState.set('loading');
    this.isLocked.set(false);
    this.lockOwner.set(null);
    this.lockCreated.set(null);
    this.detailService
      .getFullDocument(requestedUid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (!isCurrent()) return;
          this.collection.set(doc);
          this.loadState.set('loaded');
          this.syncActionStates(doc);
        },
        error: () => {
          if (!isCurrent()) return;
          this.collectionService
            .getById(requestedUid)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (doc) => {
                if (!isCurrent()) return;
                this.collection.set(doc);
                this.loadState.set('loaded');
                this.syncActionStates(doc);
              },
              // Both reads failed. A 404 means the collection is genuinely absent — a mistyped,
              // stale or deleted link — and is reported as such; anything else is a transport or
              // permission failure the user can retry, and saying "does not exist" there would be
              // a guess. Either way the page must stop pretending it loaded something.
              error: (err: unknown) => {
                if (!isCurrent()) return;
                this.collection.set(null);
                this.loadState.set(
                  (err as { status?: number } | null)?.status === 404 ? 'not-found' : 'error',
                );
              },
            });
        },
      });
  }

  private syncActionStates(doc: NuxeoDocument): void {
    this.isLocked.set(!!(doc.lockOwner || doc.lockCreated));
    this.lockOwner.set(doc.lockOwner ?? null);
    this.lockCreated.set(doc.lockCreated ?? null);
    const subs = doc.contextParameters?.subscribedNotifications;
    this.isSubscribed.set(Array.isArray(subs) && subs.length > 0);
  }

  /**
   * One page of a collection's members. With a column filter on, a query narrows them; with none,
   * the page provider lists them as it always has. Either way each member carries its size, its
   * folder trail and what the Flags column reads.
   */
  private readMembers(
    uid: string,
    filters: BrowseFolderFilters,
    pageSize: number,
    page: { currentPageIndex: number; sort?: { sortBy: string; sortOrder: 'ASC' | 'DESC' }[] },
  ): Observable<{ entries: NuxeoDocument[]; totalSize: number; hasNextPage: boolean }> {
    if (browseFolderFiltersActive(filters)) {
      return this.browseService.getFilteredCollectionMembers(uid, filters, pageSize, page);
    }
    return this.collectionService
      .getCollectionMembers(uid, pageSize, page, { withLocation: true })
      .pipe(
        map((list) => ({
          entries: list.entries,
          totalSize: list.totalSize,
          hasNextPage: (list as { isNextPageAvailable?: boolean }).isNextPageAvailable === true,
        })),
      );
  }

  loadMembers(keepRows = false): void {
    // Claimed at request start, and checked on BOTH callbacks.
    //
    // Navigating A -> B starts two member requests; if B resolves first and A lands afterwards, A
    // overwrote `members` and `totalSize` with the previous collection's data.
    //
    // The uid is captured as well as the counter: the route can change between request and response,
    // and the uid is what the user is actually looking at.
    const generation = ++this.memberGeneration;
    const requestedUid = this.collectionUid;
    // A new page or filter keeps the rows it replaces; anything else (a first read, a retry, a
    // refresh after a change) takes the table away while it loads.
    if (keepRows) this.refreshing.set(true);
    else this.loading.set(true);
    this.error.set(null);

    const sort = this.memberSort();
    const sortBy = sort ? MEMBER_SORT_FIELDS[sort.key] : undefined;
    const page = {
      currentPageIndex: this.memberPageIndex(),
      sort:
        sort && sortBy
          ? [{ sortBy, sortOrder: sort.direction === 'asc' ? ('ASC' as const) : ('DESC' as const) }]
          : [],
    };
    const filters = this.currentFilters();
    const filtered = browseFolderFiltersActive(filters);
    this.readMembers(requestedUid, filters, this.memberPageSize(), page)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (generation !== this.memberGeneration || requestedUid !== this.collectionUid) return;
          this.members.set(res.entries);
          this.rememberMembers(res.entries);
          this.totalSize.set(res.totalSize);
          if (!filtered) this.collectionTotal.set(res.totalSize);
          this.membersHaveNextPage.set(res.hasNextPage);
          this.loading.set(false);
          this.refreshing.set(false);
        },
        error: (err: unknown) => {
          // Guarded too, and it has to clear `loading` only for the request that still owns it — a
          // stale failure would otherwise show an error over a newer collection's results. The
          // superseding call already set `loading` true for itself.
          if (generation !== this.memberGeneration || requestedUid !== this.collectionUid) return;
          this.errorStatus.set(nxsErrorStatus(err));
          this.error.set(
            this.translate.instant('collections.message.failed-to-load-collection-contents'),
          );
          this.loading.set(false);
          this.refreshing.set(false);
        },
      });
  }

  /**
   * Every member seen so far, by id: the pages visited and the answer to "Select all items". The
   * selection reaches across pages, so what Remove and Undo act on is looked up here, not in the
   * page on screen.
   */
  private readonly memberCache = signal<ReadonlyMap<string, NuxeoDocument>>(new Map());

  /** Each held member read again on its own and not answered yet, the latest read winning. */
  private readonly cachedMemberReads = new Map<string, Subscription>();

  /**
   * Reads one held member again and replaces its copy: only while this collection is the one shown
   * and the member is still held, so an answer arriving after the route moved on, or after the
   * member left the cache, changes nothing.
   */
  private rereadCachedMember(uid: string): void {
    const collection = this.collectionUid;
    this.cachedMemberReads.get(uid)?.unsubscribe();
    const read = this.collectionService
      .getMemberWithLocation(uid)
      .pipe(
        finalize(() => {
          if (this.cachedMemberReads.get(uid) === read) this.cachedMemberReads.delete(uid);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (doc) => {
          if (collection !== this.collectionUid || !this.memberCache().has(uid)) return;
          // `selectedMembers` reads the cache, so Open original location and Remove follow.
          this.rememberMembers([doc]);
        },
        // The copy held stays; the page read that runs beside this one reports its own failure.
        error: () => undefined,
      });
    this.cachedMemberReads.set(uid, read);
  }

  private rememberMembers(docs: readonly NuxeoDocument[]): void {
    this.memberCache.update((cache) => {
      const next = new Map(cache);
      for (const doc of docs) next.set(doc.uid, doc);
      return next;
    });
  }

  /**
   * The ids of every member the user can read, across every page, for the list's "Select all
   * items". A collection past SELECT_ALL_PAGES_MAX pages fails the request rather than selecting
   * only a part of it.
   */
  readonly selectEveryMember = (): Observable<readonly string[]> => {
    const uid = this.collectionUid;
    // Only the members the filters leave, as the list's own Select all items does.
    const filters = this.currentFilters();
    const fetchPage = (pageIndex: number) =>
      this.readMembers(uid, filters, SELECT_ALL_LIMIT, { currentPageIndex: pageIndex }).pipe(
        map((list) => ({ list, pageIndex })),
      );
    return fetchPage(0).pipe(
      expand(({ list, pageIndex }) => {
        if (!list.hasNextPage) return EMPTY;
        if (uid !== this.collectionUid) {
          return throwError(() =>
            Object.assign(new Error('select-all: another collection'), {
              name: 'SelectAllStaleError',
            }),
          );
        }
        if (pageIndex + 1 >= SELECT_ALL_PAGES_MAX) {
          return throwError(() =>
            Object.assign(new Error('select-all: the collection is larger than the limit'), {
              name: 'SelectAllLimitError',
            }),
          );
        }
        return fetchPage(pageIndex + 1);
      }),
      reduce((all, { list }) => [...all, ...list.entries], [] as NuxeoDocument[]),
      map((docs) => {
        if (uid !== this.collectionUid) {
          throw Object.assign(new Error('select-all: another collection'), {
            name: 'SelectAllStaleError',
          });
        }
        this.rememberMembers(docs);
        return docs.map((doc) => doc.uid);
      }),
    );
  };

  /** The pager moved to another page, or another size, and already holds the new values. */
  onMemberPageChange(): void {
    // The selection stays: it is cleared by Clear selection, a removal, or another collection.
    this.loadMembers(true);
  }

  /** A new order starts from the first page. */
  onMemberSortChange(sort: NxsDocumentListSort | null): void {
    this.memberSort.set(sort);
    this.memberPageIndex.set(0);
    this.loadMembers();
  }

  /** A file opens in the full-screen viewer among this page's members; anything else on its page. */
  onRowClick(doc: NuxeoDocument): void {
    this.opener.open(doc, { among: this.members() });
  }

  // --- The page as the prototype draws it: title, subtitle, toolbar and members ---

  /**
   * The members ticked in the list, on any page, held in the shared `SelectionService` so the app's
   * selection bar offers its item actions for them, as it does in Browse. Cleared by another
   * collection or a removal.
   */
  readonly selectedIds = computed(() => [...this.selection.selectedIds()]);

  /** The list's selection, written to the shared service with each member's title and type. */
  onSelectionChange(ids: readonly string[]): void {
    // The details panel follows the file ticked last (the design's panel moves to each row as it is
    // checked), so what this change adds is noted before the selection is replaced.
    const had = new Set(this.selection.selectedIds());
    const added = ids.filter((id) => !had.has(id));
    if (added.length > 0) this.lastTicked.set(added[added.length - 1]);
    const cache = this.memberCache();
    const labels: Record<string, string> = {};
    const types: Record<string, string> = {};
    for (const id of ids) {
      const doc = cache.get(id);
      if (doc?.title) labels[id] = doc.title;
      if (doc?.type) types[id] = doc.type;
    }
    this.selection.selectAll([...ids], labels, undefined, types);
  }
  readonly selectedMembers = computed(() => {
    const cache = this.memberCache();
    return this.selectedIds()
      .map((id) => cache.get(id))
      .filter((member): member is NuxeoDocument => member !== undefined);
  });
  /** Whether the details panel is open beside the list. */
  readonly detailsOpen = signal(false);
  /** The member ticked most recently, which the panel describes while it is still ticked. */
  private readonly lastTicked = signal<string | null>(null);
  /**
   * The file the details panel describes while files are ticked: the one ticked last, as the design
   * has it ("the panel follows the selection"), or the last of those still ticked when that one has
   * been unticked. Null with nothing ticked, or while the collection's own fields are being edited,
   * which keeps the panel on the collection.
   */
  readonly detailsMember = computed<NuxeoDocument | null>(() => {
    if (this.editingDetails()) return null;
    const members = this.selectedMembers();
    const last = this.lastTicked();
    return members.find((member) => member.uid === last) ?? members[members.length - 1] ?? null;
  });
  /** The file's full document, read for the panel: a listing carries too little of it. */
  readonly detailsFile = signal<NuxeoDocument | null>(null);
  /** The shown file's version, as the properties panel writes it; empty until the file is read. */
  readonly detailsVersion = computed(() => {
    const file = this.detailsFile();
    return file ? nxsVersionLabel(file) : '';
  });
  /** Counts the changes to the shown file made elsewhere; a change reads its properties again. */
  private readonly detailsRefresh = signal(0);
  /** Which view of the file's panel is on, as `detailsViews` offers them. */
  private readonly fileView = signal('properties');
  /** Properties always, and Comments on a `Commentable` file only, as Web UI's side pane has it. */
  readonly detailsViews = computed<readonly NxsDetailsPanelTab[]>(() => {
    this.currentLang();
    const view = (id: string) => ({
      id,
      label: this.translate.instant(`collections.collection-detail.file-tab-${id}`),
    });
    const commentable = this.detailsFile()?.facets?.includes('Commentable') ?? false;
    return [view('properties'), ...(commentable ? [view('comments')] : [])];
  });
  readonly activeFileView = computed(() => {
    const wanted = this.fileView();
    return this.detailsViews().some((view) => view.id === wanted) ? wanted : 'properties';
  });
  setFileView(id: string): void {
    this.fileView.set(id);
  }

  /** Whether its Dublin Core fields are open for editing, a save is on its way, and it was saved. */
  readonly editingDetails = signal(false);
  readonly savingDetails = signal(false);
  readonly detailsSaved = signal(false);

  /** What the details panel says about the collection that only this page knows. */
  readonly sharedWithText = computed(() => {
    const doc = this.collection();
    return doc ? sharedWith(doc, this.currentUsername()).join(', ') : '';
  });
  /** The count alone, for the details panel's "Items" row. */
  readonly itemsCount = computed(() => String(this.visibleCount()));

  /** Whether a removal, or the Undo of one, is on its way. */
  readonly removing = signal(false);
  /** The other collections' names, so renaming can refuse a duplicate. */
  readonly otherNames = signal<readonly string[]>([]);
  /** Whether the user may change what is in the collection: it needs write permission on it. */
  readonly canChangeMembers = computed(() => canShowWriteDocumentAction(this.collection()));

  /** "Remove from collection", or "Remove 3 from collection". */
  readonly removeLabel = computed(() => {
    this.currentLang();
    const count = this.selectedMembers().length;
    return this.translate.instant(
      count > 1
        ? 'collections.collection-detail.remove-many'
        : 'collections.collection-detail.remove-one',
      { count },
    );
  });

  /**
   * The line under the title: "6 items · Updated Yesterday · Shared with members", or "· Only you".
   * The count is what the user can see, which is every member unless some are hidden from them.
   */
  readonly subtitle = computed(() => {
    this.currentLang();
    const doc = this.collection();
    if (!doc) return '';
    const modified = (doc.properties?.['dc:modified'] as string | undefined) ?? doc.lastModified;
    const justChanged = this.collectionService.changes().has(doc.uid);
    const people = sharedWith(doc, this.currentUsername());
    return [
      itemsText(this.translate, this.visibleCount()),
      updatedText(this.translate, this.locale, modified, justChanged),
      people.length
        ? this.translate.instant('collections.collection-detail.shared-with', {
            names: people.join(', '),
          })
        : this.translate.instant('collections.collection-detail.only-you'),
    ]
      .filter(Boolean)
      .join(' · ');
  });

  /** What the user can see in the collection: the members read, else the ids the collection holds. */
  private readonly visibleCount = computed(() => {
    const total = this.filtersActive() ? this.collectionTotal() : this.totalSize();
    if (!this.loading() && total >= 0 && !this.error()) return total;
    return this.memberIds().length;
  });

  private readonly memberIds = computed(
    () => (this.collection()?.properties?.['collection:documentIds'] as string[] | null) ?? [],
  );

  /** Members the user cannot see: the collection holds them, but the page provider did not return them. */
  readonly hiddenCount = computed(() => {
    const total = this.filtersActive() ? this.collectionTotal() : this.totalSize();
    if (this.loading() || this.error() || total < 0) return 0;
    return Math.max(0, this.memberIds().length - total);
  });

  /** The text of the "About this collection" tooltip. */
  readonly aboutText = computed(() => {
    this.currentLang();
    const hidden = this.hiddenCount();
    // Two paragraphs, as the prototype has them: what a collection is, then who sees what. The
    // tooltip shows each line of the text on its own line.
    const access = [
      hidden > 0
        ? this.translate.instant(
            hidden === 1
              ? 'collections.collection-detail.about-hidden-one'
              : 'collections.collection-detail.about-hidden-other',
            { count: hidden },
          )
        : '',
      this.translate.instant('collections.collection-detail.about-access'),
    ]
      .filter(Boolean)
      .join(' ');
    return `${this.translate.instant('collections.collection-detail.about-intro')}\n${access}`;
  });

  /** The member's last change as the prototype writes it: "Today", "Yesterday" or the date. */
  modifiedText(doc: NuxeoDocument): string {
    this.currentLang();
    return whenText(
      this.translate,
      this.locale,
      (doc.properties?.['dc:modified'] as string | undefined) ?? doc.lastModified,
    );
  }

  /** The member's size: "8.1 MB". Blank for a document with no file. */
  sizeText(doc: NuxeoDocument): string {
    const content = doc.properties?.['file:content'] as { length?: string | number } | null;
    return content?.length === undefined ? '' : formatFileSize(Number(content.length));
  }

  /**
   * Where the member lives, as the folders' titles: "Workspaces / Marketing". The trail comes from
   * the `breadcrumb` enricher; it starts at the domain and ends at the member itself, and the trail
   * the user reads leaves out both.
   */
  locationText(doc: NuxeoDocument): string {
    const entries = doc.contextParameters?.breadcrumb?.entries ?? [];
    return entries
      .slice(1, -1)
      .map((entry) => entry.title)
      .filter(Boolean)
      .join(' / ');
  }

  /** The Browse address of the folder a member is in, or `null` when it has none. */
  private locationUrl(doc: NuxeoDocument): string | null {
    const parent = doc.path?.slice(0, doc.path.lastIndexOf('/'));
    return parent ? `/browse${parent}` : null;
  }

  openLocation(doc: NuxeoDocument): void {
    const url = this.locationUrl(doc);
    if (url) void this.router.navigateByUrl(url);
  }

  /** "Open original location": the folder of the one member ticked. */
  openSelectedLocation(): void {
    const [only] = this.selectedMembers();
    if (this.selectedMembers().length === 1 && only) this.openLocation(only);
  }

  /** Whether the collection holds nothing the user can see, once it has been read. */
  readonly isEmpty = computed(
    () =>
      !this.loading() &&
      !this.error() &&
      this.totalSize() === 0 &&
      this.memberPageIndex() === 0 &&
      !this.filtersActive() &&
      // A read that replaces the last answer is on its way: that answer may be the zero a filter gave.
      !this.refreshing(),
  );

  /**
   * Opens the dialog that picks files from the repository, and puts the ones picked in the
   * collection. The page then offers Undo, which takes the same files out again.
   */
  addItems(): void {
    const doc = this.collection();
    if (!doc) return;
    const name = doc.title;
    const uid = doc.uid;
    const data: AddItemsDialogData = { collectionName: name, memberIds: this.memberIds() };
    this.dialog
      .open<AddItemsDialogComponent, AddItemsDialogData, NuxeoDocument[]>(AddItemsDialogComponent, {
        data,
        width: '480px',
        autoFocus: 'input',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((picked) => {
        if (picked?.length) this.putIn(uid, name, picked);
      });
  }

  private putIn(uid: string, name: string, files: readonly NuxeoDocument[]): void {
    this.addAll(uid, files)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.reloadAfterChange(uid);
          this.toast.show(
            this.translate.instant('collections.collection-detail.added', {
              items: itemsText(this.translate, files.length),
              name,
            }),
            {
              action: {
                label: this.translate.instant('collections.collection-detail.undo'),
                run: () => this.takeOut(uid, name, files),
              },
            },
          );
        },
        error: () => {
          // Some of the files may have gone in before one failed: show what is there.
          this.reloadAfterChange(uid);
          this.toast.error(
            this.translate.instant('collections.collection-detail.add-failed', { name }),
          );
        },
      });
  }

  /**
   * Puts the files in the collection one after another: two changes to one collection at once can
   * conflict on the server, and one of them fail.
   */
  private addAll(uid: string, files: readonly NuxeoDocument[]): Observable<unknown> {
    return from(files).pipe(
      concatMap((file) => this.detailService.addToCollection(file.uid, uid)),
      toArray(),
    );
  }

  /** The Undo of an addition: takes the same files out again. */
  private takeOut(uid: string, name: string, files: readonly NuxeoDocument[]): void {
    this.collectionService
      .removeMembers(
        uid,
        files.map((file) => file.uid),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.reloadAfterChange(uid),
        error: () =>
          this.toast.error(
            this.translate.instant('collections.collection-detail.remove-failed', { name }),
          ),
      });
  }

  /**
   * Takes the ticked members out of the collection. The files are not deleted. The page then offers
   * Undo, which puts them back. A failure leaves the collection as it was and says so.
   */
  removeSelected(): void {
    const targets = this.selectedMembers();
    const doc = this.collection();
    if (!doc || targets.length === 0 || this.removing()) return;
    const name = doc.title;
    const uid = doc.uid;
    this.removing.set(true);
    this.collectionService
      .removeMembers(
        uid,
        targets.map((member) => member.uid),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.removing.set(false);
          this.selection.clear();
          this.reloadAfterChange(uid);
          this.toast.show(
            this.translate.instant('collections.collection-detail.removed', {
              items: itemsText(this.translate, targets.length),
              name,
            }),
            {
              action: {
                label: this.translate.instant('collections.collection-detail.undo'),
                run: () => this.putBack(uid, name, targets),
              },
            },
          );
        },
        error: () => {
          this.removing.set(false);
          // Some of the files may have come out before one failed: show what is there.
          this.reloadAfterChange(uid);
          this.toast.error(
            this.translate.instant('collections.collection-detail.remove-failed', { name }),
          );
        },
      });
  }

  /** The Undo of a removal: adds the same documents back. */
  private putBack(uid: string, name: string, targets: readonly NuxeoDocument[]): void {
    this.addAll(uid, targets)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.reloadAfterChange(uid),
        error: () =>
          this.toast.error(
            this.translate.instant('collections.collection-detail.restore-failed', { name }),
          ),
      });
  }

  /** Reads the page again after a change, unless the user has since gone to another collection. */
  private reloadAfterChange(uid: string): void {
    if (uid !== this.collectionUid) return;
    this.loadCollection();
    this.loadMembers();
  }

  /** The title's pencil: renames the collection, and offers Undo. */
  renameCollection(name: string): void {
    const doc = this.collection();
    if (!doc || name === doc.title) return;
    const previous = doc.title;
    this.applyTitle(doc.uid, name, () =>
      this.toast.show(
        this.translate.instant('collections.collection-detail.renamed', { previous, name }),
        {
          action: {
            label: this.translate.instant('collections.collection-detail.undo'),
            run: () => this.applyTitle(doc.uid, previous),
          },
        },
      ),
    );
  }

  private applyTitle(uid: string, title: string, done?: () => void): void {
    const previous = this.collection()?.title ?? '';
    this.collectionService
      .updateProperties(uid, { 'dc:title': title })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (uid === this.collectionUid) {
            this.collection.update((current) => (current ? { ...current, title } : current));
          }
          this.browseContext.requestTreeRefresh();
          done?.();
        },
        error: () =>
          this.toast.error(
            this.translate.instant('collections.collection-detail.rename-failed', { previous }),
          ),
      });
  }

  /** The names of the other collections, for the title's duplicate check. */
  private loadOtherNames(uid: string): void {
    this.collectionService
      .getSummaries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (all) =>
          this.otherNames.set(all.filter((item) => item.uid !== uid).map((item) => item.title)),
        // Without the list a duplicate is not caught here; the server still decides.
        error: () => this.otherNames.set([]),
      });
  }

  // --- The header's action bar ---

  /**
   * What the header's action bar holds, in the design's order. With nothing ticked it is the
   * collection's own: Notify me (a pressed toggle) in the row, then Lock or Unlock, Export and
   * Delete collection behind More. With members ticked the row's slots belong to the files, and the
   * only collection entry is Open original location, for exactly one file.
   *
   * The entries come from the `collection-actions` slot. Render with template is not one yet: an
   * entry with nothing behind it would be a button that does nothing.
   */
  readonly toolbarEntries = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    if (this.loadState() !== 'loaded') return [];
    // With members ticked the row's slots belong to the files (the guide: Copy link, Add to
    // collection and Preview, with the file menu behind More).
    if (this.selectedMembers().length > 0) return this.selectionEntries();
    const busy = this.actionInProgress() !== null;
    return this.collectionActions().flatMap((descriptor) => {
      const entry = this.entryFor(descriptor, busy);
      return entry ? [entry] : [];
    });
  });

  /**
   * The rule context the ticked files' actions are resolved and run against: the file as the focused
   * document when there is one, and `selectionCount` counting the ticked files, as Browse does.
   */
  private readonly headerContext = computed<ExtensionRuleContext>(() => {
    const members = this.selectedMembers();
    return {
      ...this.ruleContext.context(),
      document: members.length === 1 ? members[0] : null,
      selection: members,
      selectionCount: this.selection.selectedCount(),
    };
  });

  /**
   * The `headerActions` slot, resolved for the ticked files, each entry with whether its rule
   * passes: the same actions Browse offers its rows. Only what this page can run is offered, so no
   * entry is a button that does nothing.
   */
  private readonly headerFileResolved = computed(() => {
    if (this.selectedMembers().length === 0) return [];
    const offered = (descriptor: ExtensionActionDescriptor): boolean =>
      this.actionRegistry.has(descriptor.action ?? descriptor.id);
    return (
      this.extensions
        .resolveDetailed<ExtensionActionDescriptor>(
          EXTENSION_SLOTS.headerActions,
          this.headerContext(),
        )
        .filter((entry) => offered(entry.element))
        // Compare is not in the design's file menu.
        .filter((entry) => entry.element.id !== 'app.headerActions.compare')
    );
  });

  /** The entries that apply to the ticked files. */
  private readonly headerFileActions = computed<readonly ExtensionActionDescriptor[]>(() =>
    this.headerFileResolved()
      .filter((entry) => entry.applies)
      .map((entry) => entry.element),
  );

  /** The pinned entries the ticked files do not suit: Copy link with several, say. */
  private readonly headerFileDisplaced = computed<readonly ExtensionActionDescriptor[]>(() =>
    this.headerFileResolved()
      .filter((entry) => !entry.applies && entry.element.pinned)
      .map((entry) => entry.element),
  );

  /**
   * The bar with files ticked: Copy link, Add to collection and Preview, then the collection's Show
   * details, with the file menu behind More and Open original location, for one file, among the
   * clipboard group, where the guide has it.
   */
  private readonly selectionEntries = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    const context = this.headerContext();
    // A fixed row, as Browse's: Copy link and Preview move into the menu, disabled, when several
    // files are ticked, and the menu's first entries take their slots (NXSAT-906).
    const files = nxsHeaderActionEntries(
      this.headerFileActions(),
      (action) => ({
        label: descriptorLabel(action, (key) => this.translate.instant(key)),
        disabled: !this.extensions.evaluateRule(action.enabledRule, context),
        pressed: this.pressedOf(action, context),
      }),
      { displaced: this.headerFileDisplaced() },
    );
    const own = this.selectionExtras();
    const row = files.filter((entry) => !entry.overflow);
    const menu = files.filter((entry) => entry.overflow);
    const location = own.filter((entry) => entry.overflow);
    const clipboard = menu.findIndex((entry) => entry.id === 'app.headerActions.addToClipboard');
    menu.splice(clipboard < 0 ? menu.length : clipboard, 0, ...location);
    return [...row, ...own.filter((entry) => !entry.overflow), ...menu];
  });

  /** The page's actions, as the `collection-actions` slot resolves them: a manifest changes these. */
  private readonly collectionActions = computed(() =>
    this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS['collection-actions'],
      this.ruleContext.context(),
    ),
  );

  /**
   * One descriptor as a header entry, or null when this collection does not offer it. The registry
   * decides what exists and in what order; what the person may do with this collection, and what
   * state it is in, are the page's to say. Hiding is not the control: the server decides.
   */
  private entryFor(descriptor: ExtensionActionDescriptor, busy: boolean): NxsToolbarAction | null {
    const text = (key: string): string =>
      this.translate.instant(`collections.collection-detail.${key}`);
    const label = descriptorLabel(descriptor, (key) => this.translate.instant(key));
    const entry: NxsToolbarAction = {
      id: descriptor.id,
      label,
      tooltip: descriptor.tooltip,
      icon: descriptor.icon,
      overflow: descriptor.overflow ?? false,
      // Only what changes the collection waits for a request in flight; opening a screen does not.
      disabled:
        (busy && BUSY_GATED.has(descriptor.action ?? descriptor.id)) ||
        !this.extensions.evaluateRule(descriptor.enabledRule, this.ruleContext.context()),
      group: COLLECTION_ACTION_GROUPS[descriptor.id] ?? 'manage',
      pressed: this.pressedOf(descriptor, this.ruleContext.context()),
    };
    switch (descriptor.action ?? descriptor.id) {
      case COLLECTION_ACTIONS.edit:
        return this.canEditCollection() ? entry : null;
      case COLLECTION_ACTIONS.notify:
        return {
          ...entry,
          label: this.isSubscribed() ? text('notify-stop') : label,
          pressed: this.isSubscribed(),
        };
      case COLLECTION_ACTIONS.details:
        return this.detailsEntry(entry);
      case COLLECTION_ACTIONS.lock:
        return this.showsLockAction()
          ? {
              ...entry,
              label: this.isLocked() ? text('unlock') : label,
              tooltip: this.lockTooltip() ?? entry.tooltip,
              icon: this.isLocked() ? 'unlocked' : entry.icon,
            }
          : null;
      case COLLECTION_ACTIONS.delete:
        return this.canDeleteCollection() ? entry : null;
      case COLLECTION_ACTIONS.openLocation:
        // Only for the one file ticked, and then in `selectionExtras`, never in the row.
        return null;
      default:
        return entry;
    }
  }

  /**
   * The collection's own entries among the selected files' actions, behind More: Show details,
   * which stays while files are ticked, as the design has it, and Open original location, for
   * exactly one file.
   */
  readonly selectionExtras = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    const one = this.selectedMembers().length === 1;
    return this.collectionActions().flatMap((descriptor) => {
      const id = descriptor.action ?? descriptor.id;
      if (id === COLLECTION_ACTIONS.details) {
        return [this.detailsEntry(this.entryFor(descriptor, false) ?? this.bareEntry(descriptor))];
      }
      return id === COLLECTION_ACTIONS.openLocation && one
        ? [{ ...this.bareEntry(descriptor), group: 'organise' }]
        : [];
    });
  });

  /** A customer's `pressedRule` as the entry's pressed state; undefined for an action that is no toggle. */
  private pressedOf(
    action: ExtensionActionDescriptor,
    context: ExtensionRuleContext,
  ): boolean | undefined {
    return action.pressedRule === undefined
      ? undefined
      : this.extensions.evaluatePressed(action, context, false);
  }

  private bareEntry(descriptor: ExtensionActionDescriptor): NxsToolbarAction {
    return {
      id: descriptor.id,
      label: descriptorLabel(descriptor, (key) => this.translate.instant(key)),
      icon: descriptor.icon,
      overflow: descriptor.overflow ?? false,
      disabled: !this.extensions.evaluateRule(descriptor.enabledRule, this.ruleContext.context()),
      group: COLLECTION_ACTION_GROUPS[descriptor.id],
    };
  }

  /** The Show details toggle, which the row shows with or without files ticked. */
  private detailsEntry(entry: NxsToolbarAction): NxsToolbarAction {
    const open = this.detailsOpen();
    return {
      ...entry,
      label: open
        ? this.translate.instant('collections.collection-detail.hide-details')
        : entry.label,
      // Satori's `thumbnails` turned a quarter anticlockwise, as the design draws Show details.
      iconRotation: 270,
      pressed: open,
      group: 'panel',
    };
  }

  /**
   * Runs the entry the action bar reports, through the registry, so a handler a customer registered
   * for the action's id answers ahead of this page's own. Never called for a disabled entry.
   */
  runToolbarEntry(entry: NxsToolbarAction): void {
    const own = this.collectionActions().find((item) => item.id === entry.id);
    if (own) {
      this.actionRegistry.execute(own, this.ruleContext.context());
      return;
    }
    const file = this.headerFileActions().find((item) => item.id === entry.id);
    if (file) this.actionRegistry.execute(file, this.headerContext());
  }

  /** What this page does for each of its own actions; a customer's handler for an id outranks it. */
  private registerHandlers(): void {
    const registration = this.actionRegistry.registerPackaged({
      [COLLECTION_ACTIONS.edit]: { execute: () => this.openDetailsForEdit() },
      [COLLECTION_ACTIONS.details]: { execute: () => this.detailsOpen.update((open) => !open) },
      [COLLECTION_ACTIONS.notify]: { execute: () => this.toggleSubscription() },
      [COLLECTION_ACTIONS.permissions]: { execute: () => this.openScreen('permissions') },
      [COLLECTION_ACTIONS.history]: { execute: () => this.openScreen('history') },
      [COLLECTION_ACTIONS.lock]: { execute: () => this.toggleLock() },
      [COLLECTION_ACTIONS.export]: { execute: () => this.exportCollection() },
      [COLLECTION_ACTIONS.delete]: { execute: () => this.deleteCollection() },
      [COLLECTION_ACTIONS.openLocation]: { execute: () => this.openSelectedLocation() },
      // The ticked files' own actions, from the `headerActions` slot Browse offers its rows. Add to
      // collection, Download zip, Add to Clipboard and Compare name the bulk handlers through
      // `action`, so they are not here.
      // Copy link and Preview are for one file: with several ticked the rules move them into the menu,
      // disabled (NXSAT-906).
      'app.headerActions.copyLink': {
        execute: () => this.withOneMember((doc) => this.copyLink(doc)),
      },
      'app.headerActions.preview': {
        execute: () => this.withOneMember((doc) => this.documentActions.preview(doc)),
      },
      'app.headerActions.download': {
        execute: () => this.withOneMember((doc) => this.downloadMember(doc)),
      },
      // The document in focus when there is one, as the full-screen viewer runs it on the file on
      // screen; the page's own header has one exactly when one file is ticked, the same file.
      'app.headerActions.export': {
        execute: (context) =>
          context.document ? this.exportMember(context.document) : this.exportSelected(),
      },
    });
    this.destroyRef.onDestroy(() => registration.unregister());
  }

  // --- Actions ---

  editCollection(): void {
    const col = this.collection();
    if (!col) return;
    if (hasDocumentPermissionsEnricher(col) && !canWriteDocument(col)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }

    const dialogRef = this.dialog.open(EditCollectionDialogComponent, {
      data: { document: col } satisfies EditCollectionDialogData,
      width: '560px',
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updatedDoc: NuxeoDocument | undefined) => {
        if (updatedDoc) {
          this.collection.set(updatedDoc);
          this.browseContext.requestTreeRefresh();
          this.toast.show(this.translate.instant('browse.message.collection-updated'));
        }
      });
  }

  /**
   * Locks the collection, or unlocks it. It says so with Undo, which reverses it without saying so
   * again (`announce` false): the message names the collection, as the design's does.
   */
  toggleLock(announce = true): void {
    if (this.actionInProgress() || !this.showsLockAction()) return;
    if (!this.canEditCollection()) {
      this.toast.error(
        this.translate.instant(
          this.isLocked() ? 'common.lock.locked-by-another-user' : PERMISSION_DENIED_KEY,
        ),
      );
      return;
    }
    // Captured before the request: the page is reused across `:uid` changes, so when the response
    // lands `collectionUid` and `isLocked()` may describe another collection.
    const uid = this.collectionUid;
    const wasLocked = this.isLocked();
    const name = this.collection()?.title ?? '';
    const request = ++this.lockRequest;
    this.actionInProgress.set('lock');
    const op = wasLocked
      ? this.detailService.unlockDocument(uid)
      : this.detailService.lockDocument(uid);

    op.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        if (request !== this.lockRequest) return;
        this.actionInProgress.set(null);
        if (uid !== this.collectionUid) return;
        this.isLocked.set(!wasLocked);
        // Nuxeo records the caller as the lock owner; naming a fixed account here would
        // tell every user someone else held their own lock.
        this.lockOwner.set(
          wasLocked ? null : (updated?.lockOwner ?? this.currentUsername() ?? null),
        );
        this.lockCreated.set(wasLocked ? null : (updated?.lockCreated ?? new Date().toISOString()));
        if (announce) {
          this.toast.show(
            this.translate.instant(
              wasLocked
                ? 'collections.message.collection-unlocked-named'
                : 'collections.message.collection-locked-named',
              { name },
            ),
            this.undoOf(() => this.restoreLock(uid, wasLocked)),
          );
        }
      },
      error: (err: unknown) => {
        if (request !== this.lockRequest) return;
        this.actionInProgress.set(null);
        if (uid !== this.collectionUid) return;
        this.toast.error(this.translate.instant(this.lockRefusalKey(err, wasLocked)));
      },
    });
  }

  /**
   * Undo for Lock/Unlock: puts the collection it was done to back as it was, whichever collection is
   * on screen by now. The page is reused across `:uid`, so this must not read the page's own state.
   */
  private restoreLock(uid: string, wasLocked: boolean): void {
    const op = wasLocked
      ? this.detailService.lockDocument(uid)
      : this.detailService.unlockDocument(uid);
    // Undo never bumps the page's own token (that would strand `actionInProgress`); it reads it, so
    // a lock request begun since, or a move to another collection, makes this answer stale.
    const request = ++this.lockUndo;
    const lockRequest = this.lockRequest;
    op.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        // A lock request the page has in flight owns the state, and sets it when it lands. A Follow
        // in flight is unrelated, and does not hold this back.
        if (
          request !== this.lockUndo ||
          lockRequest !== this.lockRequest ||
          uid !== this.collectionUid ||
          this.actionInProgress() === 'lock'
        ) {
          return;
        }
        this.isLocked.set(wasLocked);
        this.lockOwner.set(
          wasLocked ? (updated?.lockOwner ?? this.currentUsername() ?? null) : null,
        );
        this.lockCreated.set(wasLocked ? (updated?.lockCreated ?? new Date().toISOString()) : null);
      },
      error: (err: unknown) =>
        this.toast.error(this.translate.instant(this.lockRefusalKey(err, !wasLocked))),
    });
  }

  /**
   * On navigation, a lock request for the previous collection stops owning the busy flag, so the
   * new one's controls are not held disabled by it, and its late response cannot clear a newer one.
   */
  private releaseLockRequest(): void {
    this.lockRequest += 1;
    this.subscribeRequest += 1;
    this.lockUndo += 1;
    this.subscribeUndo += 1;
    if (this.actionInProgress() === 'lock' || this.actionInProgress() === 'subscribe') {
      this.actionInProgress.set(null);
    }
  }

  /** "Locked by {owner} on {date}", or null while unlocked. */
  lockTooltip(): string | null {
    const owner = this.lockOwner();
    const created = this.lockCreated();
    if (!this.isLocked() || !owner || !created) return null;
    const date = new Date(created).toLocaleDateString(this.locale, {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    return this.translate.instant('common.lock.locked-by', { owner, date });
  }

  private lockRefusalKey(err: unknown, wasLocked: boolean): string {
    switch ((err as { status?: number } | null)?.status) {
      case 403:
        return wasLocked ? 'common.lock.unlock-no-permission' : 'common.lock.lock-no-permission';
      case 409:
        return wasLocked ? 'common.lock.locked-by-another-user' : 'common.lock.already-locked';
      default:
        return 'browse.message.action-failed';
    }
  }

  /** Follows the collection, or stops; says so with Undo, as `toggleLock` does. */
  toggleSubscription(announce = true): void {
    if (this.actionInProgress()) return;
    const uid = this.collectionUid;
    const wasSub = this.isSubscribed();
    const name = this.collection()?.title ?? '';
    this.actionInProgress.set('subscribe');
    const request = ++this.subscribeRequest;
    const op = wasSub ? this.detailService.unsubscribe(uid) : this.detailService.subscribe(uid);

    op.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        if (request !== this.subscribeRequest) return;
        this.actionInProgress.set(null);
        if (uid !== this.collectionUid) return;
        this.isSubscribed.set(!wasSub);
        if (announce) {
          this.toast.show(
            this.translate.instant(
              wasSub
                ? 'collections.message.notifications-disabled-named'
                : 'collections.message.notifications-enabled-named',
              { name },
            ),
            this.undoOf(() => this.restoreSubscription(uid, wasSub)),
          );
        }
      },
      error: () => {
        if (request !== this.subscribeRequest) return;
        this.actionInProgress.set(null);
        this.toast.error(this.translate.instant('browse.message.action-failed'));
      },
    });
  }

  /** Undo for Follow/Unfollow, bound to the collection it was done to, as `restoreLock` is. */
  private restoreSubscription(uid: string, wasSub: boolean): void {
    const op = wasSub ? this.detailService.subscribe(uid) : this.detailService.unsubscribe(uid);
    const request = ++this.subscribeUndo;
    const subscribeRequest = this.subscribeRequest;
    op.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        if (
          request === this.subscribeUndo &&
          subscribeRequest === this.subscribeRequest &&
          uid === this.collectionUid &&
          this.actionInProgress() !== 'subscribe'
        ) {
          this.isSubscribed.set(wasSub);
        }
      },
      error: () => this.toast.error(this.translate.instant('browse.message.action-failed')),
    });
  }

  /**
   * Deletes the collection after asking, in the design's words: its files stay where they are. It
   * says it is deleting, and again when it is done, and goes back to the grid.
   */
  deleteCollection(): void {
    const col = this.collection();
    if (!col || this.actionInProgress()) return;
    if (hasDocumentPermissionsEnricher(col) && !canRemoveDocument(col)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    const uid = col.uid;
    const name = col.title;
    const t = (key: string): string =>
      this.translate.instant(`collections.collections-grid.${key}`, { name });
    confirmCollectionDelete(this.dialog, this.translate, name, this.visibleCount())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.actionInProgress.set('trash');
        this.toast.show(t('deleting'));
        this.detailService
          .trashDocument(uid)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.actionInProgress.set(null);
              this.collectionService.recordRemoval(uid);
              this.toast.show(t('deleted'));
              this.browseContext.requestTreeRefresh();
              void this.router.navigateByUrl('/collections');
            },
            error: (err) => {
              this.actionInProgress.set(null);
              this.toast.error(
                isPermissionDeniedError(err)
                  ? this.translate.instant(PERMISSION_DENIED_KEY)
                  : t('delete-failed'),
              );
            },
          });
      });
  }

  /** The Undo a message offers: the toast's action, running `run`. */
  private undoOf(run: () => void): { action: { label: string; run: () => void } } {
    return {
      action: { label: this.translate.instant('collections.collection-detail.undo'), run },
    };
  }

  toggleClipboard(): void {
    const col = this.collection();
    if (!col) return;

    const removing = this.isInClipboard();
    // Read and written in one step from what is stored now, not from this page's copy: the viewer
    // over the page may have added a file since, which a write from the copy would drop.
    const result = removing
      ? removeClipboardDoc(this.collectionUid)
      : addClipboardDocs([{ uid: col.uid, title: col.title, type: col.type }]);
    // Storage can refuse the write (full, or blocked by privacy settings): the clipboard then stays
    // as it was, so say so. Nothing was written, so no view is told of a change.
    if (result === null) {
      this.toast.error(
        this.translate.instant(
          removing
            ? 'app.message.failed-to-remove-clipboard-items'
            : 'app.message.failed-to-add-clipboard-items',
        ),
      );
      return;
    }
    this.clipboardDocs.set(readClipboardDocs());
    this.toast.show(
      this.translate.instant(
        removing
          ? 'collections.message.removed-from-clipboard'
          : 'collections.message.added-to-clipboard',
      ),
    );
  }

  /** Runs `action` on the ticked file, when exactly one is ticked. */
  private withOneMember(action: (doc: NuxeoDocument) => void): void {
    const [only] = this.selectedMembers();
    if (this.selectedMembers().length === 1 && only) action(only);
  }

  private copyLink(doc: NuxeoDocument): void {
    if (this.documentActions.copyText(this.documentActions.documentLink(doc))) {
      this.toast.show(this.translate.instant('browse.header-actions.link-copied'));
    } else {
      this.toast.error(this.translate.instant('browse.header-actions.link-copy-failed'));
    }
  }

  private downloadMember(doc: NuxeoDocument): void {
    this.documentActions
      .download(doc)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (err: unknown) =>
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : 'browse.message.download-failed',
            ),
          ),
      });
  }

  /** Export of one file: Thumbnail and PDF are renditions of a file, not of a folder. */
  private exportMember(doc: NuxeoDocument): void {
    this.exports.open(
      {
        targets: [{ uid: doc.uid, title: doc.title }],
        renditions: !isFolderishDocument(doc),
      },
      (message) => this.toast.show(message),
    );
  }

  /** Export on the ticked files: the one file's own dialog, or the several as a set. */
  private exportSelected(): void {
    const targets = this.selection
      .targets()
      .map((target) => ({ uid: target.id, title: target.name }));
    if (targets.length === 0) return;
    const [only] = this.selectedMembers();
    this.exports.open(
      {
        targets,
        // Thumbnail and PDF are renditions of one file, not of a folder or of several.
        renditions: targets.length === 1 && !!only && !isFolderishDocument(only),
      },
      (message) => this.toast.show(message),
    );
  }

  exportCollection(): void {
    const title = this.collection()?.title ?? 'collection';
    const uid = this.collectionUid;
    this.exports.open(
      {
        targets: [{ uid, title }],
        // A collection has no thumbnail or PDF of its own, as a folder has none.
        renditions: false,
        // Its ZIP holds the files it refers to.
        zip: () => this.collectionService.bulkDownload(uid, `${title}.zip`),
      },
      (message) => this.toast.show(message),
    );
  }

  shareCollection(): void {
    this.dialog.open(ShareDialogComponent, {
      data: {
        title:
          this.collection()?.title ?? this.translate.instant('collections.share-fallback-title'),
        url: window.location.href,
      } satisfies ShareDialogData,
      width: '520px',
    });
  }

  avatarColor = avatarColor;
}
