import {
  NxsDateInputComponent,
  NXS_PERMISSIONS_PANEL_ID,
  NXS_PRIMITIVE_IDS,
  NxsActionMenuComponent,
  NxsAvatarComponent,
  NxsBreadcrumbsComponent,
  NxsCardComponent,
  NxsDocumentListComponent,
  NxsDocumentToolbarComponent,
  NxsDomainHintComponent,
  NxsDriveDialogComponent,
  NxsFolderPickerDialogComponent,
  NxsRenameDialogComponent,
  NxsErrorStateComponent,
  NxsFolderHeaderComponent,
  NxsPagerComponent,
  NxsPermissionsPanelComponent,
  NxsShareExternalDialogComponent,
  NxsSpinnerComponent,
  NxsTagComponent,
  NxsTagEditorComponent,
  NxsThumbnailComponent,
  NxsUpdatePermissionDialogComponent,
  NxsUploadQueue,
  NxsUploadQueueComponent,
  nxsAceTimeFrame,
  nxsDownloadCsv,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  nxsOpenPublishDialog,
  nxsToggleFavorite,
  nxsVersionLabel,
  type NxsBreadcrumbItem,
  type NxsColumnFilterDefinition,
  type NxsColumnFilterOption,
  type NxsColumnFilterValue,
  type NxsDateRangeFilterValue,
  type NxsDocumentListColumn,
  type NxsDocumentListRowAction,
  type NxsDocumentListSort,
  type NxsDriveDialogData,
  type NxsErrorStatus,
  type NxsFolderPickerDialogData,
  type NxsFolderPickerDialogResult,
  type NxsRenameDialogData,
  type NxsMenuAction,
  type NxsPickableColumn,
  type NxsShareExternalDialogData,
  type NxsToolbarAction,
  type NxsUpdatePermissionDialogData,
  NxsToastService,
  NxsViewerLauncher,
  nxsDocumentName,
  nxsHeaderActionEntries,
  nxsHeaderActionPressed,
  type NxsHeaderActionState,
  provideNxsToast,
} from '@nuxeo/satori-platform/components';

import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  LOCALE_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, UrlTree } from '@angular/router';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  forkJoin,
  from,
  of,
  Subject,
  throwError,
  timer,
  toArray,
  EMPTY,
  type Observable,
} from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  expand,
  filter,
  finalize,
  map,
  mergeMap,
  reduce,
  switchMap,
  tap,
} from 'rxjs/operators';

import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatButtonModule } from '@angular/material/button';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTableModule } from '@angular/material/table';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatChipsModule } from '@angular/material/chips';

import {
  NuxeoDocument,
  NuxeoAcl,
  NuxeoAce,
  AuditEntry,
  DirectoryEntry,
  browseFolderFiltersActive,
  type BrowseFolderFilters,
  BrowseService,
  BrowseContextService,
  ClipboardTargetService,
  decodeNuxeoPathSegment,
  nuxeoBreadcrumbTitles,
  parseBrowseNuxeoPathFromRouterUrl,
  isBrowseRouterUrl,
  nuxeoPathsEqualFlexible,
  normalizeNuxeoPath,
  DocumentChanges,
  DocumentDetailService,
  DirectoryService,
  DocumentImportService,
  SelectionService,
  docTypeIcon,
  avatarColor,
  isFolderishDocument,
  canAddChildren,
  canManageDocumentPermissions,
  mergeDocumentPermissionsContext,
  canWriteDocument,
  canTagDocument,
  canRemoveDocument,
  canShowRemoveDocumentAction,
  canShowWriteDocumentAction,
  hasDocumentPermissionsEnricher,
  canViewDocumentAuditLog,
  auditActivityLabel,
  DOMAIN_CONTAINER_GUIDANCE_KEY,
  isDomainParentType,
  isRestrictedImportParentPath,
  PERMISSION_DENIED_KEY,
  isPermissionDeniedError,
  isMailSendError,
  mailSendFailureMessage,
  resolveAcePrincipal,
  CURRENT_USERNAME,
  ADMIN_ACCESS_CHECKS,
  shouldShowUserWorkspaceBreadcrumbs,
  postTrashBrowseRouterUrl,
  isCollectionDocument,
  formatHierarchicalL10nLabel,
  formatRelativeTime,
  permissionRightLabel,
  DocTypeLabelPipe,
  ContentModelService,
  resolveCreatableSubtypes,
  titleFromFileName,
  PageSizeService,
  UserService,
  BROWSE_SIZE_BANDS,
  type BrowseFlag,
  type BrowseSizeBand,
  type ImportFileEntry,
  type NuxeoUser,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  ConfirmDialogComponent,
  ConfirmDialogData,
  EditCollectionDialogComponent,
  EditCollectionDialogData,
  EditMetadataDialogComponent,
  type EditMetadataDialogData,
  ExportService,
  ShareDialogComponent,
  ShareDialogData,
  trashDocumentConfirmData,
  trashSelectedDocumentsConfirmData,
  provideSatoriDateAdapter,
  provideTranslatedDatepickerIntl,
  DocumentActionsService,
  BROWSE_PREVIEW_PARAM,
  DocumentOpener,
  viewerShowsFile,
} from '@nuxeo/satori-platform/ui';

import {
  DeletePermissionDialogComponent,
  DeletePermissionDialogData,
} from '@agentic-ui/shared-permission-dialogs';

