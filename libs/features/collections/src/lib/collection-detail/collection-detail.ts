import {
  NXS_PERMISSIONS_PANEL_ID,
  NXS_PRIMITIVE_IDS,
  NxsDeletePermissionDialogComponent,
  NxsDocumentListComponent,
  NxsEmptyStateComponent,
  NxsRichTooltipComponent,
  NxsShareExternalDialogComponent,
  NxsUpdatePermissionDialogComponent,
  nxsAceTimeFrame,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  NxsToastService,
  provideNxsToast,
  type NxsBreadcrumbItem,
  type NxsDeletePermissionDialogData,
  type NxsDocumentListColumn,
  type NxsDocumentListSort,
  type NxsErrorStatus,
  type NxsShareExternalDialogData,
  type NxsUpdatePermissionDialogData,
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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  concatMap,
  EMPTY,
  expand,
  forkJoin,
  from,
  map,
  Observable,
  reduce,
  throwError,
  toArray,
} from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Sort } from '@angular/material/sort';
import { PageEvent } from '@angular/material/paginator';

import {
  NuxeoDocument,
  NuxeoAce,
  NuxeoAcl,
  AuditEntry,
  CollectionService,
  DocumentDetailService,
  DirectoryService,
  DirectoryEntry,
  avatarColor,
  canViewDocumentAuditLog,
  canWriteDocument,
  canRemoveDocument,
  canShowWriteDocumentAction,
  canShowRemoveDocumentAction,
  hasDocumentPermissionsEnricher,
  PERMISSION_DENIED_KEY,
  isPermissionDeniedError,
  isMailSendError,
  mailSendFailureMessage,
  readClipboardDocs,
  writeClipboardDocs,
  type ClipboardDoc,
  CURRENT_USERNAME,
  ADMIN_ACCESS_CHECKS,
  shouldShowUserWorkspaceBreadcrumbs,
  postTrashBrowseRouterUrl,
  BrowseContextService,
  canManageDocumentPermissions,
  decodeNuxeoPathSegment,
  permissionRightLabel,
  PageSizeService,
  SelectionService,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  ShareDialogComponent,
  ShareDialogData,
  ExportDialogComponent,
  ExportDialogData,
  ExportType,
  ConfirmDialogComponent,
  ConfirmDialogData,
  EditCollectionDialogComponent,
  EditCollectionDialogData,
  PageHeaderService,
} from '@nuxeo/satori-platform/ui';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  AddItemsDialogComponent,
  type AddItemsDialogData,
} from '../add-items-dialog/add-items-dialog';
import { CollectionTitleComponent } from '../collection-title/collection-title';
import { formatFileSize, itemsText, updatedText, whenText } from '../collection-format';
import { sharedWith } from '../collection-shared';

/**
 * The property each member column sorts by on the server: the columns that can be, each of which
 * Nuxeo Web UI's collection view also sorts, and `default_content_collection` was checked to accept.
 * Size has no such property, so it does not sort.
 */
/** The most members "Select all items" takes from a collection in one go. */
const SELECT_ALL_LIMIT = 1000;
/** The most pages "Select all items" will read, so a part of a collection is never taken for all. */
const SELECT_ALL_PAGES_MAX = 20;

const MEMBER_SORT_FIELDS: Readonly<Record<string, string>> = {
  title: 'dc:title',
  modified: 'dc:modified',
};

