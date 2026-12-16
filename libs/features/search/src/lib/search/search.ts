import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  DestroyRef,
  ChangeDetectionStrategy,
  ElementRef,
} from '@angular/core';
import {
  APP_SEARCH_QUEUE_ITEM,
  DescriptorLabelPipe,
  ExtensionOutletComponent,
  descriptorLabel,
} from '@nuxeo/satori-platform/extensions';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import {
  type Observable,
  switchMap,
  catchError,
  filter,
  of,
  map,
  Subject,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  expand,
  reduce,
  takeUntil,
  finalize,
  merge,
  scan,
} from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule, type MatMenuTrigger } from '@angular/material/menu';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import {
  ConfirmDialogComponent,
  DocumentOpener,
  ShareSavedSearchDialogComponent,
  type ConfirmDialogData,
  type OpenableDocument,
} from '@nuxeo/satori-platform/ui';
import {
  SelectionService,
  SearchService,
  SearchAggregationService,
  type SavedSearchOption,
  DocumentChanges,
  DocumentDetailService,
  FOLDERISH_TYPES,
  NuxeoApiBase,
  NON_CONTENT_DOCUMENT_TYPES,
  PAGE_SIZE_OPTIONS,
  type SearchResultItem,
  DocTypeLabelPipe,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  AiGatewayService,
  AiFeatureFlagService,
  aiErrorMessage,
} from '@agentic-ui/shared/ai-client';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  NxsBannerComponent,
  NXS_PRIMITIVE_IDS,
  NxsCardComponent,
  NxsColumnPickerComponent,
  NxsErrorStateComponent,
  NxsFavoriteToggleComponent,
  NxsPagerComponent,
  NxsSavedSearchActionsComponent,
  NxsSavedSearchSelectComponent,
  NxsSpinnerComponent,
  NxsTagComponent,
  NxsThumbnailComponent,
  nxsCsvText,
  nxsDownloadCsv,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  type NxsErrorStatus,
  type NxsPickableColumn,
  NxsToastService,
  nxsVisibleText,
  provideNxsToast,
} from '@nuxeo/satori-platform/components';

import { askSavedSearchName } from '../search-session/saved-search-dialogs';
import {
  SaveSearchDialogComponent,
  type SaveSearchDialogData,
  type SaveSearchDialogResult,
} from '../save-search-dialog/save-search-dialog.component';
import { quickFilterQuery } from '../search-session/quick-filter-query';
import { ScopeCheckboxDirective } from './scope-checkbox.directive';
import { SearchFiltersDrawerComponent } from '../search-filters-drawer/search-filters-drawer.component';
import {
  SEARCH_PAGE_PROVIDER,
  SEARCH_PAGE_SIZE,
  SearchSession,
  type SearchResultsState,
} from '../search-session/search-session';

export type SortDirection = 'asc' | 'desc' | null;
export type ViewMode = 'grid' | 'table' | 'list';

interface ColumnDef {
  key: string;
  label: string;
  /** Translation key for `label`, preferred by the template when it resolves. */
  labelKey?: string;
  width: string;
}

interface QuickFilterOption {
  label: string;
  /** Translation key for `label`, preferred by the template when it resolves. */
  labelKey?: string;
  value: string;
}

/** The columns a search table starts with, and what the picker's Reset returns to. */
const DEFAULT_COLUMN_KEYS: readonly string[] = ['name', 'size', 'modified'];

/**
 * The prototype's search columns are Label, Size and Modified, with the fixed 110px and 130px
 * widths of the design guide; the label column takes the rest. The other columns stay available
 * through the column picker.
 */
const ALL_COLUMNS: ColumnDef[] = [
  { key: 'name', labelKey: 'search.column.label', label: 'Label', width: 'minmax(0, 1fr)' },
  { key: 'type', labelKey: 'search.column.type', label: 'Type', width: '1fr' },
  { key: 'size', labelKey: 'search.column.size', label: 'Size', width: '110px' },
  { key: 'modified', labelKey: 'search.column.modified', label: 'Modified', width: '130px' },
  {
    key: 'contributor',
    labelKey: 'search.column.contributor',
    label: 'Last contributor',
    width: '1.2fr',
  },
  { key: 'state', labelKey: 'search.column.state', label: 'State', width: '1fr' },
  { key: 'version', labelKey: 'search.column.version', label: 'Version', width: '0.8fr' },
  { key: 'created', labelKey: 'search.column.created', label: 'Created', width: '1fr' },
  { key: 'author', labelKey: 'search.column.author', label: 'Author', width: '1fr' },
  { key: 'nature', labelKey: 'search.column.nature', label: 'Nature', width: '1fr' },
  { key: 'coverage', labelKey: 'search.column.coverage', label: 'Coverage', width: '1fr' },
  { key: 'subjects', labelKey: 'search.column.subjects', label: 'Subjects', width: '1fr' },
  { key: 'flags', labelKey: 'search.column.flags', label: 'Flags', width: '1fr' },
];

const QUICK_FILTER_OPTIONS: QuickFilterOption[] = [
  { labelKey: 'search.quick-filter.no-containers', label: 'No Containers', value: 'noFolder' },
  { labelKey: 'search.quick-filter.most-recent', label: 'Most Recent', value: 'mostRecent' },
  { labelKey: 'search.quick-filter.validated', label: 'Validated', value: 'onlyValidated' },
];

// Map display column keys to API field names
const COLUMN_TO_API_FIELD: Record<string, string> = {
  title: 'dc:title',
  name: 'dc:title',
  type: 'dc:type',
  modified: 'dc:modified',
  contributor: 'dc:lastContributor',
  state: 'ecm:currentLifeCycleState',
  version: 'dc:version',
  created: 'dc:created',
  author: 'dc:creator',
  nature: 'dc:nature',
  coverage: 'dc:coverage',
  subjects: 'dc:subjects',
  flags: 'dc:flag',
};

// Reverse map: API field names back to display column keys
const API_FIELD_TO_COLUMN: Record<string, string> = Object.fromEntries(
  Object.entries(COLUMN_TO_API_FIELD)
    .filter(([key]) => key !== 'title') // prefer 'name' over 'title' for dc:title
    .map(([key, value]) => [value, key]),
);

interface SearchResultViewModel {
  id: string;
  name: string;
  path?: string;
  description?: string;
  type: string;
  modifiedDate: string;
  lastContributor: string;
  state?: string;
  version?: string;
  createdDate?: string;
  author: string;
  nature?: string;
  coverage?: string;
  subjects?: string;
  flags?: string;
  icon: string;
  /** The main file's size for the Size column, such as "1.2 MB"; empty for a document with none. */
  size: string;
  /** The italic line of content around the keyword, when the server highlighted one. */
  snippet?: SearchResultItem['snippet'];
}