import {
  AppExtensionsService,
  EXTENSION_SLOTS,
  descriptorLabel,
  ExtensionActionRegistry,
  ExtensionComponentRegistry,
  ExtensionOutletComponent,
  ExtensionRuleContextService,
  type ExtensionActionDescriptor,
  type ExtensionColumnDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';

import {
  ALL_COLUMNS,
  ColumnDef,
  loadColumnVisibility,
  saveColumnSettings,
} from '../column-settings-dialog/column-settings-dialog';
import { CreateImportDialogComponent } from '../create-import/create-import-dialog.component';
import {
  NO_CONTENT_MODEL,
  importBlobTypesAllowed,
  importDocTypeFor,
} from '../create-import/import-doc-type';
import type { MainBlobContentModel } from '../create-import/main-blob-type';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/**
 * The packaged column set as descriptors, for an injector where Layer 1
 * registration has not run. Derived from `ALL_COLUMNS` rather than restated, so
 * there is one list to keep in step instead of two.
 */
const FALLBACK_COLUMN_DESCRIPTORS: readonly ExtensionColumnDescriptor[] = ALL_COLUMNS.map(
  (col, index) => ({
    id: `app.documentList.${col.key}`,
    label: col.label,
    field: col.key,
    order: (index + 1) * 10,
    ...(col.visible ? {} : { hiddenByDefault: true }),
  }),
);

/**
 * The Nuxeo property each sortable column orders by on the server.
 *
 * Only these five: every browse source — `@children`, `tree_children` and
 * `default_content_collection` — was checked to sort by each of them, and they are the columns Nuxeo
 * Web UI's folder and collection views sort. A column outside this map gets a plain header, because
 * `@children` answers a property it cannot sort by with an empty page rather than an error.
 */
const SORT_FIELDS: Readonly<Record<string, string>> = {
  title: 'dc:title',
  modified: 'dc:modified',
  lastContributor: 'dc:lastContributor',
  created: 'dc:created',
  author: 'dc:creator',
};

/** The Permissions tab's place in the tab group: View, Permissions, History, Trash. */
const PERMISSIONS_TAB_INDEX = 1;
const HISTORY_TAB_INDEX = 2;

/** A filter's ISO day as the local-midnight `Date` the listing's date filters take. */
function filterDay(iso: string | null | undefined): Date | null {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function filterStrings(value: NxsColumnFilterValue | undefined): readonly string[] {
  return Array.isArray(value) ? (value as readonly string[]) : [];
}

function filterRange(value: NxsColumnFilterValue | undefined): NxsDateRangeFilterValue | null {
  return value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? (value as NxsDateRangeFilterValue)
    : null;
}

/** The column filters as the server takes them. */
function browseFiltersOf(
  values: Readonly<Record<string, NxsColumnFilterValue>>,
): BrowseFolderFilters {
  const title = values['title'];
  const modified = filterRange(values['modified']);
  const created = filterRange(values['created']);
  return {
    text: typeof title === 'string' ? title : '',
    types: filterStrings(values['type']),
    modifiedFrom: filterDay(modified?.from),
    modifiedTo: filterDay(modified?.to),
    createdFrom: filterDay(created?.from),
    createdTo: filterDay(created?.to),
    authors: filterStrings(values['author']),
    contributors: filterStrings(values['contributor']),
    states: filterStrings(values['state']),
    natures: filterStrings(values['nature']),
    coverages: filterStrings(values['coverage']),
    subjects: filterStrings(values['subjects']),
    sizes: filterStrings(values['size']) as readonly BrowseSizeBand[],
    flags: filterStrings(values['flags']) as readonly BrowseFlag[],
  };
}

/** The label a user is offered by: their name, or their id when they have none. */
function userFilterLabel(user: NuxeoUser): string {
  const name = [user.properties?.firstName, user.properties?.lastName]
    .filter((part) => !!part)
    .join(' ')
    .trim();
  return name || user.id;
}

/**
 * Session-storage key the app shell writes the share link's landing path under. Duplicated as a
 * literal in apps/nuxeo-ui/src/app/auth/share-token.util.ts because a feature library cannot import the
 * app; keep the two in step.
 */
const SHARED_DOCUMENT_STORAGE_KEY = 'nxs.sharedDocumentPath';

/**
 * How long a changed filter waits before the listing reloads.
 *
 * The filters run on the server now, so each keystroke would otherwise be a request. The loader's
 * `switchMap` already makes that *correct* — a superseded answer is discarded — so this is only
 * about not asking sixteen times for what one request answers. Long enough to coalesce typing,
 * short enough that a pause feels like the list is keeping up.
 */
export const FILTER_DEBOUNCE_MS = 250;

/** How many rows "Select all items" asks for at a time, and the most pages it will read. */
const SELECT_ALL_LIMIT = 1000;
const SELECT_ALL_PAGES_MAX = 20;
/** How many requests a bulk delete keeps in flight at once. */
const BULK_CONCURRENCY = 6;

/** The path of the folder a document at `path` is in; `undefined` without a path or a parent. */
function parentPathOf(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const trimmed = path.replace(/\/+$/, '');
  const at = trimmed.lastIndexOf('/');
  return at > 0 ? trimmed.slice(0, at) : undefined;
}

/**
 * A document's favourite, subscription and lock state, as the header's toggles read it from their
 * `flags`: from the `favorites` and `subscribedNotifications` enrichers and the lock owner.
 */
function documentToggleFlags(
  doc: NuxeoDocument | null,
): Readonly<Record<'favorite' | 'subscribed' | 'locked', boolean>> {
  const subscriptions = doc?.contextParameters?.['subscribedNotifications'];
  return {
    favorite: doc?.contextParameters?.favorites?.isFavorite === true,
    subscribed: Array.isArray(subscriptions) && subscriptions.length > 0,
    locked: !!(doc?.lockOwner || doc?.lockCreated),
  };
}

@Component({
  selector: 'lib-browse',
  standalone: true,
  providers: [
    provideSatoriDateAdapter(),
    provideTranslatedDatepickerIntl(),
    provideNxsToast(),
    provideNxsThumbnailCache(),
  ],
  imports: [
    NxsDateInputComponent,
    NxsActionMenuComponent,
    NxsAvatarComponent,
    NxsBreadcrumbsComponent,
    NxsCardComponent,
    NxsDocumentListComponent,
    NxsDocumentToolbarComponent,
    NxsDomainHintComponent,
    NxsErrorStateComponent,
    NxsFolderHeaderComponent,
    NxsPagerComponent,
    NxsSpinnerComponent,
    NxsTagComponent,
    NxsTagEditorComponent,
    NxsThumbnailComponent,
    NxsUploadQueueComponent,
    DocTypeLabelPipe,
    TranslatePipe,
    DatePipe,
    NgTemplateOutlet,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    RouterLink,
    MatTabsModule,
    MatTableModule,
    MatSortModule,
    MatMenuModule,
    MatTooltipModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatChipsModule,
    ExtensionOutletComponent,
    NxsPermissionsPanelComponent,
  ],
  templateUrl: './browse.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './browse.scss',
})
export class BrowseComponent {
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroyRef = inject(DestroyRef);

  private readonly router = inject(Router);
  private readonly browseService = inject(BrowseService);
  private readonly browseContext = inject(BrowseContextService);
  private readonly clipboardTargetService = inject(ClipboardTargetService);
  private readonly detailService = inject(DocumentDetailService);
  private readonly documentChanges = inject(DocumentChanges);
  private readonly directoryService = inject(DirectoryService);
  private readonly userService = inject(UserService);
  private readonly injector = inject(Injector);
  readonly selectionService = inject(SelectionService);
  private readonly extensions = inject(AppExtensionsService);
  private readonly ruleContext = inject(ExtensionRuleContextService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  private readonly componentRegistry = inject(ExtensionComponentRegistry);
  private readonly clipboard = inject(Clipboard);
  private readonly fileActions = inject(DocumentActionsService);
  private readonly viewer = inject(NxsViewerLauncher);
  private readonly opener = inject(DocumentOpener);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(NxsToastService);
  private readonly exports = inject(ExportService);
  private readonly importService = inject(DocumentImportService);
  private readonly contentModel = inject(ContentModelService);
  /** Files dropped on the list: each one's progress and outcome, through the import's own queue. */
  readonly droppedUploads = new NxsUploadQueue();
  /** The folder the dropped files go into, kept for a retry after the page has moved on. */
  private droppedUploadPath: string | null = null;
  /**
   * The types a file can be created as in that folder (`importBlobTypesAllowed`), read when the
   * files were dropped and kept with the path, so a retry types its files as the first run did.
   */
  private droppedUploadTypes: readonly string[] = [];
  /** A drop whose folder's types are being read: a second drop is turned away until it is done. */
  private resolvingDroppedTypes = false;
  private readonly currentUsername = inject(CURRENT_USERNAME);
  private readonly adminAccess = inject(ADMIN_ACCESS_CHECKS);

  // Core state
  readonly entries = signal<NuxeoDocument[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Which error state `error` shows: the status of the request that failed. */
  readonly errorStatus = signal<NxsErrorStatus>(500);
  readonly currentDoc = signal<NuxeoDocument | null>(null);
  /** The folder the address names when it could not be opened — refused, missing or failing. */
  private readonly unopenedPath = signal<string | null>(null);
  /** The address whose folder is on screen, as it was asked for. */
  private openedPath: string | null = null;
  /** Nuxeo's count of the folder's entries; negative when it did not count them. */
  readonly totalSize = signal(0);
  /** The page size every list shares: a size chosen on another list is the size here. */
  private readonly pageSizes = inject(PageSizeService);
  readonly pageSize = this.pageSizes.size;
  readonly pageSizeOptions: readonly number[] = this.pageSizes.options;
  readonly pageIndex = signal(0);
  readonly hasNextPage = signal(false);
  /** The server-side order, or `null` for the source's own. Kept across folders, like Web UI. */
  readonly listSort = signal<NxsDocumentListSort | null>(null);
  private currentNuxeoPath = '/';
  /** A document the New / Import dialog just created, to open once its folder lists it. */
  private createdToOpen: {
    readonly uid: string;
    readonly path: string;
    /** The launcher's openings then: any later opening drops this one. */
    readonly openings: number;
    /**
     * Named by a link (`?preview=<uid>`, Copy link's address for a file) rather than created: a
     * file the viewer cannot show opens on its plain document page, not one waiting for a new file.
     */
    readonly linked?: boolean;
  } | null = null;
  /** Skips the initial contentRefreshTick effect run to avoid duplicate folder loads. */
  private lastSeenContentRefreshTick = -1;
  /** Skips the initial clipboardPasteTick effect run. */
  private lastSeenClipboardPasteTick = -1;
  /** Clipboard paste results not yet visible in @children (eventual consistency on Cloud). */
  private readonly pendingPasteEntries = new Map<string, NuxeoDocument>();
  /**
   * The same pending rows as a signal, so a `computed()` can see them.
   *
   * A paste is optimistic because `@children` is eventually consistent, so the new rows live only
   * in `entries()` until the server catches up. The filtered listing needs to know which rows those
   * are: they are the only ones the server's query has not judged.
   */
  private readonly pendingPasteList = signal<NuxeoDocument[]>([]);
  readonly browsePath = signal('/');
  private readonly browsePath$ = new Subject<{
    nuxeoPath: string;
    pageIndex: number;
    /** True for a reload a changed filter asked for, which must not blank the table. */
    filterChange?: boolean;
    /** True for a new order, page or page size: the rows on screen stay until the new ones land. */
    keepRows?: boolean;
  }>();

  // Details side panel
  readonly panelOpen = signal(false);
  readonly panelSubTab = signal<'info' | 'tags' | 'activity'>('info');
  /**
   * What the details panel describes: the one target when there is one — Show details and
   * Information open it for that document (NXSAT-882) — else the folder open.
   */
  readonly detailsDoc = computed<NuxeoDocument | null>(() => {
    // One target and nothing resolved for it yet (off the page, its read pending or failed): the
    // panel shows nothing rather than the folder, whose Tags tab would then take the edits.
    if (this.targetCount() === 1) return this.singleTarget();
    return this.currentDoc();
  });
  readonly tags = computed<string[]>(() => {
    const doc = this.detailsDoc();
    if (!doc) return [];
    const raw = doc.properties?.['nxtag:tags'] as Array<{ label: string } | string> | undefined;
    if (!raw) return [];
    return raw.map((t) => (typeof t === 'string' ? t : t.label));
  });
  readonly activityEntries = signal<AuditEntry[]>([]);
  readonly activityLoading = signal(false);

  readonly canTag = computed(() => canTagDocument(this.detailsDoc()));

  // Tabs
  readonly activeTabIndex = signal(0);

  // Permissions tab
  readonly permissionsLoaded = signal(false);
  readonly permissionsLoading = signal(false);
  /**
   * Bumped by every permissions read and by every change of folder, so an answer is applied only
   * by the read that is still current. Comparing paths or uids cannot tell a first visit to a
   * folder from a return to it.
   */
  private permissionsRequest = 0;
  readonly permissionsPanelId = NXS_PERMISSIONS_PANEL_ID;
  /** The panel's writes can change the external-user shares this tab reads itself. */
  readonly onPermissionsChanged = () => this.reloadPermissions();
  /**
   * The document's own pending and effective external shares, as document detail and collections
   * list them. An inherited share is the parent's to edit, and an archived one has expired.
   */
  readonly externalAces = computed<NuxeoAce[]>(() => {
    const acls = this.currentDoc()?.contextParameters?.['acls'] as NuxeoAcl[] | undefined;
    if (!acls) return [];
    return acls
      .filter((acl) => acl.name !== 'inherited')
      .flatMap((acl) => acl.aces)
      .filter(
        (ace) =>
          ace.externalUser &&
          ace.granted &&
          (ace.status === 'pending' || ace.status === 'effective'),
      );
  });
  /**
   * With nothing targeted, the header offers the open folder's own Edit and Delete, as before the
   * item actions (NXSAT-882): the folder's More menu has neither, so they are the only way to edit
   * or trash the folder from where it is browsed.
   */
  readonly canWriteCurrentDoc = computed(() => canWriteDocument(this.currentDoc()));
  readonly canRemoveCurrentDoc = computed(() => canRemoveDocument(this.currentDoc()));
  readonly canCreateContentHere = computed(() => {
    const doc = this.currentDoc();
    if (!doc || doc.type === 'Favorites' || !canAddChildren(doc) || !this.isBrowseFolderish(doc)) {
      return false;
    }
    return !isDomainParentType(doc.type) && !isRestrictedImportParentPath(doc.path);
  });

  // ── Header actions on the checked rows, or the active row (NXSAT-882) ──

  /** The document list's active row: clicked or focused while nothing is checked. */
  readonly activeRowId = signal<string | null>(null);
  /** The active row's document, while it is on the page. */
  readonly activeEntry = computed(() => {
    const id = this.activeRowId();
    return id ? (this.entries().find((doc) => doc.uid === id) ?? null) : null;
  });
  /**
   * How many documents the header actions apply to: the checked ones, or the active row when none
   * is checked (UX guide, Behaviours, "Header actions").
   */
  readonly targetCount = computed(() => {
    const checked = this.selectionService.selectedCount();
    if (checked > 0) return checked;
    return this.activeEntry() ? 1 : 0;
  });
  /** The one target's id, when there is exactly one. */
  private readonly singleTargetId = computed<string | null>(() => {
    const ids = [...this.selectionService.selectedIds()];
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) return null;
    return this.activeEntry()?.uid ?? null;
  });
  /**
   * The one target as Browse has it, with its favourite, subscription and lock state once read:
   * the listing does not carry them, so the target is read in full when it becomes the one.
   */
  private readonly targetState = signal<{ uid: string; doc: NuxeoDocument } | null>(null);
  private readonly targetLoading = signal(false);
  /** An operation on the target (lock, favourite, subscription) is in flight. */
  private readonly targetBusy = signal(false);
  private readonly targetRequests$ = new Subject<string | null>();
  /**
   * Counts reads of the target, so only the latest one applies: a slow first read arriving after the
   * re-read a toggle started would otherwise put the state from before the toggle back.
   */
  private targetReadSeq = 0;
  /** The one target: its full read when it has arrived, else its row. */
  readonly singleTarget = computed<NuxeoDocument | null>(() => {
    const id = this.singleTargetId();
    if (!id) return null;
    const state = this.targetState();
    if (state?.uid === id) return state.doc;
    return this.entries().find((doc) => doc.uid === id) ?? null;
  });
  /** Whether the header shows its actions at all: only with a selection or an active row. */
  readonly hasHeaderTargets = computed(() => this.targetCount() > 0);
  /**
   * The active row's name, which the action bar adds to each header button's accessible name —
   * `Copy link “Product imagery”` — so the button says what it acts on. Blank while any row is
   * checked: the prototype names only the active row (NXSAT-879).
   */
  readonly headerTargetName = computed(() => {
    if (this.selectionService.selectedCount() > 0) return '';
    const active = this.activeEntry();
    return active ? this.documentName(active) : '';
  });

  /** The interface state the header's toggles read, published only to the header's own context. */
  private readonly targetFlags = computed<Readonly<Record<string, boolean>>>(() => {
    const id = this.singleTargetId();
    const state = this.targetState();
    const doc = state && state.uid === id ? state.doc : null;
    return {
      ...documentToggleFlags(doc),
      // Until the target's state has arrived, which toggle half applies is unknown.
      'busy.target': this.targetLoading() || this.targetBusy() || (!!id && !doc),
    };
  });

  /**
   * The rule context the header's actions are resolved and run against: the target as the focused
   * document when there is one, and `selectionCount` counting targets, so the cardinality rules
   * count an active row too. With several targets there is no focused document.
   */
  readonly headerActionContext = computed<ExtensionRuleContext>(() => ({
    ...this.ruleContext.context(),
    document: this.targetCount() === 1 ? this.singleTarget() : null,
    selectionCount: this.targetCount(),
    flags: this.targetFlags(),
  }));

  /**
   * The `headerActions` slot, resolved for the targets, each entry with whether its rule passes.
   * Empty with no target.
   */
  private readonly headerResolved = computed(() => {
    if (!this.hasHeaderTargets()) return [];
    return this.extensions.resolveDetailed<ExtensionActionDescriptor>(
      EXTENSION_SLOTS.headerActions,
      this.headerActionContext(),
    );
  });

  /** The entries that apply to the targets: what the row and the More actions menu offer. */
  readonly headerActions = computed<readonly ExtensionActionDescriptor[]>(() =>
    this.headerResolved()
      .filter((entry) => entry.applies)
      .map((entry) => entry.element),
  );

  /** The pinned entries the targets do not suit: Copy link with several, Preview of a folder. */
  private readonly headerDisplaced = computed<readonly ExtensionActionDescriptor[]>(() =>
    this.headerResolved()
      .filter((entry) => !entry.applies && entry.element.pinned)
      .map((entry) => entry.element),
  );

  /** Nuxeo refuses every target as a collection member, so Add to collection has nothing to add. */
  private readonly noCollectableTargets = computed(() => {
    const ids = [...this.selectionService.selectedIds()];
    if (ids.length === 0) {
      const active = this.activeEntry();
      return !!active && this.isNotCollectable(active);
    }
    const refused = this.selectionService.selectedNotCollectable();
    return ids.every((id) => refused.has(id));
  });

  /**
   * The header's actions as the action bar renders them: labels translated, enabled rules applied,
   * groups for the dividers, and the toggles' state. The mapping is `nxsHeaderActionEntries`, shared
   * with the Trash and the action bar's stories; this adds what only Browse knows.
   */
  readonly headerEntries = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    const context = this.headerActionContext();
    // A fixed row (NXSAT-906): a pinned entry the targets do not suit moves into the menu, disabled,
    // and the menu's first entries take its place, so three contextual actions stay visible.
    return nxsHeaderActionEntries(
      this.headerActions(),
      (action) => this.headerState(action, context),
      { displaced: this.headerDisplaced() },
    );
  });

  /** What only Browse knows about one entry: its label, whether it can run, and a toggle's state. */
  private headerState(
    action: ExtensionActionDescriptor,
    context: ExtensionRuleContext,
  ): NxsHeaderActionState {
    const notCollectable =
      action.id === 'app.headerActions.addToCollection' && this.noCollectableTargets();
    // The descriptor's own `pressedRule` outranks Browse's state for a packaged toggle.
    const pressed = this.extensions.evaluatePressed(
      action,
      context,
      nxsHeaderActionPressed(action.id, context, this.panelOpen()),
    );
    return {
      label: descriptorLabel(action, (key) => this.translate.instant(key)),
      disabled: notCollectable || !this.extensions.evaluateRule(action.enabledRule, context),
      ...(notCollectable
        ? { tooltip: this.translate.instant('browse.header-actions.not-collectable') }
        : {}),
      ...(pressed === undefined ? {} : { pressed }),
    };
  }

  /** The bar's handler, for the action bar rendered by ID, which binds no outputs. */
  readonly headerActionHandler = (entry: NxsToolbarAction): void => this.runHeaderEntry(entry);
  readonly actionBarId = NXS_PRIMITIVE_IDS.actionBar;
  readonly canManageCurrentPermissions = computed(() =>
    canManageDocumentPermissions(this.currentDoc()),
  );
  /**
   * The type's `userVisiblePermissions` from the permissions read, the rights the external-share
   * dialogs offer. Held apart from `currentDoc`, which every listing refresh replaces with a read
   * that does not ask for them.
   */
  private readonly typeRights = signal<{ uid: string; permissions: string[] } | null>(null);
  private readonly visiblePermissions = computed(() => {
    const rights = this.typeRights();
    return rights && rights.uid === this.currentDoc()?.uid ? rights.permissions : undefined;
  });
  readonly actionInProgress = signal<string | null>(null);

  // History tab
  readonly auditEntries = signal<AuditEntry[]>([]);
  readonly auditLoading = signal(false);
  readonly auditTotalSize = signal(0);
  readonly auditPageSize = signal(10);
  readonly auditPageIndex = signal(0);
  private historyLoaded = false;
  /**
   * History-tab filter and sort state, as signals.
   *
   * These were plain fields, and `filteredAuditEntries` below is a `computed()`
   * that reads them. A computed only recomputes when a tracked *signal*
   * dependency changes, so its sole dependency was `auditEntries` — every
   * filter keystroke and every column sort updated the field, left the memoised
   * value in place, and the History tab did not move. The browse document list
   * next to it already held its filters in signals; this half had been missed.
   */
  readonly filterUsername = signal('');
  readonly filterDateFrom = signal<Date | null>(null);
  readonly filterDateTo = signal<Date | null>(null);
  readonly filterAction = signal('');
  readonly filterCategory = signal('');
  readonly availableActions = signal<DirectoryEntry[]>([]);
  readonly availableCategories = signal<DirectoryEntry[]>([]);
  readonly eventTypeLabelMap = signal<Record<string, string>>({});
  readonly eventCategoryLabelMap = signal<Record<string, string>>({});
  readonly sortActive = signal('eventDate');
  readonly sortDirection = signal<'asc' | 'desc' | ''>('desc');

  readonly filteredAuditEntries = computed(() => {
    let entries = this.auditEntries();
    const username = this.filterUsername();
    const dateFrom = this.filterDateFrom();
    const dateTo = this.filterDateTo();
    const action = this.filterAction();
    const category = this.filterCategory();
    const sortActive = this.sortActive();
    const sortDirection = this.sortDirection();

    if (username) {
      const term = username.toLowerCase();
      entries = entries.filter((e) => e.principalName?.toLowerCase().includes(term));
    }
    if (dateFrom) {
      const from = dateFrom.getTime();
      entries = entries.filter((e) => new Date(e.eventDate).getTime() >= from);
    }
    if (dateTo) {
      const to = dateTo.getTime() + 86_400_000;
      entries = entries.filter((e) => new Date(e.eventDate).getTime() < to);
    }
    if (action) {
      entries = entries.filter((e) => e.eventId === action);
    }
    if (category) {
      entries = entries.filter((e) => e.category === category);
    }
    if (sortActive && sortDirection) {
      const dir = sortDirection === 'asc' ? 1 : -1;
      const key = sortActive as keyof AuditEntry;
      entries = [...entries].sort((a, b) => {
        const va = String(a[key] ?? '');
        const vb = String(b[key] ?? '');
        return va.localeCompare(vb) * dir;
      });
    }
    return entries;
  });

  // Trash tab
  readonly trashedDocs = signal<NuxeoDocument[]>([]);
  readonly trashLoading = signal(false);
  private trashLoaded = false;

  // View toggle
  readonly viewMode = signal<'list' | 'card'>('list');
  readonly csvExporting = signal(false);

  // ── Column settings ──
  //
  // Three layers, narrowest last: packaged descriptors registered into the
  // `documentList` slot, then the manifest's hide/reorder/relabel by id, then the
  // user's own picker. `columns` is computed rather than a signal so a manifest
  // change reflows without a reload; the user's choice is the only mutable part.

  /** Keys the user switched on, or `null` if they have never chosen. */
  private readonly userVisibleKeys = signal<readonly string[] | null>(loadColumnVisibility());

  /**
   * Descriptors resolved through Layer 1, falling back to the packaged list.
   *
   * The fallback matters: a bare `TestBed` has no `APP_INITIALIZER`, so the slot
   * is empty there, and rendering a document list with no columns at all would be
   * a worse failure than using the defaults. This mirrors how `app-config` treats
   * an absent manifest — tolerant, with the packaged values reproducing the
   * pre-Layer-1 behaviour exactly.
   */
  private readonly columnDescriptors = computed<readonly ExtensionColumnDescriptor[]>(() => {
    const resolved = this.extensions.resolve<ExtensionColumnDescriptor>(
      EXTENSION_SLOTS.documentList,
      this.ruleContext.context(),
    );
    return resolved.length > 0 ? resolved : FALLBACK_COLUMN_DESCRIPTORS;
  });

  readonly columns = computed<ColumnDef[]>(() => {
    const chosen = this.userVisibleKeys();
    return this.columnDescriptors().map((descriptor) => ({
      key: descriptor.field,
      label: descriptor.label,
      // Carried through so the template can prefer the key; `ColumnDef` is a view model, and
      // resolving here would mean the header stopped following a language change.
      labelKey: descriptor.labelKey,
      visible: chosen ? chosen.includes(descriptor.field) : !descriptor.hiddenByDefault,
    }));
  });

  readonly visibleColumns = computed(() => this.columns().filter((c) => c.visible));

  /** Title keys every row; the picker will not let a user switch it off. */
  readonly requiredColumnKeys: readonly string[] = ['title'];

  /** What Reset returns to: the descriptors' defaults, so a manifest-hidden column stays hidden. */
  readonly defaultColumnKeys = computed(() =>
    this.columnDescriptors()
      .filter((descriptor) => !descriptor.hiddenByDefault)
      .map((descriptor) => descriptor.field),
  );

  /**
   * The active language as a signal. `translate.instant` is not reactive, so the picker's
   * labels read this to follow a language change.
   */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );

  /** The columns as the picker offers them: names resolved for the active language. */
  readonly pickerColumns = computed<readonly NxsPickableColumn[]>(() => {
    this.currentLang();
    return this.columns().map((column) => ({
      key: column.key,
      label: descriptorLabel(column, (key) => this.translate.instant(key)),
      visible: column.visible,
    }));
  });

  /**
   * The browse document context menu, resolved through Layer 1.
   *
   * Share, Notify Me / Unsubscribe and Export were three fixed `mat-menu-item`
   * elements here. They are the same three, in the same order, with the same
   * icons; what changed is that each is addressable by id, so a manifest can
   * hide, reorder, relabel or gate one, and a customer library can add a fourth
   * with a registration instead of an edit to this template.
   */
  readonly contextMenuActions = computed<readonly ExtensionActionDescriptor[]>(() =>
    this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS.contextMenu,
      this.ruleContext.context(),
    ),
  );

  /** The context menu as `nxs-action-menu` renders it: labels translated, enabled rules applied. */
  readonly contextMenuItems = computed<readonly NxsMenuAction[]>(() => {
    this.currentLang();
    return this.contextMenuActions().map((action) => ({
      id: action.id,
      label: descriptorLabel(action, (key) => this.translate.instant(key)),
      icon: action.icon,
      disabled: !this.isContextMenuActionEnabled(action),
    }));
  });

  /**
   * Publish this surface's interface state so the context-menu rules can read it.
   *
   * `app.rules.isSubscribed` decides which half of the Notify Me / Unsubscribe
   * toggle is offered, and subscription state is not on the document model the
   * rule context carries — it is an enricher on the folder this page loaded.
   * Cleared on destroy, so the next surface does not inherit it.
   */
  private readonly publishFlagsToRuleContext = effect(() =>
    this.ruleContext.flags.set({ subscribed: this.isSubscribed() === true }),
  );
  // Filters
  /**
   * The column filters applied, by filter key (`title`, `type`, `created`, ...). The document list
   * edits it from its headers, and a folder change clears it: filters belong to the list on screen.
   */
  readonly columnFilters = signal<Readonly<Record<string, NxsColumnFilterValue>>>({});

  /**
   * The filters as the server takes them, and as one comparable string.
   *
   * The key is what tells a real change from a recompute: the `Date` objects behind a range are
   * new instances on every recompute, so comparing the filter object itself would reload the
   * listing for a value that had not changed.
   */
  private readonly currentFilters = computed<BrowseFolderFilters>(() =>
    browseFiltersOf(this.columnFilters()),
  );

  private readonly filterKey = computed(() => JSON.stringify(this.columnFilters()));

  /** Whether a column filter is narrowing the listing. Asked of the service, so one rule decides. */
  readonly filtersActive = computed(() => browseFolderFiltersActive(this.currentFilters()));

  /**
   * True when the **server** applied the filters, so the rows, the count and the pages on screen
   * already describe the whole folder rather than one page of it.
   *
   * False for the repository root, whose listing no query reproduces; there the filters still run
   * over what was loaded.
   */
  private readonly serverFiltered = signal(false);

  /** True while a changed filter's listing is on its way, so the toolbar can say so. */
  readonly filtering = signal(false);

  /**
   * True while a new order, page or page size is on its way. The rows stay on screen, dimmed and
   * marked busy, instead of the whole table giving way to a spinner: the header keeps its keyboard
   * focus, and the list does not jump.
   */
  readonly refreshing = signal(false);

  /**
   * The types the container holds, for the dropdown — fetched once per folder, when it opens.
   *
   * Separate from the rows because the rows are filtered: see
   * `BrowseService.getBrowseFolderTypes`.
   */
  private readonly folderTypes = signal<readonly string[]>([]);
  /** The folder {@link folderTypes} describes, so the fetch happens once per folder. */
  private folderTypesPath: string | null = null;
  /**
   * Bumped by {@link invalidateFolderTypes}, so an answer in flight when the folder changed under
   * it can be told from one that is still wanted.
   *
   * The path alone cannot: it says "another folder" but not "the same folder, invalidated since".
   * Open the dropdown, have the contents change while the request is out, and the pre-change answer
   * arrived afterwards and was adopted — offering a type that had just been deleted, or missing one
   * just created, until the dropdown was opened again. The scan this replaced carried a generation
   * counter for exactly this, and removing the scan removed the counter with it.
   */
  private folderTypesGeneration = 0;
  private readonly folderTypeRequests$ = new Subject<{ path: string; generation: number }>();

  /** The last contributors of the rows on screen, for a listing no query can read them from. */
  private rowContributors(): string[] {
    const ids = new Set<string>();
    for (const entry of this.entries()) {
      const id = entry.properties?.['dc:lastContributor'];
      if (typeof id === 'string' && id) ids.add(id);
    }
    return Array.from(ids).sort();
  }

  readonly distinctTypes = computed(() => {
    // The union of the fetched set and the page, never one alone. The fetched set is complete but
    // arrives only once the dropdown has been opened, and under an active type filter the page
    // holds that one type — so either source alone leaves the dropdown narrower than what is on
    // screen at some point in the sequence. A wider option list is never wrong; a missing option
    // is unreachable.
    const types = new Set<string>(this.folderTypes());
    for (const entry of this.entries()) {
      if (entry.type) types.add(entry.type);
    }
    return Array.from(types).sort();
  });

  /**
   * Whether a document passes the filters, by the same comparisons the server's NXQL makes.
   *
   * Used where no query reproduces the listing (the repository root) and for rows the page added
   * itself. The Flags filter reads what the row carries: the lock, and the `favorites` enricher.
   * A row that carries neither (a freshly pasted copy) is neither locked nor a favorite.
   */
  private matchesFilters(doc: NuxeoDocument): boolean {
    const filters = this.currentFilters();
    const props = doc.properties ?? {};
    const text = filters.text?.trim().toLowerCase();
    if (text && !doc.title.toLowerCase().includes(text)) return false;
    if (filters.types?.length && !filters.types.includes(doc.type)) return false;
    const inRange = (value: unknown, from?: Date | null, to?: Date | null): boolean => {
      if (!from && !to) return true;
      const time = new Date(String(value ?? '')).getTime();
      if (Number.isNaN(time)) return false;
      if (from && time < from.getTime()) return false;
      // The whole of the chosen day counts, as the server's exclusive next-midnight bound does:
      // the next local midnight, which a day of 23 or 25 hours does not reach by adding 24 hours.
      return !(to && time >= new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getTime());
    };
    if (!inRange(doc.lastModified, filters.modifiedFrom, filters.modifiedTo)) return false;
    if (!inRange(props['dc:created'], filters.createdFrom, filters.createdTo)) return false;
    const oneOf = (values: readonly string[] | undefined, actual: unknown): boolean =>
      !values?.length || (typeof actual === 'string' && values.includes(actual));
    if (!oneOf(filters.authors, props['dc:creator'])) return false;
    if (!oneOf(filters.contributors, props['dc:lastContributor'])) return false;
    if (!oneOf(filters.states, doc.state)) return false;
    if (!oneOf(filters.natures, props['dc:nature'])) return false;
    if (!oneOf(filters.coverages, props['dc:coverage'])) return false;
    if (filters.subjects?.length) {
      const held = Array.isArray(props['dc:subjects']) ? (props['dc:subjects'] as unknown[]) : [];
      if (
        !held.some((subject) => typeof subject === 'string' && filters.subjects?.includes(subject))
      )
        return false;
    }
    if (filters.flags?.length) {
      const locked = !!(doc.lockOwner || doc.lockCreated);
      const favorite = doc.contextParameters?.favorites?.isFavorite === true;
      if (!filters.flags.some((flag) => (flag === 'locked' ? locked : favorite))) return false;
    }
    if (filters.sizes?.length) {
      const content = props['file:content'];
      const length =
        typeof content === 'object' && content !== null
          ? Number((content as { length?: unknown }).length)
          : NaN;
      if (Number.isNaN(length)) return false;
      const inBand = filters.sizes.some((band) => {
        const [from, to] = BROWSE_SIZE_BANDS[band];
        return (from === null || length >= from) && (to === null || length < to);
      });
      if (!inBand) return false;
    }
    return true;
  }

  readonly filteredEntries = computed(() => {
    const docs = this.entries();
    if (!this.filtersActive()) return docs;
    if (!this.serverFiltered()) return docs.filter((doc) => this.matchesFilters(doc));

    // The server narrowed these, so they are not re-checked: `ILIKE` folds case in the database's
    // collation and `toLowerCase()` in the browser's, and for a character the two disagree on,
    // re-checking would hide a row the server matched — exactly the kind of difference that moving
    // the filter to the server removes. Only the optimistic paste rows appended to the server's
    // answer have been through no filter at all, so only they are judged here.
    const optimistic = new Set(this.pendingPasteList().map((doc) => doc.uid));
    if (optimistic.size === 0) return docs;
    return docs.filter((doc) => !optimistic.has(doc.uid) || this.matchesFilters(doc));
  });

  // Paging facts the listing is handed. The server pages the filtered listing, so these are its
  // own — except on the repository root, where the filters ran here over a listing the server
  // paged for something else: there the filtered set is all there is, and offering its next page
  // is what once left the control enabled beside zero filtered rows.
  private readonly clientFiltered = computed(() => this.filtersActive() && !this.serverFiltered());
  readonly listPageIndex = computed(() => (this.clientFiltered() ? 0 : this.pageIndex()));
  readonly listTotalSize = computed(() =>
    this.clientFiltered() ? this.filteredEntries().length : this.totalSize(),
  );
  readonly listHasNextPage = computed(() => (this.clientFiltered() ? false : this.hasNextPage()));

  /**
   * The count beside the toolbar: the server's total for the filtered folder, what a client-side
   * filter left, else Nuxeo's total — and nothing at all when Nuxeo did not count, because a page
   * of fifty from an uncounted folder is not "50 results".
   */
  readonly resultCount = computed<number | null>(() => {
    if (this.clientFiltered()) return this.filteredEntries().length;
    const total = this.totalSize();
    return total >= 0 ? total : null;
  });

  /**
   * Reloads the listing when a filter changes, debounced, from the first page.
   *
   * Page three of one filter is not page three of the next, so the index resets — the same reason
   * a new sort order starts again from the first page.
   *
   * `loadedFilterKey` starts as `null` and is set back to `null` whenever the filters are cleared
   * for a folder change: in both cases the load that is already happening carries the filters this
   * would ask for, so the next key becomes the baseline without a second request.
   */
  private loadedFilterKey: string | null = null;

  private readonly reloadWhenFiltersChange = effect(() => {
    const key = this.filterKey();
    untracked(() => {
      if (this.loadedFilterKey === key) return;
      const baseline = this.loadedFilterKey === null;
      this.loadedFilterKey = key;
      if (baseline) return;
      this.filtering.set(true);
      this.filterChanges$.next();
    });
  });

  private readonly filterChanges$ = new Subject<void>();

  /**
   * Collect the container's types, if they are not already in hand.
   *
   * Called when the type dropdown opens rather than when a folder loads, so a folder nobody filters
   * costs nothing.
   */
  loadFolderTypes(): void {
    const path = this.browsePath();
    if (this.folderTypesPath === path) return;
    this.folderTypesPath = path;
    this.folderTypeRequests$.next({ path, generation: this.folderTypesGeneration });
  }

  /** Forget the collected types, so the next dropdown opening fetches them again. */
  private invalidateFolderTypes(): void {
    this.folderTypesPath = null;
    this.folderTypes.set([]);
    // Anything already in flight now describes the folder as it was before this.
    this.folderTypesGeneration += 1;
  }

  /** The visible columns as the document list takes them: translated, sortable where the server sorts. */
  readonly listColumns = computed<readonly NxsDocumentListColumn[]>(() => {
    this.currentLang();
    const definitions = this.filterDefinitions();
    return this.visibleColumns().map((column) => ({
      key: column.key,
      label: descriptorLabel(column, (key) => this.translate.instant(key)),
      sortable: column.key in SORT_FIELDS,
      filters: definitions[column.key],
    }));
  });

  /**
   * The filters each column's header offers, from the UX guide: a text filter and a Type button on
   * the name, dates on Created and Modified, checkbox lists elsewhere. The Type filter sits beside
   * the name, and on the Type column too once that column is shown (the list draws one of the two,
   * by width). Version has none; the guide has no design for it.
   */
  private readonly filterDefinitions = computed<
    Readonly<Record<string, readonly NxsColumnFilterDefinition[]>>
  >(() => {
    this.currentLang();
    const text = (key: string): string => this.translate.instant(`browse.browse.${key}`);
    const list = (key: string, title: string, searchable = false): NxsColumnFilterDefinition => ({
      key,
      kind: 'options',
      title: text(title),
      searchable,
    });
    // Type is offered beside the name and, when its column is shown, on that column too: the list
    // draws one of the two, by how much room there is.
    return {
      title: [
        {
          key: 'title',
          kind: 'text',
          title: text('filter-name-title'),
          fieldLabel: text('filter-name-field'),
        },
        {
          key: 'type',
          kind: 'options',
          title: text('filter-type-title'),
          buttonLabel: text('filter-type-title'),
        },
      ],
      type: [{ key: 'type', kind: 'options', title: text('filter-type-title') }],
      modified: [{ key: 'modified', kind: 'date-range', title: text('filter-modified-title') }],
      created: [{ key: 'created', kind: 'date-range', title: text('filter-created-title') }],
      author: [list('author', 'filter-author-title', true)],
      lastContributor: [list('contributor', 'filter-contributor-title', true)],
      size: [list('size', 'filter-size-title')],
      state: [list('state', 'filter-state-title')],
      nature: [list('nature', 'filter-nature-title', true)],
      coverage: [list('coverage', 'filter-coverage-title', true)],
      subjects: [list('subjects', 'filter-subjects-title', true)],
      flags: [list('flags', 'filter-flags-title')],
    };
  });

  /**
   * What a checkbox-list filter offers, by filter key. Handed to the document list, which calls it
   * when a box opens: the list names no endpoint, this page does.
   */
  readonly loadFilterOptions = (key: string): Observable<readonly NxsColumnFilterOption[]> => {
    const text = (name: string): string => this.translate.instant(`browse.browse.${name}`);
    const fixed = (
      prefix: string,
      values: readonly string[],
    ): Observable<NxsColumnFilterOption[]> =>
      of(values.map((value) => ({ value, label: text(`${prefix}-${value}`) })));
    switch (key) {
      case 'type':
        // The page's types at once, the folder's as they arrive: the signal re-emits when they do.
        this.loadFolderTypes();
        return toObservable(this.distinctTypes, { injector: this.injector }).pipe(
          map((types) => types.map((type) => ({ value: type, label: type }))),
        );
      case 'author':
        return this.userService.searchUsersPaged('', 100).pipe(
          map((list) =>
            (list.entries ?? []).map((user) => ({
              value: user.id,
              label: userFilterLabel(user),
            })),
          ),
        );
      case 'contributor':
        return this.browseService.getBrowseFolderContributors(this.browsePath()).pipe(
          // The repository root is the one container no query reproduces, so it answers none: its
          // rows are all there is, and their contributors are the choices, as its types are.
          map((ids) => (ids.length > 0 ? ids : this.rowContributors())),
          map((ids) => ids.map((id) => ({ value: id, label: id }))),
        );
      case 'state':
        return fixed('state', ['project', 'approved', 'obsolete', 'deleted']);
      case 'size':
        return fixed('size', ['small', 'medium', 'large', 'huge']);
      case 'flags':
        return fixed('flag', ['locked', 'favorite']);
      case 'nature':
        return this.vocabulary('nature');
      case 'coverage':
        return this.l10nVocabulary('l10ncoverage');
      case 'subjects':
        return this.l10nVocabulary('l10nsubjects');
      default:
        return of([]);
    }
  };

  /**
   * A hierarchical vocabulary (coverage, subjects). A document stores a child as `parent/child`, so
   * that is the option's value, and the label names both, as the document page does.
   */
  private l10nVocabulary(directory: string): Observable<NxsColumnFilterOption[]> {
    return this.directoryService.getAllL10nEntries(directory).pipe(
      map((entries) =>
        entries
          .map((entry) => {
            const parent = entry.properties.parent;
            const value = parent ? `${parent}/${entry.id}` : entry.id;
            return { value, label: formatHierarchicalL10nLabel(value, entries) };
          })
          .sort((a, b) => a.label.localeCompare(b.label)),
      ),
    );
  }

  private vocabulary(directory: string): Observable<NxsColumnFilterOption[]> {
    return this.directoryService.getEntries(directory, this.currentLang()).pipe(
      map((entries) =>
        entries.map((entry) => ({
          value: entry.id,
          label: entry.displayLabel || entry.label || entry.id,
        })),
      ),
    );
  }

  readonly listSelectedIds = computed(() => [...this.selectionService.selectedIds()]);

  /**
   * Each row's menu: the `rowActions` slot resolved with that row's document in focus, so a rule
   * reads the row's permissions, not the folder's. A collection listed here also keeps its Edit.
   */
  readonly rowMenus = computed<Readonly<Record<string, readonly NxsMenuAction[]>>>(() => {
    this.currentLang();
    const base = this.ruleContext.context();
    const menus: Record<string, NxsMenuAction[]> = {};
    for (const doc of this.filteredEntries()) {
      const context = { ...base, document: doc };
      const entries: NxsMenuAction[] = this.extensions
        .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS.rowActions, context)
        .map((action) => ({
          id: action.id,
          label: descriptorLabel(action, (key) => this.translate.instant(key)),
          icon: action.icon,
          disabled: !this.extensions.evaluateRule(action.enabledRule, context),
        }));
      if (this.isCollectionEntry(doc) && this.canEditCollectionEntry(doc)) {
        entries.unshift({
          id: 'collection.edit',
          label: this.translate.instant('browse.browse.edit'),
          icon: 'pencil',
        });
      }
      if (entries.length > 0) menus[doc.uid] = entries;
    }
    return menus;
  });

  // Subscription state
  readonly isSubscribed = computed(() => {
    const doc = this.currentDoc();
    const notifs = doc?.contextParameters?.['subscribedNotifications'] as string[] | undefined;
    return notifs && notifs.length > 0;
  });

  /** Rendered by ID, so the product shows Satori's and a host without it the built-in one. */
  readonly breadcrumbsId = NXS_PRIMITIVE_IDS.breadcrumbs;
  /** The avatar and tag in the template's `primitiveAvatar` and `primitiveTag`, by ID likewise. */
  readonly primitiveIds = NXS_PRIMITIVE_IDS;
  /** Rendered by ID, so the product shows Satori's status tag and a host without it the built-in one. */
  readonly statusTagId = NXS_PRIMITIVE_IDS.statusTag;
  /** Each card in the card view is rendered by ID, so a component registered under it replaces them. */
  readonly cardId = NXS_PRIMITIVE_IDS.card;

  /**
   * The card view's cards, each with its own open and selection callbacks.
   *
   * The outlet that renders a card by ID binds no outputs, so the callbacks reach the card as
   * inputs. They are made here, once per listing, rather than in the template, so a card's inputs
   * keep their identity from one change detection to the next and the outlet does not re-set them.
   */
  readonly cards = computed(() =>
    this.filteredEntries().map((doc) => ({
      doc,
      name: this.documentName(doc),
      open: () => this.onRowClick(doc),
      select: () => this.toggleSelection(doc.uid),
    })),
  );

  /**
   * The trail as the signed-in user may use it. A transient user (an external recipient of a share)
   * can open none of the ancestors, so they are shown as plain text and only the current item stays
   * as it is. Presentation only: the server still refuses those paths to the same user.
   */
  readonly breadcrumbs = computed<NxsBreadcrumbItem[]>(() => {
    const trail = this.fullTrail();
    if (!this.isExternalUser()) return trail;
    return trail.map((crumb, index) =>
      index === trail.length - 1 ? crumb : { label: crumb.label },
    );
  });

  private readonly fullTrail = computed<NxsBreadcrumbItem[]>(() => {
    this.currentLang();
    const doc = this.currentDoc();
    // A folder that could not be opened has no document, so its trail comes from the address and
    // never ends at the folder shown before it.
    const path = doc?.path ?? this.unopenedPath();
    const crumbs: NxsBreadcrumbItem[] = [
      { label: this.translate.instant('browse.breadcrumb.root'), routerLink: '/browse' },
    ];
    if (!path || path === '/') return crumbs;
    // Ancestor titles as Web UI renders them, from the `breadcrumb` enricher on the same fetch that
    // brought the folder. A path segment is only the fallback, and it has three real cases: a folder
    // opened from the address bar has no document and so no enricher; an entry may carry no title;
    // and `afterBrowseMetadataEdit` sets `currentDoc` from the update response, which carries no
    // enricher, for the one render before `loadContent()` re-fetches.
    const ancestorTitles = nuxeoBreadcrumbTitles(doc);
    const parts = path.split('/').filter(Boolean);
    let accumulated = '';
    for (const part of parts) {
      accumulated += `/${part}`;
      const isCurrent = accumulated === path;
      const label =
        isCurrent && doc
          ? doc.title
          : (ancestorTitles.get(accumulated) ?? decodeNuxeoPathSegment(part));
      if (isCurrent) {
        crumbs.push({ label });
      } else {
        crumbs.push({ label, routerLink: `/browse${accumulated}` });
      }
    }
    return crumbs;
  });

  /**
   * A folder the user may not read. Shown by the browse-level error state rather than the list, so
   * the "back to shared document" action can sit in it; other failures keep the list's own state.
   */
  readonly isForbidden = computed(() => this.error() !== null && this.errorStatus() === 403);

  /** A transient user: the `transient/` principal Nuxeo gives an external share recipient. */
  isExternalUser(): boolean {
    return (this.currentUsername() ?? '').startsWith('transient/');
  }

  /**
   * Where the share link the recipient came in by landed, as a route to navigate to, for the "back to
   * shared document" action. Written by the app shell when the share token is exchanged, together with
   * the principal it was issued to: offered only to that same principal, and never as a raw string, so
   * an encoded path resolves once. Null when it is not there or was issued to someone else.
   */
  sharedDocumentLink(): UrlTree | null {
    try {
      const raw = window.sessionStorage.getItem(SHARED_DOCUMENT_STORAGE_KEY);
      if (!raw) return null;
      const stored = JSON.parse(raw) as { user?: unknown; path?: unknown };
      if (typeof stored.user !== 'string' || typeof stored.path !== 'string') return null;
      if (stored.user !== this.currentUsername()) return null;
      if (!stored.path.startsWith('/')) return null;
      return this.router.parseUrl(stored.path);
    } catch {
      return null;
    }
  }

  readonly showBreadcrumbs = computed(() => {
    const doc = this.currentDoc();
    if (!doc?.path) return true;
    return shouldShowUserWorkspaceBreadcrumbs(
      doc.path,
      this.currentUsername(),
      this.adminAccess.isAdministrator(),
    );
  });

  /** `enabledRule` renders a menu item disabled rather than hiding it. */
  isContextMenuActionEnabled(action: ExtensionActionDescriptor): boolean {
    return this.extensions.evaluateRule(action.enabledRule, this.ruleContext.context());
  }

  runContextMenuAction(action: ExtensionActionDescriptor): void {
    this.actionRegistry.execute(action, this.ruleContext.context());
  }

  /** The descriptor behind the entry chosen in `nxs-action-menu`, run through the registry. */
  runContextMenuItem(item: NxsMenuAction): void {
    const action = this.contextMenuActions().find((candidate) => candidate.id === item.id);
    if (action) this.runContextMenuAction(action);
  }

  /** The descriptor behind the header entry chosen, run against the targets. */
  runHeaderEntry(entry: NxsToolbarAction): void {
    const action = this.headerActions().find((candidate) => candidate.id === entry.id);
    if (action) this.actionRegistry.execute(action, this.headerActionContext());
  }

  /**
   * The behaviour behind the packaged context-menu ids.
   *
   * Registered from the component rather than from `provideSatoriExtensions`
   * because each handler closes over this instance, and withdrawn on destroy for
   * the same reason: a handler left registered keeps a destroyed component
   * reachable and would run against dead state. Withdrawing the registration
   * rather than the ids is what leaves a customer's handler for the same id
   * untouched.
   */
  private registerContextMenuHandlers(): void {
    const registration = this.actionRegistry.registerPackaged({
      'app.contextMenu.share': { execute: () => this.openShareDialog() },
      'app.contextMenu.subscribe': { execute: () => this.toggleNotify() },
      'app.contextMenu.unsubscribe': { execute: () => this.toggleNotify() },
      'app.contextMenu.export': { execute: () => this.openExportDialog() },
      'app.rowActions.download': {
        execute: (context) => this.withRow(context, (doc) => this.downloadEntry(doc)),
      },
      'app.rowActions.rename': {
        execute: (context) => this.withRow(context, (doc) => this.renameEntry(doc)),
      },
      'app.rowActions.copyTo': {
        execute: (context) => this.withRow(context, (doc) => this.copyOrMoveEntry('copy', doc)),
      },
      'app.rowActions.moveTo': {
        execute: (context) => this.withRow(context, (doc) => this.copyOrMoveEntry('move', doc)),
      },
      'app.rowActions.delete': {
        execute: (context) => this.withRow(context, (doc) => this.trashEntry(doc)),
      },
      // The header's actions on the targets (NXSAT-882). Add to collection, Download zip, Add to
      // Clipboard and Compare name the bulk handlers through `action`, so they are not here.
      'app.headerActions.copyLink': {
        execute: (context) => this.withRow(context, (doc) => this.copyLink(doc)),
      },
      'app.headerActions.preview': {
        execute: (context) => this.withRow(context, (doc) => this.previewEntry(doc)),
      },
      'app.headerActions.showDetails': { execute: () => this.togglePanel() },
      'app.headerActions.information': { execute: () => this.panelOpen.set(true) },
      'app.headerActions.download': {
        execute: (context) => this.withRow(context, (doc) => this.downloadEntry(doc)),
      },
      'app.headerActions.startProcess': {
        execute: (context) =>
          this.withRow(context, (doc) => this.openOnDocumentPage(doc, 'startProcess')),
      },
      // The toggles read the state they flip from the context they were run with, so a surface
      // that runs them on a document other than Browse's target (the full-screen viewer) flips
      // that document's state, not the target's. Browse's own context carries `targetFlags`.
      'app.headerActions.favorite': {
        execute: (context) =>
          this.withRow(context, (doc) =>
            this.toggleTargetFavorite(doc, context.flags['favorite'] === true),
          ),
      },
      'app.headerActions.edit': {
        execute: (context) => this.withRow(context, (doc) => this.editEntry(doc)),
      },
      'app.headerActions.rename': {
        execute: (context) => this.withRow(context, (doc) => this.renameEntry(doc)),
      },
      'app.headerActions.lock': {
        execute: (context) =>
          this.withRow(context, (doc) =>
            this.toggleTargetLock(doc, context.flags['locked'] === true),
          ),
      },
      'app.headerActions.unlock': {
        execute: (context) =>
          this.withRow(context, (doc) =>
            this.toggleTargetLock(doc, context.flags['locked'] === true),
          ),
      },
      // With one document in focus these act on it, as the row menu's do; with none (several
      // targets) on the targets. Browse's header context has the document exactly when it has one
      // target, so the two agree there; the viewer's always has the file on screen.
      'app.headerActions.move': {
        execute: (context) =>
          context.document
            ? this.copyOrMoveEntry('move', context.document)
            : this.copyOrMoveTargets('move'),
      },
      'app.headerActions.copy': {
        execute: (context) =>
          context.document
            ? this.copyOrMoveEntry('copy', context.document)
            : this.copyOrMoveTargets('copy'),
      },
      'app.headerActions.delete': {
        execute: (context) =>
          context.document ? this.trashEntry(context.document) : this.deleteTargets(),
      },
      'app.headerActions.manageVersions': {
        execute: (context) =>
          this.withRow(context, (doc) => this.openOnDocumentPage(doc, 'versions')),
      },
      'app.headerActions.permissions': {
        execute: (context) => this.withRow(context, (doc) => this.openPermissions(doc)),
      },
      'app.headerActions.history': {
        execute: (context) => this.withRow(context, (doc) => this.openHistory(doc)),
      },
      'app.headerActions.share': {
        execute: (context) => this.withRow(context, (doc) => this.openShareDialog(doc)),
      },
      'app.headerActions.publish': {
        execute: (context) => this.withRow(context, (doc) => this.openPublishDialog(doc)),
      },
      // The document in focus when there is one: the viewer's is the file on screen, which need not
      // be Browse's target.
      'app.headerActions.export': {
        execute: (context) =>
          context.document ? this.openExportDialog(context.document) : this.exportTargets(),
      },
      'app.headerActions.subscribe': {
        execute: (context) =>
          this.withRow(context, (doc) =>
            this.toggleTargetSubscription(doc, context.flags['subscribed'] === true),
          ),
      },
    });
    this.destroyRef.onDestroy(() => {
      registration.unregister();
      this.ruleContext.flags.set({});
    });
  }

  /** A row action runs on the row's document, which arrives as the context's focused one. */
  private withRow(context: ExtensionRuleContext, run: (doc: NuxeoDocument) => void): void {
    if (context.document) run(context.document);
  }

  constructor() {
    this.registerContextMenuHandlers();
    this.trackHeaderTargets();
    const initialPath = parseBrowseNuxeoPathFromRouterUrl(this.router.url);
    this.currentNuxeoPath = initialPath;
    this.browsePath.set(initialPath);
    // A link to a file (Copy link) names it on its folder's address: open it in the viewer, as a
    // click on it would. On this page's first address and on any later one, the same folder's too.
    this.openLinkedFile();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.openLinkedFile());
    if (isBrowseRouterUrl(this.router.url)) {
      this.browseContext.setFromRouterUrl(this.router.url);
    }

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        map(() => parseBrowseNuxeoPathFromRouterUrl(this.router.url)),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((nuxeoPath) => {
        this.resetBrowseTabState();
        // Another folder's types are not this folder's.
        this.invalidateFolderTypes();
        this.currentNuxeoPath = nuxeoPath;
        this.browsePath.set(nuxeoPath);
        this.pageIndex.set(0);
        if (isBrowseRouterUrl(this.router.url)) {
          this.browseContext.setFromRouterUrl(this.router.url);
        }
        this.browsePath$.next({ nuxeoPath, pageIndex: 0 });
      });

    this.browsePath$
      .pipe(
        switchMap(({ nuxeoPath, pageIndex, filterChange, keepRows }) => {
          // A filter reload keeps the rows it is replacing. `loading` makes the document list draw
          // its own loading state instead of the table, and at a 250ms debounce against a ~30ms
          // query that is a spinner flashing over every pause in typing. `filtering` says the same
          // thing in the toolbar without taking the rows away.
          //
          // A new order, page or page size keeps its rows the same way, and marks them busy.
          if (keepRows) this.refreshing.set(true);
          else if (!filterChange) this.loading.set(true);
          this.error.set(null);
          return this.browseService
            .getBrowseFolderContents(
              nuxeoPath,
              this.pageSize(),
              { currentPageIndex: pageIndex, sort: this.serverSort() },
              this.currentFilters(),
            )
            .pipe(
              map((result) => ({ nuxeoPath, pageIndex, result })),
              catchError((error: unknown) =>
                of({ nuxeoPath, pageIndex, error: nxsErrorStatus(error) }),
              ),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((payload) => {
        if (payload.nuxeoPath !== this.currentNuxeoPath) return;
        if (payload.pageIndex !== this.pageIndex()) return;
        if ('error' in payload) {
          // A document just created still opens, on its page, when its folder cannot be read.
          const created = this.takeCreatedToOpen(payload.nuxeoPath);
          if (created) this.openOnItsPage(created);
          this.errorStatus.set(payload.error);
          this.error.set(this.translate.instant('browse.message.failed-to-load-folder-contents'));
          this.loading.set(false);
          this.filtering.set(false);
          this.refreshing.set(false);
          // Another folder failing leaves nothing of the one before it — not its title and
          // actions in the header, its count, nor the end of the trail. The same folder failing
          // on another page or order keeps them.
          if (payload.nuxeoPath !== this.openedPath) {
            // Including a permissions read still in flight for it. A Permissions tab opened while
            // this listing was on its way read the folder the user had left, and an answer that
            // outlived the failure would hand that folder's ACL and rights back under an address
            // that never opened.
            this.invalidatePermissions();
            this.openedPath = null;
            this.currentDoc.set(null);
            this.entries.set([]);
            this.totalSize.set(-1);
            this.unopenedPath.set(payload.nuxeoPath);
          }
          return;
        }
        const { folder, entries, totalSize, redirectTo } = payload.result;
        if (redirectTo) {
          this.loading.set(false);
          this.filtering.set(false);
          this.refreshing.set(false);
          void this.router.navigateByUrl(`/browse${redirectTo}`, { replaceUrl: true });
          return;
        }
        // A Permissions tab opened before this listing arrived read the folder the user had left.
        const folderChanged = this.currentDoc()?.uid !== folder.uid;
        if (folderChanged) this.invalidatePermissions();
        this.currentDoc.set(folder);
        this.openedPath = payload.nuxeoPath;
        if (folderChanged && this.activeTabIndex() === 1) this.loadPermissions();
        // Permissions or History on a folder row opens that folder at that tab.
        this.showWantedTab();
        this.unopenedPath.set(null);
        this.browseContext.setFromNuxeoPath(folder.path);
        this.entries.set(entries);
        // Set from the answer, not assumed from the filters: the service decides per container
        // whether a query can reproduce its listing, and the rows, count and pager all read this.
        this.serverFiltered.set(payload.result.serverFiltered === true);
        this.hasNextPage.set(payload.result.hasNextPage === true);
        this.reconcilePendingPasteEntries(entries);
        // Only the pending rows the listing is actually showing. Counting all of them added a
        // document the filter excludes to the total on every refresh, so one visible row read
        // "2 results" — and the query can never clear it, because it never returns its uid.
        const pendingCount = this.visiblePendingPasteCount();
        this.totalSize.set(totalSize === entries.length ? totalSize + pendingCount : totalSize);
        this.loading.set(false);
        this.filtering.set(false);
        this.refreshing.set(false);
        this.openCreatedDocument(payload.nuxeoPath);
        this.syncClipboardTarget(folder, payload.nuxeoPath);
        // The panel's document, which is a target rather than the folder when there is one: a
        // reload after copying it would otherwise put the folder's activity under its heading.
        const details = this.detailsDoc();
        if (details && details.uid !== folder.uid && details.uid !== 'virtual-root') {
          this.loadActivity(details.uid, details);
        } else if (folder.uid && folder.uid !== 'virtual-root') {
          this.loadActivity(folder.uid);
        }
      });

    // A changed filter reloads the listing from its first page: page three of one filter is not
    // page three of the next. Debounced rather than per keystroke; `switchMap` in the loader is
    // what makes a superseded answer harmless, so this is only about how many requests it costs.
    this.filterChanges$
      .pipe(debounceTime(FILTER_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe(() => {
        this.pageIndex.set(0);
        // And the selection goes with it, as it already does when the folder changes.
        //
        // Every selection helper resolves an id against `entries()`, which a filtered reload
        // replaces wholesale. A selection the new rows do not contain would survive as a count with
        // nothing behind it: the header would offer its actions for documents no longer on screen,
        // and the single-target ones would find no document to act on. Resolving it instead would
        // mean keeping every document of the folder in hand, which is the scan this replaced.
        this.selectionService.clear();
        this.browsePath$.next({
          nuxeoPath: this.currentNuxeoPath,
          pageIndex: 0,
          filterChange: true,
        });
      });

    this.folderTypeRequests$
      .pipe(
        switchMap(({ path, generation }) =>
          this.browseService.getBrowseFolderTypes(path).pipe(
            map((types) => ({ path, generation, types: types as string[] | null })),
            // A failure leaves the dropdown on the types of the page on screen, which is what it
            // offered before this existed. Nothing else reads them, so there is nothing to report
            // and nothing to retry until the dropdown is opened again.
            catchError(() => of({ path, generation, types: null })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ path, generation, types }) => {
        // Both halves are needed. The path rejects an answer for the folder we have left; the
        // generation rejects one for the folder we are still on, taken before its contents changed.
        if (path !== this.browsePath()) return;
        if (generation !== this.folderTypesGeneration) return;
        if (!types) {
          // Clearing the record of which folder was fetched is what lets re-opening try again.
          this.folderTypesPath = null;
          return;
        }
        this.folderTypes.set(types);
      });

    this.browsePath$.next({ nuxeoPath: initialPath, pageIndex: 0 });

    effect(() => {
      const tick = this.browseContext.contentRefreshTick();
      const previousTick = this.lastSeenContentRefreshTick;
      this.lastSeenContentRefreshTick = tick;
      if (previousTick < 0 || tick === previousTick) {
        return;
      }
      untracked(() => {
        // Something outside this page changed the folder — the detail panel, the tree, a created
        // domain. Which types it holds may have changed with it, and an optimistic paste copy may
        // now describe a document that has been renamed, moved or trashed since. A paste bumps
        // only `clipboardPasteTick`, so clearing them here cannot cut its own bridge.
        this.invalidateFolderTypes();
        this.clearPendingPasteEntries();
        if (this.currentNuxeoPath) {
          this.loadContent();
        }
      });
    });

    effect(() => {
      const tick = this.browseContext.clipboardPasteTick();
      const previousTick = this.lastSeenClipboardPasteTick;
      this.lastSeenClipboardPasteTick = tick;
      if (previousTick < 0 || tick === previousTick) {
        return;
      }
      untracked(() => {
        const paste = this.browseContext.consumeClipboardPasteEvent();
        if (!paste) {
          return;
        }
        const current = this.currentDoc();
        if (current?.uid === paste.targetUid) {
          this.applyClipboardPasteToListing(paste.documents);
        }
        if (this.currentNuxeoPath) {
          timer(1500)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
              if (this.currentDoc()?.uid === paste.targetUid && this.currentNuxeoPath) {
                // The reload the optimistic rows are waiting for: it is what clears each one that
                // the server has caught up with, so it must not discard the ones it has not.
                this.reloadAfterContentChange({ keepOptimisticPasteRows: true });
              }
            });
        }
      });
    });

    this.destroyRef.onDestroy(() => {
      this.clipboardTargetService.clear();
    });
  }

  // ── Content loading ──

  private syncClipboardTarget(folder: NuxeoDocument, nuxeoPath: string): void {
    if (!isFolderishDocument(folder) || folder.uid === 'virtual-root') {
      this.clipboardTargetService.clear();
      return;
    }

    const path = folder.path ?? nuxeoPath;
    this.browseService
      .getFolderContext(path)
      .pipe(
        catchError(() => of(folder)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((doc) => {
        if (nuxeoPath !== this.currentNuxeoPath) return;
        this.clipboardTargetService.setTarget(doc);
      });
  }

  private resetBrowseTabState(): void {
    this.historyLoaded = false;
    this.trashLoaded = false;
    this.invalidatePermissions();
    this.activeTabIndex.set(0);
    this.pendingPasteEntries.clear();
    this.syncPendingPasteList();
    this.clearFilters();
    // Only here, and only because the caller is about to load the new folder with exactly these
    // (empty) filters: without it, clearing them would be seen as a change and ask for the same
    // listing a second time, 250ms later. `clearFilters()` itself stays an ordinary filter change,
    // so a Clear control reloads the way every other filter control does.
    this.loadedFilterKey = null;
    this.filtering.set(false);
    this.refreshing.set(false);
    this.serverFiltered.set(false);
    this.selectionService.clear();
    this.offPageDocs.clear();
    // Another folder: the active row was one of the last folder's.
    this.activeRowId.set(null);
  }

  loadContent(): void {
    this.browsePath$.next({ nuxeoPath: this.currentNuxeoPath, pageIndex: this.pageIndex() });
  }

  /** The same folder in another order, page or page size, without taking the rows away meanwhile. */
  private reloadKeepingRows(): void {
    this.browsePath$.next({
      nuxeoPath: this.currentNuxeoPath,
      pageIndex: this.pageIndex(),
      keepRows: true,
    });
  }

  /**
   * Reload after the folder's **contents** changed — a rename, a trash, a restore, an upload, a
   * paste, a create/import.
   *
   * Still separate from `loadContent()` and `reloadKeepingRows()`, which a new page, page size or
   * order use: those cannot change which types the folder holds, and these can, so the dropdown's
   * collected types are dropped here and nowhere else.
   *
   * It also forgets the optimistic paste rows, and that default is the point: a mutation makes a
   * pasted row's copy stale, so renaming one out of the active filter, moving it, or trashing it
   * used to leave it on screen under its old title — or after deletion — because a filtered query
   * never returns its uid for {@link reconcilePendingPasteEntries} to clear. Clearing here covers
   * every mutation path without naming them one by one, and the single caller that *must* keep
   * them says so.
   *
   * @param keepOptimisticPasteRows the paste's own deferred reload, and only that: it is the
   *   reload the rows are waiting for, so dropping them there would defeat the bridge entirely.
   */
  private reloadAfterContentChange(options?: { keepOptimisticPasteRows?: boolean }): void {
    this.invalidateFolderTypes();
    if (!options?.keepOptimisticPasteRows) {
      this.clearPendingPasteEntries();
    }
    this.loadContent();
  }

  /** Another page of the same folder, in the same order. */
  goToPage(pageIndex: number): void {
    if (pageIndex < 0 || pageIndex === this.pageIndex()) return;
    this.pageIndex.set(pageIndex);
    this.reloadKeepingRows();
  }

  /** Another page size starts again from the first page: page three of 25 is not page three of 100. */
  setPageSize(size: number): void {
    if (size === this.pageSize()) return;
    this.pageSizes.set(size);
    this.pageIndex.set(0);
    this.reloadKeepingRows();
  }

  /** A new order starts again from the first page: page three of another order is another set. */
  onListSortChange(sort: NxsDocumentListSort | null): void {
    this.listSort.set(sort);
    this.pageIndex.set(0);
    this.reloadKeepingRows();
  }

  /** The list's order as Nuxeo takes it; a column outside `SORT_FIELDS` is never sent. */
  private serverSort(): { sortBy: string; sortOrder: 'ASC' | 'DESC' }[] {
    const sort = this.listSort();
    const field = sort ? SORT_FIELDS[sort.key] : undefined;
    if (!sort || !field) return [];
    return [{ sortBy: field, sortOrder: sort.direction === 'asc' ? 'ASC' : 'DESC' }];
  }

  /**
   * What is known of each selected item once it leaves the page: its title and type for the
   * selection, whether it can join a collection, and for a folder its path, which Move and Copy
   * keep out of the destinations. Filled from "Select all items" and from each row as it is checked.
   */
  private readonly offPageDocs = new Map<
    string,
    { title: string; type: string; notCollectable: boolean; folderPath: string | null }
  >();

  private knownDoc(doc: NuxeoDocument): {
    title: string;
    type: string;
    notCollectable: boolean;
    folderPath: string | null;
  } {
    return {
      title: doc.title ?? doc.uid,
      type: doc.type,
      notCollectable: this.isNotCollectable(doc),
      folderPath: this.isFolderish(doc) && doc.path ? doc.path : null,
    };
  }

  /**
   * The ids of everything in the folder, across every page and in the order on screen, for the
   * list's "Select all items". Every page is read, SELECT_ALL_LIMIT rows at a time; a folder past
   * SELECT_ALL_PAGES_MAX pages fails the request, so a part of it is never reported as all of it.
   */
  readonly selectEveryItem = (): Observable<readonly string[]> => {
    const path = this.currentNuxeoPath;
    const sort = this.serverSort();
    const filters = this.currentFilters();
    const fetchPage = (pageIndex: number) =>
      this.browseService
        .getBrowseFolderContents(
          path,
          SELECT_ALL_LIMIT,
          { currentPageIndex: pageIndex, sort },
          filters,
        )
        .pipe(map((contents) => ({ contents, pageIndex })));
    return fetchPage(0).pipe(
      expand(({ contents, pageIndex }) => {
        if (!contents.hasNextPage) return EMPTY;
        if (this.currentNuxeoPath !== path) {
          return throwError(() =>
            Object.assign(new Error('select-all: another folder'), { name: 'SelectAllStaleError' }),
          );
        }
        if (pageIndex + 1 >= SELECT_ALL_PAGES_MAX) {
          return throwError(() =>
            Object.assign(new Error('select-all: the folder is larger than the limit'), {
              name: 'SelectAllLimitError',
            }),
          );
        }
        return fetchPage(pageIndex + 1);
      }),
      reduce((all, { contents }) => [...all, ...contents.entries], [] as NuxeoDocument[]),
      map((docs) => {
        // Answered after the user moved to another folder: its ids are not this folder's.
        if (this.currentNuxeoPath !== path) {
          throw Object.assign(new Error('select-all: another folder'), {
            name: 'SelectAllStaleError',
          });
        }
        this.offPageDocs.clear();
        for (const doc of docs) this.offPageDocs.set(doc.uid, this.knownDoc(doc));
        return docs.map((doc) => doc.uid);
      }),
    );
  };

  /** The list's selection, written back to the shared service with each document's title and type. */
  onListSelectionChange(ids: readonly string[]): void {
    const current = this.selectionService.selectedIds();
    // One write, not one per id: a selection across pages can be thousands, and toggling each copied
    // the whole selection every time. Ids already selected keep their label, preview and type.
    const labels: Record<string, string> = {};
    const types: Record<string, string> = {};
    // What Nuxeo refuses as a collection member (NXSAT-882), so Add to collection can say so.
    const notCollectable = new Set<string>();
    for (const id of ids) {
      if (current.has(id)) continue;
      const doc = this.entries().find((entry) => entry.uid === id);
      // Kept for when the row leaves the page: Move must still know a checked folder's path.
      if (doc) this.offPageDocs.set(id, this.knownDoc(doc));
      const known = this.offPageDocs.get(id);
      if (known?.title) labels[id] = known.title;
      if (known?.type) types[id] = known.type;
      if (known?.notCollectable) notCollectable.add(id);
    }
    this.selectionService.selectAll([...ids], labels, undefined, types, notCollectable);
  }

  /** Runs a row menu's entry through the registry, with the row's document in focus. */
  onRowAction({ action, document }: NxsDocumentListRowAction): void {
    if (action.id === 'collection.edit') {
      this.openEditCollectionDialog(document);
      return;
    }
    const context = { ...this.ruleContext.context(), document };
    const descriptor = this.extensions
      .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS.rowActions, context)
      .find((candidate) => candidate.id === action.id);
    // Run with the row's own favourite, lock and subscription state: a row entry a manifest points
    // at a header toggle (`app.headerActions.favorite`) acts on the row, so it must not read the
    // open folder's `subscribed`, or no `favorite` at all, and always add.
    if (descriptor) {
      this.actionRegistry.execute(descriptor, {
        ...context,
        flags: { ...context.flags, ...documentToggleFlags(document) },
      });
    }
  }

  // ── Files dropped on the list ──

  /**
   * Uploads files dropped on the list into the folder on screen, each as a type that folder allows,
   * chosen as Create / Import chooses it (`importDocTypeFor`): the stock type its MIME type
   * suggests if allowed, else the first allowed type that keeps a main file.
   *
   * `canCreateContentHere` admits a Section, which allows no such type, and Nuxeo creates a `File`
   * posted into one anyway — measured on the local server, as for a File subtype posted into a
   * folder that does not list it. So the folder's allowed subtypes and the content model are read
   * first, and where none keeps a main file the drop is refused, saying why, with nothing queued.
   */
  uploadDropped(files: readonly File[]): void {
    const folder = this.currentDoc();
    if (!folder || !this.canCreateContentHere()) return;
    if (this.droppedUploads.busy() || this.resolvingDroppedTypes) {
      this.toast.show(this.translate.instant('browse.message.upload-in-progress'));
      return;
    }
    const path = folder.path;
    // Files of an earlier drop that are still pending — refused, or never started after a refusal —
    // are retried into that drop's folder, as its types. A run sends every pending file to one
    // folder, so a drop on another would carry them there and re-type them for it. It waits until
    // they are retried or removed. A drop on the same folder takes them along, as it always has.
    // Only one drop is read at a time, so this cannot change while the types are read. Both paths
    // are the server's own, so they are compared exactly: Nuxeo names are case-sensitive, and the
    // flexible match would take `Reports` and `reports`, or `a b` and `a-b`, for one folder.
    const earlierPath = this.droppedUploadPath;
    if (
      earlierPath &&
      this.droppedUploads.pending().length > 0 &&
      normalizeNuxeoPath(earlierPath) !== normalizeNuxeoPath(path)
    ) {
      this.toast.show(this.translate.instant('browse.message.drop-pending-elsewhere'));
      return;
    }
    const name = folder.title ?? '';
    this.resolvingDroppedTypes = true;
    this.droppedImportTypes(path)
      .pipe(
        finalize(() => (this.resolvingDroppedTypes = false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ types, contentModelRefused }) => {
          if (types.length === 0) {
            // With the content model refused only the stock four count, so a folder allowing only
            // a type that extends one cannot be told from one allowing none: say the types could
            // not be read, as Create / Import does.
            this.toast.error(
              this.translate.instant(
                contentModelRefused
                  ? 'browse.create-import.types-load-failed'
                  : 'browse.message.drop-allows-no-file-types',
                { name },
              ),
            );
            return;
          }
          // A retry of an earlier upload can start while these types are read. Staging now would
          // leave the files waiting with no run to start them and no Retry control, and would
          // retarget that retry. Turn the drop away, as one made during an upload is.
          if (this.droppedUploads.busy()) {
            this.toast.show(this.translate.instant('browse.message.upload-in-progress'));
            return;
          }
          this.droppedUploads.clearDone();
          this.droppedUploads.stage(files);
          this.droppedUploadPath = path;
          this.droppedUploadTypes = types;
          this.runDroppedUploads();
        },
        error: (err: unknown) => {
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : 'browse.create-import.types-load-failed',
            ),
          );
        },
      });
  }

  /**
   * The types a file dropped into `path` can be created as: the folder's allowed subtypes that keep
   * a main file, by Nuxeo's content model. A refused content model leaves the stock four, as in
   * Create / Import.
   */
  private droppedImportTypes(
    path: string,
  ): Observable<{ types: string[]; contentModelRefused: boolean }> {
    return forkJoin({
      folder: this.browseService.getFolderContext(path),
      model: this.contentModel.getContentModel().pipe(
        map(({ doctypes, facets }): MainBlobContentModel | null => ({ doctypes, facets })),
        catchError(() => of(null)),
      ),
    }).pipe(
      map(({ folder, model }) => ({
        types: importBlobTypesAllowed(resolveCreatableSubtypes(folder), model ?? NO_CONTENT_MODEL),
        contentModelRefused: model === null,
      })),
    );
  }

  /**
   * Uploads what is pending in the dropped files' queue: all of them, or what failed last time.
   * Each file is typed against the types read for the drop, and nothing is sent without one.
   */
  runDroppedUploads(): void {
    const path = this.droppedUploadPath;
    const types = this.droppedUploadTypes;
    const files = this.droppedUploads.pending();
    if (!path || types.length === 0 || files.length === 0 || this.droppedUploads.busy()) return;
    const entries: ImportFileEntry[] = files.map((file) => ({
      file,
      docType: importDocTypeFor(file, types),
      properties: { 'dc:title': titleFromFileName(file.name) },
    }));
    this.droppedUploads.start();
    this.importService
      .importFilesWithProperties(path, entries, {
        onProgress: (progress) => this.droppedUploads.progress(progress),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (docs) => {
          this.droppedUploads.complete(docs);
          this.toast.show(
            this.translate.instant(
              docs.length === 1
                ? 'common.count.created-file-one'
                : 'common.count.created-file-many',
              { count: docs.length },
            ),
          );
          this.afterDroppedUpload(path);
        },
        error: (err: unknown) => {
          this.droppedUploads.fail(err);
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err) ? PERMISSION_DENIED_KEY : 'browse.message.upload-failed',
            ),
          );
          if (this.droppedUploads.done().length > 0) this.afterDroppedUpload(path);
        },
      });
  }

  private afterDroppedUpload(path: string): void {
    this.browseContext.requestTreeRefresh();
    if (nuxeoPathsEqualFlexible(path, this.currentDoc()?.path ?? ''))
      this.reloadAfterContentChange();
  }

  // ── Row actions ──

  /** The row's main file, saved by the browser under the file's own name. */
  downloadEntry(doc: NuxeoDocument): void {
    this.fileActions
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

  /** Changes the row's title; its path name stays, so links to it keep working. */
  renameEntry(doc: NuxeoDocument): void {
    // The packaged rule's Immutable restriction, held here too because a manifest may clear the
    // rule, and a version's or publication's permissions still list Write.
    if (doc.facets?.includes('Immutable')) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    this.dialog
      .open<NxsRenameDialogComponent, NxsRenameDialogData, NuxeoDocument>(
        NxsRenameDialogComponent,
        {
          data: { documentId: doc.uid, title: doc.title },
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated) => {
        if (!updated) return;
        this.toast.show(
          this.translate.instant('browse.message.renamed', { name: updated.title ?? doc.title }),
        );
        this.documentChanges.updated(doc.uid);
        this.browseContext.requestTreeRefresh();
        this.reloadAfterContentChange();
        // The header's full read of the target is cached by uid, which a rename keeps.
        this.refreshTarget(doc.uid);
      });
  }

  /** Chooses a folder, then copies or moves the row there. */
  copyOrMoveEntry(operation: 'copy' | 'move', doc: NuxeoDocument): void {
    const here = this.currentDoc()?.path;
    const data: NxsFolderPickerDialogData = {
      heading: this.translate.instant(
        operation === 'copy'
          ? 'browse.row-actions.copy-heading'
          : 'browse.row-actions.move-heading',
        { name: doc.title },
      ),
      confirmLabel: this.translate.instant(
        operation === 'copy' ? 'browse.row-actions.copy-here' : 'browse.row-actions.move-here',
      ),
      initialPath: here,
      excludePath: this.isFolderish(doc) ? doc.path : undefined,
      // The folder the document is in now, from its own path: the viewer passes a document moved
      // since (read again), which is no longer in the folder Browse shows. Browse's folder only
      // when the document carries no path.
      currentParentPath: operation === 'move' ? (parentPathOf(doc.path) ?? here) : undefined,
    };
    this.dialog
      .open<NxsFolderPickerDialogComponent, NxsFolderPickerDialogData, NxsFolderPickerDialogResult>(
        NxsFolderPickerDialogComponent,
        { data },
      )
      .afterClosed()
      .pipe(
        filter((target): target is NxsFolderPickerDialogResult => !!target),
        switchMap((target) =>
          (operation === 'copy'
            ? this.browseService.copyDocuments([doc.uid], target.uid)
            : this.browseService.moveDocuments([doc.uid], target.uid)
          ).pipe(map(() => target)),
        ),
        // Last, so leaving Browse cancels the copy or move too: `afterClosed()` has already
        // completed by then, and a teardown above `switchMap` would not reach the request.
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (target) => {
          this.toast.show(
            this.translate.instant(
              operation === 'copy' ? 'browse.message.copied-to' : 'browse.message.moved-to',
              { name: doc.title, folder: target.title },
            ),
          );
          if (operation === 'move' && this.selectionService.isSelected(doc.uid)) {
            this.selectionService.toggle(doc.uid);
          }
          // Moved, it is still the same document, in another folder: the viewer steps past it.
          if (operation === 'move') this.documentChanges.moved(doc.uid);
          this.browseContext.requestTreeRefresh();
          this.reloadAfterContentChange();
        },
        error: (err: unknown) =>
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : operation === 'copy'
                  ? 'browse.message.failed-to-copy'
                  : 'browse.message.failed-to-move',
            ),
          ),
      });
  }

  /** Moves the row to the trash, after the same confirmation as the header's Delete. */
  trashEntry(doc: NuxeoDocument): void {
    if (isCollectionDocument(doc)) {
      this.deleteCollectionEntry(doc);
      return;
    }
    const guard$ =
      doc.type === 'Collections' ? this.browseService.hasChildCollections(doc.uid) : of(false);
    guard$
      .pipe(
        switchMap((blocked) => {
          if (blocked) {
            this.showCollectionsFolderDeleteBlockedMessage();
            return EMPTY;
          }
          return this.dialog
            .open(ConfirmDialogComponent, {
              data: trashDocumentConfirmData(doc.title, (key, params) =>
                this.translate.instant(key, params),
              ),
            })
            .afterClosed();
        }),
        filter((confirmed) => confirmed === true),
        switchMap(() => this.detailService.trashDocument(doc.uid)),
        // Last, so leaving Browse cancels the confirmation's wait and the trash request too: the
        // guard completes at once, and a teardown above `switchMap` would reach neither.
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          if (this.selectionService.isSelected(doc.uid)) this.selectionService.toggle(doc.uid);
          this.documentChanges.removed(doc.uid);
          this.toast.show(this.translate.instant('browse.message.moved-to-trash'));
          this.browseContext.requestTreeRefresh();
          this.reloadAfterContentChange();
        },
        error: (err: unknown) =>
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : 'browse.message.failed-to-delete',
            ),
          ),
      });
  }

  /** Merge clipboard copy/move API results into the visible folder (Web UI updates listing immediately). */
  /** Mirror the pending-paste map into its signal; the map is not reactive on its own. */
  private syncPendingPasteList(): void {
    this.pendingPasteList.set([...this.pendingPasteEntries.values()]);
  }

  /**
   * How many optimistic paste rows the listing is actually showing.
   *
   * What the count may add to the server's total. An unfiltered listing shows all of them; a
   * filtered one shows only those that match, because {@link filteredEntries} judges exactly these
   * rows — so counting the rest inflated the total beside rows that did not include them.
   */
  private visiblePendingPasteCount(): number {
    const pending = [...this.pendingPasteEntries.values()];
    if (!this.filtersActive()) return pending.length;
    return pending.filter((doc) => this.matchesFilters(doc)).length;
  }

  /**
   * Forget the optimistic paste rows.
   *
   * They exist to bridge one gap: `@children` may not list a just-pasted document yet, and
   * {@link reconcilePendingPasteEntries} drops each one as soon as the server's answer includes
   * its uid. Under a server-side filter that inference does not hold — a row the filter excludes
   * is absent from every answer, so absence stops meaning "not committed yet" — and a pending copy
   * that is never cleared goes on being re-appended with whatever title it was pasted under.
   */
  private clearPendingPasteEntries(): void {
    if (this.pendingPasteEntries.size === 0) return;
    this.pendingPasteEntries.clear();
    this.syncPendingPasteList();
  }

  private applyClipboardPasteToListing(documents: NuxeoDocument[]): void {
    if (documents.length === 0) {
      return;
    }

    for (const doc of documents) {
      if (doc.uid) {
        this.pendingPasteEntries.set(doc.uid, doc);
      }
    }
    this.syncPendingPasteList();

    let added = 0;
    let additions: NuxeoDocument[] = [];
    // The rows on screen, not `entries().length`.
    //
    // The guard below asks "is the total a complete count of this listing?", and it asks it of the
    // number the total is displayed beside. Against the raw entry count it stopped being true for
    // good after one non-matching paste: that row joins `entries()` and is deliberately left out
    // of both the total and the rows, so the two counts diverge by one and never meet again — and
    // the *next* paste, one that does match, could then never raise the total. Two rows, "1
    // result". Unfiltered the two are the same number, so nothing changes there.
    const previousVisibleCount = this.filteredEntries().length;
    const previousTotalSize = this.totalSize();
    this.entries.update((entries) => {
      const existingUids = new Set(entries.map((entry) => entry.uid));
      additions = documents.filter((doc) => doc.uid && !existingUids.has(doc.uid));
      added = additions.length;
      return additions.length > 0 ? [...entries, ...additions] : entries;
    });

    if (added > 0) {
      // Only the rows the listing will show. Pasting a document the active filter excludes left
      // one visible row reporting "2 results", because the count rose and `filteredEntries` — the
      // thing that judges exactly these optimistic rows — correctly left it out.
      const shown = this.filtersActive()
        ? additions.filter((doc) => this.matchesFilters(doc)).length
        : added;
      if (shown > 0 && previousTotalSize === previousVisibleCount) {
        this.totalSize.update((count) => count + shown);
      }
    }
  }

  /** Keep optimistic paste rows until Nuxeo @children includes them. */
  private reconcilePendingPasteEntries(serverEntries: NuxeoDocument[]): void {
    if (this.pendingPasteEntries.size === 0) {
      return;
    }

    const serverUids = new Set(serverEntries.map((entry) => entry.uid));
    for (const uid of serverUids) {
      this.pendingPasteEntries.delete(uid);
    }
    this.syncPendingPasteList();

    const pending = [...this.pendingPasteEntries.values()];
    if (pending.length === 0) {
      return;
    }

    this.entries.update((current) => {
      const currentUids = new Set(current.map((entry) => entry.uid));
      const additions = pending.filter((doc) => doc.uid && !currentUids.has(doc.uid));
      return additions.length > 0 ? [...current, ...additions] : current;
    });
  }

  // ── Details side panel ──

  togglePanel(): void {
    this.panelOpen.update((v) => !v);
  }

  closePanel(): void {
    this.panelOpen.set(false);
  }

  switchPanelSubTab(tab: 'info' | 'tags' | 'activity'): void {
    this.panelSubTab.set(tab);
  }

  /** The document whose recent activity the panel holds, so it is read once per document. */
  private activityFor: string | null = null;
  /**
   * Advances on every `loadActivity`, so only the latest read's answer lands: after A, B, then A
   * again, the first A read is as stale as B's, though it names the same document.
   */
  private activitySeq = 0;

  /** Recent activity of `uid`: the folder open, or the panel's target (`detailsDoc`). */
  private loadActivity(uid: string, doc: NuxeoDocument | null = this.currentDoc()): void {
    // Another document's entries never stand in for this one's, even when its read fails.
    if (this.activityFor !== uid) this.activityEntries.set([]);
    this.activityFor = uid;
    const seq = ++this.activitySeq;
    if (!doc) {
      this.activityLoading.set(false);
      return;
    }

    if (!canViewDocumentAuditLog(doc)) {
      this.activityEntries.set([]);
      this.activityLoading.set(false);
      return;
    }

    this.activityLoading.set(true);
    this.detailService
      .getAuditLog(uid, 5, 0)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          // An answer to an earlier read, of this document or another, is not what is on screen.
          if (seq !== this.activitySeq) return;
          this.activityEntries.set(res.entries);
          this.activityLoading.set(false);
        },
        error: () => {
          if (seq === this.activitySeq) this.activityLoading.set(false);
        },
      });
  }

  onTagsChange(uid: string, tags: readonly string[]): void {
    const tagged = (doc: NuxeoDocument): NuxeoDocument => ({
      ...doc,
      properties: { ...doc.properties, 'nxtag:tags': tags.map((label) => ({ label })) },
    });
    this.currentDoc.update((doc) => (doc?.uid === uid ? tagged(doc) : doc));
    this.targetState.update((state) =>
      state?.uid === uid ? { uid, doc: tagged(state.doc) } : state,
    );
  }

  // ── Tab changes ──

  onTabChange(index: number): void {
    this.activeTabIndex.set(index);
    if (index === 1) {
      this.loadPermissions();
    }
    if (index === 2 && !this.historyLoaded) {
      this.loadDirectoryEntries();
      this.loadAuditLog();
    }
    if (index === 3 && !this.trashLoaded) {
      this.loadTrash();
    }
  }

  // ── History tab ──

  private loadDirectoryEntries(): void {
    forkJoin([
      this.directoryService.getEventTypes(),
      this.directoryService.getEventCategories(),
    ]).subscribe({
      next: ([types, cats]) => {
        this.availableActions.set(types);
        this.availableCategories.set(cats);
        const typeMap: Record<string, string> = {};
        for (const t of types) typeMap[t.id] = t.label;
        this.eventTypeLabelMap.set(typeMap);
        const catMap: Record<string, string> = {};
        for (const c of cats) catMap[c.id] = c.label;
        this.eventCategoryLabelMap.set(catMap);
      },
    });
  }

  loadAuditLog(): void {
    const doc = this.currentDoc();
    if (!doc) return;

    if (!canViewDocumentAuditLog(doc)) {
      this.auditEntries.set([]);
      this.auditTotalSize.set(0);
      this.auditLoading.set(false);
      this.historyLoaded = true;
      return;
    }

    this.auditLoading.set(true);
    this.detailService
      .getAuditLog(doc.uid, this.auditPageSize(), this.auditPageIndex())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.auditEntries.set(res.entries);
          this.auditTotalSize.set(res.resultsCount ?? res.totalSize ?? res.entries.length);
          this.auditLoading.set(false);
          this.historyLoaded = true;
        },
        error: () => this.auditLoading.set(false),
      });
  }

  /** Another audit page size: the pager then asks for page 0 with `onAuditPageChange`. */
  onAuditPageSize(size: number): void {
    this.auditPageSize.set(size);
  }

  onAuditPageChange(pageIndex: number): void {
    this.auditPageIndex.set(pageIndex);
    this.loadAuditLog();
  }

  onAuditSort(sort: Sort): void {
    this.sortActive.set(sort.active);
    this.sortDirection.set(sort.direction);
  }

  eventLabel(eventId: string): string {
    return this.eventTypeLabelMap()[eventId] ?? eventId;
  }

  activityLabel(entry: AuditEntry): string {
    return auditActivityLabel(entry, this.eventTypeLabelMap());
  }

  categoryLabel(category: string): string {
    return this.eventCategoryLabelMap()[category] ?? category;
  }

  avatarColor = avatarColor;

  // ── Trash tab ──

  private loadTrash(): void {
    const doc = this.currentDoc();
    if (!doc) return;
    this.trashLoading.set(true);
    this.browseService.getTrashedChildren(doc.uid, 50).subscribe({
      next: (res) => {
        this.trashedDocs.set(res.entries);
        this.trashLoading.set(false);
        this.trashLoaded = true;
      },
      error: () => this.trashLoading.set(false),
    });
  }

  restoreDocument(doc: NuxeoDocument): void {
    this.browseService.restoreDocument(doc.uid).subscribe({
      next: () => {
        this.toast.show(`"${doc.title}" restored`);
        this.loadTrash();
        this.reloadAfterContentChange();
      },
      error: () =>
        this.toast.error(this.translate.instant('browse.message.failed-to-restore-document')),
    });
  }

  // ── View toggle ──

  setViewMode(mode: 'list' | 'card'): void {
    // The cards have no active row, so one left from the list would be a target nobody can see.
    if (mode !== 'list') this.activeRowId.set(null);
    this.viewMode.set(mode);
  }

  // ── Column settings ──

  /** Apply in the column chooser: the keys to show, in column order. */
  applyColumns(keys: readonly string[]): void {
    this.userVisibleKeys.set(keys);
    saveColumnSettings(this.columns().map((c) => ({ ...c, visible: keys.includes(c.key) })));
  }

  // ── Filters ──

  clearFilters(): void {
    this.columnFilters.set({});
  }

  // ── CSV export (server-side via Nuxeo Bulk Action) ──

  exportCsv(): void {
    const doc = this.currentDoc();
    if (!doc || this.csvExporting()) return;

    this.csvExporting.set(true);
    this.toast.show(this.translate.instant('browse.message.starting-csv-export'));

    this.browseService
      .startCsvExport(doc.uid)
      .pipe(switchMap((commandId) => this.browseService.pollAndDownloadCsv(commandId)))
      .subscribe({
        next: (blob) => {
          nxsDownloadCsv(`${doc.title ?? 'export'}.csv`, blob);
          this.csvExporting.set(false);
          this.toast.show(this.translate.instant('browse.message.csv-exported-successfully'));
        },
        error: () => {
          this.csvExporting.set(false);
          this.toast.error(this.translate.instant('browse.message.csv-export-failed'));
        },
      });
  }

  getCellValue(doc: NuxeoDocument, key: string): string {
    switch (key) {
      case 'title':
        return doc.title;
      case 'type':
        return doc.type;
      case 'modified':
        return doc.lastModified ? new Date(doc.lastModified).toLocaleDateString(this.locale) : '';
      case 'lastContributor':
        return (doc.properties?.['dc:lastContributor'] as string) ?? '';
      case 'state':
        return doc.state ?? '';
      case 'version': {
        const major = doc.properties?.['uid:major_version'];
        return major !== undefined && major !== null
          ? `${major}.${doc.properties?.['uid:minor_version'] ?? 0}`
          : '';
      }
      case 'created':
        return doc.properties?.['dc:created']
          ? new Date(doc.properties['dc:created'] as string).toLocaleDateString(this.locale)
          : '';
      case 'author':
        return (doc.properties?.['dc:creator'] as string) ?? '';
      case 'nature':
        return (doc.properties?.['dc:nature'] as string) ?? '';
      case 'coverage':
        return (doc.properties?.['dc:coverage'] as string) ?? '';
      case 'subjects': {
        const s = doc.properties?.['dc:subjects'] as string[] | undefined;
        return s?.join(', ') ?? '';
      }
      default:
        return '';
    }
  }

  // ── Action toolbar ──

  openDriveDialog(): void {
    const data: NxsDriveDialogData = { folderPath: this.currentDoc()?.path ?? '/' };
    this.dialog.open(NxsDriveDialogComponent, { data });
  }

  private isBrowseFolderish(doc: NuxeoDocument | null | undefined): boolean {
    if (!doc) return false;
    return doc.type === 'Favorites' || isFolderishDocument(doc);
  }

  isCurrentFolderish(): boolean {
    return this.isBrowseFolderish(this.currentDoc());
  }

  openCreateImportDialog(): void {
    const doc = this.currentDoc();
    if (!doc || !this.isBrowseFolderish(doc)) {
      this.toast.show(this.translate.instant('browse.message.open-a-folder-to-create-or-import'));
      return;
    }
    if (!canAddChildren(doc)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    if (isDomainParentType(doc.type) || isRestrictedImportParentPath(doc.path)) {
      this.toast.show(this.translate.instant(DOMAIN_CONTAINER_GUIDANCE_KEY), { duration: 6000 });
      return;
    }
    this.dialog
      .open(CreateImportDialogComponent, {
        width: '960px',
        height: '680px',
        maxWidth: '95vw',
        maxHeight: '95vh',
        data: { parentPath: doc.path, parentTitle: doc.title },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result?.navigateToUid || result?.navigateToUrl || result?.refreshed) {
          this.browseContext.requestTreeRefresh();
        }
        if (result?.navigateToUrl) {
          if (result.navigateToUrl.startsWith('/doc/')) {
            const uid = result.navigateToUrl.slice('/doc/'.length);
            if (result.freshNote === true) {
              // A new Note opens its page, where the editor takes focus.
              this.goToFreshDocument(uid, true);
            } else {
              this.openWhenListed(uid, result.path);
            }
          } else {
            void this.router.navigateByUrl(result.navigateToUrl);
          }
          return;
        }
        const browsePath = result?.navigateToPath?.replace(/\/+$/, '');
        if (browsePath && browsePath !== '/') {
          void this.router.navigateByUrl(`/browse${browsePath}`);
          return;
        }
        if (result?.navigateToUid) {
          if (result.freshNote === true) this.goToFreshDocument(result.navigateToUid, true);
          else this.openWhenListed(result.navigateToUid, result.path);
          return;
        }
        if (result?.refreshed) this.reloadAfterContentChange();
      });
  }

  /**
   * A document just created, opened as its row opens once its folder lists it: a file in the
   * full-screen viewer among the folder's files, anything else on its page. The page used to open
   * every upload, the files the viewer shows included. One created in another folder (the dialog's
   * Location) is read and opened on its own: this folder's files are not its neighbours.
   *
   * @param destination where the dialog created it; the folder on screen when it does not say
   */
  private openWhenListed(uid: string, destination?: string | null): void {
    if (
      destination &&
      trimTrailingSlashes(destination) !== trimTrailingSlashes(this.currentNuxeoPath)
    ) {
      this.createdToOpen = null;
      this.opener.open({ uid });
      return;
    }
    this.createdToOpen = { uid, path: this.currentNuxeoPath, openings: this.viewer.openings };
    this.reloadAfterContentChange();
  }

  /**
   * What the dialog created, while it still waits for this listing: `null` once taken, and when
   * the viewer opened meanwhile (from the Clipboard, say), even if it has closed again since, so a
   * slow listing never replaces what the user opened after the upload.
   */
  private takeCreatedToOpen(
    nuxeoPath: string,
  ): { readonly uid: string; readonly linked?: boolean } | null {
    const created = this.createdToOpen;
    this.createdToOpen = null;
    if (!created || created.path !== nuxeoPath) return null;
    if (created.openings !== this.viewer.openings) return null;
    return created;
  }

  /** The listing arrived: open what was just created in it, if nothing else opened meanwhile. */
  private openCreatedDocument(nuxeoPath: string): void {
    const created = this.takeCreatedToOpen(nuxeoPath);
    if (!created) return;
    const doc = this.filteredEntries().find((entry) => entry.uid === created.uid);
    if (!doc) {
      // Not on this page, or filtered out: read and opened on its own.
      this.opener.open({ uid: created.uid }, { among: this.filteredEntries() });
      return;
    }
    if (viewerShowsFile(doc)) this.openInViewer(doc, this.rowFocusTargets(doc));
    else this.openOnItsPage(created);
  }

  /**
   * The file a link names (`?preview=<uid>`): taken off the address at once, so a reload or Back
   * does not open it again, then opened once this folder's listing has arrived, among its files.
   * A folder already listed opens it now.
   */
  private openLinkedFile(): void {
    const tree = this.router.parseUrl(this.router.url);
    const uid = tree.queryParams[BROWSE_PREVIEW_PARAM];
    const path = parseBrowseNuxeoPathFromRouterUrl(this.router.url);
    // Leaving the linked file's folder before its listing arrived drops it: coming back to the
    // folder without the parameter must not open it.
    if (this.createdToOpen?.linked && this.createdToOpen.path !== path) this.createdToOpen = null;
    if (typeof uid !== 'string' || uid === '') return;
    this.createdToOpen = { uid, path, openings: this.viewer.openings, linked: true };
    const rest = { ...tree.queryParams };
    delete rest[BROWSE_PREVIEW_PARAM];
    tree.queryParams = rest;
    void this.router.navigateByUrl(tree, { replaceUrl: true });
    if (this.openedPath === path && !this.loading()) this.openCreatedDocument(path);
  }

  /** A document the viewer cannot show: its page, waiting for its file only when just created. */
  private openOnItsPage(target: { readonly uid: string; readonly linked?: boolean }): void {
    if (target.linked) void this.router.navigate(['/doc', target.uid]);
    else this.goToFreshDocument(target.uid, false);
  }

  /** The document page of one just created, which waits for its file to be readable. */
  private goToFreshDocument(uid: string, freshNote: boolean): void {
    void this.router.navigate(['/doc', uid], {
      queryParams: { fresh: '1' },
      state: { freshBlobDocument: true, freshNote },
    });
  }

  /** Reload browse content and nav tree after metadata changes (title rename, etc.). */
  /** Edits the open folder's metadata: the header's Edit with nothing targeted. */
  openEditDialog(): void {
    const doc = this.currentDoc();
    if (!doc) return;
    if (!canWriteDocument(doc)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    const data: EditMetadataDialogData = {
      uid: doc.uid,
      title: doc.title,
      description: (doc.properties?.['dc:description'] as string) ?? '',
      nature: (doc.properties?.['dc:nature'] as string) ?? '',
      subjects: (doc.properties?.['dc:subjects'] as string[]) ?? [],
      coverage: (doc.properties?.['dc:coverage'] as string) ?? '',
      expires: (doc.properties?.['dc:expired'] as string) ?? null,
    };
    this.dialog
      .open(EditMetadataDialogComponent, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result) this.afterBrowseMetadataEdit(result);
      });
  }

  private afterBrowseMetadataEdit(updatedDoc: NuxeoDocument): void {
    this.browseContext.requestTreeRefresh();
    const previousPath = this.currentDoc()?.path;
    if (
      updatedDoc.path &&
      previousPath &&
      !nuxeoPathsEqualFlexible(updatedDoc.path, previousPath)
    ) {
      this.browseContext.setFromNuxeoPath(updatedDoc.path);
      void this.router.navigateByUrl(`/browse${updatedDoc.path}`);
      return;
    }
    this.currentDoc.set(updatedDoc);
    this.reloadAfterContentChange();
  }

  isCollectionEntry(doc: NuxeoDocument): boolean {
    return isCollectionDocument(doc);
  }

  canEditCollectionEntry(doc: NuxeoDocument): boolean {
    return canShowWriteDocumentAction(doc);
  }

  canDeleteCollectionEntry(doc: NuxeoDocument): boolean {
    return canShowRemoveDocumentAction(doc);
  }

  hasCollectionEntryActions(doc: NuxeoDocument): boolean {
    return this.canEditCollectionEntry(doc) || this.canDeleteCollectionEntry(doc);
  }

  openEditCollectionDialog(doc: NuxeoDocument): void {
    this.detailService
      .getFullDocument(doc.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fullDoc) => {
          if (!canWriteDocument(fullDoc)) {
            this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
            return;
          }
          const ref = this.dialog.open(EditCollectionDialogComponent, {
            data: { document: fullDoc } satisfies EditCollectionDialogData,
            width: '560px',
          });
          ref
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((updatedDoc) => {
              if (updatedDoc) {
                this.browseContext.requestTreeRefresh();
                this.reloadAfterContentChange();
                this.refreshTarget(doc.uid);
                this.toast.show(this.translate.instant('browse.message.collection-updated'));
              }
            });
        },
        error: (err) =>
          this.toast.error(
            isPermissionDeniedError(err)
              ? this.translate.instant(PERMISSION_DENIED_KEY)
              : this.translate.instant('browse.message.failed-to-load-collection'),
          ),
      });
  }

  deleteCollectionEntry(doc: NuxeoDocument): void {
    this.detailService
      .getFullDocument(doc.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fullDoc) => {
          if (!canRemoveDocument(fullDoc)) {
            this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
            return;
          }
          const dialogRef = this.dialog.open(ConfirmDialogComponent, {
            data: {
              title: this.translate.instant('confirm.delete-collection'),
              message: this.translate.instant('confirm.delete-document-named', {
                name: fullDoc.title,
              }),
              confirmLabel: this.translate.instant('confirm.delete'),
            } as ConfirmDialogData,
          });
          dialogRef
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((confirmed) => {
              if (!confirmed) return;
              this.detailService
                .trashDocument(fullDoc.uid)
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({
                  next: () => {
                    this.selectionService.clear();
                    this.browseContext.requestTreeRefresh();
                    this.reloadAfterContentChange();
                    this.toast.show(
                      this.translate.instant('browse.message.collection-moved-to-trash'),
                    );
                  },
                  error: (err) =>
                    this.toast.error(
                      isPermissionDeniedError(err)
                        ? this.translate.instant(PERMISSION_DENIED_KEY)
                        : this.translate.instant('browse.message.failed-to-delete-collection'),
                    ),
                });
            });
        },
        error: (err) =>
          this.toast.error(
            isPermissionDeniedError(err)
              ? this.translate.instant(PERMISSION_DENIED_KEY)
              : this.translate.instant('browse.message.failed-to-load-collection'),
          ),
      });
  }

  deleteDocument(): void {
    const selectedCount = this.selectionService.selectedCount();
    if (selectedCount > 0) {
      this.deleteSelectedDocuments();
      return;
    }

    const doc = this.currentDoc();
    if (!doc) return;
    if (doc.type === 'Collections') {
      this.guardCollectionsFolderDelete(doc);
      return;
    }
    this.confirmTrashDocument(doc);
  }

  private selectedEntries(): NuxeoDocument[] {
    const ids = new Set(this.selectionService.selectedIds());
    return this.entries().filter((entry) => ids.has(entry.uid));
  }

  private resolveSelectedDocumentForDelete(uid: string) {
    const entry = this.entries().find((doc) => doc.uid === uid);
    if (entry && hasDocumentPermissionsEnricher(entry)) {
      return of(entry);
    }
    return this.detailService.getFullDocument(uid).pipe(catchError(() => of(null)));
  }

  private guardCollectionsFolderDelete(doc: NuxeoDocument): void {
    if (this.entries().some((entry) => isCollectionDocument(entry))) {
      this.showCollectionsFolderDeleteBlockedMessage();
      return;
    }

    this.browseService
      .hasChildCollections(doc.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (hasChildCollections) => {
          if (hasChildCollections) {
            this.showCollectionsFolderDeleteBlockedMessage();
            return;
          }
          this.proceedToTrashDocument(doc);
        },
        error: () =>
          this.toast.error(
            this.translate.instant('browse.message.failed-to-verify-folder-contents'),
          ),
      });
  }

  private proceedToTrashDocument(doc: NuxeoDocument): void {
    if (!canRemoveDocument(doc)) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    this.openTrashConfirmDialog(doc);
  }

  private showCollectionsFolderDeleteBlockedMessage(): void {
    this.toast.error(
      this.translate.instant('browse.message.remove-all-collections-from-this-folder-before'),
      { duration: 5000 },
    );
  }

  private confirmTrashDocument(doc: NuxeoDocument): void {
    if (doc.type === this.translate.instant('search.search-filters-drawer.collections')) {
      this.guardCollectionsFolderDelete(doc);
      return;
    }
    this.proceedToTrashDocument(doc);
  }

  private openTrashConfirmDialog(doc: NuxeoDocument): void {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: trashDocumentConfirmData(doc.title, (key, params) =>
        this.translate.instant(key, params),
      ),
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.detailService
          .trashDocument(doc.uid)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.toast.show(this.translate.instant('browse.message.moved-to-trash'));
              this.browseContext.resetContext();
              this.browseContext.requestTreeRefresh();
              void this.router.navigateByUrl(postTrashBrowseRouterUrl(doc.path));
            },
            error: (err) =>
              this.toast.error(
                isPermissionDeniedError(err)
                  ? this.translate.instant(PERMISSION_DENIED_KEY)
                  : this.translate.instant('browse.message.failed-to-delete'),
              ),
          });
      });
  }

  private deleteSelectedDocuments(): void {
    const ids = [...this.selectionService.selectedIds()];
    if (ids.length === 0) return;

    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: trashSelectedDocumentsConfirmData(ids.length, (key, params) =>
        this.translate.instant(key, params),
      ),
    });

    dialogRef
      .afterClosed()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap((confirmed) => {
          if (!confirmed) return EMPTY;
          return from(ids).pipe(
            mergeMap((uid) => this.resolveSelectedDocumentForDelete(uid), BULK_CONCURRENCY),
            toArray(),
          );
        }),
        switchMap((docs) => {
          const resolved = docs.filter((doc): doc is NuxeoDocument => !!doc);
          const loadFailedCount = docs.length - resolved.length;
          const denied = resolved.filter((doc) => !canRemoveDocument(doc));
          const allowed = resolved.filter((doc) => canRemoveDocument(doc));

          if (allowed.length === 0) {
            if (loadFailedCount > 0) {
              this.toast.error(
                resolved.length === 0
                  ? this.translate.instant(
                      'browse.message.failed-to-load-selected-documents-for-deletion',
                    )
                  : this.translate.instant(
                      loadFailedCount === 1
                        ? 'common.count.skipped-unloadable-one'
                        : 'common.count.skipped-unloadable-many',
                      { count: loadFailedCount },
                    ),
                { duration: 5000 },
              );
            }
            if (resolved.length > 0) {
              this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
            }
            return EMPTY;
          }

          if (loadFailedCount > 0) {
            this.toast.error(
              this.translate.instant(
                loadFailedCount === 1
                  ? 'common.count.skipped-unloadable-one'
                  : 'common.count.skipped-unloadable-many',
                { count: loadFailedCount },
              ),
              { duration: 5000 },
            );
          }

          if (denied.length > 0) {
            this.toast.error(
              this.translate.instant(
                denied.length === 1
                  ? 'common.count.skipped-no-permission-one'
                  : 'common.count.skipped-no-permission-many',
                { count: denied.length },
              ),
              { duration: 5000 },
            );
          }

          const collectionsFolders = allowed.filter((doc) => doc.type === 'Collections');
          if (collectionsFolders.length === 0) {
            return of(allowed);
          }

          return forkJoin(
            collectionsFolders.map((doc) =>
              this.browseService.hasChildCollections(doc.uid).pipe(
                map((hasChildCollections) => ({ doc, hasChildCollections })),
                catchError(() => of({ doc, hasChildCollections: true })),
              ),
            ),
          ).pipe(
            map((checks) => {
              const blockedUids = new Set(
                checks.filter((check) => check.hasChildCollections).map((check) => check.doc.uid),
              );
              if (blockedUids.size > 0) {
                this.showCollectionsFolderDeleteBlockedMessage();
              }
              return allowed.filter((doc) => !blockedUids.has(doc.uid));
            }),
          );
        }),
        switchMap((docs) => {
          if (docs.length === 0) {
            return EMPTY;
          }
          return from(docs).pipe(
            mergeMap(
              (doc) => this.detailService.trashDocument(doc.uid).pipe(catchError(() => of(null))),
              BULK_CONCURRENCY,
            ),
            toArray(),
            map((results) => ({ docs, trashed: results.filter(Boolean).length })),
          );
        }),
      )
      .subscribe({
        next: ({ docs, trashed }) => {
          if (trashed === 0) {
            this.toast.error(this.translate.instant('browse.message.failed-to-delete'));
            return;
          }
          this.selectionService.clear();
          this.toast.show(
            trashed === 1
              ? this.translate.instant('browse.message.moved-to-trash')
              : `${trashed} documents moved to trash`,
          );
          if (trashed < docs.length) {
            this.toast.error(
              this.translate.instant(
                docs.length - trashed === 1
                  ? 'common.count.delete-failed-one'
                  : 'common.count.delete-failed-many',
                { count: docs.length - trashed },
              ),
              { duration: 5000 },
            );
          }
          this.browseContext.requestTreeRefresh();
          this.reloadAfterContentChange();
        },
        error: () => this.toast.error(this.translate.instant('browse.message.failed-to-delete')),
      });
  }

  downloadAll(): void {
    const doc = this.currentDoc();
    if (!doc) return;
    this.detailService.exportZip(doc.uid, `${doc.title}.zip`).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${doc.title}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.toast.error(this.translate.instant('browse.message.download-failed')),
    });
  }

  /** Shares the folder open, or `target` with its own link. */
  openShareDialog(target?: NuxeoDocument): void {
    const doc = target ?? this.currentDoc();
    if (!doc) return;
    this.dialog.open(ShareDialogComponent, {
      data: {
        title: doc.title,
        url: target ? this.documentLink(target) : window.location.href,
      } as ShareDialogData,
    });
  }

  toggleNotify(): void {
    const doc = this.currentDoc();
    if (!doc) return;
    // Read before the call, not after: the success handler refreshes `currentDoc`,
    // so re-reading `isSubscribed()` there reports whichever of the two requests
    // resolved first and can announce the opposite of what just happened.
    const wasSubscribed = this.isSubscribed() === true;
    const action$ = wasSubscribed
      ? this.detailService.unsubscribe(doc.uid)
      : this.detailService.subscribe(doc.uid);
    action$.subscribe({
      next: () => {
        this.browseService.getByPath(this.currentNuxeoPath).subscribe({
          next: (d) => this.currentDoc.set(d),
        });
        this.toast.show(
          wasSubscribed
            ? this.translate.instant('browse.message.unsubscribed')
            : this.translate.instant('browse.message.subscribed-to-notifications'),
        );
      },
      error: () =>
        this.toast.error(this.translate.instant('browse.message.failed-to-update-notifications')),
    });
  }

  /** Exports the folder open, or `target`. */
  openExportDialog(target?: NuxeoDocument): void {
    const doc = target ?? this.currentDoc();
    if (!doc) return;
    this.exports.open(
      {
        targets: [{ uid: doc.uid, title: doc.title }],
        // Thumbnail and PDF are renditions of one file, not of a folder or a collection.
        renditions: !isFolderishDocument(doc) && doc.type !== 'Collection',
      },
      (message) => this.toast.show(message),
    );
  }

  /**
   * The header's Export on its targets: the one target's own dialog, or the several checked rows,
   * which are exported as a set.
   */
  private exportTargets(): void {
    const targets = this.selectionService.targets();
    if (targets.length > 1) {
      this.exports.open(
        { targets: targets.map((t) => ({ uid: t.id, title: t.name })), renditions: false },
        (message) => this.toast.show(message),
      );
      return;
    }
    const doc = this.singleTarget();
    if (doc) this.openExportDialog(doc);
  }

  // ── Header actions (NXSAT-882) ──

  /**
   * Keeps the header's targets in step: the page offers the selection's actions itself, so the
   * shell's selection bar stays hidden here; the active row is handed to `SelectionService`, so the
   * bulk handlers the header reuses act on it; and the one target is read in full, for the state
   * its toggles show.
   */
  private trackHeaderTargets(): void {
    this.selectionService.setPageActions(true);
    this.destroyRef.onDestroy(() => {
      this.selectionService.setPageActions(false);
      this.selectionService.setActive(null);
    });

    effect(() => {
      const doc = this.activeEntry();
      untracked(() =>
        this.selectionService.setActive(
          doc
            ? {
                id: doc.uid,
                name: this.documentName(doc),
                preview: null,
                type: doc.type,
                notCollectable: this.isNotCollectable(doc),
              }
            : null,
        ),
      );
    });

    this.targetRequests$
      .pipe(
        distinctUntilChanged(),
        switchMap((uid) => {
          if (!uid) {
            this.targetLoading.set(false);
            return of(null);
          }
          this.targetLoading.set(true);
          const seq = ++this.targetReadSeq;
          return this.detailService.getFullDocument(uid).pipe(
            map((doc) => ({ uid, doc })),
            catchError(() => of(null)),
            filter(() => seq === this.targetReadSeq),
            finalize(() => this.targetLoading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.targetState.set(state));

    effect(() => {
      const uid = this.singleTargetId();
      untracked(() => this.targetRequests$.next(uid));
    });

    // The details panel follows its document: the target's activity, or the folder's again.
    effect(() => {
      const doc = this.detailsDoc();
      if (!this.panelOpen() || !doc || doc.uid === 'virtual-root') return;
      untracked(() => {
        if (doc.uid !== this.activityFor) this.loadActivity(doc.uid, doc);
      });
    });
  }

  /** Reads the one target again, after an operation changed its state. */
  private refreshTarget(uid: string): void {
    this.rereadTarget(uid).pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  /**
   * Reads the target again after a toggle, inside the toggle's busy chain so the control stays
   * disabled until its new state is known. When the read fails, `changed` applies what the
   * successful operation did to the state held, so the next click reverses it rather than repeating
   * it.
   */
  private rereadTarget(
    uid: string,
    changed?: (doc: NuxeoDocument) => NuxeoDocument,
  ): Observable<unknown> {
    // The target changed while the operation ran: its document is no longer the header's, and
    // advancing the sequence would throw away the read under way for the new target.
    if (this.singleTargetId() !== uid) return EMPTY;
    const seq = ++this.targetReadSeq;
    const apply = (doc: NuxeoDocument): void => {
      if (seq === this.targetReadSeq && this.singleTargetId() === uid) {
        this.targetState.set({ uid, doc });
      }
    };
    return this.detailService.getFullDocument(uid).pipe(
      tap(apply),
      catchError(() => {
        const state = this.targetState();
        if (changed && state?.uid === uid) apply(changed(state.doc));
        return EMPTY;
      }),
    );
  }

  /** The list's active row changed: a row was clicked or focused, or it ended. */
  onActiveRowChange(id: string | null): void {
    this.activeRowId.set(id);
  }

  /**
   * The address a document opens at in this application, as a full URL: a folder in Browse, a
   * collection in Collections, anything else on its document page — where opening its row leads.
   */
  documentLink(doc: NuxeoDocument): string {
    return this.fileActions.documentLink(doc);
  }

  /** Copy link: the document's address on the clipboard. */
  copyLink(doc: NuxeoDocument): void {
    const copied = this.clipboard.copy(this.documentLink(doc));
    if (copied) this.toast.show(this.translate.instant('browse.header-actions.link-copied'));
    else this.toast.error(this.translate.instant('browse.header-actions.link-copy-failed'));
  }

  /**
   * Preview: the document in the full-screen viewer (NXSAT-871), which steps through the files of
   * this listing in the order shown, folders and collections left out. Closing it puts focus back
   * on what opened it (the header's Preview button), else on the row's name, else on the row. A
   * document the viewer has nothing to show for (a Note, a File with no content) opens on its page,
   * as a row click does, never on "No preview".
   */
  previewEntry(doc: NuxeoDocument): void {
    if (!viewerShowsFile(doc)) {
      void this.router.navigateByUrl(`/doc/${doc.uid}`);
      return;
    }
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.openInViewer(doc, [trigger, ...this.rowFocusTargets(doc)]);
  }

  /**
   * Opens the full-screen viewer on `doc`, among this listing's files: only those it has something
   * to show for, so Previous and Next file never stop on a Note or an empty File.
   */
  private openInViewer(doc: NuxeoDocument, returnFocus: readonly (HTMLElement | null)[]): void {
    this.viewer.open({
      visibleFiles: this.filteredEntries().filter(
        (entry) => entry.uid === doc.uid || viewerShowsFile(entry),
      ),
      file: doc,
      isFolder: (entry) => isCollectionDocument(entry) || this.isFolderish(entry),
      sameFile: (a, b) => a.uid === b.uid,
      returnFocus,
    });
  }

  /** The row's name, then the row itself, in the list view; neither in the card view. */
  private rowFocusTargets(doc: NuxeoDocument): (HTMLElement | null)[] {
    const rows = this.host.nativeElement.querySelectorAll<HTMLElement>('tr[data-uid]');
    const row = Array.from(rows).find((each) => each.dataset['uid'] === doc.uid) ?? null;
    return [row?.querySelector<HTMLElement>('.nxs-document-list__open') ?? null, row];
  }

  /**
   * Opens the document page at what an action needs: its Start Process panel, its Permissions tab,
   * or its versions, which the page's properties panel holds. Browse has none of the three for a
   * document, so the action takes the user there.
   */
  openOnDocumentPage(
    doc: NuxeoDocument,
    open: 'startProcess' | 'permissions' | 'versions' | 'history',
  ): void {
    void this.router.navigate(['/doc', doc.uid], { queryParams: { open } });
  }

  /** Permissions: a folder's in Browse's own Permissions tab, a document's on its page. */
  openPermissions(doc: NuxeoDocument): void {
    this.openFolderTab(doc, 'permissions');
  }

  /** History: a folder's in Browse's own History tab, a document's on its page. */
  openHistory(doc: NuxeoDocument): void {
    this.openFolderTab(doc, 'history');
  }

  /**
   * A folder's Permissions or History tab in Browse, opening the folder first when it is not the
   * one shown; a document has neither tab here, so its page opens at it.
   */
  private openFolderTab(doc: NuxeoDocument, tab: 'permissions' | 'history'): void {
    if (!this.isFolderish(doc) || !doc.path) {
      this.openOnDocumentPage(doc, tab);
      return;
    }
    this.tabWanted = tab === 'permissions' ? PERMISSIONS_TAB_INDEX : HISTORY_TAB_INDEX;
    if (nuxeoPathsEqualFlexible(doc.path, this.currentDoc()?.path ?? '')) {
      this.showWantedTab();
      return;
    }
    this.browseContext.setFromNuxeoPath(doc.path);
    // Segments, not a string: a folder named with `?`, `#` or `%` would otherwise be read as part of
    // the address's query, fragment or an escape.
    void this.router.navigate(['/browse', ...doc.path.split('/').filter(Boolean)]);
  }

  /** The tab Permissions or History asked for on a folder, taken up once that folder is open. */
  private tabWanted: number | null = null;

  private showWantedTab(): void {
    if (this.tabWanted === null) return;
    const index = this.tabWanted;
    this.tabWanted = null;
    this.onTabChange(index);
  }

  /** Edit: a collection's own dialog, else the metadata dialog, for a target or the folder open. */
  editEntry(doc: NuxeoDocument): void {
    if (isCollectionDocument(doc)) {
      this.openEditCollectionDialog(doc);
      return;
    }
    // As in Rename: the packaged rule's Immutable restriction, held here because a manifest may
    // clear the rule, and a version's permissions still list Write.
    if (!canWriteDocument(doc) || doc.facets?.includes('Immutable')) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    const data: EditMetadataDialogData = {
      uid: doc.uid,
      title: doc.title,
      description: (doc.properties?.['dc:description'] as string) ?? '',
      nature: (doc.properties?.['dc:nature'] as string) ?? '',
      subjects: (doc.properties?.['dc:subjects'] as string[]) ?? [],
      coverage: (doc.properties?.['dc:coverage'] as string) ?? '',
      expires: (doc.properties?.['dc:expired'] as string) ?? null,
    };
    const isFolderOpen = doc.uid === this.currentDoc()?.uid;
    this.dialog
      .open(EditMetadataDialogComponent, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (!result) return;
        this.documentChanges.updated(doc.uid);
        if (isFolderOpen) {
          this.afterBrowseMetadataEdit(result);
          return;
        }
        this.browseContext.requestTreeRefresh();
        this.reloadAfterContentChange();
        this.refreshTarget(doc.uid);
      });
  }

  /** Move or Copy: the checked documents, or the active row, to a folder chosen in the picker. */
  copyOrMoveTargets(operation: 'copy' | 'move'): void {
    const targets = this.selectionService.targets();
    if (targets.length === 0) return;
    if (targets.length === 1) {
      const doc =
        this.singleTarget() ?? this.entries().find((entry) => entry.uid === targets[0].id);
      if (doc) this.copyOrMoveEntry(operation, doc);
      return;
    }
    const here = this.currentDoc()?.path;
    const count = targets.length;
    // Nuxeo refuses to put a folder inside itself: no selected folder, nor anything in one, is a
    // destination, as `copyOrMoveEntry` excludes the one folder. A folder checked on another page,
    // or by "Select all items", is no longer among the rows, so its path comes from what was kept.
    const excludePaths = targets
      .map((target) => {
        const doc = this.entries().find((entry) => entry.uid === target.id);
        return doc
          ? this.knownDoc(doc).folderPath
          : (this.offPageDocs.get(target.id)?.folderPath ?? null);
      })
      .filter((path): path is string => !!path);
    const data: NxsFolderPickerDialogData = {
      heading: this.translate.instant(
        operation === 'copy'
          ? 'browse.header-actions.copy-heading'
          : 'browse.header-actions.move-heading',
        { count },
      ),
      confirmLabel: this.translate.instant(
        operation === 'copy' ? 'browse.row-actions.copy-here' : 'browse.row-actions.move-here',
      ),
      initialPath: here,
      excludePaths,
      currentParentPath: operation === 'move' ? here : undefined,
    };
    const ids = targets.map((target) => target.id);
    this.dialog
      .open<NxsFolderPickerDialogComponent, NxsFolderPickerDialogData, NxsFolderPickerDialogResult>(
        NxsFolderPickerDialogComponent,
        { data },
      )
      .afterClosed()
      .pipe(
        filter((target): target is NxsFolderPickerDialogResult => !!target),
        filter(
          (target) => !excludePaths.some((path) => nuxeoPathIsSameOrInside(target.path, path)),
        ),
        switchMap((target) =>
          (operation === 'copy'
            ? this.browseService.copyDocuments(ids, target.uid)
            : this.browseService.moveDocuments(ids, target.uid)
          ).pipe(map(() => target)),
        ),
        // Last, so leaving Browse cancels the copy or move too: `afterClosed()` has already
        // completed by then, and a teardown above `switchMap` would not reach the request.
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (target) => {
          this.toast.show(
            this.translate.instant(
              operation === 'copy'
                ? 'browse.header-actions.copied-many-to'
                : 'browse.header-actions.moved-many-to',
              { count, folder: target.title },
            ),
          );
          // Only what was moved leaves the selection: a row checked while the move ran stays.
          if (operation === 'move') {
            for (const id of ids) {
              if (this.selectionService.isSelected(id)) this.selectionService.toggle(id);
            }
          }
          this.browseContext.requestTreeRefresh();
          this.reloadAfterContentChange();
        },
        error: (err: unknown) =>
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : operation === 'copy'
                  ? 'browse.message.failed-to-copy'
                  : 'browse.message.failed-to-move',
            ),
          ),
      });
  }

  /** Delete: the active row or one checked document as the row menu does, several as a batch. */
  deleteTargets(): void {
    if (this.selectionService.selectedCount() > 1) {
      this.deleteDocument();
      return;
    }
    const doc = this.singleTarget();
    if (doc) this.trashEntry(doc);
  }

  /** Favourite: adds the target to the user's favourites, or takes it out. */
  toggleTargetFavorite(
    doc: NuxeoDocument,
    favorite = this.targetFlags()['favorite'] === true,
  ): void {
    if (this.targetBusy()) return;
    this.targetBusy.set(true);
    this.documentChanges.begin(doc.uid);
    nxsToggleFavorite(this.detailService, doc.uid, favorite)
      .pipe(
        tap(() => this.documentChanges.updated(doc.uid)),
        tap((nowFavorite) =>
          this.toast.show(
            this.translate.instant(
              nowFavorite
                ? 'browse.header-actions.added-to-favorites'
                : 'browse.header-actions.removed-from-favorites',
              { name: this.documentName(doc) },
            ),
          ),
        ),
        switchMap((nowFavorite) =>
          this.rereadTarget(doc.uid, (held) => ({
            ...held,
            contextParameters: {
              ...held.contextParameters,
              favorites: { ...held.contextParameters?.favorites, isFavorite: nowFavorite },
            },
          })),
        ),
        // The Flags column and a Favorite filter read the rows, not the header's copy: read the
        // listing again, keeping the rows on screen, so the cell, the membership and the count agree.
        tap(() => this.reloadKeepingRows()),
        finalize(() => {
          this.targetBusy.set(false);
          this.documentChanges.end(doc.uid);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: () =>
          this.toast.error(this.translate.instant('browse.header-actions.favorites-failed')),
      });
  }

  /** Lock or Unlock, by the target's state. */
  toggleTargetLock(doc: NuxeoDocument, wasLocked = this.targetFlags()['locked'] === true): void {
    if (this.targetBusy()) return;
    this.targetBusy.set(true);
    this.documentChanges.begin(doc.uid);
    (wasLocked
      ? this.detailService.unlockDocument(doc.uid)
      : this.detailService.lockDocument(doc.uid)
    )
      .pipe(
        tap(() => this.documentChanges.updated(doc.uid)),
        tap(() =>
          this.toast.show(
            this.translate.instant(
              wasLocked ? 'browse.header-actions.unlocked' : 'browse.header-actions.locked',
              { name: this.documentName(doc) },
            ),
          ),
        ),
        switchMap(() =>
          this.rereadTarget(doc.uid, (held) =>
            wasLocked
              ? { ...held, lockOwner: undefined, lockCreated: undefined }
              : { ...held, lockCreated: new Date().toISOString() },
          ),
        ),
        // The same, for the Flags column and a Locked filter.
        tap(() => this.reloadKeepingRows()),
        finalize(() => {
          this.targetBusy.set(false);
          this.documentChanges.end(doc.uid);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: (err: unknown) => {
          const status = (err as { status?: number } | null)?.status;
          this.toast.error(
            this.translate.instant(
              status === 403
                ? wasLocked
                  ? 'common.lock.unlock-no-permission'
                  : 'common.lock.lock-no-permission'
                : status === 409
                  ? wasLocked
                    ? 'common.lock.locked-by-another-user'
                    : 'common.lock.already-locked'
                  : 'browse.header-actions.lock-failed',
            ),
          );
        },
      });
  }

  /** Notify Me: subscribes to the target's changes, or stops. */
  toggleTargetSubscription(
    doc: NuxeoDocument,
    wasSubscribed = this.targetFlags()['subscribed'] === true,
  ): void {
    if (this.targetBusy()) return;
    this.targetBusy.set(true);
    this.documentChanges.begin(doc.uid);
    (wasSubscribed
      ? this.detailService.unsubscribe(doc.uid)
      : this.detailService.subscribe(doc.uid)
    )
      .pipe(
        tap(() => this.documentChanges.updated(doc.uid)),
        tap(() =>
          this.toast.show(
            this.translate.instant(
              wasSubscribed
                ? 'browse.message.unsubscribed'
                : 'browse.message.subscribed-to-notifications',
            ),
          ),
        ),
        switchMap(() =>
          this.rereadTarget(doc.uid, (held) => ({
            ...held,
            contextParameters: {
              ...held.contextParameters,
              // Which notifications the subscription holds is Nuxeo's; only "some or none" is read.
              subscribedNotifications: wasSubscribed ? [] : ['Modification'],
            },
          })),
        ),
        finalize(() => {
          this.targetBusy.set(false);
          this.documentChanges.end(doc.uid);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: () =>
          this.toast.error(this.translate.instant('browse.message.failed-to-update-notifications')),
      });
  }

  /** Publish: the target, through whatever `NXS_PUBLISH_DIALOG_ID` resolves to. */
  openPublishDialog(doc: NuxeoDocument): void {
    const renditions = doc.contextParameters?.['renditions'] as { name: string }[] | undefined;
    const labels: Record<string, string> = {
      thumbnail: this.translate.instant('rendition.thumbnail'),
      pdf: this.translate.instant('rendition.pdf'),
      zipExport: this.translate.instant('rendition.zip-export'),
      xmlExport: this.translate.instant('rendition.xml-export'),
    };
    void nxsOpenPublishDialog(
      this.dialog,
      this.componentRegistry,
      {
        documentUid: doc.uid,
        documentTitle: doc.title,
        versionLabel: nxsVersionLabel(doc),
        renditions: renditions
          ? renditions.map((r) => ({ name: r.name, label: labels[r.name] ?? r.name }))
          : Object.entries(labels).map(([name, label]) => ({ name, label })),
      },
      { stillWanted: () => !this.destroyRef.destroyed },
    );
  }

  // ── Helpers ──

  /** Same predicate as create/import enablement: facet/type-based folderish, plus Favorites. */
  isFolderish(doc: NuxeoDocument): boolean {
    return this.isBrowseFolderish(doc);
  }

  docIcon(doc: NuxeoDocument): string {
    return docTypeIcon(doc.type);
  }

  lastContributor(doc: NuxeoDocument): string {
    return (doc.properties?.['dc:lastContributor'] as string) ?? '';
  }

  /**
   * Initials for a `sat-avatar`, never empty.
   *
   * `SatAvatar` at `size="24"` renders `initials()[0].toUpperCase()`, which throws
   * a `TypeError` on an empty string — and every value browse binds to it can be
   * empty: `lastContributor` and `docCreator` return `''` when the Dublin Core
   * property is absent, `resolveAcePrincipal` returns `''` for an unrecognised
   * principal, and Nuxeo omits `principalName` on system audit events. The throw
   * happens inside change detection, so it takes the whole listing down, not one
   * cell.
   */
  avatarInitials(value: string | null | undefined): string {
    return value?.trim() || '?';
  }

  docCreator(doc: NuxeoDocument): string {
    return (doc.properties?.['dc:creator'] as string) ?? '';
  }

  docState(): string {
    const doc = this.detailsDoc();
    return (doc?.properties?.['dc:nature'] as string) ?? 'Project';
  }

  isSelected(id: string): boolean {
    return this.selectionService.isSelected(id);
  }

  selectionAriaLabel(doc: NuxeoDocument): string {
    return this.translate.instant('common.select-item', { name: this.documentName(doc) });
  }

  /**
   * What a document is called on screen and to a screen reader: its title, else its path, else its
   * UID — as the document list names a row — so a card's controls are never unnamed.
   */
  documentName(doc: NuxeoDocument): string {
    return nxsDocumentName(doc);
  }

  /**
   * Nuxeo refuses it as a collection member (`CollectionManager.isCollectable`): it carries the
   * `NotCollectionMember` facet, as a Domain, Root, WorkspaceRoot, SectionRoot, TemplateRoot,
   * Collection, Collections and Favorites do. A Folder or Workspace does not.
   */
  private isNotCollectable(doc: NuxeoDocument): boolean {
    return doc.facets?.includes('NotCollectionMember') ?? false;
  }

  toggleSelection(id: string): void {
    const doc = this.filteredEntries().find((d) => d.uid === id);
    // As the list's selection: kept for when the card leaves the page, so Move still knows a
    // checked folder's path.
    if (doc) this.offPageDocs.set(id, this.knownDoc(doc));
    this.selectionService.toggle(
      id,
      doc?.title ?? id,
      null,
      doc?.type,
      doc ? this.isNotCollectable(doc) : undefined,
    );
  }

  /**
   * Opens a row: a collection in Collections, a folder in Browse, a file in the full-screen viewer
   * among this listing's files, and a document with nothing to view on its page.
   */
  onRowClick(doc: NuxeoDocument): void {
    if (isCollectionDocument(doc)) {
      void this.router.navigateByUrl(`/collections/${doc.uid}`);
      return;
    }
    if (this.isFolderish(doc)) {
      this.browseContext.setFromNuxeoPath(doc.path);
      void this.router.navigateByUrl(`/browse${doc.path}`);
    } else if (viewerShowsFile(doc)) {
      // A file opens in the full-screen viewer; focus comes back to its name on close.
      this.openInViewer(doc, this.rowFocusTargets(doc));
    } else {
      // Nothing to view (a Note, say): its document page.
      void this.router.navigateByUrl(`/doc/${doc.uid}`);
    }
  }

  /**
   * Localised by `Intl.RelativeTimeFormat` rather than by a catalogue — see
   * `formatRelativeTime` for why a key per unit cannot express Polish or Arabic plurals.
   */
  relativeTime(dateStr: string): string {
    return formatRelativeTime(dateStr, this.translate.getCurrentLang() ?? 'en');
  }

  permissionIcon(permission: string): string {
    switch (permission) {
      case 'Everything':
        return 'admin_panel_settings';
      case 'ReadWrite':
        return 'edit';
      case 'Read':
        return 'visibility';
      case 'Write':
        return 'create';
      default:
        return 'lock';
    }
  }

  permissionLabel(permission: string): string {
    return permissionRightLabel(permission, (key) => this.translate.instant(key));
  }

  /** The calendar days the share's writer picked, as the update dialog reads them. */
  aceTimeFrame(ace: NuxeoAce): string {
    return nxsAceTimeFrame(ace, (key, params) => this.translate.instant(key, params), this.locale);
  }

  displayUsername(ace: NuxeoAce): string {
    return resolveAcePrincipal(ace.username).replace(/^transient\//, '');
  }

  aceGrantedBy(ace: NuxeoAce): string {
    const creator = ace.creator ? resolveAcePrincipal(ace.creator) : '';
    return creator || '—';
  }

  private loadPermissions(force = false): void {
    const doc = this.currentDoc();
    if (!doc || this.permissionsLoading()) return;
    if (this.permissionsLoaded() && !force) return;

    const request = ++this.permissionsRequest;
    this.permissionsLoading.set(true);
    this.detailService
      .getDocumentPermissions(doc.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (request !== this.permissionsRequest) return;
          this.permissionsLoaded.set(this.applyPermissionsDoc(updated));
          this.permissionsLoading.set(false);
        },
        error: () => {
          if (request !== this.permissionsRequest) return;
          this.permissionsLoading.set(false);
          this.toast.error(this.translate.instant('browse.message.failed-to-load-permissions'));
        },
      });
  }

  /** Merges a permissions read into the folder on screen. Returns false if there is none left. */
  private applyPermissionsDoc(updated: NuxeoDocument): boolean {
    const existing = this.currentDoc();
    // Every outcome that takes a folder off screen invalidates its permissions read, so a read
    // that is still current always has a document to merge into. Dropping rather than installing
    // keeps that true the next time an outcome is added: the cost of forgetting is a panel with
    // no permissions in it, not the folder the user left reappearing under another one's address.
    if (!existing) return false;
    const visible = updated.contextParameters?.['userVisiblePermissions'];
    this.typeRights.set(
      Array.isArray(visible) ? { uid: updated.uid, permissions: visible as string[] } : null,
    );
    this.currentDoc.set(mergeDocumentPermissionsContext(existing, updated));
    return true;
  }

  private reloadPermissions(): void {
    this.loadPermissions(true);
  }

  /** Forgets this tab's permissions read, and discards any answer still on its way. */
  private invalidatePermissions(): void {
    this.permissionsRequest++;
    this.permissionsLoaded.set(false);
    this.permissionsLoading.set(false);
  }

  deletePermission(ace: NuxeoAce): void {
    const doc = this.currentDoc();
    if (!doc) return;
    const dialogRef = this.dialog.open(DeletePermissionDialogComponent, {
      data: {
        documentUid: doc.uid,
        ace,
        permissionLabel: this.permissionLabel(ace.permission),
        timeFrameLabel: this.aceTimeFrame(ace),
      } satisfies DeletePermissionDialogData,
      width: '560px',
    });
    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((deleted: boolean | undefined) => {
        if (deleted) {
          this.reloadPermissions();
          this.toast.show(this.translate.instant('browse.message.permission-deleted'));
        }
      });
  }

  shareWithExternal(): void {
    const doc = this.currentDoc();
    if (!doc) return;
    this.dialog
      .open(NxsShareExternalDialogComponent, {
        maxWidth: '95vw',
        data: {
          documentUid: doc.uid,
          permissions: this.visiblePermissions(),
        } satisfies NxsShareExternalDialogData,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((shared: boolean | undefined) => {
        if (shared) this.reloadPermissions();
      });
  }

  editExternalPermission(ace: NuxeoAce): void {
    const doc = this.currentDoc();
    if (!doc) return;
    this.dialog
      .open(NxsUpdatePermissionDialogComponent, {
        maxWidth: '95vw',
        data: {
          documentUid: doc.uid,
          ace,
          permissions: this.visiblePermissions(),
        } satisfies NxsUpdatePermissionDialogData,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated: boolean | undefined) => {
        if (updated) this.reloadPermissions();
      });
  }

  sendNotificationEmail(ace: NuxeoAce): void {
    const doc = this.currentDoc();
    if (!doc || this.actionInProgress()) return;
    this.actionInProgress.set('notify-' + ace.id);
    this.detailService
      .sendNotificationEmailForPermission(doc.uid, ace.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.actionInProgress.set(null);
          this.toast.show(this.translate.instant('browse.message.notification-email-sent'));
        },
        error: (err) => {
          this.actionInProgress.set(null);
          const message = isMailSendError(err)
            ? mailSendFailureMessage('send', (key) => this.translate.instant(key))
            : this.translate.instant('browse.message.failed-to-send-notification');
          this.toast.error(message, { duration: 7000 });
        },
      });
  }
}

/** `path` is `container` or somewhere inside it, compared segment by segment. */
function nuxeoPathIsSameOrInside(path: string, container: string): boolean {
  const inner = normalizeNuxeoPath(path).split('/').filter(Boolean);
  const outer = normalizeNuxeoPath(container).split('/').filter(Boolean);
  return (
    outer.length > 0 &&
    outer.length <= inner.length &&
    outer.every((segment, i) => segment === inner[i])
  );
}

/** A Nuxeo path without the slash a folder's path may end with, for comparing two of them. */
function trimTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, '') || '/';
}