@Component({
  selector: 'lib-collection-detail',
  standalone: true,
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  imports: [
    CollectionTitleComponent,
    NxsDocumentListComponent,
    NxsEmptyStateComponent,
    NxsRichTooltipComponent,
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
  private readonly collectionService = inject(CollectionService);
  private readonly detailService = inject(DocumentDetailService);
  private readonly directoryService = inject(DirectoryService);
  private readonly toast = inject(NxsToastService);
  private readonly selection = inject(SelectionService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly currentUsername = inject(CURRENT_USERNAME);
  private readonly adminAccess = inject(ADMIN_ACCESS_CHECKS);
  private readonly appConfig = inject(AppConfigService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pageHeader = inject(PageHeaderService);
  /** The title the page puts in the app header: back arrow, name, pencil. */
  private readonly headerTitle = viewChild<TemplateRef<unknown>>('headerTitle');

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
  /** The member columns, as the list takes them: translated, each sorted on the server. */
  readonly memberColumns = computed<readonly NxsDocumentListColumn[]>(() => {
    this.currentLang();
    return [
      { key: 'title', label: this.translate.instant('collections.collection-detail.column-name') },
      {
        key: 'modified',
        label: this.translate.instant('collections.collection-detail.modified'),
      },
      { key: 'size', label: this.translate.instant('collections.collection-detail.column-size') },
    ].map((column) => ({ ...column, sortable: false }));
  });
  /** Request token for the members load — see `loadMembers`. */
  private memberGeneration = 0;
  /**
   * Request token for the collection read and its fallback. Without it a read for a collection
   * navigated away from could land later and install its lock state, and `toggleLock()` would then
   * send the wrong operation to the collection now on screen.
   */
  private collectionGeneration = 0;
  /** Token of the lock request that owns `actionInProgress`; navigation invalidates it. */
  private lockRequest = 0;

  readonly isLocked = signal(false);
  readonly lockOwner = signal<string | null>(null);
  readonly lockCreated = signal<string | null>(null);
  readonly isSubscribed = signal(false);
  readonly actionInProgress = signal<string | null>(null);
  readonly clipboardDocs = signal<ClipboardDoc[]>(readClipboardDocs());

  private collectionUid = '';

  // History tab state
  readonly auditEntries = signal<AuditEntry[]>([]);
  readonly auditLoading = signal(false);
  readonly auditTotalSize = signal(0);
  readonly auditPageSize = signal(20);
  readonly auditPageIndex = signal(0);
  readonly historyDisplayedColumns = [
    'eventId',
    'eventDate',
    'principalName',
    'category',
    'comment',
    'docLifeCycle',
  ];
  private historyLoaded = false;
  private readonly activeTabIndex = signal(0);

  readonly filterUsername = signal('');
  readonly filterDateFrom = signal<Date | null>(null);
  readonly filterDateTo = signal<Date | null>(null);
  readonly filterAction = signal('');
  readonly filterCategory = signal('');

  readonly availableActions = signal<DirectoryEntry[]>([]);
  readonly availableCategories = signal<DirectoryEntry[]>([]);
  private eventTypeLabelMap = new Map<string, string>();
  private eventCategoryLabelMap = new Map<string, string>();
  private sortActive = signal('');
  private sortDirection = signal<'asc' | 'desc' | ''>('');
  private breadcrumbPathCache: string | null = null;
  private breadcrumbItemsCache: NxsBreadcrumbItem[] = [];
  /** Rendered by ID, so the product shows Satori's and a host without it the built-in one. */
  readonly breadcrumbsId = NXS_PRIMITIVE_IDS.breadcrumbs;
  /** A member's avatar, by ID likewise. */
  readonly avatarId = NXS_PRIMITIVE_IDS.avatar;
  /** Rendered by ID, so the product shows Satori's status tag and a host without it the built-in one. */
  readonly statusTagId = NXS_PRIMITIVE_IDS.statusTag;

  readonly isInClipboard = computed(() =>
    this.clipboardDocs().some((d) => d.uid === this.collectionUid),
  );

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

  /** The collection's local and inherited entries: the `nxs-` panel, resolved by its ID. */
  readonly permissionsPanelId = NXS_PERMISSIONS_PANEL_ID;
  /** The panel's writes can change the external shares this tab lists itself. */
  readonly onPermissionsChanged = () => this.loadCollection();

  /**
   * Web UI's external-user card: the collection's own pending and effective shares. An inherited
   * share is the parent's to edit, and an archived one has expired.
   */
  readonly externalAces = computed<(NuxeoAce & { aclName: string })[]>(() => {
    const acls = this.collection()?.contextParameters?.['acls'] as NuxeoAcl[] | undefined;
    if (!acls) return [];
    return acls
      .filter((acl) => acl.name !== 'inherited')
      .flatMap((acl) => acl.aces.map((ace) => ({ ...ace, aclName: acl.name })))
      .filter(
        (ace) =>
          ace.externalUser &&
          ace.granted &&
          (ace.status === 'pending' || ace.status === 'effective'),
      );
  });

  /** Web UI's `org.nuxeo.web.ui.permissions.externalUsers`, on unless a package turns it off. */
  readonly showExternalShares = computed(() =>
    this.appConfig.featureToggle('permissions.externalUsers', true),
  );

  readonly canManagePermissions = computed(() => canManageDocumentPermissions(this.collection()));

  /** The last tree-refresh count seen: a change means something outside this page changed documents. */
  private lastTreeRefresh = this.browseContext.treeRefreshTick();

  constructor() {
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
    // The title goes in the app header while this page is on screen, and the header goes back to the
    // section's name when it leaves, or when the collection did not load.
    effect((onCleanup) => {
      const template = this.headerTitle();
      if (!template) return;
      this.pageHeader.show(template);
      onCleanup(() => this.pageHeader.clear(template));
    });

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.releaseLockRequest();
      this.collectionUid = params.get('uid') ?? '';
      this.historyLoaded = false;
      this.selection.clear();
      this.memberCache.set(new Map());
      this.memberPageIndex.set(0);
      if (this.collectionUid) {
        this.loadCollection();
        this.loadMembers();
        this.loadOtherNames(this.collectionUid);
      }
    });
  }

  /** Retry after a transport or permission failure. Not offered for `not-found`, which retrying cannot change. */
  retryLoad(): void {
    this.loadCollection();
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
          if (this.activeTabIndex() === 2 && !this.historyLoaded) {
            this.loadAuditLog();
          }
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
                if (this.activeTabIndex() === 2 && !this.historyLoaded) {
                  this.loadAuditLog();
                }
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

  loadMembers(): void {
    // Claimed at request start, and checked on BOTH callbacks.
    //
    // Navigating A -> B starts two member requests; if B resolves first and A lands afterwards, A
    // overwrote `members` and `totalSize` with the previous collection's data.
    //
    // The uid is captured as well as the counter: the route can change between request and response,
    // and the uid is what the user is actually looking at.
    const generation = ++this.memberGeneration;
    const requestedUid = this.collectionUid;
    this.loading.set(true);
    this.error.set(null);

    const sort = this.memberSort();
    const sortBy = sort ? MEMBER_SORT_FIELDS[sort.key] : undefined;
    this.collectionService
      .getCollectionMembers(
        requestedUid,
        this.memberPageSize(),
        {
          currentPageIndex: this.memberPageIndex(),
          sort:
            sort && sortBy
              ? [{ sortBy, sortOrder: sort.direction === 'asc' ? 'ASC' : 'DESC' }]
              : [],
        },
        { withLocation: true },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (generation !== this.memberGeneration || requestedUid !== this.collectionUid) return;
          this.members.set(res.entries);
          this.rememberMembers(res.entries);
          this.totalSize.set(res.totalSize);
          this.membersHaveNextPage.set(
            (res as { isNextPageAvailable?: boolean }).isNextPageAvailable === true,
          );
          this.loading.set(false);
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
        },
      });
  }

  /**
   * Every member seen so far, by id: the pages visited and the answer to "Select all items". The
   * selection reaches across pages, so what Remove and Undo act on is looked up here, not in the
   * page on screen.
   */
  private readonly memberCache = signal<ReadonlyMap<string, NuxeoDocument>>(new Map());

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
    const fetchPage = (pageIndex: number) =>
      this.collectionService
        .getCollectionMembers(uid, SELECT_ALL_LIMIT, { currentPageIndex: pageIndex })
        .pipe(map((list) => ({ list, pageIndex })));
    return fetchPage(0).pipe(
      expand(({ list, pageIndex }) => {
        if (!(list as { isNextPageAvailable?: boolean }).isNextPageAvailable) return EMPTY;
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
    this.loadMembers();
  }

  /** A new order starts from the first page. */
  onMemberSortChange(sort: NxsDocumentListSort | null): void {
    this.memberSort.set(sort);
    this.memberPageIndex.set(0);
    this.loadMembers();
  }

  onRowClick(doc: NuxeoDocument): void {
    void this.router.navigateByUrl(`/doc/${doc.uid}`);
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
    if (!this.loading() && this.totalSize() >= 0 && !this.error()) return this.totalSize();
    return this.memberIds().length;
  });

  private readonly memberIds = computed(
    () => (this.collection()?.properties?.['collection:documentIds'] as string[] | null) ?? [],
  );

  /** Members the user cannot see: the collection holds them, but the page provider did not return them. */
  readonly hiddenCount = computed(() => {
    if (this.loading() || this.error() || this.totalSize() < 0) return 0;
    return Math.max(0, this.memberIds().length - this.totalSize());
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
      !this.loading() && !this.error() && this.totalSize() === 0 && this.memberPageIndex() === 0,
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

  toggleLock(): void {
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
        this.toast.show(
          this.translate.instant(
            wasLocked
              ? 'collections.message.collection-unlocked'
              : 'collections.message.collection-locked',
          ),
        );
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
   * On navigation, a lock request for the previous collection stops owning the busy flag, so the
   * new one's controls are not held disabled by it, and its late response cannot clear a newer one.
   */
  private releaseLockRequest(): void {
    this.lockRequest += 1;
    if (this.actionInProgress() === 'lock') this.actionInProgress.set(null);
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

  toggleSubscription(): void {
    if (this.actionInProgress()) return;
    this.actionInProgress.set('subscribe');
    const op = this.isSubscribed()
      ? this.detailService.unsubscribe(this.collectionUid)
      : this.detailService.subscribe(this.collectionUid);

    op.subscribe({
      next: () => {
        const wasSub = this.isSubscribed();
        this.isSubscribed.set(!wasSub);
        this.actionInProgress.set(null);
        this.toast.show(
          this.translate.instant(
            wasSub
              ? 'collections.message.notifications-disabled'
              : 'collections.message.notifications-enabled',
          ),
        );
      },
      error: () => {
        this.actionInProgress.set(null);
        this.toast.error(this.translate.instant('browse.message.action-failed'));
      },
    });
  }

  deleteCollection(): void {
    const col = this.collection();
    if (this.actionInProgress()) return;
    if (col && hasDocumentPermissionsEnricher(col) && !canRemoveDocument(col)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: {
        title: this.translate.instant('confirm.delete-collection'),
        message: this.translate.instant('confirm.delete-collection-question'),
        confirmLabel: this.translate.instant('confirm.delete'),
      } as ConfirmDialogData,
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.actionInProgress.set('trash');

        this.detailService
          .trashDocument(this.collectionUid)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.actionInProgress.set(null);
              this.toast.show(this.translate.instant('browse.message.collection-moved-to-trash'));
              this.browseContext.requestTreeRefresh();
              const col = this.collection();
              const redirectUrl = col?.path ? postTrashBrowseRouterUrl(col.path) : '/collections';
              void this.router.navigateByUrl(redirectUrl);
            },
            error: (err) => {
              this.actionInProgress.set(null);
              this.toast.error(
                isPermissionDeniedError(err)
                  ? this.translate.instant(PERMISSION_DENIED_KEY)
                  : this.translate.instant('browse.message.failed-to-delete-collection'),
              );
            },
          });
      });
  }

  toggleClipboard(): void {
    const current = this.clipboardDocs();
    const col = this.collection();
    if (!col) return;

    if (this.isInClipboard()) {
      const updated = current.filter((c) => c.uid !== this.collectionUid);
      this.clipboardDocs.set(updated);
      writeClipboardDocs(updated);
      this.toast.show(this.translate.instant('collections.message.removed-from-clipboard'));
    } else {
      const updated = [...current, { uid: col.uid, title: col.title, type: col.type }];
      this.clipboardDocs.set(updated);
      writeClipboardDocs(updated);
      this.toast.show(this.translate.instant('collections.message.added-to-clipboard'));
    }
    window.dispatchEvent(new Event('clipboard-changed'));
  }

  exportCollection(): void {
    const title = this.collection()?.title ?? 'collection';
    this.dialog.open(ExportDialogComponent, {
      data: {
        documentUid: this.collectionUid,
        documentTitle: title,
        exportFn: (type: ExportType, uid: string): Observable<Blob> => {
          switch (type) {
            case 'thumbnail':
              return this.detailService.fetchThumbnail(uid);
            case 'pdf':
              return this.detailService.fetchPdfRendition(uid);
            case 'zip':
              return this.collectionService.bulkDownload(uid, `${title}.zip`);
            case 'xml':
              return this.detailService.exportXml(uid);
          }
        },
      } satisfies ExportDialogData,
      width: '440px',
    });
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

  permissionLabel(permission: string): string {
    return permissionRightLabel(permission, (key) => this.translate.instant(key));
  }

  /** The day each date's writer picked, as the panel and the dialogs show it. */
  aceTimeFrame(ace: NuxeoAce): string {
    return nxsAceTimeFrame(ace, (key, params) => this.translate.instant(key, params), this.locale);
  }

  deletePermission(ace: NuxeoAce & { aclName?: string }): void {
    const dialogRef = this.dialog.open(NxsDeletePermissionDialogComponent, {
      width: '560px',
      maxWidth: '95vw',
      role: 'alertdialog',
      data: {
        documentUid: this.collectionUid,
        ace,
        acl: ace.aclName,
      } satisfies NxsDeletePermissionDialogData,
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((deleted: boolean | undefined) => {
        if (deleted) {
          this.loadCollection();
          this.toast.show(this.translate.instant('browse.message.permission-deleted'));
        }
      });
  }

  displayUsername(ace: NuxeoAce): string {
    return ace.username.replace(/^transient\//, '');
  }

  editExternalPermission(ace: NuxeoAce): void {
    this.withVisiblePermissions((permissions) =>
      this.dialog
        .open(NxsUpdatePermissionDialogComponent, {
          maxWidth: '95vw',
          data: {
            documentUid: this.collectionUid,
            ace,
            permissions,
          } satisfies NxsUpdatePermissionDialogData,
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((updated: boolean | undefined) => {
          if (updated) this.loadCollection();
        }),
    );
  }

  sendNotificationEmail(ace: NuxeoAce): void {
    if (this.actionInProgress()) return;
    this.actionInProgress.set('notify-' + ace.id);

    this.detailService.sendNotificationEmailForPermission(this.collectionUid, ace.id).subscribe({
      next: () => {
        this.actionInProgress.set(null);
        this.toast.show(this.translate.instant('browse.message.notification-email-sent'));
      },
      error: (err) => {
        this.actionInProgress.set(null);
        this.toast.error(
          isMailSendError(err)
            ? mailSendFailureMessage('send', (key) => this.translate.instant(key))
            : this.translate.instant('collections.message.failed-to-send-notification'),
        );
      },
    });
  }

  shareWithExternal(): void {
    this.withVisiblePermissions((permissions) =>
      this.dialog
        .open(NxsShareExternalDialogComponent, {
          maxWidth: '95vw',
          data: {
            documentUid: this.collectionUid,
            permissions,
          } satisfies NxsShareExternalDialogData,
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((shared: boolean | undefined) => {
          if (shared) this.loadCollection();
        }),
    );
  }

  /**
   * The rights a Collection offers, from the `userVisiblePermissions` enricher — Read,
   * ReadCanCollect, ReadWrite and Everything on a stock server — rather than a fixed list. A
   * failed read leaves the dialogs to their own default.
   */
  private withVisiblePermissions(open: (permissions: readonly string[] | null) => void): void {
    const requestedFor = this.collectionUid;
    this.detailService
      .getDocumentPermissions(requestedFor)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (requestedFor !== this.collectionUid) return;
          const visible = doc.contextParameters?.['userVisiblePermissions'];
          open(Array.isArray(visible) ? (visible as string[]) : null);
        },
        error: () => {
          if (requestedFor === this.collectionUid) open(null);
        },
      });
  }

  // --- History tab ---

  readonly filteredAuditEntries = computed(() => {
    let entries = this.auditEntries();
    const username = this.filterUsername();
    const dateFrom = this.filterDateFrom();
    const dateTo = this.filterDateTo();
    const action = this.filterAction();
    const category = this.filterCategory();
    const active = this.sortActive();
    const direction = this.sortDirection();

    if (username) {
      const lower = username.toLowerCase();
      entries = entries.filter((e) => e.principalName.toLowerCase().includes(lower));
    }
    if (dateFrom) {
      const from = dateFrom.getTime();
      entries = entries.filter((e) => new Date(e.eventDate).getTime() >= from);
    }
    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      entries = entries.filter((e) => new Date(e.eventDate).getTime() <= to.getTime());
    }
    if (action) {
      entries = entries.filter((e) => e.eventId === action);
    }
    if (category) {
      entries = entries.filter((e) => e.category === category);
    }

    if (active && direction) {
      const dir = direction === 'asc' ? 1 : -1;
      const key = active as keyof AuditEntry;
      entries = [...entries].sort((a, b) => {
        const va = a[key] ?? '';
        const vb = b[key] ?? '';
        return va < vb ? -dir : va > vb ? dir : 0;
      });
    }

    return entries;
  });

  onTabChange(index: number): void {
    this.activeTabIndex.set(index);
    if (index === 2 && !this.historyLoaded) {
      this.loadDirectoryEntries();
      this.loadAuditLog();
    }
  }

  private loadDirectoryEntries(): void {
    forkJoin({
      types: this.directoryService.getEventTypes(),
      categories: this.directoryService.getEventCategories(),
    }).subscribe({
      next: ({ types, categories }) => {
        this.availableActions.set(types);
        this.availableCategories.set(categories);
        this.eventTypeLabelMap = new Map(types.map((t) => [t.id, t.displayLabel]));
        this.eventCategoryLabelMap = new Map(categories.map((c) => [c.id, c.displayLabel]));
      },
    });
  }

  loadAuditLog(): void {
    if (!this.collectionUid) return;

    const collection = this.collection();
    if (!collection) {
      this.auditLoading.set(false);
      return;
    }

    if (!canViewDocumentAuditLog(collection)) {
      this.auditEntries.set([]);
      this.auditTotalSize.set(0);
      this.auditLoading.set(false);
      this.historyLoaded = true;
      return;
    }

    this.auditLoading.set(true);

    this.detailService
      .getAuditLog(this.collectionUid, this.auditPageSize(), this.auditPageIndex())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.auditEntries.set(res.entries);
          this.auditTotalSize.set(res.resultsCount ?? res.totalSize ?? res.entries.length);
          this.auditLoading.set(false);
          this.historyLoaded = true;
        },
        error: () => {
          this.auditLoading.set(false);
          this.historyLoaded = false;
        },
      });
  }

  onAuditPageChange(event: PageEvent): void {
    this.auditPageSize.set(event.pageSize);
    this.auditPageIndex.set(event.pageIndex);
    this.loadAuditLog();
  }

  onAuditSort(sort: Sort): void {
    this.sortActive.set(sort.active);
    this.sortDirection.set(sort.direction);
  }

  eventLabel(eventId: string): string {
    return (
      this.eventTypeLabelMap.get(eventId) ??
      eventId.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
    );
  }

  categoryLabel(category: string): string {
    return (
      this.eventCategoryLabelMap.get(category) ??
      category
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, (c) => c.toUpperCase())
        .replace('event ', '')
        .replace(' Category', '')
    );
  }

  avatarColor = avatarColor;
}