/** A byte count as the prototype shows it: one decimal place above a kilobyte. */
export function formatResultSize(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * A document path as the prototype shows it under the label: segments joined by "›", and a long
 * path keeps its end ("… Sites › swdp › documentLibrary"), which is the part that tells results apart.
 */
export function formatResultPath(path: string | undefined): string {
  if (!path) return '';
  const readable = path.split('/').filter(Boolean).join(' › ');
  return readable.length > 56 ? '…' + readable.slice(readable.length - 54) : readable;
}

/** A result as the document opener takes it: what the search read of the document. */
function shownResultDocument(row: SearchResultViewModel): OpenableDocument {
  return { uid: row.id, type: row.type, path: row.path, title: row.name };
}

function mapToView(item: SearchResultItem): SearchResultViewModel {
  return {
    id: item.id,
    name: item.title,
    path: item.path,
    size: formatResultSize(item.sizeInBytes),
    description: item.description,
    type: item.type,
    modifiedDate: item.modifiedDate,
    lastContributor: item.lastContributor,
    state: item.state,
    version: item.version,
    createdDate: item.createdDate,
    author: item.author,
    nature: item.nature,
    coverage: item.coverage,
    subjects: item.subjects ?? item.tags.join(', '),
    flags: item.flags,
    icon: item.icon,
    snippet: item.snippet,
  };
}

@Component({
  selector: 'lib-search',
  standalone: true,
  imports: [
    SearchFiltersDrawerComponent,
    NxsBannerComponent,
    ExtensionOutletComponent,
    NxsCardComponent,
    NxsColumnPickerComponent,
    NxsErrorStateComponent,
    NxsFavoriteToggleComponent,
    NxsPagerComponent,
    NxsSavedSearchActionsComponent,
    NxsSavedSearchSelectComponent,
    NxsSpinnerComponent,
    NxsTagComponent,
    NgTemplateOutlet,
    NxsThumbnailComponent,
    DocTypeLabelPipe,
    DescriptorLabelPipe,
    TranslatePipe,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatCheckboxModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatMenuModule,
    ScopeCheckboxDirective,
    MatAutocompleteModule,
    FormsModule,
  ],
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  templateUrl: './search.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './search.scss',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onDocumentEscape()',
  },
})
export class SearchComponent {
  readonly advancedFiltersOpen = signal(true);
  protected readonly queueItem = inject(APP_SEARCH_QUEUE_ITEM);
  protected readonly searchState = inject(SearchAggregationService);
  private readonly headerSearch = effect(() => {
    const request = this.searchState.keywordRequest();
    if (request)
      untracked(() => {
        if (this.aiSearchMode()) this.toggleAiSearch();
        this.keywordDraft.set(request.term);
        this.applyKeywords();
        this.session.setPageIndex(0);
        // The prototype's Search runs even with no keyword (the filters alone); its Clear removes
        // the keywords and the results and leaves the "not searched yet" state.
        if (request.clear) this.session.showNotSearched();
        else this.session.start();
        this.searchState.keywordRequest.set(null);
      });
  });

  openQueue(): void {
    if (!this.queueItem() || this.busy()) return;
    const first = this.results()[0];
    let commands: string[] = [];
    if (first?.type === 'Collection') commands = ['/collections', first.id];
    else if (first && FOLDERISH_TYPES.has(first.type) && first.path)
      commands = ['/browse' + first.path];
    else if (first) commands = ['/doc', first.id];
    void this.router.navigate(commands, {
      relativeTo: this.route,
      queryParams: { searchQueue: 'true' },
      queryParamsHandling: 'merge',
    });
  }
  private readonly translate = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly opener = inject(DocumentOpener);
  private readonly toast = inject(NxsToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SearchSession);
  private readonly documentChanges = inject(DocumentChanges);
  private readonly documentDetailService = inject(DocumentDetailService);
  private readonly nuxeoApi = inject(NuxeoApiBase);
  private readonly aiGateway = inject(AiGatewayService);
  readonly featureFlags = inject(AiFeatureFlagService);
  readonly selectionService = inject(SelectionService);

  /** A result's type renders by ID, so an override of `nxs.primitives.tag` reaches search too. */
  protected readonly tagId = NXS_PRIMITIVE_IDS.tag;

  /**
   * Sequence for the whole AI request lifecycle — `nlToNxql` *and* the `nxqlSearch` it triggers.
   *
   * One counter spanning both phases, not one per phase. Guarding only the second phase was not
   * enough: a stale `nlToNxql` response still wrote `aiGeneratedNxql`/`aiExplanation` and then
   * started a fresh query that minted its own generation, so the superseded request won. It is also
   * incremented when AI mode is switched off, so an in-flight response cannot re-enable
   * `aiSearchExecuted` or overwrite the restored standard-search thumbnails after the UI has left.
   */
  private aiRequestGeneration = 0;

  private readonly searchService = inject(SearchService);
  readonly filterSets = signal<SavedSearchOption[]>([]);

  loadFilterSets(): void {
    this.searchService
      .getSavedSearches()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (searches) => this.filterSets.set(searches),
        error: () => this.savedSearchFailed('search.message.failed-to-open-saved-search'),
      });
  }

  selectFilterSet(id: string, selectedTitle?: string): void {
    if (!id) {
      this.resetSearch();
      return;
    }
    const title =
      selectedTitle ?? this.filterSets().find((search) => search.id === id)?.title ?? '';
    this.session
      .openSavedSearch(id, title)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => this.savedSearchFailed('search.message.failed-to-open-saved-search'),
      });
  }

  readonly keywordDraft = signal('');
  protected readonly appliedKeyword = computed(() => this.session.filters().fulltext);
  private readonly syncKeywords = effect(() => this.keywordDraft.set(this.appliedKeyword()));

  applyKeywords(): void {
    this.session.setFilters({ ...this.session.filters(), fulltext: this.keywordDraft().trim() });
  }

  clearKeywords(): void {
    this.keywordDraft.set('');
    this.applyKeywords();
  }

  highlightedTitle(title: string): { text: string; matched: boolean }[] {
    const term = this.session.filters().fulltext.trim();
    if (!term) return [{ text: title, matched: false }];
    const foldedTitle = title.toLowerCase();
    const foldedTerm = term.toLowerCase();
    let index = foldedTitle.indexOf(foldedTerm);
    if (index === -1) return [{ text: title, matched: false }];

    // Lowercasing can expand a code point (İ → i + combining dot). Match in the folded
    // string, but map every matched UTF-16 position back to its original code point.
    const ranges: { start: number; end: number }[] = [];
    let originalOffset = 0;
    for (const character of title) {
      const range = { start: originalOffset, end: originalOffset + character.length };
      ranges.push(...Array.from({ length: character.toLowerCase().length }, () => range));
      originalOffset = range.end;
    }
    const parts: { text: string; matched: boolean }[] = [];
    let offset = 0;
    while (index !== -1) {
      const start = ranges[index].start;
      const end = ranges[index + foldedTerm.length - 1].end;
      if (start > offset) parts.push({ text: title.slice(offset, start), matched: false });
      if (end > offset) {
        parts.push({ text: title.slice(Math.max(start, offset), end), matched: true });
        offset = end;
      }
      index = foldedTitle.indexOf(foldedTerm, index + foldedTerm.length);
    }
    if (offset < title.length) parts.push({ text: title.slice(offset), matched: false });
    return parts;
  }

  clearAsk(): void {
    this.supersedeAiRequest();
    this.resetAiSearchState();
    this.aiSuggestSubject.next('');
  }

  resetSearch(): void {
    this.selectedQuickFilters.set(new Set());
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { quickFilters: null, page: null },
      queryParamsHandling: 'merge',
    });
    this.session.reset();
  }

  // AI Search state
  readonly aiSearchMode = signal(false);
  readonly aiQuery = signal('');
  readonly aiLoading = signal(false);
  readonly aiGeneratedNxql = signal('');
  readonly aiExplanation = signal('');
  readonly aiSuggestions = signal<string[]>([]);
  readonly showNxqlPanel = signal(false);
  readonly aiError = signal<string | null>(null);
  readonly aiResults = signal<SearchResultItem[]>([]);
  readonly aiSearchExecuted = signal(false);
  private readonly aiSuggestSubject = new Subject<string>();

  /** The shared search's state: `SearchSession` runs the one request this page and the drawer show. */
  private readonly resultsState = toSignal(this.session.results$, {
    initialValue: {
      status: 'loading',
      items: [],
      aggregations: {},
      totalSize: -1,
      hasNextPage: false,
      error: null,
    } as SearchResultsState,
  });
  readonly loading = computed(() => this.resultsState().status === 'loading');
  /**
   * Loading owned by the AI NXQL request specifically, kept separate from {@link loading}.
   *
   * `loading` belongs to the standard search, which `SearchSession` runs on every route/filter
   * change. When `runNxqlQuery` also wrote to it, `supersedeAiRequest` had to clear it — and that
   * clear could land while a *standard* search was still in flight, hiding the spinner and rendering
   * the previous results, because every view mode below is gated on `!loading()`. Superseding AI work
   * must only release AI-owned loading, so the two are no longer the same flag.
   */
  readonly aiNxqlLoading = signal(false);
  /** Either request is in flight. What the template gates on, so neither can hide the other's spinner. */
  readonly busy = computed(() => this.loading() || this.aiNxqlLoading());
  readonly error = computed(() =>
    this.resultsState().status === 'failed'
      ? this.translate.instant('search.message.failed-to-load-search-results')
      : null,
  );
  readonly quickFilterOptions = QUICK_FILTER_OPTIONS;
  readonly selectedQuickFilters = signal<Set<string>>(new Set());
  readonly gridGroupBy = signal<string>('created');
  readonly gridSortOrder = signal<SortDirection>('asc');
  readonly viewMode = signal<ViewMode>('table');
  readonly visibleColumnKeys = signal<string[]>([...DEFAULT_COLUMN_KEYS]);
  readonly columnPanelOpen = signal(false);
  readonly defaultColumnKeys = DEFAULT_COLUMN_KEYS;

  /**
   * The active language as a signal. `translate.instant` is not reactive, so the picker's
   * labels read this to follow a language change.
   */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );

  /** Every column as the picker offers it: names resolved for the active language. */
  readonly pickerColumns = computed<readonly NxsPickableColumn[]>(() => {
    this.currentLang();
    const visible = this.visibleColumnKeys();
    return ALL_COLUMNS.map((column) => ({
      key: column.key,
      label: descriptorLabel(column, (key) => this.translate.instant(key)),
      visible: visible.includes(column.key),
    }));
  });
  readonly sortColumn = signal<string | null>(null);
  readonly sortDirection = signal<SortDirection>(null);
  readonly favoriteIds = signal<Set<string>>(new Set());
  readonly selectedSavedSearchId = this.session.savedSearchId;
  readonly selectedSavedSearchTitle = this.session.savedSearchTitle;
  /** Whether the filters differ from the open saved search's: Save is offered only then. */
  readonly savedSearchDirty = this.session.dirty;
  readonly hasFilters = this.session.hasFilters;
  /**
   * Whether results have been shown since the page last had none. A successful search turns it on;
   * Clear (back to the empty start) and a failed search turn it off; a search that is still loading
   * leaves it as it was, so a filter change over showing results keeps it and a first search, or a
   * retry after a failure, does not have it.
   */
  private readonly resultsShown = toSignal(
    this.session.results$.pipe(
      scan(
        (shown, state) =>
          state.status === 'loaded' ? true : state.status === 'loading' ? shown : false,
        false,
      ),
    ),
    { initialValue: false },
  );

  /**
   * Whether Save Search is offered: while a search's results are on screen (NXSAT-887).
   *
   * It is off on the empty start, before the user runs the search, and off again once Clear puts the
   * page back there. Changing or resetting a filter while results show does not turn it off — the
   * search keeps running, so `loading` counts as showing, but only once results have been shown: a
   * first search, or a retry after a failure, has nothing to save until it succeeds. A failed search
   * shows an error instead of results. AI mode has its own results and keeps the earlier rule.
   */
  readonly canSaveSearch = computed(() => {
    const status = this.resultsState().status;
    if (this.aiSearchMode()) return status !== 'failed';
    return status === 'loaded' || (status === 'loading' && this.resultsShown());
  });
  readonly canReset = computed(
    () =>
      this.hasFilters() ||
      this.selectedQuickFilters().size > 0 ||
      !!this.session.request().quickFilters?.trim(),
  );

  /** Which error state `error` shows: the status of the search request that failed. */
  readonly errorStatus = computed<NxsErrorStatus>(() => nxsErrorStatus(this.resultsState().error));
  /**
   * The standard search's failure, while its results are the ones on screen. `error` belongs to the
   * standard search and outlives an AI search, whose results must not be hidden behind it.
   */
  readonly resultsError = computed(() =>
    this.aiSearchMode() && this.aiSearchExecuted() ? null : this.error(),
  );

  readonly results = computed(() => this.resultsState().items as SearchResultItem[]);

  /**
   * Whether the page shows the prototype's empty start: a search opened with nothing to search
   * for, before the user runs it. Not in AI mode, which has its own empty state.
   */
  readonly notSearched = computed(
    () => this.resultsState().status === 'idle' && !this.aiSearchMode(),
  );

  /**
   * Opening search shows "Enter a keyword and apply filters to show search results." until the user
   * runs it, as in the prototype — but only when there is nothing to search for yet. A link with
   * criteria in it, a saved search, keywords already applied, a keyword just submitted from the
   * header, or filters already set all search straight away, as before.
   */
  private startEmptyWhenOpenedBare(bareUrl: boolean): void {
    if (!bareUrl || this.searchState.keywordRequest()) return;
    // The navigation opened a saved search: its results are on the way, not the empty state.
    if (this.searchState.openSavedSearchRequest()) return;
    if (this.session.hasFilters() || this.session.savedSearchId().trim()) return;
    this.session.showNotSearched();
  }

  /** Run the failed search again, with the same query and filters. */
  retrySearch(): void {
    this.session.retry();
  }

  /**
   * The URL's quick filters and sort: shown here, and handed to the session as part of the query.
   */
  private applyPageQuery(params: { get(name: string): string | null }): void {
    const quickFilters = params.get('quickFilters') ?? '';
    this.urlQuickFilters = quickFilters;
    this.selectedQuickFilters.set(this.parseQuickFilters(quickFilters));

    const sortBy = params.get('sortBy');
    const sortOrderRaw = params.get('sortOrder');
    const sortOrder: 'asc' | 'desc' | null =
      sortOrderRaw === 'asc' || sortOrderRaw === 'desc' ? sortOrderRaw : null;

    // Map API field name back to UI column key for in-memory sorting/indicators
    const uiSortColumn = sortBy ? (API_FIELD_TO_COLUMN[sortBy] ?? sortBy) : null;
    this.sortColumn.set(uiSortColumn);
    this.sortDirection.set(sortOrder);

    // Sync grid sort UI from query params so grid view stays in sync with table view
    if (uiSortColumn) this.gridGroupBy.set(uiSortColumn);
    if (sortOrder) this.gridSortOrder.set(sortOrder);

    this.session.setPageQuery({ quickFilters: quickFilters.trim(), sortBy, sortOrder });

    // The URL counts pages from one; the session from zero. No `page` means the first.
    const pageSize = Number(params.get('pageSize'));
    // No (or an unknown) size in the address means the size every list shares, not a reset.
    this.urlPageSize = PAGE_SIZE_OPTIONS.includes(pageSize) ? pageSize : this.session.pageSize();
    if (this.session.pageSize() !== this.urlPageSize) this.session.setPageSize(this.urlPageSize);
    const page = Number.parseInt(params.get('page') ?? '', 10);
    this.urlPageIndex = Number.isFinite(page) && page > 1 ? page - 1 : 0;
    this.session.setPageIndex(this.urlPageIndex);
  }

  /**
   * The pager asked for another page. The request and the URL both follow the session.
   *
   * Ignored while a page loads. The pager still shows the last answer then, so the page it names
   * can be out of date: after a filter change it would ask for a page of the new query that the
   * reset has already moved past. The control stays enabled, so it keeps keyboard focus.
   */
  goToPage(pageIndex: number): void {
    if (this.resultsState().status === 'loading') return;
    this.session.setPageIndex(pageIndex);
  }

  /** Another page size, from the first page. A page still loading is superseded by the new size. */
  setPageSize(size: number): void {
    this.session.setPageSize(size);
  }

  readonly visibleColumns = computed(() =>
    ALL_COLUMNS.filter((c) => this.visibleColumnKeys().includes(c.key)),
  );

  /** A phone-width window: the prototype's 720px breakpoint, where only the name column stays. */
  private readonly narrowViewport = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 720px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  /**
   * The columns the table draws: the chosen ones, or at 720px and narrower only the name, as in
   * the prototype (Size and Modified drop out) — whether or not the picker has it ticked. The column
   * picker and the CSV keep the chosen set.
   */
  readonly shownColumns = computed(() =>
    this.narrowViewport()
      ? // The name always: it is the row's label and its Open control, even when the picker hides it.
        ALL_COLUMNS.filter((c) => c.key === 'name')
      : this.visibleColumns(),
  );

  readonly gridTemplate = computed(() =>
    ['64px', ...this.shownColumns().map((c) => c.width), '40px'].join(' '),
  );

  readonly filteredResults = computed(() => {
    const source =
      this.aiSearchMode() && this.aiSearchExecuted() ? this.aiResults() : this.results();
    return source.map(mapToView);
  });

  readonly displayResults = computed(() => this.filteredResults());

  /** Each card in the grid view is rendered by ID, so a component registered under it replaces them. */
  readonly cardId = NXS_PRIMITIVE_IDS.card;

  /** The AI error banner is rendered by ID, so a component registered under it replaces the built-in one. */
  readonly bannerId = NXS_PRIMITIVE_IDS.banner;

  /**
   * The grid view's cards, each with its own open and selection callbacks.
   *
   * The outlet that renders a card by ID binds no outputs, so the callbacks reach the card as
   * inputs. They are made here, once per result set, rather than in the template, so a card's inputs
   * keep their identity from one change detection to the next and the outlet does not re-set them.
   */
  readonly gridCards = computed(() =>
    this.displayResults().map((row) => ({
      row,
      // Never blank, so the card's controls are never unnamed: a result with no title by its ID.
      name: nxsVisibleText(row.name) || row.id,
      open: () => this.openDocument(row.id),
      select: () => this.toggleSelection(row.id),
    })),
  );

  readonly sortedResults = computed(() => {
    const rows = [...this.displayResults()];
    const col = this.sortColumn();
    const dir = this.sortDirection();
    if (!col || !dir) return rows;
    return rows.sort((a, b) => {
      const aVal = this.getCellValue(a, col).toLowerCase();
      const bVal = this.getCellValue(b, col).toLowerCase();
      return dir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    });
  });

  readonly resultCount = computed(() => this.displayResults().length);
  /** Every match the server counted, or the rows on screen when it counted none. */
  readonly totalCount = computed(() => {
    // An AI search's rows are not the standard search's results, so its total is not theirs.
    if (this.aiSearchMode() && this.aiSearchExecuted()) return this.resultCount();
    const total = this.resultsState().totalSize;
    return total >= 0 ? total : this.resultCount();
  });
  readonly pageSize = this.session.pageSize;
  /** The sizes the pager offers; the URL accepts the same four. */
  readonly pageSizeOptions: readonly number[] = PAGE_SIZE_OPTIONS;
  /**
   * The paging of the last answer, which the pager reads. It stays on screen while the next page
   * loads: a control removed while focused loses the keyboard user's place.
   */
  readonly pager = signal({ pageIndex: 0, itemCount: 0, totalSize: -1, hasNextPage: false });
  /**
   * The page the pager shows. It follows the pager when the user moves, and goes back to the last
   * answer's page whenever an answer arrives, even one for the page it already showed. So a move
   * that was superseded (Next, then a new filter before page 1 came back) cannot leave the pager
   * on page 1 above page 0's results.
   */
  readonly shownPage = linkedSignal(() => this.pager().pageIndex);
  /** The page the URL asked for, as the last applied URL; the URL follows the pager through it. */
  private urlPageIndex = 0;
  private urlPageSize = SEARCH_PAGE_SIZE;
  private urlQuickFilters = '';
  readonly selectedCount = computed(() => this.selectionService.selectedCount());
  readonly SORTABLE_COLUMNS = new Set(['name', 'modified', 'contributor', 'author', 'created']);

  /** Pages in the current answer, for the scope menu and the line above the list. Never below one. */
  readonly pageCount = computed((): number | null => {
    if (this.aiSearchMode() && this.aiSearchExecuted()) return 1;
    // An unknown total (the server sent none) has no page count. `totalCount` then falls back
    // to the rows on screen, which would claim one page while a next page exists.
    if (this.resultsState().totalSize < 0) return null;
    const size = this.pageSize() || 1;
    return Math.max(1, Math.ceil(this.totalCount() / size));
  });
  /** The page on screen, counted from one. */
  readonly currentPage = computed(() => this.pager().pageIndex + 1);

  /** The scope menu's lines under "Select this page" and "Select all results". */
  readonly scopePageMeta = computed(() => {
    this.currentLang();
    const pages = this.pageCount();
    const params = { count: this.resultCount(), page: this.currentPage(), pages };
    return pages === null
      ? this.translate.instant('search.workspace.select-page-meta-unknown', params)
      : this.translate.instant('search.workspace.select-page-meta', params);
  });
  readonly scopeAllMeta = computed(() => {
    this.currentLang();
    const pages = this.pageCount();
    return pages === null
      ? this.translate.instant('search.workspace.select-all-meta-unknown')
      : this.translate.instant('search.workspace.select-all-meta', {
          count: this.totalCount(),
          pages,
        });
  });

  /**
   * How the current selection was made, so the line above the list can say "on this page" or
   * "across N pages" as the prototype does. Picking single rows forgets it, and so does a change
   * of search: the selection outlives one (the shell clears it only on navigation), but "all
   * results" then no longer describes it.
   */
  readonly selectionScope = signal<'page' | 'all' | null>(null);
  private readonly forgetScope = effect(() => {
    if (this.selectionService.selectedCount() === 0) untracked(() => this.selectionScope.set(null));
  });
  /** What was searched for: the request without its paging and sort, and which search ran it. */
  private readonly searchCriteria = computed(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { pageIndex, pageSize, sortBy, sortOrder, ...criteria } = this.session.request();
    return JSON.stringify(criteria) + (this.aiSearchMode() ? '|ai' : '');
  });
  private lastSearchCriteria: string | null = null;
  private readonly forgetScopeOnNewSearch = effect(() => {
    const criteria = this.searchCriteria();
    if (this.lastSearchCriteria !== null && this.lastSearchCriteria !== criteria)
      untracked(() => this.selectionScope.set(null));
    this.lastSearchCriteria = criteria;
  });

  /** The line above the list: what was found, or what is selected. */
  readonly summaryText = computed(() => {
    this.currentLang();
    const count = this.selectedCount();
    const pages = this.pageCount();
    const t = (key: string, params?: Record<string, unknown>) =>
      this.translate.instant(key, params);
    if (count === 0) {
      const total = this.totalCount();
      const query = this.aiSearchMode() ? '' : this.appliedKeyword().trim();
      const found = query
        ? t(total === 1 ? 'search.workspace.result-for' : 'search.workspace.results-for', {
            count: total,
            query,
          })
        : t(total === 1 ? 'search.workspace.result-found' : 'search.workspace.results-found', {
            count: total,
          });
      if (total === 0) return `${found}.`;
      const across =
        pages !== null && pages > 1 ? t('search.workspace.across-pages', { pages }) : '';
      return `${found}${across}. ${t('search.workspace.select-to-see-actions')}`;
    }
    const scope = this.selectionScope();
    if (scope === 'all')
      return pages === null
        ? t('search.workspace.selected-all-unknown', { count })
        : t('search.workspace.selected-all', { count, pages });
    const onPage = this.displayResults().filter((row) => this.isSelected(row.id)).length;
    if (scope === 'page' && onPage > 0)
      return t(
        pages === null
          ? 'search.workspace.selected-page-unknown'
          : 'search.workspace.selected-page',
        { count: onPage, page: this.currentPage(), pages },
      );
    return t(count === 1 ? 'search.workspace.selected-one' : 'search.workspace.selected-many', {
      count,
    });
  });

  // ── Active row ────────────────────────────────────────────────────────────────
  // The prototype's row click makes a row active (a tint and a bar at its start) rather than
  // opening it; the name opens it. Escape or a click on blank space ends it, and a checked row
  // replaces it: the selection, not the active row, is what actions apply to then.
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly activeRowId = signal<string | null>(null);
  private readonly dropStaleActiveRow = effect(() => {
    const rows = this.displayResults();
    const active = untracked(() => this.activeRowId());
    if (active && !rows.some((row) => row.id === active))
      untracked(() => this.activeRowId.set(null));
  });

  /** A selection ends the active row for good, as in the prototype: clearing it does not bring it back. */
  private readonly endActiveRowOnSelection = effect(() => {
    if (this.selectedCount() > 0) untracked(() => this.activeRowId.set(null));
  });

  isActiveRow(id: string): boolean {
    return this.activeRowId() === id && this.selectedCount() === 0;
  }

  /** A click on a row's body: focus it, and make it active while nothing is checked. */
  activateRow(id: string, event: Event): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('mat-checkbox, input, a, select')) return;
    (event.currentTarget as HTMLElement | null)?.focus();
    if (this.selectedCount() === 0) this.activeRowId.set(id);
  }

  /** Once a row is active, focus moving from row to row carries it along. */
  followActiveRow(id: string): void {
    if (this.activeRowId() && this.selectedCount() === 0 && this.activeRowId() !== id)
      this.activeRowId.set(id);
  }

  onDocumentEscape(): void {
    if (!this.activeRowId()) return;
    // An open menu or dialog takes Escape for itself. Both put a backdrop up; a tooltip, whose
    // pane can outlive it, does not, so it never swallows the key.
    if (document.querySelector('.cdk-overlay-backdrop')) return;
    this.activeRowId.set(null);
  }

  onDocumentClick(event: Event): void {
    if (!this.activeRowId()) return;
    const target = event.target as HTMLElement | null;
    if (!target || !target.isConnected) return;
    if (
      target.closest(
        '.list-row, .list-header, button, a, input, select, textarea, label, [role="tab"], .cdk-overlay-container',
      )
    )
      return;
    this.activeRowId.set(null);
  }

  /**
   * Row keys, as in the prototype: Up, Down, Home and End move between rows — from a checkbox or a
   * name to the same control in the neighbouring row, so a run can be checked from the keyboard.
   * Space on a row toggles its checkbox, Enter opens it, and Enter on a checkbox checks it.
   */
  onRowKeydown(event: KeyboardEvent, id: string): void {
    const row = event.currentTarget as HTMLElement;
    const target = event.target as HTMLElement;
    const rows = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('.result-list .list-row'),
    );
    const index = rows.indexOf(row);
    const move = (
      { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 } as Record<
        string,
        number
      >
    )[event.key];
    if (move !== undefined) {
      if (target.closest('mat-select, .mat-mdc-menu-panel')) return;
      event.preventDefault();
      const destination = rows[move];
      if (!destination) return;
      let control: HTMLElement | null = null;
      if (target !== row)
        control = target.matches('input[type="checkbox"]')
          ? destination.querySelector<HTMLElement>('input[type="checkbox"]')
          : destination.querySelector<HTMLElement>('.row-name-text');
      (control ?? destination).focus();
      return;
    }
    if (event.key === 'Enter' && target.matches('input[type="checkbox"]')) {
      event.preventDefault();
      target.click();
      return;
    }
    if (target !== row) return;
    if (event.key === ' ') {
      event.preventDefault();
      this.toggleSelection(id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.openDocument(id);
    }
  }

  /** The skip link before the rows: straight to the pagination controls. */
  skipToPagination(): void {
    const pager = this.host.nativeElement.querySelector('nxs-pager');
    const target =
      pager?.querySelector<HTMLElement>('button:not([disabled]):not([aria-disabled="true"])') ??
      pager?.querySelector<HTMLElement>('mat-select, button');
    target?.focus();
  }

  /** The path line under a result's label, for the template. */
  readonly formatPath = formatResultPath;

  readonly isAllSelected = computed(() => {
    const rows = this.displayResults();
    return this.selectionService.isAllSelected(rows.map((r) => r.id));
  });

  readonly isIndeterminate = computed(() => {
    const rows = this.displayResults();
    return this.selectionService.isIndeterminate(rows.map((r) => r.id));
  });

  isQuickFilterSelected(value: string): boolean {
    return this.selectedQuickFilters().has(value);
  }

  toggleQuickFilter(value: string): void {
    const next = new Set(this.selectedQuickFilters());
    if (next.has(value)) next.delete(value);
    else next.add(value);

    this.selectedQuickFilters.set(next);

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        quickFilters: this.quickFiltersQueryParam(next),
        page: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
  }

  openDocument(uid: string): void {
    if (!uid) return;
    // A collection in Collections, a folder in Browse, a file in the full-screen viewer among
    // the rows on screen, in their order (the table's sort; an AI search's rows), anything else
    // on its document page.
    const rows = this.viewMode() === 'table' ? this.sortedResults() : this.displayResults();
    const among = rows.map(shownResultDocument);
    this.opener.open(among.find((r) => r.uid === uid) ?? { uid }, { among });
  }

  isSelected(id: string): boolean {
    return this.selectionService.isSelected(id);
  }

  toggleSelection(id: string): void {
    this.cancelSelection.next();
    this.selectionScope.set(null);
    const row = this.displayResults().find((r) => r.id === id);
    this.selectionService.toggle(id, row?.name ?? id);
  }

  /**
   * The header checkbox, as in the prototype: it never checks itself. With nothing selected it
   * opens the scope menu, so the user chooses this page or every result; with a selection (or a
   * Select all still loading) it clears it. `ScopeCheckboxDirective` keeps Material from toggling.
   */
  onScopeCheckbox(trigger: MatMenuTrigger): void {
    if (this.selectedCount() > 0 || this.selectingAll()) {
      this.clearSelection();
      return;
    }
    trigger.openMenu();
    trigger.menu?.focusFirstItem('keyboard');
  }

  readonly selectingAll = signal(false);
  private readonly cancelSelection = new Subject<void>();
  private readonly selectionQueryChanged = effect(() => {
    this.session.request();
    this.aiSearchMode();
    this.cancelSelection.next();
  });

  selectPage(): void {
    this.cancelSelection.next();
    const rows = this.displayResults();
    this.selectionService.selectAll(
      rows.map((row) => row.id),
      Object.fromEntries(rows.map((row) => [row.id, row.name])),
    );
    this.selectionScope.set('page');
  }

  selectAllResults(): void {
    if (this.selectingAll()) return;
    if (this.aiSearchMode()) {
      this.selectPage();
      return;
    }
    const request = { ...this.session.request(), pageSize: 1000, pageIndex: 0 };
    this.selectingAll.set(true);
    this.searchService
      .search(request)
      .pipe(
        expand((page, index) =>
          page.hasNextPage && page.items.length
            ? this.searchService.search({ ...request, pageIndex: index + 1 })
            : EMPTY,
        ),
        reduce((items, page) => {
          // The accumulator belongs to this operation; do not recopy earlier pages.
          for (const item of page.items) items.push(item);
          return items;
        }, [] as SearchResultItem[]),
        takeUntil(merge(this.cancelSelection, this.selectionService.cleared$)),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.selectingAll.set(false)),
      )
      .subscribe({
        next: (items) => {
          this.selectionService.selectAll(
            items.map((item) => item.id),
            Object.fromEntries(items.map((item) => [item.id, item.title])),
          );
          this.selectionScope.set('all');
        },
        error: () => this.savedSearchFailed('search.workspace.selection-failed'),
      });
  }

  deleteSelected(): void {
    this.selectionService
      .deleteSelected()
      .pipe(takeUntilDestroyed(this.destroyRef))
      // The same query again, so the deleted documents leave the results.
      .subscribe({ next: () => this.session.retry() });
  }

  clearSelection(): void {
    this.cancelSelection.next();
    this.selectionService.clear();
  }

  /**
   * Clear selection beside the line above the list. The button leaves once nothing is selected,
   * so focus moves to the table's header checkbox — or, in the grid and list views, to the line
   * itself, which then reads the result count — rather than being dropped on the page.
   */
  clearFromSummary(): void {
    this.clearSelection();
    const root = this.host.nativeElement;
    // Not the checkbox of a table hidden for an empty answer: focusing that does nothing.
    (
      root.querySelector<HTMLElement>(
        '.result-table:not([hidden]) .list-header mat-checkbox input',
      ) ?? root.querySelector<HTMLElement>('.results-count')
    )?.focus();
  }

  openColumnPanel(): void {
    this.columnPanelOpen.set(true);
  }

  closeColumnPanel(): void {
    this.columnPanelOpen.set(false);
  }

  /** The picker's Done: the keys to show, in column order. */
  applyColumns(keys: readonly string[]): void {
    this.visibleColumnKeys.set([...keys]);
    this.columnPanelOpen.set(false);
  }

  sortBy(col: string): void {
    if (!this.SORTABLE_COLUMNS.has(col)) return;

    let newSortColumn: string | null = col;
    let newSortDirection: SortDirection = 'asc';

    if (this.sortColumn() === col) {
      if (this.sortDirection() === 'asc') {
        newSortDirection = 'desc';
      } else if (this.sortDirection() === 'desc') {
        newSortColumn = null;
        newSortDirection = null;
      }
    }

    this.sortColumn.set(newSortColumn);
    this.sortDirection.set(newSortDirection);

    // Map the display column key to API field name
    const apiFieldName = newSortColumn ? COLUMN_TO_API_FIELD[newSortColumn] : null;

    // Update route query parameters to trigger API call
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        sortBy: apiFieldName || null,
        sortOrder: newSortDirection || null,
        page: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  getCellValue(row: SearchResultViewModel, key: string): string {
    switch (key) {
      case 'name':
        return row.name;
      case 'type':
        return row.type;
      case 'size':
        return row.size || '—';
      case 'modified':
        return row.modifiedDate;
      case 'contributor':
        return row.lastContributor;
      case 'author':
        return row.author;
      case 'state':
        return row.state ?? '—';
      case 'version':
        return row.version ?? '—';
      case 'created':
        return row.createdDate ?? '—';
      case 'nature':
        return row.nature ?? '—';
      case 'coverage':
        return row.coverage ?? '—';
      case 'subjects':
        return row.subjects ?? '—';
      case 'flags':
        return row.flags ?? '—';
      default:
        return '';
    }
  }

  exportCsv(): void {
    const headers = [
      'Title',
      'Type',
      'Modified',
      'Last Contributor',
      'State',
      'Version',
      'Created',
      'Author',
      'Nature',
      'Coverage',
      'Subjects',
      'Flags',
    ];
    // An empty cell is written empty: the "—" this used to write is not ASCII, and Excel showed it
    // as `â€”` for want of a UTF-8 marker; a blank is also what a spreadsheet user expects.
    const rows = this.sortedResults().map((row) => [
      row.name,
      row.type,
      row.modifiedDate,
      row.lastContributor,
      row.state,
      row.version,
      row.createdDate,
      row.author,
      row.nature,
      row.coverage,
      row.subjects,
      row.flags,
    ]);

    nxsDownloadCsv('search-results.csv', nxsCsvText([headers, ...rows]));
  }

  /** A result's star confirmed a change: keep the page's view of it in step. */
  onFavoriteChanged(id: string, favorite: boolean): void {
    this.favoriteIds.update((current) => {
      const next = new Set(current);
      if (favorite) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  onFavoriteFailed(error: unknown): void {
    this.toast.error(
      this.getApiErrorMessage(
        error,
        this.translate.instant('search.message.failed-to-update-favorites'),
      ),
      { duration: 5000 },
    );
  }

  private getApiErrorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'string' && err.trim().length > 0) return err;

    const maybeObj = err as { error?: { message?: string }; message?: string } | null;
    const apiMessage = maybeObj?.error?.message;
    if (typeof apiMessage === 'string' && apiMessage.trim().length > 0) return apiMessage;

    const defaultMessage = maybeObj?.message;
    if (typeof defaultMessage === 'string' && defaultMessage.trim().length > 0)
      return defaultMessage;

    return fallback;
  }

  isFavorited(id: string): boolean {
    return this.favoriteIds().has(id);
  }

  downloadDocument(id: string, name: string, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    if (!id) return;

    const row = this.displayResults().find((r) => r.id === id);
    if (row && !this.isDownloadableType(row.type)) {
      return;
    }

    this.documentDetailService
      .fetchBlob(id, { clientReason: 'download' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          const objectUrl = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = objectUrl;
          anchor.download = this.buildDownloadFileName(name, blob.type);
          anchor.click();
          URL.revokeObjectURL(objectUrl);
        },
        error: (err) => {
          this.toast.error(
            this.getApiErrorMessage(
              err,
              this.translate.instant('search.message.failed-to-download-document'),
            ),
            { duration: 5000 },
          );
        },
      });
  }

  isDownloadableType(type: string): boolean {
    const normalized = type.trim().toLowerCase();
    return normalized.length > 0 && !NON_CONTENT_DOCUMENT_TYPES.has(normalized);
  }

  private buildDownloadFileName(name: string, mimeType: string): string {
    const trimmed = name.trim() || 'document';
    // Keep existing extension if present.
    if (/\.[a-z0-9]+$/i.test(trimmed)) return trimmed;

    const extensionByMime: Record<string, string> = {
      'application/pdf': 'pdf',
      'text/plain': 'txt',
      'text/csv': 'csv',
      'application/json': 'json',
      'application/xml': 'xml',
      'text/xml': 'xml',
      'application/zip': 'zip',
      'application/msword': 'doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
      'application/vnd.ms-excel': 'xls',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
      'application/vnd.ms-powerpoint': 'ppt',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',
      'video/mp4': 'mp4',
      'audio/mpeg': 'mp3',
    };

    const ext = extensionByMime[mimeType.toLowerCase()];
    return ext ? `${trimmed}.${ext}` : trimmed;
  }

  setGridGroupBy(value: string): void {
    this.gridGroupBy.set(value);

    // Dropdown-triggered sorting should default to ascending.
    this.gridSortOrder.set('asc');

    const apiFieldName = COLUMN_TO_API_FIELD[value] ?? null;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        sortBy: apiFieldName,
        sortOrder: 'asc',
        page: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  setGridSortOrder(direction: SortDirection): void {
    const effectiveDirection: 'asc' | 'desc' = direction === 'asc' ? 'asc' : 'desc';
    this.gridSortOrder.set(effectiveDirection);

    const apiFieldName = COLUMN_TO_API_FIELD[this.gridGroupBy()] ?? null;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        sortBy: apiFieldName,
        sortOrder: effectiveDirection,
        page: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  private parseQuickFilters(value: string): Set<string> {
    const allowed = new Set(QUICK_FILTER_OPTIONS.map((f) => f.value));
    return new Set(
      value
        .split(',')
        .map((v) => v.trim())
        .filter((v) => allowed.has(v)),
    );
  }

  /** Changing packaged filters must retain customer filters carried by the current URL. */
  private quickFiltersQueryParam(selected: ReadonlySet<string>): string | null {
    return quickFilterQuery(
      this.urlQuickFilters,
      selected,
      QUICK_FILTER_OPTIONS.map((option) => option.value),
    );
  }

  /**
   * Save the filters as a new saved search, under a name and an optional description the user gives
   * in the Save this search dialog (NXSAT-887).
   */
  onSaveAs(): void {
    // Not `getSavedSearches`, which turns a failed read into `[]`: the dialog would then check the
    // new name against no names at all, and a duplicate would go through without a word.
    this.searchService
      .fetchSavedSearches(SEARCH_PAGE_PROVIDER)
      .pipe(
        switchMap((existing) => {
          const summary = this.session.saveSummary();
          return this.dialog
            .open<SaveSearchDialogComponent, SaveSearchDialogData, SaveSearchDialogResult>(
              SaveSearchDialogComponent,
              {
                data: {
                  keyword: summary.keyword,
                  filterCount: summary.filterCount,
                  existingNames: existing.map((search) => search.title),
                },
              },
            )
            .afterClosed();
        }),
        filter((result): result is SaveSearchDialogResult => !!result),
        switchMap((result) =>
          this.session
            .saveAs(result.name, result.description)
            .pipe(map((saved) => ({ name: result.name, saved }))),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ name, saved }) => {
          this.toast.show(this.translate.instant('common.search-saved', { name }));
          if (!saved.descriptionSaved)
            this.toast.error(
              this.translate.instant('search.save-dialog.description-failed', { name }),
              {
                duration: 5000,
              },
            );
        },
        error: () => this.savedSearchFailed('assets.message.failed-to-save-search'),
      });
  }

  /** Save the filters into the open saved search. */
  onSave(): void {
    const name = this.selectedSavedSearchTitle().trim();
    this.session
      .save()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.toast.show(this.translate.instant('common.search-updated', { name })),
        error: () => this.savedSearchFailed('assets.message.failed-to-save-search'),
      });
  }

  /** Rename the open saved search. Its stored filters stay as they are, as in Web UI. */
  onRename(): void {
    this.withSavedSearchName(
      {
        heading: this.translate.instant('ui.edit-saved-search'),
        initial: this.selectedSavedSearchTitle(),
      },
      (name) => this.session.rename(name).pipe(map(() => name)),
    ).subscribe({
      next: (name) => this.toast.show(this.translate.instant('common.search-updated', { name })),
      error: () => this.savedSearchFailed('assets.message.failed-to-update-search'),
    });
  }

  onShare(): void {
    const id = this.selectedSavedSearchId().trim();
    if (!id) return;

    this.dialog.open(ShareSavedSearchDialogComponent, {
      width: '95vw',
      maxWidth: '1080px',
      data: {
        title: this.selectedSavedSearchTitle().trim() || this.translate.instant('ui.saved-search'),
        id,
      },
    });
  }

  /** Delete the open saved search, once the user confirms. */
  onDelete(): void {
    const id = this.selectedSavedSearchId().trim();
    if (!id) return;

    const title =
      this.selectedSavedSearchTitle().trim() || this.translate.instant('ui.saved-search');
    this.dialog
      .open(ConfirmDialogComponent, {
        data: {
          title: this.translate.instant('confirm.delete-saved-search'),
          message: this.translate.instant('confirm.delete-saved-search-named', { name: title }),
          confirmLabel: this.translate.instant('confirm.delete'),
        } as ConfirmDialogData,
      })
      .afterClosed()
      .pipe(
        switchMap((confirmed) => (confirmed ? this.session.deleteSavedSearch() : of(null))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: () => this.savedSearchFailed('search.message.failed-to-delete-saved-search'),
      });
  }

  /** Asks for a name, then runs `run` with it; nothing happens when the dialog is dismissed. */
  private withSavedSearchName<T>(
    options: { heading: string; initial?: string },
    run: (name: string) => Observable<T>,
  ): Observable<T> {
    return askSavedSearchName(this.dialog, this.translate, options).pipe(
      switchMap(run),
      takeUntilDestroyed(this.destroyRef),
    );
  }

  private savedSearchFailed(key: string): void {
    this.toast.error(this.translate.instant(key), { duration: 5000 });
  }

  constructor() {
    // A saved search chosen in the navigation (NXSAT-887), on arrival or while this page is open.
    effect(() => {
      const request = this.searchState.openSavedSearchRequest();
      if (!request) return;
      untracked(() => {
        this.searchState.openSavedSearchRequest.set(null);
        this.selectFilterSet(request.id, request.title);
      });
    });

    // A document changed by an action elsewhere — the full-screen viewer opened from this list,
    // most often: the search runs again, keeping the rows shown until it answers, so a new name or
    // a result gone to the trash shows here too. Whether or not it is a result on this page: a
    // rename or a copy can bring a document into the query, and a change moves the facet counts.
    this.documentChanges.changes.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.session.started()) this.session.refresh();
    });
    let firstParams = true;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.applyPageQuery(params);
      if (firstParams) {
        firstParams = false;
        this.startEmptyWhenOpenedBare(params.keys.length === 0);
      }
    });

    // Each answer's paging, for the pager. Only an answer moves it: a page being loaded does not.
    effect(() => {
      const state = this.resultsState();
      if (state.status !== 'loaded') return;
      untracked(() =>
        this.pager.set({
          pageIndex: this.session.pageIndex(),
          itemCount: state.items.length,
          totalSize: state.totalSize,
          hasNextPage: state.hasNextPage,
        }),
      );
    });

    // A filter change may update both scope and page. Write them together so competing
    // navigations cannot merge the old URL and discard either half of the change.
    effect(() => {
      const filesOnly = !!this.session.filters().filesOnly;
      const pageIndex = this.session.pageIndex();
      const pageSize = this.session.pageSize();
      untracked(() => {
        const scopeChanged = filesOnly !== this.isQuickFilterSelected('noFolder');
        if (!scopeChanged && pageIndex === this.urlPageIndex && pageSize === this.urlPageSize)
          return;
        const scopeParams: { quickFilters?: string | null } = {};
        if (scopeChanged) {
          const selected = new Set(this.selectedQuickFilters());
          if (filesOnly) selected.add('noFolder');
          else selected.delete('noFolder');
          this.selectedQuickFilters.set(selected);
          scopeParams.quickFilters = this.quickFiltersQueryParam(selected);
        }
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {
            ...scopeParams,
            page: pageIndex > 0 ? pageIndex + 1 : null,
            pageSize: pageSize === SEARCH_PAGE_SIZE ? null : pageSize,
          },
          queryParamsHandling: 'merge',
          // Scope changes remain navigable history; paging alone replaces the current entry.
          replaceUrl: !scopeChanged,
        });
      });
    });

    // The favourites enricher says which results are favourites; a star's own change is then kept
    // in `favoriteIds` until the next answer.
    effect(() => {
      const state = this.resultsState();
      if (state.status === 'loading') return;
      untracked(() =>
        this.favoriteIds.set(
          new Set(state.items.filter((item) => item.isFavorite).map((item) => item.id)),
        ),
      );
    });

    this.aiSuggestSubject
      .pipe(
        debounceTime(400),
        distinctUntilChanged(),
        switchMap((q) => {
          if (q.length < 3) return of({ suggestions: [] as string[] });
          return this.aiGateway.nlToNxqlSuggestions(q).pipe(
            map((response) => (q === this.aiQuery() ? response : { suggestions: [] as string[] })),
            catchError(() => of({ suggestions: [] as string[] })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => this.aiSuggestions.set(res.suggestions));
  }

  toggleAiSearch(): void {
    const next = !this.aiSearchMode();
    this.aiSearchMode.set(next);
    if (!next) {
      // Invalidate any in-flight AI request before restoring standard state. Without this a late
      // `nlToNxql` or `nxqlSearch` response re-enabled `aiSearchExecuted` and put AI results back on
      // screen while the UI was already back in standard mode.
      //
      // Via `supersedeAiRequest` rather than a bare increment, because the invalidation alone left
      // `loading` set by a pending `runNxqlQuery` — so leaving AI mode restored the standard results
      // behind a spinner that would never clear.
      this.supersedeAiRequest();
      this.resetAiSearchState();
    }
  }

  onAiQueryInput(value: string): void {
    this.aiQuery.set(value);
    if (this.featureFlags.aiEnabled()) this.aiSuggestSubject.next(value);
  }

  selectAiSuggestion(suggestion: string): void {
    this.aiQuery.set(suggestion);
    this.aiSuggestions.set([]);
    this.executeAiSearch();
  }

  /**
   * Mints a new AI request generation **and** releases the loading state the superseded work owned.
   *
   * The two halves are inseparable, which is why this is a function rather than two lines at each
   * call site. A generation guard makes the superseded callbacks `return` early — so everything they
   * would have cleared on the way out never gets cleared, and the page sits behind a spinner that no
   * longer has a request behind it.
   *
   * I have now made exactly this mistake three times in this PR: `taskLoading` in the tasks page, and
   * both of these call sites. Each time the guard was added and the release was not. Stating it once
   * here is the only version that stops the fourth.
   */
  private supersedeAiRequest(): number {
    const generation = ++this.aiRequestGeneration;
    // Only AI-owned flags. `loading` belongs to the standard pipeline; clearing it here hid the
    // spinner for a standard search that was still running — see `aiNxqlLoading`.
    this.aiNxqlLoading.set(false);
    this.aiLoading.set(false);
    return generation;
  }

  executeAiSearch(): void {
    const query = this.aiQuery().trim();
    if (!query || !this.featureFlags.aiEnabled()) return;

    // Supersedes any in-flight AI request and releases its loading state: an NXQL request already
    // running had set `loading`, and its callbacks are about to start returning at the guard.
    const generation = this.supersedeAiRequest();
    this.aiLoading.set(true);
    this.aiError.set(null);
    this.aiGeneratedNxql.set('');
    this.aiExplanation.set('');

    this.aiGateway
      .nlToNxql(query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (generation !== this.aiRequestGeneration) return;
          this.aiGeneratedNxql.set(res.nxql);
          this.aiExplanation.set(res.explanation);
          this.showNxqlPanel.set(true);
          this.runNxqlQuery(res.nxql, generation);
        },
        error: (err) => {
          if (generation !== this.aiRequestGeneration) return;
          this.aiError.set(
            aiErrorMessage(
              err,
              this.translate.instant('search.message.ai-search-failed-try-again'),
            ),
          );
          this.aiLoading.set(false);
        },
      });
  }

  /**
   * `generation` is minted by the caller so one value covers both AI phases — see
   * {@link aiRequestGeneration}. The standard search path in this file is driven through `switchMap`
   * and cancels its predecessor; this one subscribes imperatively, so it needs the comparison.
   */
  private runNxqlQuery(nxql: string, generation: number): void {
    // `aiNxqlLoading`, not `loading` — this request does not own the standard pipeline's flag.
    this.aiNxqlLoading.set(true);
    this.nuxeoApi
      .nxqlSearch(nxql, 40, {
        properties: 'dublincore,file,common',
        'enrichers.document': 'favorites',
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (generation !== this.aiRequestGeneration) return;
          const items: SearchResultItem[] = (result.entries ?? []).map((doc) => ({
            id: doc.uid,
            title: doc.title,
            type: doc.type,
            modifiedDate: doc.lastModified ?? '',
            lastContributor: String(doc.properties?.['dc:lastContributor'] ?? ''),
            state: doc.state ?? '',
            version: String(doc.properties?.['uid:major_version'] ?? ''),
            createdDate: String(doc.properties?.['dc:created'] ?? ''),
            author: String(doc.properties?.['dc:creator'] ?? ''),
            authorKey: String(doc.properties?.['dc:creator'] ?? ''),
            nature: String(doc.properties?.['dc:nature'] ?? ''),
            coverage: String(doc.properties?.['dc:coverage'] ?? ''),
            subjects: ((doc.properties?.['dc:subjects'] as string[]) ?? []).join(', '),
            collection: '',
            collectionKey: '',
            tags: [],
            flags: '',
            icon: 'page',
            isFavorite: doc.contextParameters?.favorites?.isFavorite ?? false,
          }));
          this.aiResults.set(items);
          this.aiSearchExecuted.set(true);
          this.aiNxqlLoading.set(false);
          this.aiLoading.set(false);
        },
        error: () => {
          // Guarded too: a stale failure would otherwise replace a newer query's results with an
          // error banner and clear its loading state.
          if (generation !== this.aiRequestGeneration) return;
          this.aiError.set(
            this.translate.instant(
              'search.message.nxql-query-execution-failed-the-generated-query',
            ),
          );
          this.aiNxqlLoading.set(false);
          this.aiLoading.set(false);
        },
      });
  }

  private resetAiSearchState(): void {
    this.aiQuery.set('');
    this.aiGeneratedNxql.set('');
    this.aiExplanation.set('');
    this.aiSuggestions.set([]);
    this.aiError.set(null);
    this.showNxqlPanel.set(false);
    this.aiResults.set([]);
    this.aiSearchExecuted.set(false);
    this.aiLoading.set(false);
  }
}
