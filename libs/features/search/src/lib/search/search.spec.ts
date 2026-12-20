import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DocumentOpener, type SaveSearchDialogResult } from '@nuxeo/satori-platform/ui';
import {
  ChangeDetectionStrategy,
  Component,
  input,
  provideZonelessChangeDetection,
  signal,
  type EnvironmentProviders,
  type Provider,
  type TemplateRef,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { By } from '@angular/platform-browser';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  withDisabledInitialNavigation,
} from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import type { MatMenuTrigger } from '@angular/material/menu';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';

import { SearchComponent, formatResultPath, formatResultSize } from './search';
import { SearchSession } from '../search-session/search-session';
import { SearchFiltersDrawerComponent } from '../search-filters-drawer/search-filters-drawer.component';
import {
  DocumentChanges,
  DocumentDetailService,
  DirectoryService,
  type SearchResultItem,
  NuxeoApiBase,
  SearchAggregationService,
  SearchService,
  SelectionService,
} from '@nuxeo/satori-platform/nuxeo-client';
import { AiFeatureFlagService, AiGatewayService } from '@agentic-ui/shared/ai-client';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  NXS_PRIMITIVE_IDS,
  NxsToastService,
  provideNxsComponents,
  type NxsBannerAction,
  type NxsBannerAnnounce,
  type NxsBannerInputs,
  type NxsBannerTone,
  type NxsCardInputs,
} from '@nuxeo/satori-platform/components';
import {
  APP_SEARCH_QUEUE_ITEM,
  PACKAGED_SEARCH_QUEUE_ITEM,
  provideSatoriExtensions,
  type NavItemDescriptor,
} from '@nuxeo/satori-platform/extensions';

type SearchResponseLike = {
  items: SearchResultItem[];
  aggregations: Record<string, unknown>;
  hasNextPage?: boolean;
  totalSize?: number;
};

/** A customer's tag, registered under `nxs.primitives.tag`. */
@Component({
  standalone: true,
  selector: 'lib-test-acme-tag',
  template: '<span class="acme-tag" [attr.data-color]="color()">{{ label() }}</span>',
})
class AcmeTagComponent {
  readonly label = input('');
  readonly color = input('');
}

/** An existing customer filter panel need not declare the new inline presentation input. */
@Component({
  standalone: true,
  selector: 'lib-test-acme-search-filters',
  template: '<p class="acme-search-filters">Customer search filters</p>',
})
class AcmeSearchFiltersComponent {}

/** A card registered under the packaged card's ID, which shows what the page passed it. */
@Component({
  standalone: true,
  selector: 'lib-test-probe-card',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [NgTemplateOutlet],
  template: `
    <p class="probe-heading">{{ heading() }}</p>
    <p class="probe-subheading">{{ subheading() }}</p>
    <p class="probe-selection-label">{{ selectionLabel() }}</p>
    <div class="probe-media"><ng-container [ngTemplateOutlet]="media()" /></div>
    <div class="probe-actions"><ng-container [ngTemplateOutlet]="actions()" /></div>
  `,
})
class ProbeCardComponent implements NxsCardInputs {
  readonly heading = input('');
  readonly subheading = input('');
  readonly selected = input(false, { transform: (value: unknown) => value === true });
  readonly selectionLabel = input('');
  readonly selectionHandler = input<((selected: boolean) => void) | null>(null);
  readonly openHandler = input<(() => void) | null>(null);
  readonly media = input<TemplateRef<unknown> | null>(null);
  readonly headerAction = input<TemplateRef<unknown> | null>(null);
  readonly actions = input<TemplateRef<unknown> | null>(null);
}

/** A banner registered under `nxs.primitives.banner`, which shows the message the page passed it. */
@Component({
  standalone: true,
  selector: 'lib-test-probe-banner',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<p class="probe-message">{{ message() }}</p>`,
})
class ProbeBannerComponent implements NxsBannerInputs {
  readonly message = input('');
  readonly tone = input<NxsBannerTone>('info');
  readonly announce = input<NxsBannerAnnounce>('none');
  readonly actions = input<readonly NxsBannerAction[]>([]);
}

const mockSearchService = {
  getSavedSearches: vi.fn(() => of([{ id: 'ss-1', title: 'My filters' }])),
  fetchSavedSearches: vi.fn((): Observable<{ id: string; title: string; description?: string }[]> =>
    of([{ id: 'ss-1', title: 'My filters' }]),
  ),
  canEditSavedSearch: vi.fn((_id?: string): Observable<boolean> => of(true)),
  setSavedSearchDescription: vi.fn(() => of({})),
  search: vi.fn((_request?: Record<string, unknown>): Observable<SearchResponseLike> =>
    of({ items: [], aggregations: {} }),
  ),
  // The parameter is declared even though the stub ignores it: a zero-arg signature types
  // `mock.calls[0]` as an empty tuple, so `calls[0][0]` — which the save assertions read — does not
  // typecheck.
  saveSavedSearch: vi.fn(
    (_request?: Record<string, unknown>): Observable<Record<string, unknown>> => of({ id: 'ss-1' }),
  ),
  updateSavedSearch: vi.fn((): Observable<Record<string, unknown>> => of({ id: 'ss-1' })),
  renameSavedSearch: vi.fn((): Observable<Record<string, unknown>> => of({ id: 'ss-1' })),
  deleteSavedSearch: vi.fn((): Observable<void> => of(undefined)),
  getSavedSearchById: vi.fn((): Observable<Record<string, string>> => of({})),
};

/** A saved search's params with no filter set: every parameter written, empty. */
const EMPTY_SAVED_PARAMS: Record<string, string> = {
  ecm_fulltext: '',
  dc_modified_agg: '[]',
  dc_creator_agg: '[]',
  ecm_collections: '[]',
  ecm_tags: '[]',
  dc_nature_agg: '[]',
  dc_subjects_agg: '[]',
  dc_coverage_agg: '[]',
  common_size_agg: '[]',
};

const mockSearchAggregationService = {
  keywordSyncVersion: signal(0),
  searchRun: signal(false),
  savedSearchVersion: signal(0),
  keywordRequest: signal<{ term: string; clear?: boolean } | null>(null),
  drawerFilters: signal<Record<string, string>>({}),
  aggregations: signal<Record<string, unknown>>({}),
  items: signal<SearchResultItem[]>([]),
  selectedSavedSearchId: signal(''),
  selectedSavedSearchTitle: signal(''),
  openSavedSearchRequest: signal<{ id: string; title: string; editFilters?: boolean } | null>(null),
  selectedSavedSearchModified: signal(false),
  markSavedSearchDirty: vi.fn(),
};

const mockDocumentDetailService = {
  getDocumentPermissions: vi.fn(() => of({ contextParameters: { permissions: [] } })),
  fetchThumbnail: vi.fn((): Observable<Blob | null> => of(null)),
  fetchBlob: vi.fn((): Observable<Blob> => of(new Blob())),
  addToFavorites: vi.fn((): Observable<void> => of(undefined)),
  removeFromFavorites: vi.fn((): Observable<void> => of(undefined)),
};

// Full surface declared up front, with explicit return types. `vi.fn(() => of(null))`
// infers `Observable<null>`, and TypeScript fixes an object literal's shape at declaration —
// so both `mockReturnValue(of(aDocument))` and a later `mock.someMethod = vi.fn()` fail to
// typecheck. Neither shows up under `nx test`, which strips types through esbuild.
const mockSelectionService = {
  cleared$: new Subject<void>(),
  selectedCount: vi.fn(() => 0),
  isAllSelected: vi.fn(() => false),
  isIndeterminate: vi.fn(() => false),
  isSelected: vi.fn(() => false),
  toggle: vi.fn(),
  clear: vi.fn(),
  forgetPreviews: vi.fn(),
  selectAll: vi.fn(),
  deleteSelected: vi.fn((): Observable<void> => of(undefined)),
};

const mockAiGatewayService = {
  nlToNxqlSuggestions: vi.fn((): Observable<{ suggestions: string[] }> => of({ suggestions: [] })),
  nlToNxql: vi.fn(),
};

const mockAiFeatureFlagService = {
  aiEnabled: signal(true),
};

/**
 * The return type is annotated rather than inferred. `of({ entries: [] })` infers
 * `Observable<{ entries: never[] }>`, so every test that feeds the mock a real entry failed
 * to typecheck — and Vitest strips types, so the suite stayed green while `spec-typecheck`
 * was red and blocked the gate for unrelated pull requests.
 */
const mockNuxeoApiBase = {
  nxqlSearch: vi.fn((): Observable<{ entries: { uid: string; title: string }[] }> =>
    of({ entries: [] }),
  ),
};

/**
 * Complete fixtures, not partial objects cast into place.
 *
 * `{ id, type, title } as SearchResultItem` does not compile without `as unknown as`, and
 * forcing it through would defeat the point: the cast would keep compiling if the type gained
 * a required field, so the fixture would drift away from what the component is really handed.
 * Filling every field costs a few lines once and keeps these tests honest.
 */
function resultItem(over: Partial<SearchResultItem> = {}): SearchResultItem {
  return {
    id: 'doc1',
    title: 'Test Doc',
    type: 'File',
    modifiedDate: '2026-08-24',
    lastContributor: 'admin',
    state: 'project',
    version: '1.0',
    createdDate: '2026-08-20',
    author: 'admin',
    authorKey: 'admin',
    nature: 'article',
    coverage: 'global',
    subjects: 'test',
    collection: '',
    collectionKey: '',
    tags: [],
    flags: '',
    icon: 'description',
    isFavorite: false,
    ...over,
  } as SearchResultItem;
}

const mockDialog = {
  open: vi.fn((..._args: unknown[]): { afterClosed: () => Observable<unknown> } => ({
    afterClosed: () => of(undefined),
  })),
};

const toast = { show: vi.fn(), error: vi.fn() };

/**
 * The page as it is once the user has run a search. Opened on a bare `/search` it now waits for
 * one (the prototype's "Enter a keyword and apply filters" state, tested on its own below), and
 * most of these tests are about the results that follow.
 */
/** A stand-in for the scope menu's trigger, which the header checkbox opens. */
function scopeTrigger() {
  return { openMenu: vi.fn(), menu: { focusFirstItem: vi.fn() } } as unknown as MatMenuTrigger & {
    openMenu: ReturnType<typeof vi.fn>;
    menu: { focusFirstItem: ReturnType<typeof vi.fn> };
  };
}

function createStartedSearch(): ComponentFixture<SearchComponent> {
  const created = TestBed.createComponent(SearchComponent);
  TestBed.inject(SearchSession).start();
  return created;
}

describe('SearchComponent', () => {
  let component: SearchComponent;
  let fixture: ComponentFixture<SearchComponent>;
  /** The component's own row view-model, kept tied to the component rather than restated. */
  type Row = ReturnType<typeof SearchComponent.prototype.displayResults>[number];

  function row(over: Partial<Row> = {}): Row {
    return {
      id: 'doc1',
      name: 'Test Doc',
      type: 'File',
      modifiedDate: '2026-08-24',
      lastContributor: 'admin',
      state: 'project',
      version: '1.0',
      createdDate: '2026-08-20',
      author: 'admin',
      nature: 'article',
      coverage: 'global',
      subjects: 'test,demo',
      flags: 'urgent',
      icon: 'description',
      ...over,
    } as Row;
  }

  /**
   * jsdom implements neither `URL.createObjectURL` nor `revokeObjectURL`, and both the CSV
   * export and the download path use them. Left unstubbed those paths throw as *unhandled*
   * errors, which Vitest flags as possible false positives — the test passes while the code
   * under it blows up.
   *
   * Installed once at describe scope and never restored: TestBed's fixture cleanup runs after an
   * `afterEach` hook, so putting `undefined` back makes destruction throw. The counters let
   * create/revoke be asserted as a PAIR, which is the only way to catch a leak.
   */
  const created: string[] = [];
  const revoked: string[] = [];
  let lastBlob: Blob | null = null;
  let blobSeq = 0;
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:mock/${(blobSeq += 1)}`;
    created.push(url);
    // The Blob is stashed because `exportCsv` builds it, hands it straight to
    // `createObjectURL` and drops the reference — this is the only seam to read the generated
    // CSV from. Its contents are readable only asynchronously, hence `await blob.text()` in the
    // tests rather than a synchronous capture here.
    lastBlob = blob;
    return url;
  });
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn((u: string) => {
    revoked.push(u);
  });

  /**
   * Rebuild the TestBed with a given query-param map. `rendered` keeps the real template, for a
   * test that asserts what the page shows rather than what the component holds; `providers` are
   * added after the page's own, as an application's registrations are.
   */
  async function configure(
    queryParams: Record<string, string> = {},
    {
      rendered = false,
      providers = [],
    }: { rendered?: boolean; providers?: (Provider | EnvironmentProviders)[] } = {},
  ): Promise<void> {
    TestBed.overrideProvider(NxsToastService, { useValue: toast });
    const bed = TestBed.configureTestingModule({
      // `resetTestingModule()` in three of these tests discards what test-setup.ts provides
      // globally, and the component now injects TranslateService for the saved-search dialog
      // placeholder.
      imports: [SearchComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap(queryParams)) },
        },
        { provide: SearchService, useValue: mockSearchService },
        {
          provide: DirectoryService,
          useValue: { getEntries: () => of([]), getAllL10nEntries: () => of([]) },
        },
        { provide: SearchAggregationService, useValue: mockSearchAggregationService },
        { provide: DocumentDetailService, useValue: mockDocumentDetailService },
        { provide: SelectionService, useValue: mockSelectionService },
        { provide: AiGatewayService, useValue: mockAiGatewayService },
        { provide: AiFeatureFlagService, useValue: mockAiFeatureFlagService },
        { provide: NuxeoApiBase, useValue: mockNuxeoApiBase },
        { provide: MatDialog, useValue: mockDialog },
        ...providers,
      ],
    });
    if (!rendered) {
      bed.overrideComponent(SearchComponent, { set: { imports: [], template: '<div></div>' } });
    }
    await bed.compileComponents();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    created.length = 0;
    revoked.length = 0;
    lastBlob = null;
    // `clearAllMocks` clears call history but NOT a `mockReturnValue` implementation, so every
    // override a test installs must be reset here or it leaks into later tests.
    mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {} }));
    mockSelectionService.clear.mockImplementation(() => mockSelectionService.cleared$.next());
    mockSelectionService.selectedCount.mockReturnValue(0);
    mockSelectionService.isSelected.mockReturnValue(false);
    mockDocumentDetailService.fetchThumbnail.mockReturnValue(of(null));
    mockDialog.open.mockImplementation(() => ({ afterClosed: () => of(undefined) }));
    mockSearchAggregationService.keywordRequest.set(null);
    mockSearchAggregationService.drawerFilters.set({});
    mockSearchAggregationService.selectedSavedSearchId.set('');
    mockSearchAggregationService.selectedSavedSearchTitle.set('');
    mockSearchAggregationService.selectedSavedSearchModified.set(false);
    mockSearchService.canEditSavedSearch.mockReturnValue(of(true));
    mockSearchAggregationService.aggregations.set({});
    mockSearchAggregationService.items.set([]);

    TestBed.overrideProvider(NxsToastService, { useValue: toast });

    await TestBed.configureTestingModule({
      // `resetTestingModule()` in three of these tests discards what test-setup.ts provides
      // globally, and the component now injects TranslateService for the saved-search dialog
      // placeholder.
      imports: [SearchComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({})),
          },
        },
        { provide: SearchService, useValue: mockSearchService },
        {
          provide: DirectoryService,
          useValue: { getEntries: () => of([]), getAllL10nEntries: () => of([]) },
        },
        { provide: SearchAggregationService, useValue: mockSearchAggregationService },
        { provide: DocumentDetailService, useValue: mockDocumentDetailService },
        { provide: SelectionService, useValue: mockSelectionService },
        { provide: AiGatewayService, useValue: mockAiGatewayService },
        { provide: AiFeatureFlagService, useValue: mockAiFeatureFlagService },
        { provide: NuxeoApiBase, useValue: mockNuxeoApiBase },
        { provide: MatDialog, useValue: mockDialog },
      ],
    })
      .overrideComponent(SearchComponent, {
        set: { imports: [], template: '<div></div>' },
      })
      .compileComponents();

    fixture = createStartedSearch();
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // NXSAT-867: a result renamed, locked or moved to the trash from the full-screen viewer.
  describe('after a document changed elsewhere', () => {
    it('runs the search again for any change, a result shown or not', async () => {
      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: 'a' })], aggregations: {} }),
      );
      fixture.detectChanges();
      await fixture.whenStable();
      const calls = mockSearchService.search.mock.calls.length;
      expect(calls).toBeGreaterThan(0);
      const changes = TestBed.inject(DocumentChanges);

      // Renamed into the query, or copied: not among the results yet.
      changes.updated('elsewhere');
      await fixture.whenStable();
      expect(mockSearchService.search).toHaveBeenCalledTimes(calls + 1);
      changes.created('a-copy');
      await fixture.whenStable();
      expect(mockSearchService.search).toHaveBeenCalledTimes(calls + 2);

      changes.removed('a');
      await fixture.whenStable();
      expect(mockSearchService.search).toHaveBeenCalledTimes(calls + 3);
      // Load-bearing: the results stay on screen while the search runs again.
      expect(component.loading()).toBe(false);
    });
  });

  describe('thumbnails', () => {
    /**
     * Thumbnails are `nxs-thumbnail`'s: the component fetches, shows and revokes them, so this page
     * must not mint an object URL of its own for a result — the blob-URL rule is held in one place.
     */
    it('mints no object URL for a result thumbnail, even when the rendition answers', () => {
      mockDocumentDetailService.fetchThumbnail.mockReturnValue(of(new Blob(['thumb'])));
      mockNuxeoApiBase.nxqlSearch.mockReturnValue(
        of({ entries: [{ uid: 'doc1', title: 'Doc 1', type: 'Picture' }] }),
      );

      fixture.detectChanges();
      component['runNxqlQuery']('SELECT * FROM Document', ++component['aiRequestGeneration']);

      expect(mockDocumentDetailService.fetchThumbnail).not.toHaveBeenCalled();
      expect(created).toEqual([]);
    });
  });

  describe('toggleQuickFilter', () => {
    it('should add a filter when not present', () => {
      component.selectedQuickFilters.set(new Set());
      component.toggleQuickFilter('noFolder');
      expect(component.selectedQuickFilters()).toContain('noFolder');
    });

    it('should remove a filter when present', () => {
      component.selectedQuickFilters.set(new Set(['noFolder']));
      component.toggleQuickFilter('noFolder');
      expect(component.selectedQuickFilters()).not.toContain('noFolder');
    });

    it('should update query params with selected filters', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigate');
      component.toggleQuickFilter('mostRecent');
      expect(navigateSpy).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: expect.objectContaining({ quickFilters: 'mostRecent' }),
        }),
      );
    });
  });

  describe('setViewMode', () => {
    it('should update view mode signal', () => {
      component.setViewMode('grid');
      expect(component.viewMode()).toBe('grid');
      component.setViewMode('list');
      expect(component.viewMode()).toBe('list');
    });
  });

  describe('openDocument', () => {
    beforeEach(() => {
      vi.spyOn(component, 'results').mockReturnValue([
        resultItem({ id: 'doc1', path: '/default-domain/workspaces' }),
        resultItem({ id: 'coll1', type: 'Collection', title: 'Test Collection', path: undefined }),
        resultItem({
          id: 'fold1',
          type: 'Workspace',
          title: 'Test Folder',
          path: '/default-domain/workspaces/test',
        }),
      ] as ReturnType<typeof component.results>);
    });

    it('opens a file in the full-screen viewer among the results, not on its page', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigateByUrl');
      const open = vi
        .spyOn(TestBed.inject(DocumentOpener), 'open')
        .mockImplementation(() => undefined);
      component.openDocument('doc1');
      expect(open).toHaveBeenCalledWith(expect.objectContaining({ uid: 'doc1' }), {
        among: [
          expect.objectContaining({ uid: 'doc1' }),
          expect.objectContaining({ uid: 'coll1', type: 'Collection' }),
          expect.objectContaining({ uid: 'fold1', type: 'Workspace' }),
        ],
      });
      expect(navigateSpy).not.toHaveBeenCalledWith('/doc/doc1');
    });

    it('steps through the rows in the order the table shows them', () => {
      vi.spyOn(component, 'results').mockReturnValue([
        resultItem({ id: 'b', title: 'Beta', path: '/ws/b' }),
        resultItem({ id: 'a', title: 'Alpha', path: '/ws/a' }),
      ] as ReturnType<typeof component.results>);
      const open = vi
        .spyOn(TestBed.inject(DocumentOpener), 'open')
        .mockImplementation(() => undefined);
      component.setViewMode('table');
      component.sortColumn.set('name');
      component.sortDirection.set('asc');

      component.openDocument('b');

      expect(open.mock.calls[0][1]?.among?.map((entry) => entry.uid)).toEqual(['a', 'b']);
    });

    it('opens an AI search result among the AI search’s rows', () => {
      const open = vi
        .spyOn(TestBed.inject(DocumentOpener), 'open')
        .mockImplementation(() => undefined);
      component.aiSearchMode.set(true);
      component.aiSearchExecuted.set(true);
      component.aiResults.set([
        resultItem({ id: 'ai1', title: 'First', path: '/ws/ai1' }),
        resultItem({ id: 'ai2', title: 'Second', path: '/ws/ai2' }),
      ]);

      component.openDocument('ai2');

      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({ uid: 'ai2', type: 'File', title: 'Second' }),
        {
          among: [expect.objectContaining({ uid: 'ai1' }), expect.objectContaining({ uid: 'ai2' })],
        },
      );
    });

    it('should navigate to /collections/:uid for Collections', async () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigateByUrl');
      component.openDocument('coll1');
      expect(navigateSpy).toHaveBeenCalledWith('/collections/coll1');
    });

    it('should navigate to /browse/path for folderish documents', async () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigateByUrl');
      component.openDocument('fold1');
      expect(navigateSpy).toHaveBeenCalledWith('/browse/default-domain/workspaces/test');
    });

    it('should do nothing when uid is empty', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigateByUrl');
      component.openDocument('');
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });

  describe('selection', () => {
    it.each(['page', 'individual'] as const)(
      'keeps a newer %s selection when a pending select-all responds',
      async (entry) => {
        await fixture.whenStable();
        vi.spyOn(component, 'displayResults').mockReturnValue([
          row({ id: 'page-a', name: 'Page A' }),
        ]);
        const pending = new Subject<SearchResponseLike>();
        mockSearchService.search.mockReturnValueOnce(pending);
        component.selectAllResults();
        if (entry === 'page') component.selectPage();
        else component.toggleSelection('page-a');
        expect(component.selectingAll()).toBe(false);
        const selectCalls = mockSelectionService.selectAll.mock.calls.length;
        pending.next({ items: [resultItem({ id: 'late-result' })], aggregations: {} });
        pending.complete();
        expect(mockSelectionService.selectAll).toHaveBeenCalledTimes(selectCalls);
        if (entry === 'individual')
          expect(mockSelectionService.toggle).toHaveBeenLastCalledWith('page-a', 'Page A');
        else
          expect(mockSelectionService.selectAll).toHaveBeenLastCalledWith(['page-a'], {
            'page-a': 'Page A',
          });
      },
    );
    it.each(['header', 'shared'] as const)(
      'cancels a pending select-all when cleared through %s',
      async (entry) => {
        await fixture.whenStable();
        const pending = new Subject<SearchResponseLike>();
        mockSearchService.search.mockReturnValueOnce(pending);
        component.selectAllResults();
        if (entry === 'header') {
          // While Select all loads, the header checkbox clears; it does not open the menu.
          const trigger = scopeTrigger();
          component.onScopeCheckbox(trigger);
          expect(trigger.openMenu).not.toHaveBeenCalled();
        } else mockSelectionService.clear();
        expect(component.selectingAll()).toBe(false);
        pending.next({ items: [resultItem()], aggregations: {} });
        pending.complete();
        expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
      },
    );
    it('selects only the displayed page, including AI results, without fetching more results', async () => {
      await fixture.whenStable();
      vi.spyOn(component, 'displayResults').mockReturnValue([
        row({ id: 'page-a', name: 'Page A' }),
        row({ id: 'page-b', name: 'Page B' }),
      ]);
      component.selectPage();
      expect(mockSelectionService.selectAll).toHaveBeenLastCalledWith(['page-a', 'page-b'], {
        'page-a': 'Page A',
        'page-b': 'Page B',
      });
      const calls = mockSearchService.search.mock.calls.length;
      component.aiSearchMode.set(true);
      component.selectAllResults();
      expect(mockSelectionService.selectAll).toHaveBeenCalledTimes(2);
      expect(mockSearchService.search).toHaveBeenCalledTimes(calls);
    });

    it('does not start a second select-all request while the first is pending', async () => {
      await fixture.whenStable();
      const pending = new Subject<SearchResponseLike>();
      mockSearchService.search.mockReturnValueOnce(pending);
      component.selectAllResults();
      const calls = mockSearchService.search.mock.calls.length;
      component.selectAllResults();
      expect(mockSearchService.search).toHaveBeenCalledTimes(calls);
      pending.next({ items: [resultItem()], aggregations: {} });
      pending.complete();
      expect(component.selectingAll()).toBe(false);
      expect(mockSelectionService.selectAll).toHaveBeenCalledTimes(1);
    });
    it('selects every result page using the current criteria, only after all pages succeed', async () => {
      await fixture.whenStable();
      const session = TestBed.inject(SearchSession);
      const request = session.request();
      mockSearchService.search
        .mockReturnValueOnce(
          of({ items: [resultItem({ id: 'a' })], aggregations: {}, hasNextPage: true }),
        )
        .mockReturnValueOnce(
          of({ items: [resultItem({ id: 'b' })], aggregations: {}, hasNextPage: false }),
        );
      component.selectAllResults();
      expect(mockSearchService.search).toHaveBeenLastCalledWith({
        ...request,
        pageSize: 1000,
        pageIndex: 1,
      });
      expect(mockSelectionService.selectAll).toHaveBeenLastCalledWith(['a', 'b'], {
        a: 'Test Doc',
        b: 'Test Doc',
      });
      expect(component.selectingAll()).toBe(false);
    });

    it('retains selection if loading all results fails', async () => {
      await fixture.whenStable();
      mockSearchService.search.mockReturnValueOnce(throwError(() => new Error('offline')));
      component.selectAllResults();
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
      expect(component.selectingAll()).toBe(false);
    });

    it('keeps page responses unchanged and starts each select-all with an empty accumulator', async () => {
      await fixture.whenStable();
      const firstPage = [resultItem({ id: 'first' })];
      const lastPage = [resultItem({ id: 'last' })];
      Object.freeze(firstPage);
      Object.freeze(lastPage);
      mockSearchService.search
        .mockReturnValueOnce(of({ items: firstPage, aggregations: {}, hasNextPage: true }))
        .mockReturnValueOnce(of({ items: lastPage, aggregations: {}, hasNextPage: false }));
      component.selectAllResults();
      expect(mockSelectionService.selectAll).toHaveBeenLastCalledWith(['first', 'last'], {
        first: 'Test Doc',
        last: 'Test Doc',
      });
      expect(firstPage.map((item) => item.id)).toEqual(['first']);
      expect(lastPage.map((item) => item.id)).toEqual(['last']);
      mockSearchService.search.mockReturnValueOnce(
        of({ items: [resultItem({ id: 'next' })], aggregations: {}, hasNextPage: false }),
      );
      component.selectAllResults();
      expect(mockSelectionService.selectAll).toHaveBeenLastCalledWith(['next'], {
        next: 'Test Doc',
      });
      expect(mockSelectionService.selectAll).toHaveBeenCalledTimes(2);
    });

    it('cancels pending selection when criteria change or selection is cleared', async () => {
      await fixture.whenStable();
      const pending = new Subject<SearchResponseLike>();
      mockSearchService.search.mockReturnValueOnce(pending);
      component.selectAllResults();
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'changed' });
      fixture.detectChanges();
      await fixture.whenStable();
      pending.next({ items: [resultItem()], aggregations: {} });
      pending.complete();
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
      expect(component.selectingAll()).toBe(false);
      const second = new Subject<SearchResponseLike>();
      mockSearchService.search.mockReturnValueOnce(second);
      component.selectAllResults();
      component.clearSelection();
      second.next({ items: [resultItem()], aggregations: {} });
      second.complete();
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
    });

    it('should toggle individual selection', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row()]);
      component.toggleSelection('doc1');
      expect(mockSelectionService.toggle).toHaveBeenCalledWith('doc1', 'Test Doc');
    });

    it('should check if item is selected', () => {
      mockSelectionService.isSelected.mockReturnValue(true);
      expect(component.isSelected('doc1')).toBe(true);
      expect(mockSelectionService.isSelected).toHaveBeenCalledWith('doc1');
    });

    it('opens the scope menu from the header checkbox when nothing is selected, and selects nothing', () => {
      mockSelectionService.selectedCount.mockReturnValue(0);
      const trigger = scopeTrigger();
      component.onScopeCheckbox(trigger);
      expect(trigger.openMenu).toHaveBeenCalled();
      expect(trigger.menu.focusFirstItem).toHaveBeenCalledWith('keyboard');
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
      expect(mockSelectionService.clear).not.toHaveBeenCalled();
    });

    it('clears the selection from the header checkbox when anything is selected', () => {
      mockSelectionService.selectedCount.mockReturnValue(2);
      const trigger = scopeTrigger();
      component.onScopeCheckbox(trigger);
      expect(mockSelectionService.clear).toHaveBeenCalled();
      expect(trigger.openMenu).not.toHaveBeenCalled();
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
    });

    it('should call clear on clearSelection', () => {
      component.clearSelection();
      expect(mockSelectionService.clear).toHaveBeenCalled();
    });
  });

  describe('deleteSelected', () => {
    it('deletes through SelectionService and runs the same search again, so the rows leave', async () => {
      await fixture.whenStable();
      const before = mockSearchService.search.mock.calls.length;
      mockSelectionService.deleteSelected.mockReturnValue(of(undefined));

      component.deleteSelected();
      await fixture.whenStable();

      expect(mockSelectionService.deleteSelected).toHaveBeenCalled();
      expect(mockSearchService.search.mock.calls).toHaveLength(before + 1);
      expect(mockSearchService.search.mock.calls.at(-1)?.[0]).toEqual(
        mockSearchService.search.mock.calls[before - 1][0],
      );
    });
  });

  describe('separate search inputs', () => {
    it('clears Files-only when No Containers is removed from the URL', async () => {
      const session = TestBed.inject(SearchSession);
      component['applyPageQuery'](convertToParamMap({ quickFilters: 'noFolder' }));
      expect(session.filters().filesOnly).toBe(true);
      component['applyPageQuery'](convertToParamMap({}));
      await fixture.whenStable();
      expect(session.filters().filesOnly).toBeFalsy();
      expect(session.request().quickFilters).toBeUndefined();
      expect(component.selectedQuickFilters().has('noFolder')).toBe(false);
    });

    it('retains a saved Files-only scope when first entering search without URL quick filters', async () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), filesOnly: true });
      component['applyPageQuery'](convertToParamMap({}));
      await fixture.whenStable();
      expect(session.filters().filesOnly).toBe(true);
      expect(component.selectedQuickFilters().has('noFolder')).toBe(true);
    });

    it('hydrates page size before page index and writes both into deep links', async () => {
      const session = TestBed.inject(SearchSession);
      component['applyPageQuery'](convertToParamMap({ page: '5', pageSize: '25' }));
      expect(session.request()).toEqual(expect.objectContaining({ pageIndex: 4, pageSize: 25 }));
      const navigate = vi.spyOn(component['router'], 'navigate');
      component.setPageSize(100);
      await fixture.whenStable();
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: { page: null, pageSize: 100 },
          replaceUrl: true,
        }),
      );
      // No usable size in the address keeps the size every list shares (100 here), not a reset.
      component['applyPageQuery'](convertToParamMap({ page: '5', pageSize: 'invalid' }));
      expect(session.request()).toEqual(expect.objectContaining({ pageIndex: 4, pageSize: 100 }));
      // A link from before the prototype's sizes, with 40, keeps the shared size too.
      component['applyPageQuery'](convertToParamMap({ page: '2', pageSize: '40' }));
      expect(session.request()).toEqual(expect.objectContaining({ pageIndex: 1, pageSize: 100 }));
    });
    it('discards stale Ask suggestions and recovers when the suggestions request fails', async () => {
      const pending = new Subject<{ suggestions: string[] }>();
      mockAiGatewayService.nlToNxqlSuggestions.mockReturnValueOnce(pending);
      component.onAiQueryInput('first query');
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(mockAiGatewayService.nlToNxqlSuggestions).toHaveBeenCalledWith('first query');
      component.onAiQueryInput('second query');
      pending.next({ suggestions: ['stale result'] });
      expect(component.aiSuggestions()).toEqual([]);
      mockAiGatewayService.nlToNxqlSuggestions.mockReturnValueOnce(
        of({ suggestions: ['current result'] }),
      );
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(component.aiSuggestions()).toEqual(['current result']);
      mockAiGatewayService.nlToNxqlSuggestions.mockReturnValueOnce(
        throwError(() => new Error('offline')),
      );
      component.onAiQueryInput('third query');
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(component.aiSuggestions()).toEqual([]);
      mockAiFeatureFlagService.aiEnabled.set(false);
      component.onAiQueryInput('disabled query');
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(mockAiGatewayService.nlToNxqlSuggestions).toHaveBeenCalledTimes(3);
      mockAiFeatureFlagService.aiEnabled.set(true);
    });
    it.each([
      {
        item: resultItem({ type: 'Collection', id: 'collection-1' }),
        commands: ['/collections', 'collection-1'],
      },
      {
        item: resultItem({ type: 'Folder', path: '/default-domain/folder' }),
        commands: ['/browse/default-domain/folder'],
      },
      { item: resultItem({ type: 'Folder', path: undefined }), commands: ['/doc', 'doc1'] },
      { item: resultItem(), commands: ['/doc', 'doc1'] },
    ])('opens the queue at the first result using $commands', async ({ item, commands }) => {
      await fixture.whenStable();
      vi.spyOn(component, 'results').mockReturnValue([item]);
      const navigate = vi.spyOn(component['router'], 'navigate');
      component.openQueue();
      expect(navigate).toHaveBeenCalledWith(
        commands,
        expect.objectContaining({
          queryParams: { searchQueue: 'true' },
          queryParamsHandling: 'merge',
        }),
      );
    });

    it('reports saved-search listing and opening failures without clearing existing criteria', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'keep me' });
      mockSearchService.getSavedSearches.mockReturnValueOnce(
        throwError(() => new Error('offline')),
      );
      component.loadFilterSets();
      expect(toast.error).toHaveBeenCalledWith(
        'Could not open the saved search.',
        expect.anything(),
      );
      const open = vi
        .spyOn(session, 'openSavedSearch')
        .mockReturnValueOnce(throwError(() => new Error('offline')));
      component.selectFilterSet('unlisted');
      expect(open).toHaveBeenCalledWith('unlisted', '');
      expect(toast.error).toHaveBeenCalledTimes(2);
      expect(session.filters().fulltext).toBe('keep me');
    });

    it('changes page size through the session and resets the current page', () => {
      const session = TestBed.inject(SearchSession);
      session.setPageIndex(3);
      component.setPageSize(25);
      expect(session.pageSize()).toBe(25);
      expect(session.pageIndex()).toBe(0);
    });

    it('highlights adjacent whole-title matches and leaves unmatched text intact', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'a' });
      expect(component.highlightedTitle('Aa')).toEqual([
        { text: 'A', matched: true },
        { text: 'a', matched: true },
      ]);
      expect(component.highlightedTitle('other')).toEqual([{ text: 'other', matched: false }]);
    });
    it.each([
      { title: 'İfoo', term: 'foo', matches: ['foo'] },
      { title: 'İFOO İfoo', term: 'foo', matches: ['FOO', 'foo'] },
      { title: 'aİb aİb', term: 'aİb', matches: ['aİb', 'aİb'] },
      { title: 'i\u0307X i\u0307x', term: 'İx', matches: ['i\u0307X', 'i\u0307x'] },
      { title: 'İx İX', term: 'i\u0307x', matches: ['İx', 'İX'] },
      { title: 'İİ', term: 'İ', matches: ['İ', 'İ'] },
      { title: '😀İfoo𐐀foo', term: 'foo', matches: ['foo', 'foo'] },
      { title: 'İ😀x İ😀X', term: '😀x', matches: ['😀x', '😀X'] },
      { title: 'İ 𐐀 𐐨', term: '𐐨', matches: ['𐐀', '𐐨'] },
      { title: 'İstanbul', term: 'i', matches: ['İ'] },
      { title: 'İ ΟΣ', term: 'ος', matches: ['ΟΣ'] },
      { title: 'ΟΣ', term: 'οσ', matches: [] },
    ])(
      'maps Unicode highlights back to the original title: $title / $term',
      ({ title, term, matches }) => {
        const session = TestBed.inject(SearchSession);
        session.setFilters({ ...session.filters(), fulltext: term });
        const parts = component.highlightedTitle(title);
        expect(parts.map((part) => part.text).join('')).toBe(title);
        expect(parts.filter((part) => part.matched).map((part) => part.text)).toEqual(matches);
      },
    );

    it('clears the saved filter set through its clear button and restores Default', async () => {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      mockSearchService.getSavedSearchById.mockReturnValue(of({ ecm_fulltext: 'invoice' }));
      component.selectFilterSet('ss-1', 'Invoices');
      fixture.detectChanges();
      await fixture.whenStable();
      const clear = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'nxs-saved-search-select .nxs-saved-search-select__clear',
      );
      expect(clear).not.toBeNull();
      clear?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.selectedSavedSearchId()).toBe('');
      expect(TestBed.inject(SearchSession).filters().fulltext).toBe('');
      expect(
        (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
          'nxs-saved-search-select input',
        )?.value,
      ).toBe('Default');
    });

    it('keeps the saved filter set visibly selected when options are refreshed', async () => {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      mockSearchService.getSavedSearchById.mockReturnValue(
        of({ dc_modified_agg: '["lastMonth"]' }),
      );
      component.loadFilterSets();
      component.selectFilterSet('ss-1');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        'nxs-saved-search-select input',
      );
      expect(select?.value).toBe('My filters');
      component.loadFilterSets();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(select?.value).toBe('My filters');
    });

    it('does not open a queue from stale results while a replacement search is loading', async () => {
      await fixture.whenStable();
      vi.spyOn(component, 'results').mockReturnValue([resultItem({ id: 'stale' })]);
      vi.spyOn(component, 'busy').mockReturnValue(true);
      const navigate = vi.spyOn(component['router'], 'navigate');
      component.openQueue();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('hides and blocks the queue when its resolved descriptor is unavailable', async () => {
      TestBed.resetTestingModule();
      const queue = signal<NavItemDescriptor | null>(null);
      await configure(
        {},
        {
          rendered: true,
          providers: [{ provide: APP_SEARCH_QUEUE_ITEM, useValue: queue }],
        },
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      fixture.detectChanges();
      await fixture.whenStable();
      vi.spyOn(component, 'results').mockReturnValue([resultItem()]);
      const navigate = vi.spyOn(component['router'], 'navigate');
      const queueButton = () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
          'button[aria-label="Switch to Queue view"]',
        );

      expect(queueButton()).toBeNull();
      component.openQueue();
      expect(navigate).not.toHaveBeenCalled();

      queue.set(PACKAGED_SEARCH_QUEUE_ITEM);
      fixture.detectChanges();
      expect(queueButton()).not.toBeNull();
      queueButton()?.click();
      expect(navigate).toHaveBeenCalledTimes(1);

      queue.set(null);
      fixture.detectChanges();
      expect(queueButton()).toBeNull();
      component.openQueue();
      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('opens queue mode while retaining the existing search query parameters', async () => {
      await fixture.whenStable();
      const navigate = vi.spyOn(component['router'], 'navigate');
      component.openQueue();
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: { searchQueue: 'true' },
          queryParamsHandling: 'merge',
        }),
      );
    });

    it('honors the existing AI visibility flag; Save and Reset follow the criteria', async () => {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      mockAiFeatureFlagService.aiEnabled.set(false);
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      try {
        fixture.detectChanges();
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelectorAll('.search-tabs button')).toHaveLength(1);
        const buttons = el.querySelectorAll<HTMLButtonElement>('.search-workspace__actions button');
        // With no criteria there is nothing to save, and Reset has nothing to do.
        expect(buttons[0].disabled).toBe(true);
        expect(buttons[1].disabled).toBe(false);
        expect(buttons[1].getAttribute('aria-disabled')).toBe('true');
        const reset = vi.spyOn(component, 'resetSearch');
        buttons[1].click();
        expect(reset).not.toHaveBeenCalled();
        component.keywordDraft.set('contract');
        component.applyKeywords();
        fixture.detectChanges();
        expect(buttons[0].disabled).toBe(false);
        expect(buttons[1].disabled).toBe(false);
        mockAiFeatureFlagService.aiEnabled.set(true);
        fixture.detectChanges();
        expect(el.querySelectorAll('.search-tabs button')).toHaveLength(2);
      } finally {
        mockAiFeatureFlagService.aiEnabled.set(true);
      }
    });

    it('consumes a header submission once, preserves metadata and starts on page one', async () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), authors: ['alice'] });
      session.setPageIndex(2);
      component.aiSearchMode.set(true);
      mockSearchAggregationService.keywordRequest.set({ term: '  contract  ' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(session.filters().fulltext).toBe('contract');
      expect(session.filters().authors).toEqual(['alice']);
      expect(session.pageIndex()).toBe(0);
      expect(mockSearchAggregationService.keywordRequest()).toBeNull();
      expect(component.aiSearchMode()).toBe(false);
    });

    it('highlights literal keyword matches without HTML interpolation', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: '[a]' });
      expect(component.highlightedTitle('<b>[A] and [a]</b>')).toEqual([
        { text: '<b>', matched: false },
        { text: '[A]', matched: true },
        { text: ' and ', matched: false },
        { text: '[a]', matched: true },
        { text: '</b>', matched: false },
      ]);
    });

    it('applies keywords through the existing filter session without losing metadata', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), authors: ['alice'], modified: ['lastWeek'] });
      component.keywordDraft.set('  contract  ');
      component.applyKeywords();
      expect(session.filters().fulltext).toBe('contract');
      expect(session.filters().authors).toEqual(['alice']);
      expect(session.filters().modified).toEqual(['lastWeek']);
    });

    it('resets metadata and all quick filters without changing sort or Ask input', () => {
      const session = TestBed.inject(SearchSession);
      const navigate = vi.spyOn(component['router'], 'navigate');
      session.setFilters({ ...session.filters(), fulltext: 'contract', authors: ['alice'] });
      component.selectedQuickFilters.set(new Set(['noFolder', 'onlyValidated', 'mostRecent']));
      component.sortColumn.set('modified');
      component.sortDirection.set('desc');
      component.aiQuery.set('Find documents');
      component.resetSearch();
      expect(session.filters().fulltext).toBe('');
      expect(session.filters().authors).toEqual([]);
      expect([...component.selectedQuickFilters()]).toEqual([]);
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: { quickFilters: null, page: null },
          queryParamsHandling: 'merge',
        }),
      );
      expect(component.sortColumn()).toBe('modified');
      expect(component.sortDirection()).toBe('desc');
      expect(component.aiQuery()).toBe('Find documents');
    });

    it('keeps Reset enabled when only a quick filter is active', async () => {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      fixture.detectChanges();
      await fixture.whenStable();
      component.selectedQuickFilters.set(new Set(['onlyValidated']));
      fixture.detectChanges();
      const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '.search-workspace__actions button',
      );
      // Save Search stays off: a saved search does not keep Validated, so it would save nothing.
      expect(buttons[0].disabled).toBe(true);
      expect(buttons[1].disabled).toBe(false);
      buttons[1].click();
      fixture.detectChanges();
      expect(component.selectedQuickFilters().size).toBe(0);
      expect(buttons[1].disabled).toBe(false);
      expect(buttons[1].getAttribute('aria-disabled')).toBe('true');
    });

    it('loads saved filter sets and opens the chosen search', () => {
      component.loadFilterSets();
      expect(component.filterSets()).toEqual([{ id: 'ss-1', title: 'My filters' }]);
      const session = TestBed.inject(SearchSession);
      const open = vi.spyOn(session, 'openSavedSearch').mockReturnValue(of(undefined));
      component.selectFilterSet('ss-1');
      expect(open).toHaveBeenCalledWith('ss-1', 'My filters');
    });

    it('opens a saved search the navigation asked for, once (NXSAT-887)', () => {
      const session = TestBed.inject(SearchSession);
      const open = vi.spyOn(session, 'openSavedSearch').mockReturnValue(of(undefined));
      mockSearchAggregationService.openSavedSearchRequest.set({ id: 'ss-7', title: 'From nav' });
      TestBed.tick();
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('ss-7', 'From nav');
      expect(mockSearchAggregationService.openSavedSearchRequest()).toBeNull();
      TestBed.tick();
      expect(open).toHaveBeenCalledTimes(1);
      expect(component.advancedFiltersOpen()).toBe(true);
    });

    it('opens the filters, focused, for Edit filters from the navigation (NXSAT-887)', async () => {
      const session = TestBed.inject(SearchSession);
      vi.spyOn(session, 'openSavedSearch').mockReturnValue(of(undefined));
      component.advancedFiltersOpen.set(false);
      fixture.detectChanges();
      mockSearchAggregationService.openSavedSearchRequest.set({
        id: 'ss-7',
        title: 'From nav',
        editFilters: true,
      });
      TestBed.tick();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.advancedFiltersOpen()).toBe(true);
    });

    it('returns to empty criteria when Default is selected', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'NEV', authors: ['alice'] });
      component.selectFilterSet('');
      expect(session.filters().fulltext).toBe('');
      expect(session.filters().authors).toEqual([]);
    });

    it('does not submit AI requests while the feature is disabled', () => {
      mockAiFeatureFlagService.aiEnabled.set(false);
      component.aiQuery.set('Find documents');
      component.executeAiSearch();
      expect(mockAiGatewayService.nlToNxql).not.toHaveBeenCalled();
      mockAiFeatureFlagService.aiEnabled.set(true);
    });

    it('clears keywords while preserving metadata filters', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'contract', authors: ['alice'] });
      component.clearKeywords();
      expect(session.filters().fulltext).toBe('');
      expect(session.filters().authors).toEqual(['alice']);
    });

    it('clears Ask without clearing keyword criteria or leaving Ask mode', () => {
      const session = TestBed.inject(SearchSession);
      session.setFilters({ ...session.filters(), fulltext: 'contract' });
      component.aiSearchMode.set(true);
      component.aiQuery.set('Find contracts');
      component.aiNxqlLoading.set(true);
      component.aiSearchExecuted.set(true);
      component.clearAsk();
      expect(component.aiQuery()).toBe('');
      expect(component.aiSearchMode()).toBe(true);
      expect(component.aiSearchExecuted()).toBe(false);
      expect(component.aiNxqlLoading()).toBe(false);
      expect(session.filters().fulltext).toBe('contract');
    });
  });

  describe('column management', () => {
    it('offers every column to the picker, ticked as it is shown now', () => {
      component.visibleColumnKeys.set(['name', 'type']);
      const columns = component.pickerColumns();
      expect(columns.map((c) => c.key)).toContain('author');
      expect(columns.find((c) => c.key === 'type')?.visible).toBe(true);
      expect(columns.find((c) => c.key === 'author')?.visible).toBe(false);
    });

    it('gives the picker translated labels, not keys', () => {
      expect(component.pickerColumns().find((c) => c.key === 'name')?.label).toBe('Label');
      expect(component.pickerColumns().find((c) => c.key === 'size')?.label).toBe('Size');
    });

    it('should open column panel', () => {
      component.openColumnPanel();
      expect(component.columnPanelOpen()).toBe(true);
    });

    it('should close column panel', () => {
      component.columnPanelOpen.set(true);
      component.closeColumnPanel();
      expect(component.columnPanelOpen()).toBe(false);
    });

    it('resets to the default columns', () => {
      // The prototype's search columns: Label, Size and Modified.
      expect(component.defaultColumnKeys).toEqual(['name', 'size', 'modified']);
    });

    it('should apply column changes and close the panel', () => {
      component.columnPanelOpen.set(true);
      component.applyColumns(['name', 'modified', 'state']);
      expect(component.visibleColumnKeys()).toEqual(['name', 'modified', 'state']);
      expect(component.columnPanelOpen()).toBe(false);
    });
  });

  describe('sortBy', () => {
    it('should set sort to ascending on first click', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigate');
      component.sortBy('name');
      expect(component.sortColumn()).toBe('name');
      expect(component.sortDirection()).toBe('asc');
      expect(navigateSpy).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: { sortBy: 'dc:title', sortOrder: 'asc', page: null },
        }),
      );
    });

    it('should toggle to descending on second click', () => {
      component.sortColumn.set('name');
      component.sortDirection.set('asc');
      component.sortBy('name');
      expect(component.sortDirection()).toBe('desc');
    });

    it('should clear sort on third click', () => {
      component.sortColumn.set('name');
      component.sortDirection.set('desc');
      component.sortBy('name');
      expect(component.sortColumn()).toBeNull();
      expect(component.sortDirection()).toBeNull();
    });

    it('should do nothing for non-sortable columns', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigate');
      component.sortBy('flags');
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });

  describe('getCellValue', () => {
    const mockRow = row();

    it('should return correct values for each column', () => {
      expect(component.getCellValue(mockRow, 'name')).toBe('Test Doc');
      expect(component.getCellValue(mockRow, 'type')).toBe('File');
      expect(component.getCellValue(mockRow, 'modified')).toBe('2026-08-24');
      expect(component.getCellValue(mockRow, 'contributor')).toBe('admin');
      expect(component.getCellValue(mockRow, 'author')).toBe('admin');
    });

    it('should return em dash for missing optional fields', () => {
      const rowWithNulls = row({
        state: undefined,
        version: undefined,
        createdDate: undefined,
        nature: undefined,
        coverage: undefined,
        subjects: undefined,
        flags: undefined,
      });
      expect(component.getCellValue(rowWithNulls, 'state')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'version')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'created')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'nature')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'coverage')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'subjects')).toBe('—');
      expect(component.getCellValue(rowWithNulls, 'flags')).toBe('—');
    });

    it('should return empty string for unknown columns', () => {
      expect(component.getCellValue(mockRow, 'unknown')).toBe('');
    });
  });

  describe('isQuickFilterSelected', () => {
    it('should return true for selected filter', () => {
      component.selectedQuickFilters.set(new Set(['noFolder']));
      expect(component.isQuickFilterSelected('noFolder')).toBe(true);
    });

    it('should return false for unselected filter', () => {
      component.selectedQuickFilters.set(new Set(['noFolder']));
      expect(component.isQuickFilterSelected('mostRecent')).toBe(false);
    });
  });

  describe('favorites', () => {
    it('should check if document is favorited', () => {
      component.favoriteIds.set(new Set(['doc1']));
      expect(component.isFavorited('doc1')).toBe(true);
      expect(component.isFavorited('doc2')).toBe(false);
    });

    // The add/remove request, its in-flight guard and the click's propagation are the star's own —
    // nxs-favorite-toggle — so the page only keeps its view of the state and reports a failure.
    it('marks a result a favorite once its star confirms it', () => {
      component.favoriteIds.set(new Set());
      component.onFavoriteChanged('doc1', true);
      expect(component.isFavorited('doc1')).toBe(true);
    });

    it('unmarks a result once its star confirms the removal, leaving the others', () => {
      component.favoriteIds.set(new Set(['doc1', 'doc2']));
      component.onFavoriteChanged('doc1', false);
      expect([...component.favoriteIds()]).toEqual(['doc2']);
    });

    it('reports the server’s message when a star’s request fails', () => {
      component.onFavoriteFailed({ error: { message: 'Not allowed' } });
      expect(toast.error).toHaveBeenCalledWith('Not allowed', { duration: 5000 });
    });

    it('falls back to its own message when the server sends none', () => {
      component.onFavoriteFailed(new Error(''));
      expect(toast.error).toHaveBeenCalledWith('Failed to update favorites.', { duration: 5000 });
    });
  });

  describe('download', () => {
    it('should check if type is downloadable', () => {
      expect(component.isDownloadableType('File')).toBe(true);
      expect(component.isDownloadableType('Document')).toBe(true);
      expect(component.isDownloadableType('')).toBe(false);
    });

    it('should not download when id is empty', () => {
      mockDocumentDetailService.fetchBlob.mockClear();
      component.downloadDocument('', 'test.pdf');
      expect(mockDocumentDetailService.fetchBlob).not.toHaveBeenCalled();
    });
  });

  describe('AI search', () => {
    it('should toggle AI search mode on', () => {
      component.aiSearchMode.set(false);
      component.toggleAiSearch();
      expect(component.aiSearchMode()).toBe(true);
    });

    it('should toggle AI search mode off and reset state', () => {
      component.aiSearchMode.set(true);
      component.aiQuery.set('test query');
      component.toggleAiSearch();
      expect(component.aiSearchMode()).toBe(false);
      expect(component.aiQuery()).toBe('');
    });

    it('should update AI query on input', () => {
      component.onAiQueryInput('natural language query');
      expect(component.aiQuery()).toBe('natural language query');
    });

    it('should select AI suggestion', () => {
      mockAiGatewayService.nlToNxql.mockReturnValue(
        of({ nxql: 'SELECT * FROM Document', explanation: 'test' }),
      );
      component.selectAiSuggestion('find all documents');
      expect(component.aiQuery()).toBe('find all documents');
      expect(component.aiSuggestions()).toEqual([]);
    });

    it('should execute AI search with valid query', () => {
      mockAiGatewayService.nlToNxql.mockReturnValue(
        of({ nxql: 'SELECT * FROM Document', explanation: 'Finds all documents' }),
      );
      mockNuxeoApiBase.nxqlSearch.mockReturnValue(of({ entries: [] }));
      component.aiQuery.set('test query');
      component.executeAiSearch();
      expect(mockAiGatewayService.nlToNxql).toHaveBeenCalledWith('test query');
    });

    /**
     * The regression test for a stale NXQL response overwriting a newer one.
     *
     * The standard search path in this component is driven through `switchMap`, so it cancels its
     * predecessor. `runNxqlQuery` subscribes imperatively and did not compare a generation, so a slow
     * first query landing after a fast second one replaced the second's results — the same defect
     * Copilot reported in `TrashComponent.search()`.
     *
     * Verified by reverting the `++this.nxqlGeneration` guard and watching this go red.
     */
    it('ignores an NXQL response superseded by a later query', () => {
      const first = new Subject<{ entries: { uid: string; title: string }[] }>();
      const second = new Subject<{ entries: { uid: string; title: string }[] }>();
      mockNuxeoApiBase.nxqlSearch
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(second.asObservable());

      // Mint generations the way `executeAiSearch` does, one per request.
      component['runNxqlQuery'](
        'SELECT * FROM Document WHERE a',
        ++component['aiRequestGeneration'],
      );
      component['runNxqlQuery'](
        'SELECT * FROM Document WHERE b',
        ++component['aiRequestGeneration'],
      );

      // The later query resolves first, as the faster one.
      second.next({ entries: [{ uid: 'b', title: 'From B' }] });
      second.complete();
      expect(component.aiResults().map((r) => r.id)).toEqual(['b']);

      // The earlier one lands afterwards and must be discarded rather than replacing B.
      first.next({ entries: [{ uid: 'a', title: 'From A' }] });
      first.complete();
      expect(component.aiResults().map((r) => r.id)).toEqual(['b']);
    });

    it('ignores an NXQL failure superseded by a later query', () => {
      const first = new Subject<{ entries: never[] }>();
      const second = new Subject<{ entries: { uid: string; title: string }[] }>();
      mockNuxeoApiBase.nxqlSearch
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(second.asObservable());

      // Mint generations the way `executeAiSearch` does, one per request.
      component['runNxqlQuery'](
        'SELECT * FROM Document WHERE a',
        ++component['aiRequestGeneration'],
      );
      component['runNxqlQuery'](
        'SELECT * FROM Document WHERE b',
        ++component['aiRequestGeneration'],
      );

      second.next({ entries: [{ uid: 'b', title: 'From B' }] });
      second.complete();

      // A stale failure must not put an error banner over the newer query's results.
      first.error(new Error('boom'));
      expect(component.aiError()).toBeNull();
      expect(component.aiResults().map((r) => r.id)).toEqual(['b']);
    });

    /**
     * The generation has to span BOTH async phases, not just the second one.
     *
     * When only `runNxqlQuery` minted a generation, a superseded `nlToNxql` response still wrote
     * `aiGeneratedNxql`/`aiExplanation` and then started a fresh query that minted its own
     * generation — so the stale request won outright, which is the opposite of the intent.
     */
    it('ignores an nlToNxql response superseded by a later AI search', () => {
      const first = new Subject<{ nxql: string; explanation: string }>();
      const second = new Subject<{ nxql: string; explanation: string }>();
      mockAiGatewayService.nlToNxql
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(second.asObservable());
      mockNuxeoApiBase.nxqlSearch.mockReturnValue(of({ entries: [] }));

      component.aiQuery.set('query one');
      component.executeAiSearch();
      component.aiQuery.set('query two');
      component.executeAiSearch();

      second.next({ nxql: 'SELECT * FROM B', explanation: 'from B' });
      second.complete();
      expect(component.aiGeneratedNxql()).toBe('SELECT * FROM B');

      // The earlier translation lands afterwards and must not replace B's, nor run its own query.
      const queriesBefore = mockNuxeoApiBase.nxqlSearch.mock.calls.length;
      first.next({ nxql: 'SELECT * FROM A', explanation: 'from A' });
      first.complete();
      expect(component.aiGeneratedNxql()).toBe('SELECT * FROM B');
      expect(component.aiExplanation()).toBe('from B');
      expect(mockNuxeoApiBase.nxqlSearch.mock.calls).toHaveLength(queriesBefore);
    });

    it('ignores an AI response that arrives after AI mode is switched off', () => {
      const pending = new Subject<{ nxql: string; explanation: string }>();
      mockAiGatewayService.nlToNxql.mockReturnValue(pending.asObservable());

      component.aiSearchMode.set(true);
      component.aiQuery.set('query one');
      component.executeAiSearch();

      // Leaving AI mode must invalidate the in-flight request, or its late response re-enables AI
      // state and overwrites the standard thumbnail batch restored on the way out.
      component.toggleAiSearch();
      expect(component.aiSearchMode()).toBe(false);

      pending.next({ nxql: 'SELECT * FROM Late', explanation: 'late' });
      pending.complete();

      expect(component.aiGeneratedNxql()).toBe('');
      expect(component.aiSearchExecuted()).toBe(false);
    });

    /**
     * A generation guard makes superseded callbacks return early, so whatever they would have cleared
     * on the way out has to be cleared at supersede time instead. Miss that and the page sits behind a
     * spinner with no request behind it. These two cover both supersede paths.
     */
    describe('superseding an AI request releases its loading state', () => {
      it('clears AI loading when the user leaves AI mode mid-request', () => {
        const pending = new Subject<{ entries: never[] }>();
        mockNuxeoApiBase.nxqlSearch.mockReturnValue(pending.asObservable());

        component.aiSearchMode.set(true);
        component['runNxqlQuery']('SELECT * FROM Document', ++component['aiRequestGeneration']);
        expect(component.aiNxqlLoading()).toBe(true);

        component.toggleAiSearch();

        // The pending callbacks will now return at the guard, so leaving AI mode has to release this.
        expect(component.aiNxqlLoading()).toBe(false);
        expect(component.aiLoading()).toBe(false);
      });

      it('clears AI loading when a new AI search supersedes a running NXQL request', () => {
        const pendingNxql = new Subject<{ entries: never[] }>();
        mockNuxeoApiBase.nxqlSearch.mockReturnValue(pendingNxql.asObservable());
        component['runNxqlQuery']('SELECT * FROM Document', ++component['aiRequestGeneration']);
        expect(component.aiNxqlLoading()).toBe(true);

        // A new AI search starts. If its `nlToNxql` phase fails before `runNxqlQuery` runs, nothing
        // else would ever reset the flag.
        mockAiGatewayService.nlToNxql.mockReturnValue(throwError(() => new Error('nl failed')));
        component.aiQuery.set('another query');
        component.executeAiSearch();

        expect(component.aiNxqlLoading()).toBe(false);
      });

      /**
       * The other half, and the reason the two flags are separate.
       *
       * `loading` belongs to the standard search `SearchSession` runs. When `runNxqlQuery` shared it,
       * `supersedeAiRequest` had to clear it — and that clear could land while a *standard* search was
       * still in flight. Every view mode is gated on `!busy()`, so the spinner disappeared and the
       * PREVIOUS results rendered as if they were current.
       */
      it('does not release loading owned by an in-flight standard search', async () => {
        // A standard search is running: the session sets loading on every route/filter change.
        const pending = new Subject<SearchResponseLike>();
        mockSearchService.search.mockReturnValue(pending.asObservable());
        mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'contract' });
        await fixture.whenStable();
        expect(component.loading()).toBe(true);

        // The user exits AI mode, or starts another AI search, while that request is still going.
        component.aiSearchMode.set(true);
        component.toggleAiSearch();

        expect(component.loading()).toBe(true);
        expect(component.busy()).toBe(true);
      });

      it('reports busy while either request is in flight', async () => {
        await fixture.whenStable();
        component.aiNxqlLoading.set(false);
        expect(component.loading()).toBe(false);
        expect(component.busy()).toBe(false);

        component.aiNxqlLoading.set(true);
        expect(component.busy()).toBe(true);

        component.aiNxqlLoading.set(false);
        const pending = new Subject<SearchResponseLike>();
        mockSearchService.search.mockReturnValue(pending.asObservable());
        mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'contract' });
        await fixture.whenStable();
        expect(component.busy()).toBe(true);
      });
    });

    it('should not execute AI search with empty query', () => {
      component.aiQuery.set('');
      component.executeAiSearch();
      expect(mockAiGatewayService.nlToNxql).not.toHaveBeenCalled();
    });

    it('should not execute AI search with whitespace-only query', () => {
      component.aiQuery.set('   ');
      component.executeAiSearch();
      expect(mockAiGatewayService.nlToNxql).not.toHaveBeenCalled();
    });
  });

  describe('grid sorting', () => {
    it('should set grid group by and update route', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigate');
      component.setGridGroupBy('modified');
      expect(component.gridGroupBy()).toBe('modified');
      expect(component.gridSortOrder()).toBe('asc');
      expect(navigateSpy).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: { sortBy: 'dc:modified', sortOrder: 'asc', page: null },
        }),
      );
    });

    it('should set grid sort order', () => {
      const navigateSpy = vi.spyOn(component['router'], 'navigate');
      component.gridGroupBy.set('name');
      component.setGridSortOrder('desc');
      expect(component.gridSortOrder()).toBe('desc');
      expect(navigateSpy).toHaveBeenCalled();
    });

    it('should default to asc for invalid sort direction', () => {
      component.gridGroupBy.set('name');
      component.setGridSortOrder(null);
      expect(component.gridSortOrder()).toBe('desc');
    });
  });

  describe('parseQuickFilters', () => {
    it('should parse comma-separated filter string', () => {
      const result = component['parseQuickFilters']('noFolder,mostRecent');
      expect(result).toEqual(new Set(['noFolder', 'mostRecent']));
    });

    it('should filter out invalid values', () => {
      const result = component['parseQuickFilters']('noFolder,invalid,mostRecent');
      expect(result).toEqual(new Set(['noFolder', 'mostRecent']));
    });

    it('should trim whitespace', () => {
      const result = component['parseQuickFilters']('noFolder , mostRecent ');
      expect(result).toEqual(new Set(['noFolder', 'mostRecent']));
    });

    it('should return empty set for empty string', () => {
      const result = component['parseQuickFilters']('');
      expect(result).toEqual(new Set());
    });
  });

  describe('buildDownloadFileName', () => {
    it('should keep existing extension', () => {
      const result = component['buildDownloadFileName']('test.pdf', 'application/pdf');
      expect(result).toBe('test.pdf');
    });

    it('should add extension from MIME type', () => {
      const result = component['buildDownloadFileName']('document', 'application/pdf');
      expect(result).toBe('document.pdf');
    });

    it('should handle unknown MIME type', () => {
      const result = component['buildDownloadFileName']('file', 'application/unknown');
      expect(result).toBe('file');
    });

    it('should use "document" for empty name', () => {
      const result = component['buildDownloadFileName']('', 'application/pdf');
      expect(result).toBe('document.pdf');
    });

    it('should handle various Office formats', () => {
      expect(
        component['buildDownloadFileName'](
          'doc',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ),
      ).toBe('doc.docx');
      expect(
        component['buildDownloadFileName'](
          'sheet',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ),
      ).toBe('sheet.xlsx');
    });
  });

  describe('computed signals', () => {
    it('should compute resultCount', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: '1' }), row({ id: '2' })]);
      expect(component.resultCount()).toBe(2);
    });

    it('puts the pager back on the last answer’s page, even when that is the page it showed before the move', () => {
      const answer = { pageIndex: 0, itemCount: 50, totalSize: 121, hasNextPage: true };
      component.pager.set(answer);
      expect(component.shownPage()).toBe(0);

      // Next, then a new filter before page 1 came back: the pager says 1, the answer says 0 again.
      component.shownPage.set(1);
      component.pager.set({ ...answer });

      expect(component.shownPage()).toBe(0);
    });

    it('ignores a pager page asked for while a page loads, and takes it once the page has loaded', () => {
      const session = component['session'];
      const resultsState = vi.spyOn(
        component as unknown as { resultsState: () => unknown },
        'resultsState',
      );
      const state = (status: string) => ({
        status,
        items: [],
        aggregations: {},
        totalSize: 50,
        hasNextPage: true,
        error: null,
      });

      resultsState.mockReturnValue(state('loading'));
      component.goToPage(2);
      expect(session.pageIndex()).toBe(0);

      // Control: the same request is taken once the page has loaded.
      resultsState.mockReturnValue(state('loaded'));
      component.goToPage(2);
      expect(session.pageIndex()).toBe(2);
    });

    it('counts the server total for a standard search, and the rows shown for an AI search', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: '1' }), row({ id: '2' })]);
      vi.spyOn(
        component as unknown as { resultsState: () => unknown },
        'resultsState',
      ).mockReturnValue({
        status: 'loaded',
        items: [],
        aggregations: {},
        totalSize: 1772,
        hasNextPage: true,
        error: null,
      });
      // Control: the standard search's total is what the count shows.
      expect(component.totalCount()).toBe(1772);

      component.aiSearchMode.set(true);
      component.aiSearchExecuted.set(true);
      expect(component.totalCount()).toBe(2);
    });

    it('should compute selectedCount', () => {
      mockSelectionService.selectedCount.mockReturnValue(3);
      expect(component.selectedCount()).toBe(3);
    });

    it('should compute isIndeterminate from selection service and displayResults', () => {
      const displaySpy = vi.spyOn(component, 'displayResults');
      displaySpy.mockReturnValue([row({ id: '1' }), row({ id: '2' })]);
      mockSelectionService.isIndeterminate.mockReturnValue(true);

      // Call isIndeterminate which will call displayResults and isIndeterminate
      const result = component.isIndeterminate();
      expect(result).toBe(true);
      expect(mockSelectionService.isIndeterminate).toHaveBeenCalledWith(['1', '2']);
    });
  });
  describe('the results pipeline', () => {
    /**
     * The page hands its URL's quick filters and sort to `SearchSession`, which combines them with
     * the drawer's filters, sends the one request and fans the response out into three places.
     * Driven through the real session rather than by setting `results` directly, because the
     * request-building and the fan-out are the parts that carry risk.
     */
    it('publishes items, aggregations and favourites from one response', async () => {
      const items = [resultItem({ id: 'a', isFavorite: true }), resultItem({ id: 'b' })];
      mockSearchService.search.mockReturnValue(
        of({ items, aggregations: { dc_creator: { buckets: [] } } }),
      );

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect(component.results().map((i) => i.id)).toEqual(['a', 'b']);
      // Aggregations and items are published to the shared service, which the drawer's queue
      // reads; the drawer's counts come from the same response, with no query of its own.
      expect(mockSearchAggregationService.aggregations()).toEqual({
        dc_creator: { buckets: [] },
      });
      expect(mockSearchAggregationService.items().map((i) => i.id)).toEqual(['a', 'b']);
      // Only the favourited item is recorded.
      expect([...component.favoriteIds()]).toEqual(['a']);
      expect(component.loading()).toBe(false);
    });

    it('clears the shared state and reports an error when the query fails', async () => {
      mockSearchAggregationService.aggregations.set({ stale: true });
      mockSearchAggregationService.items.set([resultItem({ id: 'stale' })]);
      mockSearchService.search.mockReturnValue(throwError(() => new Error('500')));

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect(component.error()).toBe('Failed to load search results.');
      expect(component.loading()).toBe(false);
      // Leaving the previous response in the shared signals would show facet counts and rows
      // belonging to a query that failed.
      expect(mockSearchAggregationService.aggregations()).toEqual({});
      expect(mockSearchAggregationService.items()).toEqual([]);
      expect(component.results()).toEqual([]);
    });

    /** The page with its real template, rebuilt so the stubbed one from `beforeEach` is gone. */
    async function renderPage(): Promise<void> {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it('shows a failed search as a failure, not as an empty result set', async () => {
      mockSearchService.search.mockReturnValue(throwError(() => ({ status: 500 })));

      await renderPage();

      const el = fixture.nativeElement as HTMLElement;
      const state = el.querySelector('nxs-error-state');
      expect(state?.getAttribute('data-status')).toBe('500');
      expect(state?.querySelector('.nxs-error-state__heading')?.textContent?.trim()).toBe(
        'Failed to load search results.',
      );
      expect(state?.querySelector('button')?.textContent).toContain('Retry');
      expect(el.querySelector('.results-empty')).toBeNull();
    });

    it('says a forbidden search is forbidden, without Retry', async () => {
      mockSearchService.search.mockReturnValue(throwError(() => ({ status: 403 })));

      await renderPage();

      const state = (fixture.nativeElement as HTMLElement).querySelector('nxs-error-state');
      expect(component.errorStatus()).toBe(403);
      expect(state?.getAttribute('data-status')).toBe('403');
      expect(state?.querySelector('button')).toBeNull();
    });

    it('runs the same search again on Retry, and shows the results it returns', async () => {
      mockSearchService.search.mockReturnValueOnce(throwError(() => ({ status: 500 })));

      await renderPage();
      const calls = mockSearchService.search.mock.calls.length;

      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: 'found' })], aggregations: {} }),
      );
      component.retrySearch();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(mockSearchService.search.mock.calls).toHaveLength(calls + 1);
      expect(mockSearchService.search.mock.calls.at(-1)?.[0]).toEqual(
        mockSearchService.search.mock.calls[calls - 1][0],
      );
      expect(component.error()).toBeNull();
      expect(component.results().map((item) => item.id)).toEqual(['found']);
      expect((fixture.nativeElement as HTMLElement).querySelector('nxs-error-state')).toBeNull();
    });

    it("shows a successful AI search's results over the standard search that failed", async () => {
      mockSearchService.search.mockReturnValue(throwError(() => ({ status: 500 })));
      await renderPage();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('nxs-error-state')).not.toBeNull();

      mockAiGatewayService.nlToNxql.mockReturnValue(
        of({ nxql: 'SELECT * FROM Document', explanation: 'Every document' }),
      );
      mockNuxeoApiBase.nxqlSearch.mockReturnValue(
        of({ entries: [{ uid: 'ai-hit', title: 'Found by AI' }] }),
      );
      component.toggleAiSearch();
      component.aiQuery.set('every document');
      component.executeAiSearch();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.aiSearchExecuted()).toBe(true);
      expect(el.querySelector('nxs-error-state')).toBeNull();
      expect(el.textContent).toContain('Found by AI');

      // The standard results are still the ones that failed, so leaving AI mode shows that again.
      component.toggleAiSearch();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el.querySelector('nxs-error-state')?.getAttribute('data-status')).toBe('500');
    });

    it('sends only the drawer filters that have a value', async () => {
      mockSearchAggregationService.drawerFilters.set({
        q: '  hello  ',
        author: 'alice',
        tag: '',
        nature: '   ',
        size: 'large',
      });
      mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {} }));

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      const request = mockSearchService.search.mock.calls.at(-1)?.[0] ?? {};
      // Trimmed, and empty/whitespace-only filters omitted entirely rather than sent as ''.
      // An empty string is a value the server would filter on.
      expect(request['q']).toBe('hello');
      expect(request['author']).toBe('["alice"]');
      expect(request['size']).toBe('["large"]');
      expect('tag' in request).toBe(false);
      expect('nature' in request).toBe(false);
    });

    it('maps a sortBy query param back to the UI column key', async () => {
      TestBed.resetTestingModule();
      await configure({ sortBy: 'dc:modified', sortOrder: 'desc' });
      mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {} }));

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      // The API field name round-trips to the display key so the sort indicator lands on the
      // right column header.
      expect(component.sortColumn()).toBe('modified');
      expect(component.sortDirection()).toBe('desc');
      // Grid view is kept in step with table view.
      expect(component.gridGroupBy()).toBe('modified');
      expect(component.gridSortOrder()).toBe('desc');
    });

    it('ignores a sortOrder that is neither asc nor desc', async () => {
      TestBed.resetTestingModule();
      await configure({ sortBy: 'dc:title', sortOrder: 'sideways' });
      mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {} }));

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect(component.sortDirection()).toBeNull();
    });

    it('parses quick filters from the query string', async () => {
      TestBed.resetTestingModule();
      await configure({ quickFilters: 'noFolder,mostRecent' });
      mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {} }));

      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect([...component.selectedQuickFilters()].sort()).toEqual(['mostRecent', 'noFolder']);
      const request = mockSearchService.search.mock.calls.at(-1)?.[0] ?? {};
      expect(request['quickFilters']).toBe('noFolder,mostRecent');
    });

    it('sorts the rendered rows by the active column, in both directions', async () => {
      mockSearchService.search.mockReturnValue(
        of({
          items: [
            resultItem({ id: '1', title: 'Beta' }),
            resultItem({ id: '2', title: 'alpha' }),
            resultItem({ id: '3', title: 'Gamma' }),
          ],
          aggregations: {},
        }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.sortColumn.set('name');
      component.sortDirection.set('asc');
      // Comparison is case-insensitive, so 'alpha' sorts before 'Beta'.
      expect(component.sortedResults().map((r) => r.name)).toEqual(['alpha', 'Beta', 'Gamma']);

      component.sortDirection.set('desc');
      expect(component.sortedResults().map((r) => r.name)).toEqual(['Gamma', 'Beta', 'alpha']);
    });

    it('returns rows unsorted when no sort is active', async () => {
      mockSearchService.search.mockReturnValue(
        of({
          items: [resultItem({ id: '1', title: 'Zed' }), resultItem({ id: '2', title: 'Ay' })],
          aggregations: {},
        }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.sortColumn.set(null);
      component.sortDirection.set(null);
      expect(component.sortedResults().map((r) => r.name)).toEqual(['Zed', 'Ay']);
    });

    it('shows AI results instead of query results once an AI search has run', async () => {
      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: 'normal', title: 'Normal' })], aggregations: {} }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect(component.displayResults().map((r) => r.name)).toEqual(['Normal']);

      component.aiSearchMode.set(true);
      component.aiSearchExecuted.set(true);
      component.aiResults.set([resultItem({ id: 'ai', title: 'From AI' })]);

      expect(component.displayResults().map((r) => r.name)).toEqual(['From AI']);
    });
  });

  /**
   * NXSAT-652. A list row's type renders through `nxs.primitives.tag`, so a component registered
   * under the ID replaces it; with nothing registered, `nxs-tag` renders. The grid shows the type
   * as its card's subheading instead, which `grid view` covers. Seen red on purpose by restoring
   * the plain-text type badge.
   */
  describe('the type tag', () => {
    async function renderList(providers: (Provider | EnvironmentProviders)[]): Promise<void> {
      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: 'a', type: 'File' })], aggregations: {} }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true, providers });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      component.setViewMode('list');
      await fixture.whenStable();
      fixture.detectChanges();
      // An unregistered ID is reported unresolved from a promise.
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }

    const override = provideSatoriExtensions({
      components: { [NXS_PRIMITIVE_IDS.tag]: AcmeTagComponent },
    });
    const el = (selector: string): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector(selector);

    it('renders the list row’s type through nxs.primitives.tag', async () => {
      await renderList([override]);

      const tag = el('.simple-list-type .acme-tag');
      expect(tag?.textContent?.trim()).toBe('File');
      expect(tag?.dataset['color']).toBe('gray');
      expect(el('.simple-list-type')?.getAttribute('title')).toBe('File');
    });

    it('falls back to nxs-tag when nothing is registered under the ID', async () => {
      await renderList([]);

      expect(el('.simple-list-type nxs-tag')?.textContent?.trim()).toBe('File');
      expect(el('.simple-list-type .acme-tag')).toBeNull();
    });
  });

  describe('design-guide result presentation', () => {
    async function renderResults(): Promise<HTMLElement> {
      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'NEV' });
      mockSearchService.search.mockReturnValue(
        of({
          items: [
            resultItem({
              title: 'NEV report',
              path: '/workspaces/<img src=x>/NEV',
              description: '<script>literal description</script>',
            }),
          ],
          aggregations: {},
        }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('keeps the result summary on the applied query until the draft is submitted', async () => {
      const element = await renderResults();
      const summary = () => element.querySelector('.results-count')?.textContent;
      expect(summary()).toContain('1 result found for “NEV”');
      component.keywordDraft.set('new draft');
      fixture.detectChanges();
      expect(summary()).toContain('“NEV”');
      expect(summary()).not.toContain('new draft');
      component.applyKeywords();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(summary()).toContain('“new draft”');
    });

    it('renders the existing path as text and preserves document activation', async () => {
      const element = await renderResults();
      const path = element.querySelector('.row-path');
      // The prototype's path line: segments joined by "›", the full path on hover.
      expect(path?.textContent).toBe('workspaces › <img src=x> › NEV');
      expect(path?.getAttribute('title')).toBe('/workspaces/<img src=x>/NEV');
      expect(path?.querySelector('img')).toBeNull();
      expect(element.querySelector('.row-description')?.textContent?.trim()).toBe(
        '<script>literal description</script>',
      );
      expect(element.querySelector('.row-description script')).toBeNull();
      const open = vi.spyOn(component, 'openDocument').mockImplementation(() => undefined);
      element.querySelector<HTMLButtonElement>('.row-name-text')?.click();
      expect(open).toHaveBeenCalledWith('doc1');
    });
  });

  describe('prototype results list', () => {
    const rows = [
      resultItem({ id: 'a', title: 'Alpha report', sizeInBytes: 1536, path: '/ws/a' }),
      resultItem({ id: 'b', title: 'Beta report', sizeInBytes: 2 * 1024 * 1024 }),
      resultItem({ id: 'c', title: 'Gamma' }),
    ];

    async function renderList(totalSize = 120): Promise<HTMLElement> {
      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
      mockSearchService.search.mockReturnValue(
        of({ items: rows, aggregations: {}, totalSize, hasNextPage: totalSize > rows.length }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    // The real service's count is a signal; a signal here lets the component's computed state follow it.
    const selected = signal(0);
    beforeEach(() => {
      selected.set(0);
      mockSelectionService.selectedCount.mockImplementation(() => selected());
    });

    const listRows = (element: HTMLElement) =>
      Array.from(element.querySelectorAll<HTMLElement>('.result-list .list-row'));

    function key(target: HTMLElement, name: string): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    }

    /** The page as a user opens it: on a bare URL, with nothing applied and nothing run yet. */
    async function openBare(): Promise<HTMLElement> {
      mockSearchAggregationService.drawerFilters.set({});
      mockSearchAggregationService.keywordRequest.set(null);
      mockSearchService.search.mockClear();
      mockSearchService.search.mockReturnValue(
        of({ items: rows, aggregations: {}, totalSize: 3, hasNextPage: false }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = TestBed.createComponent(SearchComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('opens empty, asking only for the filter options, until the user runs the search', async () => {
      const element = await openBare();
      expect(component.notSearched()).toBe(true);
      // One result a page, for the aggregates the filter menus list; the answer's rows are not shown.
      expect(mockSearchService.search).toHaveBeenCalledTimes(1);
      expect(mockSearchService.search).toHaveBeenLastCalledWith(
        expect.objectContaining({ pageIndex: 0, pageSize: 1 }),
      );
      expect(listRows(element)).toHaveLength(0);
      expect(element.querySelector('.search-not-searched h2')?.textContent?.trim()).toBe(
        'Enter a keyword and apply filters to show search results.',
      );
      expect(element.querySelector('.search-not-searched')?.getAttribute('role')).toBe('status');
      expect(element.querySelector('.result-table')).toBeNull();
      expect(element.querySelector('.results-count')).toBeNull();
      expect(element.querySelector('nxs-pager')).toBeNull();

      // Search from the header with no keyword runs on the filters alone.
      mockSearchAggregationService.keywordRequest.set({ term: '' });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(mockSearchService.search).toHaveBeenCalledTimes(2);
      expect(mockSearchService.search).toHaveBeenLastCalledWith(
        expect.objectContaining({ pageSize: 50 }),
      );
      expect(component.notSearched()).toBe(false);
      expect(element.querySelector('.search-not-searched')).toBeNull();
      expect(listRows(element)).toHaveLength(3);
    });

    it('searches straight away when it opens with something to search for', async () => {
      mockSearchService.search.mockClear();
      await renderList();
      expect(component.notSearched()).toBe(false);
      expect(mockSearchService.search).toHaveBeenCalled();

      // Applied keywords alone are enough, without the test helper starting the search.
      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = TestBed.createComponent(SearchComponent);
      await fixture.whenStable();
      expect(fixture.componentInstance.notSearched()).toBe(false);

      // So is a URL that names criteria.
      mockSearchAggregationService.drawerFilters.set({});
      TestBed.resetTestingModule();
      await configure({ quickFilters: 'noFolder' }, { rendered: true });
      fixture = TestBed.createComponent(SearchComponent);
      await fixture.whenStable();
      expect(fixture.componentInstance.notSearched()).toBe(false);
    });

    it('returns to the empty start on the header Clear, keeping the filters', async () => {
      const element = await renderList();
      expect(listRows(element).length).toBeGreaterThan(0);
      mockSearchService.search.mockClear();
      mockSearchAggregationService.keywordRequest.set({ term: '', clear: true });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.notSearched()).toBe(true);
      expect(element.querySelector('.search-not-searched')).not.toBeNull();
      expect(listRows(element)).toHaveLength(0);
      // Only the filter options are asked for again.
      expect(mockSearchService.search).toHaveBeenCalledTimes(1);
      expect(mockSearchService.search).toHaveBeenLastCalledWith(
        expect.objectContaining({ pageIndex: 0, pageSize: 1 }),
      );
    });

    describe('Save Search button (NXSAT-887, the prototype’s rule)', () => {
      function saveButton(element: HTMLElement): HTMLButtonElement {
        return element.querySelectorAll<HTMLButtonElement>('.search-workspace__actions button')[0];
      }

      it('is off with nothing to save: no keyword and no filter', async () => {
        const element = await openBare();
        expect(component.canSaveSearch()).toBe(false);
        expect(saveButton(element).disabled).toBe(true);
      });

      it('is on as soon as a filter is set', async () => {
        const element = await openBare();
        mockSearchAggregationService.drawerFilters.set({ nature: 'invoice' });
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);
      });

      it('stays off for Most Recent or Validated alone, which a saved search does not keep', async () => {
        const element = await openBare();
        component.selectedQuickFilters.set(new Set(['onlyValidated', 'mostRecent']));
        fixture.detectChanges();
        expect(component.canReset()).toBe(true);
        expect(component.canSaveSearch()).toBe(false);
        expect(saveButton(element).disabled).toBe(true);
      });

      it('is on for No containers, which a saved search keeps', async () => {
        const element = await openBare();
        mockSearchAggregationService.drawerFilters.set({ filesOnly: 'true' });
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);
      });

      it('is on for a keyword alone', async () => {
        const element = await openBare();
        mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);
      });

      it('stays on while the search loads, and when it fails: what is saved is the criteria', async () => {
        const element = await openBare();
        const pending = new Subject<SearchResponseLike>();
        mockSearchService.search.mockReturnValue(pending);
        mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
        mockSearchAggregationService.keywordRequest.set({ term: 'report' });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);

        pending.error(new Error('boom'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);
      });

      it('goes off again once Reset has cleared every criterion', async () => {
        const element = await openBare();
        mockSearchAggregationService.drawerFilters.set({ nature: 'invoice' });
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(false);

        component.resetSearch();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(saveButton(element).disabled).toBe(true);
      });
    });

    it('shows the server’s content snippet as an italic line with the keyword marked', async () => {
      rows[0] = {
        ...rows[0],
        snippet: [
          { text: 'the quarterly ', matched: false },
          { text: 'report', matched: true },
          { text: ' is attached', matched: false },
        ],
      };
      try {
        const element = await renderList();
        const snippet = listRows(element)[0].querySelector('.row-snippet');
        expect(snippet?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
          '… the quarterly report is attached …',
        );
        expect(snippet?.querySelector('mark')?.textContent).toBe('report');
        expect(listRows(element)[1].querySelector('.row-snippet')).toBeNull();
      } finally {
        rows[0] = { ...rows[0], snippet: undefined };
      }
    });

    it('keeps only the name column at phone width, as the prototype does under 720px', async () => {
      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
      mockSearchService.search.mockReturnValue(
        of({ items: rows, aggregations: {}, totalSize: 3, hasNextPage: false }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      vi.spyOn(TestBed.inject(BreakpointObserver), 'observe').mockReturnValue(
        of({ matches: true, breakpoints: {} }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      expect(component.shownColumns().map((c) => c.key)).toEqual(['name']);
      expect(component.visibleColumns().map((c) => c.key)).toEqual(['name', 'size', 'modified']);
      expect(component.gridTemplate()).toBe('64px minmax(0, 1fr) 40px');
      expect(listRows(element)[0].querySelector('.list-meta')).toBeNull();
      // Even with Label unticked in the picker, the name stays: it is the row's label and Open.
      component.applyColumns(['size', 'modified']);
      fixture.detectChanges();
      expect(component.shownColumns().map((c) => c.key)).toEqual(['name']);
      expect(listRows(element)[0].querySelector('.row-name-text')).not.toBeNull();
    });

    it('opens the scope menu from the header checkbox without checking it', async () => {
      const element = await renderList();
      const box = element.querySelector<HTMLInputElement>('.list-header mat-checkbox input');
      box?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(box?.checked).toBe(false);
      expect(mockSelectionService.selectAll).not.toHaveBeenCalled();
      const items = Array.from(document.querySelectorAll('.mat-mdc-menu-panel [mat-menu-item]'));
      expect(
        items.map((item) => item.querySelector('.scope-option > span')?.textContent?.trim()),
      ).toEqual(['Select this page', 'Select all results']);
      expect(document.activeElement).toBe(items[0]);
    });

    it('formats sizes and paths the way the prototype shows them', () => {
      expect(formatResultSize(undefined)).toBe('');
      expect(formatResultSize(Number.NaN)).toBe('');
      expect(formatResultSize(-1)).toBe('');
      expect(formatResultPath(undefined)).toBe('');
      expect(formatResultSize(512)).toBe('512 B');
      expect(formatResultSize(1536)).toBe('1.5 KB');
      expect(formatResultSize(2 * 1024 * 1024)).toBe('2.0 MB');
      expect(formatResultPath('/default-domain/workspaces/Sites')).toBe(
        'default-domain › workspaces › Sites',
      );
      const long = formatResultPath(
        '/' + Array.from({ length: 12 }, (_, i) => `folder${i}`).join('/'),
      );
      expect(long.startsWith('…')).toBe(true);
      expect(long.endsWith('folder11')).toBe(true);
      expect(long.length).toBe(55);
    });

    it('shows Label, Size and Modified as a table with a size per row', async () => {
      const element = await renderList();
      expect(element.querySelector('.result-table')?.getAttribute('role')).toBe('table');
      const headers = Array.from(
        element.querySelectorAll('.list-header [role="columnheader"]'),
      ).map((cell) => cell.textContent?.trim());
      expect(headers.slice(1, 4)).toEqual(['Label', 'Size', 'Modified']);
      const first = listRows(element)[0];
      expect(first.getAttribute('tabindex')).toBe('0');
      expect(
        Array.from(first.querySelectorAll('.list-meta')).map((c) => c.textContent?.trim()),
      ).toEqual(['1.5 KB', '2026-08-24']);
      // A type icon, not a thumbnail, beside the label.
      expect(first.querySelector('nxs-thumbnail')).toBeNull();
      expect(first.querySelector('.row-icon')).not.toBeNull();
    });

    it('makes a clicked row active without opening it; Escape and a blank click end it', async () => {
      const element = await renderList();
      const open = vi.spyOn(component, 'openDocument').mockImplementation(() => undefined);
      const [first, second] = listRows(element);
      first.querySelector<HTMLElement>('.list-meta')?.click();
      fixture.detectChanges();
      expect(open).not.toHaveBeenCalled();
      expect(first.classList).toContain('active');
      expect(document.activeElement).toBe(first);

      // Focus moving to another row carries the active row with it.
      second.focus();
      fixture.detectChanges();
      expect(second.classList).toContain('active');
      expect(first.classList).not.toContain('active');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(element.querySelector('.list-row.active')).toBeNull();

      first.click();
      fixture.detectChanges();
      expect(first.classList).toContain('active');
      element.querySelector<HTMLElement>('.results-page')?.click();
      fixture.detectChanges();
      expect(element.querySelector('.list-row.active')).toBeNull();
    });

    it('opens the document only from its name', async () => {
      const element = await renderList();
      const open = vi.spyOn(component, 'openDocument').mockImplementation(() => undefined);
      listRows(element)[1].querySelector<HTMLButtonElement>('.row-name-text')?.click();
      expect(open).toHaveBeenCalledWith('b');
    });

    it('shows no active row while results are checked', async () => {
      const element = await renderList();
      listRows(element)[0].click();
      fixture.detectChanges();
      expect(element.querySelector('.list-row.active')).not.toBeNull();
      selected.set(1);
      fixture.detectChanges();
      expect(element.querySelector('.list-row.active')).toBeNull();
      // Clearing the selection does not bring the old active row back.
      selected.set(0);
      fixture.detectChanges();
      expect(element.querySelector('.list-row.active')).toBeNull();
    });

    it('moves between rows with the arrow keys, Home and End', async () => {
      const element = await renderList();
      const all = listRows(element);
      all[0].focus();
      expect(key(all[0], 'ArrowDown').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(all[1]);
      key(all[1], 'End');
      expect(document.activeElement).toBe(all[2]);
      key(all[2], 'Home');
      expect(document.activeElement).toBe(all[0]);
      key(all[0], 'ArrowUp');
      expect(document.activeElement).toBe(all[0]);

      // From a checkbox, the neighbouring row's checkbox; from a name, the neighbouring name.
      const box = all[0].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      box.focus();
      key(box, 'ArrowDown');
      expect(document.activeElement).toBe(all[1].querySelector('input[type="checkbox"]'));
      const name = all[1].querySelector<HTMLElement>('.row-name-text')!;
      name.focus();
      key(name, 'ArrowDown');
      expect(document.activeElement).toBe(all[2].querySelector('.row-name-text'));
    });

    it('toggles a row with Space and opens it with Enter', async () => {
      const element = await renderList();
      const open = vi.spyOn(component, 'openDocument').mockImplementation(() => undefined);
      const row = listRows(element)[1];
      row.focus();
      expect(key(row, ' ').defaultPrevented).toBe(true);
      expect(mockSelectionService.toggle).toHaveBeenCalledWith('b', 'Beta report');
      key(row, 'Enter');
      expect(open).toHaveBeenCalledWith('b');

      // Other keys are left alone, on the row and on its controls.
      open.mockClear();
      mockSelectionService.toggle.mockClear();
      expect(key(row, 'x').defaultPrevented).toBe(false);
      const name = row.querySelector<HTMLElement>('.row-name-text')!;
      expect(key(name, ' ').defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
      expect(mockSelectionService.toggle).not.toHaveBeenCalled();
      // Escape with no active row changes nothing.
      component.onDocumentEscape();
      expect(component.activeRowId()).toBeNull();
    });

    it('says what was found across pages, and what is selected', async () => {
      const element = await renderList();
      const summary = () => element.querySelector('.results-count')?.textContent?.trim();
      expect(summary()).toBe(
        '120 results found for “report”, across 3 pages. Click a result or select results to see actions.',
      );
      expect(element.querySelector('.results-clear')).toBeNull();

      selected.set(3);
      mockSelectionService.isSelected.mockReturnValue(true);
      component.selectPage();
      fixture.detectChanges();
      expect(summary()).toBe('3 results selected on this page (Page 1 of 3).');
      expect(element.querySelector('.results-clear')).not.toBeNull();

      component.selectionScope.set('all');
      selected.set(120);
      fixture.detectChanges();
      expect(summary()).toBe('All 120 results selected across 3 pages.');

      selected.set(1);
      component.toggleSelection('a');
      fixture.detectChanges();
      expect(summary()).toBe('1 result selected.');
    });

    it('drops the page count and the hint for a single page and for no results', async () => {
      let element = await renderList(3);
      expect(element.querySelector('.results-count')?.textContent?.trim()).toBe(
        '3 results found for “report”. Click a result or select results to see actions.',
      );
      mockSearchService.search.mockReturnValue(of({ items: [], aggregations: {}, totalSize: 0 }));
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      await fixture.whenStable();
      fixture.detectChanges();
      element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('.results-count')?.textContent?.trim()).toBe(
        '0 results found for “report”.',
      );
      expect(element.querySelector('.results-empty')?.textContent?.trim()).toBe(
        'No results match your keywords and filters. Try fewer keywords or reset the filters.',
      );
      expect(element.querySelector('.skip-link')).toBeNull();
      // Only the message, as in the prototype: no empty table and no pager.
      expect(element.querySelector<HTMLElement>('.result-table')?.hidden).toBe(true);
      expect(element.querySelector('nxs-pager')).toBeNull();
      // With no pager there is nowhere to skip to, and nothing breaks.
      expect(() => fixture.componentInstance.skipToPagination()).not.toThrow();

      // A selection kept from an earlier search: clearing it must not aim focus at the checkbox
      // of the hidden table, which cannot take it.
      selected.set(1);
      fixture.detectChanges();
      element.querySelector<HTMLButtonElement>('.results-clear')?.click();
      expect(document.activeElement).toBe(element.querySelector('.results-count'));
    });

    it('drops page totals it cannot know when the server reports no total', async () => {
      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'report' });
      mockSearchService.search.mockReturnValue(
        of({ items: rows, aggregations: {}, totalSize: -1, hasNextPage: true }),
      );
      TestBed.resetTestingModule();
      await configure({}, { rendered: true });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const summary = () => element.querySelector('.results-count')?.textContent?.trim();

      expect(component.pageCount()).toBeNull();
      expect(summary()).not.toContain('across');
      expect(component.scopePageMeta()).toBe('3 results · Page 1');
      expect(component.scopeAllMeta()).toBe('Every page');

      mockSelectionService.isSelected.mockReturnValue(true);
      selected.set(3);
      component.selectPage();
      fixture.detectChanges();
      expect(summary()).toBe('3 results selected on this page (Page 1).');
      component.selectionScope.set('all');
      selected.set(500);
      fixture.detectChanges();
      expect(summary()).toBe('All 500 results selected.');
    });

    it('forgets "all results" when the search changes, as the selection no longer matches it', async () => {
      const element = await renderList();
      const summary = () => element.querySelector('.results-count')?.textContent?.trim();
      selected.set(120);
      component.selectionScope.set('all');
      fixture.detectChanges();
      expect(summary()).toBe('All 120 results selected across 3 pages.');

      // Paging and sorting keep it: the same results, another view of them.
      component.goToPage(1);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.selectionScope()).toBe('all');

      component.keywordDraft.set('other');
      component.applyKeywords();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.selectionScope()).toBeNull();
      expect(summary()).toBe('120 results selected.');
    });

    it('offers this page or every result, with their counts, from the scope menu', async () => {
      const element = await renderList();
      element.querySelector<HTMLButtonElement>('.scope-toggle')?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      const meta = Array.from(document.querySelectorAll('.scope-meta')).map((m) =>
        m.textContent?.trim(),
      );
      expect(meta).toEqual(['3 results · Page 1 of 3', '120 results · All 3 pages']);
      expect(document.querySelector('.scope-note')?.textContent?.trim()).toBe(
        'The checkbox selects this page only.',
      );
    });

    it('checks a focused checkbox with Enter, as Space does', async () => {
      const element = await renderList();
      const box = listRows(element)[2].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      box.focus();
      expect(key(box, 'Enter').defaultPrevented).toBe(true);
      expect(mockSelectionService.toggle).toHaveBeenCalledWith('c', 'Gamma');
    });

    it('leaves arrow keys to an open control inside a row, and checkbox clicks to the checkbox', async () => {
      const element = await renderList();
      const row = listRows(element)[0];
      const inner = document.createElement('mat-select');
      row.appendChild(inner);
      const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
      Object.defineProperty(arrow, 'currentTarget', { value: row });
      Object.defineProperty(arrow, 'target', { value: inner });
      component.onRowKeydown(arrow, 'a');
      expect(arrow.defaultPrevented).toBe(false);

      const box = row.querySelector('mat-checkbox')!;
      component.activateRow('a', { target: box, currentTarget: row } as unknown as Event);
      expect(component.activeRowId()).toBeNull();
    });

    it('keeps the active row while a menu or dialog holds Escape, and for clicks on controls', async () => {
      const element = await renderList();
      listRows(element)[0].click();
      fixture.detectChanges();
      const backdrop = document.createElement('div');
      backdrop.className = 'cdk-overlay-backdrop';
      document.body.appendChild(backdrop);
      try {
        component.onDocumentEscape();
        expect(component.activeRowId()).toBe('a');
      } finally {
        backdrop.remove();
      }
      component.onDocumentClick({
        target: element.querySelector('.scope-toggle'),
      } as unknown as Event);
      component.onDocumentClick({ target: document.createElement('div') } as unknown as Event);
      expect(component.activeRowId()).toBe('a');
    });

    it('drops the active row when it leaves the results', async () => {
      const element = await renderList();
      listRows(element)[0].click();
      fixture.detectChanges();
      expect(component.activeRowId()).toBe('a');
      // Results that no longer include it: an AI search's own rows replace the list.
      component.aiResults.set([resultItem({ id: 'z', title: 'Zeta' })]);
      component.aiSearchMode.set(true);
      component.aiSearchExecuted.set(true);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.activeRowId()).toBeNull();
    });

    it('says how many results are checked when they were picked one by one', async () => {
      const element = await renderList();
      selected.set(2);
      fixture.detectChanges();
      expect(element.querySelector('.results-count')?.textContent?.trim()).toBe(
        '2 results selected.',
      );
    });

    it('offers Clear selection while Select all loads, and keeps focus on the page after it', async () => {
      const element = await renderList();
      component.selectingAll.set(true);
      fixture.detectChanges();
      const clear = element.querySelector<HTMLButtonElement>('.results-clear');
      expect(clear).not.toBeNull();
      const cancelled = vi.spyOn(component, 'clearSelection');
      clear?.click();
      component.selectingAll.set(false);
      fixture.detectChanges();
      expect(cancelled).toHaveBeenCalled();
      expect(element.querySelector('.results-clear')).toBeNull();
      expect(document.activeElement).toBe(element.querySelector('.list-header mat-checkbox input'));

      // In the grid view, with no header checkbox, focus goes to the line above the list.
      component.setViewMode('grid');
      selected.set(1);
      fixture.detectChanges();
      element.querySelector<HTMLButtonElement>('.results-clear')?.click();
      expect(document.activeElement).toBe(element.querySelector('.results-count'));
    });

    it('skips from before the rows straight to the pager', async () => {
      const element = await renderList();
      const skip = element.querySelector<HTMLButtonElement>('.skip-link');
      expect(skip?.textContent?.trim()).toBe('Skip to pagination');
      skip?.click();
      expect(element.querySelector('nxs-pager')?.contains(document.activeElement)).toBe(true);
    });
  });

  describe('exportCsv', () => {
    it('writes a header row plus one row per result, and revokes the blob URL', async () => {
      mockSearchService.search.mockReturnValue(
        of({
          items: [resultItem({ id: '1', title: 'Report', type: 'File' })],
          aggregations: {},
        }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.exportCsv();

      if (!lastBlob) throw new Error('exportCsv created no Blob');
      expect(lastBlob.type).toContain('text/csv');
      const lines = (await lastBlob.text()).split('\r\n');
      expect(lines[0]).toContain('"Title"');
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain('"Report"');
      // The object URL must be released; an export that leaks one per click is a slow leak in
      // a screen users export from repeatedly.
      expect(revoked).toEqual(created);
    });

    it('doubles embedded quotes so a title cannot break out of its CSV field', async () => {
      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: '1', title: 'He said "hi"' })], aggregations: {} }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.exportCsv();

      // RFC 4180 escaping. Without it a quote in a document title corrupts every following
      // column of that row.
      if (!lastBlob) throw new Error('exportCsv created no Blob');
      expect(await lastBlob.text()).toContain('"He said ""hi"""');
    });

    it('writes the optional columns that are absent as empty cells, not a dash', async () => {
      mockSearchService.search.mockReturnValue(
        of({
          items: [resultItem({ id: '1', state: undefined, version: undefined, flags: undefined })],
          aggregations: {},
        }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.exportCsv();

      if (!lastBlob) throw new Error('exportCsv created no Blob');
      const text = await lastBlob.text();
      // The "—" this wrote used to reach Excel as `â€”`, for want of a UTF-8 marker.
      expect(text).not.toContain('—');
      const [header, row] = text.split('\r\n').map((line) => line.slice(1, -1).split('","'));
      for (const column of ['State', 'Version', 'Flags']) {
        expect(row?.[header?.indexOf(column) ?? -1]).toBe('');
      }
    });

    it('starts the file with the UTF-8 byte order mark so Excel reads accents and dashes', async () => {
      mockSearchService.search.mockReturnValue(
        of({ items: [resultItem({ id: '1', title: 'Café' })], aggregations: {} }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.exportCsv();

      if (!lastBlob) throw new Error('exportCsv created no Blob');
      const bytes = new Uint8Array(await lastBlob.arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(await lastBlob.text()).toContain('"Café"');
    });

    it('writes a title that would run as a spreadsheet formula as plain text', async () => {
      mockSearchService.search.mockReturnValue(
        of({
          items: [resultItem({ id: '1', title: '=HYPERLINK("http://x","y")' })],
          aggregations: {},
        }),
      );
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      await fixture.whenStable();

      component.exportCsv();

      if (!lastBlob) throw new Error('exportCsv created no Blob');
      expect(await lastBlob.text()).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    });
  });

  describe('registered search filters', () => {
    async function renderFilters(
      providers: (Provider | EnvironmentProviders)[] = [],
    ): Promise<void> {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true, providers });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      await fixture.whenStable();
    }

    it.each(['eager', 'lazy'])(
      'renders a %s customer filter replacement without an inline input',
      async (kind) => {
        await renderFilters([
          provideSatoriExtensions({
            components: { 'app.sidebar.searchFilters': SearchFiltersDrawerComponent },
          }),
          provideSatoriExtensions({
            components: {
              'app.sidebar.searchFilters':
                kind === 'lazy'
                  ? () => Promise.resolve(AcmeSearchFiltersComponent)
                  : AcmeSearchFiltersComponent,
            },
          }),
        ]);
        const filters = fixture.nativeElement.querySelector(
          '#search-advanced-filters',
        ) as HTMLElement;
        expect(filters.querySelectorAll('.acme-search-filters')).toHaveLength(1);
        expect(filters.querySelector('lib-search-filters-drawer')).toBeNull();
      },
    );

    it('passes inline presentation to the registered packaged filters', async () => {
      await renderFilters([
        provideSatoriExtensions({
          components: { 'app.sidebar.searchFilters': SearchFiltersDrawerComponent },
        }),
      ]);
      const filters = fixture.debugElement.queryAll(By.directive(SearchFiltersDrawerComponent));
      expect(filters).toHaveLength(1);
      expect(filters[0].componentInstance.inline()).toBe(true);
    });

    it('keeps the packaged inline filters when no filter component is registered', async () => {
      await renderFilters();
      const filters = fixture.debugElement.queryAll(By.directive(SearchFiltersDrawerComponent));
      expect(filters).toHaveLength(1);
      expect(filters[0].componentInstance.inline()).toBe(true);
    });
  });

  describe('saved searches', () => {
    beforeEach(() => {
      mockSearchAggregationService.selectedSavedSearchId.set('');
      mockSearchAggregationService.selectedSavedSearchTitle.set('');
      mockSearchService.saveSavedSearch.mockReturnValue(of({ id: 'ss-1' }));
      mockSearchService.updateSavedSearch.mockReturnValue(of({ id: 'ss-1' }));
      mockSearchService.setSavedSearchDescription.mockReturnValue(of({}));
    });

    /** What the dialog was opened with. */
    function dialogData(): Record<string, unknown> {
      return (mockDialog.open.mock.calls.at(-1)?.[1] as { data: Record<string, unknown> }).data;
    }

    it('saves a new search under the entered name, in the parameters default_search reads', () => {
      mockDialog.open.mockReturnValue({
        afterClosed: () => of({ action: 'create', name: 'My Search', description: '' }),
      });
      mockSearchService.saveSavedSearch.mockReturnValue(of({ id: 'ss-9', title: 'My Search' }));
      mockSearchAggregationService.drawerFilters.set({
        ecm_fulltext: 'contract',
        subjects: 'art,art/cinema',
        size: 'tiny',
      });

      component.onSaveSearch();

      expect(dialogData()).toEqual({
        keyword: 'contract',
        filterCount: 2,
        existingNames: ['My filters'],
      });
      // Under the page provider's own parameter names:
      // `subjects` and `size` are refused by the server, which maps them onto document fields.
      expect(mockSearchService.saveSavedSearch).toHaveBeenCalledWith({
        title: 'My Search',
        pageProviderName: 'default_search',
        params: {
          ...EMPTY_SAVED_PARAMS,
          ecm_fulltext: 'contract',
          dc_subjects_agg: '["art","art/cinema"]',
          common_size_agg: '["tiny"]',
        },
      });
      expect(mockSearchAggregationService.selectedSavedSearchId()).toBe('ss-9');
      expect(mockSearchAggregationService.selectedSavedSearchTitle()).toBe('My Search');
      expect(mockSearchAggregationService.markSavedSearchDirty).toHaveBeenCalled();
      expect(toast.show).toHaveBeenCalledWith(
        'Saved “My Search”. It is in the navigation under Saved searches.',
      );
    });

    it('does not save when the dialog is dismissed', () => {
      mockDialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
      component.onSaveSearch();
      expect(mockSearchService.saveSavedSearch).not.toHaveBeenCalled();
      expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
    });

    it('stores the description after the save', () => {
      mockDialog.open.mockReturnValue({
        afterClosed: () => of({ action: 'create', name: 'Q3', description: 'Quarterly' }),
      });

      component.onSaveSearch();

      expect(mockSearchService.setSavedSearchDescription).toHaveBeenCalledWith('ss-1', 'Quarterly');
    });

    it('reports a failed read of the existing names instead of saving with none to check against', () => {
      mockSearchService.fetchSavedSearches.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      mockDialog.open.mockClear();

      component.onSaveSearch();

      // Not `getSavedSearches`' `[]`: a dialog opened over an empty list would let a duplicate through.
      expect(mockDialog.open).not.toHaveBeenCalled();
      expect(mockSearchService.saveSavedSearch).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('Failed to save search.', { duration: 5000 });
    });

    it('says so when the search saved but its description did not', () => {
      mockDialog.open.mockReturnValue({
        afterClosed: () => of({ action: 'create', name: 'Q3', description: 'Quarterly' }),
      });
      mockSearchService.setSavedSearchDescription.mockReturnValue(
        throwError(() => ({ status: 403 })),
      );

      component.onSaveSearch();

      expect(toast.show).toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(
        '“Q3” was saved, but its description could not be saved.',
        { duration: 5000 },
      );
    });

    it('reports a failed save and opens nothing', () => {
      mockDialog.open.mockReturnValue({
        afterClosed: () => of({ action: 'create', name: 'Name', description: '' }),
      });
      mockSearchService.saveSavedSearch.mockReturnValue(throwError(() => ({ status: 500 })));

      component.onSaveSearch();

      expect(mockSearchAggregationService.selectedSavedSearchId()).toBe('');
      expect(toast.error).toHaveBeenCalledWith('Failed to save search.', { duration: 5000 });
    });

    describe('with a saved search open', () => {
      beforeEach(() => {
        mockSearchService.fetchSavedSearches.mockReturnValue(
          of([
            { id: 'ss-1', title: 'Mine', description: 'Old notes' },
            { id: 'ss-2', title: 'Other' },
          ]),
        );
        mockSearchAggregationService.selectedSavedSearchId.set('ss-1');
        mockSearchAggregationService.selectedSavedSearchTitle.set('Mine');
        mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'invoice' });
      });

      it('offers Update saved search, starting from its name and description', () => {
        mockDialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
        component.onSaveSearch();
        expect(dialogData()).toEqual({
          mode: 'update',
          keyword: 'invoice',
          filterCount: 0,
          existingNames: ['Mine', 'Other'],
          currentName: 'Mine',
          currentDescription: 'Old notes',
        });
      });

      it('updates its filters and name, and its description only when it changed', () => {
        mockDialog.open.mockReturnValue({
          afterClosed: () => of({ action: 'update', name: 'Mine 2', description: 'Old notes' }),
        });

        component.onSaveSearch();

        expect(mockSearchService.updateSavedSearch).toHaveBeenCalledWith('ss-1', {
          title: 'Mine 2',
          params: { ...EMPTY_SAVED_PARAMS, ecm_fulltext: 'invoice' },
          pageProviderName: 'default_search',
        });
        expect(mockSearchService.setSavedSearchDescription).not.toHaveBeenCalled();
        expect(mockSearchService.saveSavedSearch).not.toHaveBeenCalled();
        expect(mockSearchAggregationService.selectedSavedSearchTitle()).toBe('Mine 2');
        expect(mockSearchAggregationService.markSavedSearchDirty).toHaveBeenCalled();
        expect(toast.show).toHaveBeenCalledWith('Updated “Mine 2”.');
      });

      it('writes a changed description after the update', () => {
        mockDialog.open.mockReturnValue({
          afterClosed: () => of({ action: 'update', name: 'Mine', description: 'New notes' }),
        });
        component.onSaveSearch();
        expect(mockSearchService.setSavedSearchDescription).toHaveBeenCalledWith(
          'ss-1',
          'New notes',
        );
      });

      it('keeps the open search and saves another on Save as new', () => {
        mockDialog.open.mockReturnValue({
          afterClosed: () => of({ action: 'create', name: 'Copy', description: '' }),
        });
        mockSearchService.saveSavedSearch.mockReturnValue(of({ id: 'ss-3', title: 'Copy' }));

        component.onSaveSearch();

        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
        expect(mockSearchService.saveSavedSearch).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Copy' }),
        );
        expect(mockSearchAggregationService.selectedSavedSearchId()).toBe('ss-3');
      });

      it('offers only Save as new for a search the user may not change, or whose permission is unknown', () => {
        mockSearchService.canEditSavedSearch.mockReturnValue(of(false));
        mockDialog.open.mockReturnValue({
          afterClosed: () => of({ action: 'create', name: 'My copy', description: '' }),
        });
        mockSearchService.saveSavedSearch.mockReturnValue(of({ id: 'ss-3', title: 'My copy' }));

        component.onSaveSearch();

        expect(mockSearchService.canEditSavedSearch).toHaveBeenCalledWith('ss-1');
        expect(dialogData()).toEqual({
          keyword: 'invoice',
          filterCount: 0,
          existingNames: ['Mine', 'Other'],
        });
        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
        expect(mockSearchService.saveSavedSearch).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'My copy' }),
        );
      });

      it('opens no dialog when another search is opened while the names are read', () => {
        const names = new Subject<{ id: string; title: string }[]>();
        mockSearchService.fetchSavedSearches.mockReturnValueOnce(names);
        mockDialog.open.mockClear();

        component.onSaveSearch();
        mockSearchAggregationService.selectedSavedSearchId.set('ss-2');
        mockSearchAggregationService.selectedSavedSearchTitle.set('Other');
        names.next([
          { id: 'ss-1', title: 'Mine' },
          { id: 'ss-2', title: 'Other' },
        ]);
        names.complete();

        expect(mockDialog.open).not.toHaveBeenCalled();
        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
      });

      it('refuses an Update once the search it was opened on is no longer the open one', () => {
        const closed = new Subject<SaveSearchDialogResult | undefined>();
        mockDialog.open.mockReturnValue({ afterClosed: () => closed });

        component.onSaveSearch();
        mockSearchAggregationService.selectedSavedSearchId.set('ss-2');
        closed.next({ action: 'update', name: 'Mine', description: 'Old notes' });
        closed.complete();

        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith('Failed to save search.', { duration: 5000 });
      });

      it('saves nothing while another saved search is being opened, before its filters are on screen', () => {
        mockSearchService.getSavedSearchById.mockReturnValueOnce(
          new Subject<Record<string, string>>(),
        );
        mockDialog.open.mockClear();
        TestBed.inject(SearchSession).openSavedSearch('ss-2', 'Other').subscribe();

        expect(component.canSaveSearch()).toBe(false);
        component.onSaveSearch();

        expect(mockDialog.open).not.toHaveBeenCalled();
        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
        expect(mockSearchService.saveSavedSearch).not.toHaveBeenCalled();
      });

      it('opens no dialog when the open search starts loading again while the names are read', () => {
        const names = new Subject<{ id: string; title: string }[]>();
        mockSearchService.fetchSavedSearches.mockReturnValueOnce(names);
        mockSearchService.getSavedSearchById.mockReturnValueOnce(
          new Subject<Record<string, string>>(),
        );
        mockDialog.open.mockClear();

        component.onSaveSearch();
        // The same id: only the pending read tells the old filters from the search's own.
        TestBed.inject(SearchSession).openSavedSearch('ss-1', 'Mine').subscribe();
        names.next([{ id: 'ss-1', title: 'Mine' }]);
        names.complete();

        expect(mockDialog.open).not.toHaveBeenCalled();
        expect(mockSearchService.updateSavedSearch).not.toHaveBeenCalled();
      });

      it('keeps the old title and says so when the update fails', () => {
        mockDialog.open.mockReturnValue({
          afterClosed: () => of({ action: 'update', name: 'Renamed', description: '' }),
        });
        mockSearchService.updateSavedSearch.mockReturnValue(throwError(() => ({ status: 403 })));

        component.onSaveSearch();

        expect(mockSearchAggregationService.selectedSavedSearchTitle()).toBe('Mine');
        expect(toast.error).toHaveBeenCalledWith('Failed to save search.', { duration: 5000 });
      });
    });

    it('tells the navigation the open saved search changed, and back when it matches again', async () => {
      mockSearchService.getSavedSearchById.mockReturnValue(of({ ecm_fulltext: 'invoice' }));
      const session = TestBed.inject(SearchSession);
      session.openSavedSearch('ss-1', 'Mine').subscribe();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.savedSearchDirty()).toBe(false);
      expect(mockSearchAggregationService.selectedSavedSearchModified()).toBe(false);

      mockSearchAggregationService.drawerFilters.set({ ecm_fulltext: 'invoice', size: 'tiny' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.savedSearchDirty()).toBe(true);
      expect(mockSearchAggregationService.selectedSavedSearchModified()).toBe(true);

      // Leaving the page keeps the search open with its changed filters: still not current.
      fixture.destroy();
      TestBed.tick();
      expect(mockSearchAggregationService.selectedSavedSearchModified()).toBe(true);
    });
  });

  describe('downloadDocument', () => {
    it('downloads a blob and revokes its object URL', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: 'd1', type: 'File' })]);
      mockDocumentDetailService.fetchBlob.mockReturnValue(
        of(new Blob(['x'], { type: 'application/pdf' })),
      );

      component.downloadDocument('d1', 'report');

      expect(mockDocumentDetailService.fetchBlob).toHaveBeenCalledWith('d1', {
        clientReason: 'download',
      });
      expect(created.length).toBeGreaterThan(0);
      expect(revoked).toEqual(created);
    });

    it('refuses to download a type that carries no content', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: 'd1', type: 'Folder' })]);
      component.downloadDocument('d1', 'folder');
      expect(mockDocumentDetailService.fetchBlob).not.toHaveBeenCalled();
    });

    it('surfaces the API message when the download fails', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: 'd1', type: 'File' })]);
      mockDocumentDetailService.fetchBlob.mockReturnValue(
        throwError(() => ({ error: { message: 'Blob is gone' } })),
      );

      component.downloadDocument('d1', 'report');

      expect(toast.error).toHaveBeenCalledWith('Blob is gone', { duration: 5000 });
    });

    it('falls back to a generic message when the error carries none', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: 'd1', type: 'File' })]);
      mockDocumentDetailService.fetchBlob.mockReturnValue(throwError(() => ({})));

      component.downloadDocument('d1', 'report');

      expect(toast.error).toHaveBeenCalledWith('Failed to download document.', { duration: 5000 });
    });

    it('stops the click from also opening the document', () => {
      vi.spyOn(component, 'displayResults').mockReturnValue([row({ id: 'd1', type: 'File' })]);
      const event = { stopPropagation: vi.fn() } as unknown as Event;

      component.downloadDocument('d1', 'report', event);

      expect(event.stopPropagation).toHaveBeenCalled();
    });
  });
  /**
   * The grid view renders each result's card by `nxs.primitives.card`, so whatever is registered
   * under it — the library's card, a customer's, Satori's later — is what the user sees.
   */
  describe('grid view', () => {
    const RESULTS = [
      resultItem({ id: 'a', title: 'Claim 42.pdf', type: 'File', icon: 'file' }),
      resultItem({ id: 'b', title: 'Claims', type: 'Folder', icon: 'folder' }),
    ];

    async function renderGrid(
      providers: (Provider | EnvironmentProviders)[] = [],
      items = RESULTS,
    ): Promise<void> {
      mockSearchService.search.mockReturnValue(of({ items, aggregations: {} }));
      // `beforeEach` does not reset it, and a saved-search test before this one leaves one open,
      // which the rendered page's saved-search actions would then read the permissions of.
      mockSearchAggregationService.selectedSavedSearchId.set('');
      mockSearchAggregationService.selectedSavedSearchTitle.set('');
      TestBed.resetTestingModule();
      await configure({}, { rendered: true, providers });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      component.setViewMode('grid');
      await settle();
    }

    /** An outlet learns from a promise that its ID is unregistered, so it settles twice. */
    async function settle(): Promise<void> {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      await fixture.whenStable();
    }

    const el = () => fixture.nativeElement as HTMLElement;

    // The heading is the name of the control that opens the card, so it is never blank.
    it('names an untitled result by its ID, on the card and on its checkbox', async () => {
      await renderGrid(
        [provideNxsComponents()],
        [resultItem({ id: 'untitled-1', title: '', type: 'File', icon: 'file' })],
      );
      const card = el().querySelector('.result-grid nxs-card') as HTMLElement;
      expect(card.querySelector('button.nxs-card__open')?.textContent?.trim()).toBe('untitled-1');
      expect(card.querySelector('mat-checkbox input')?.getAttribute('aria-label')).toBe(
        'Select untitled-1',
      );
    });

    it('renders every card by its registered ID, with what the page passes it', async () => {
      await renderGrid([
        provideNxsComponents(),
        provideSatoriExtensions({ components: { [NXS_PRIMITIVE_IDS.card]: ProbeCardComponent } }),
      ]);
      const navigate = vi.spyOn(component['router'], 'navigateByUrl');

      const probes = el().querySelectorAll('.result-grid lib-extension-outlet lib-test-probe-card');
      expect(probes).toHaveLength(2);
      expect(el().querySelector('nxs-card')).toBeNull();
      const text = (selector: string) =>
        [...probes].map((probe) => probe.querySelector(selector)?.textContent?.trim());
      expect(text('.probe-heading')).toEqual(['Claim 42.pdf', 'Claims']);
      expect(text('.probe-subheading')).toEqual(['File', 'Folder']);
      expect(text('.probe-selection-label')).toEqual(['Select Claim 42.pdf', 'Select Claims']);
      // The templates render where the page declared them, so they read the page's own row.
      expect(probes[0].querySelector('.probe-media nxs-thumbnail mat-icon')).not.toBeNull();
      expect(probes[0].querySelector('.probe-actions nxs-favorite-toggle')).not.toBeNull();
      expect(
        probes[0].querySelector('.probe-actions button[aria-label="Download"]'),
      ).not.toBeNull();
      expect(probes[1].querySelector('.probe-actions button[aria-label="Download"]')).toBeNull();

      const [first, second] = fixture.debugElement
        .queryAll(By.directive(ProbeCardComponent))
        .map((probe) => probe.componentInstance as ProbeCardComponent);
      first.openHandler()?.();
      expect(navigate).toHaveBeenCalledWith('/doc/a');
      second.selectionHandler()?.(true);
      expect(mockSelectionService.toggle).toHaveBeenCalledWith('b', 'Claims');
    });

    it('renders the library card through the outlet, with no fallback beside it', async () => {
      await renderGrid([provideNxsComponents()]);

      const cards = el().querySelectorAll('.result-grid nxs-card');
      expect(cards).toHaveLength(2);
      expect(el().querySelectorAll('.result-grid lib-extension-outlet nxs-card')).toHaveLength(2);
      expect(cards[0].querySelector('button.nxs-card__open')?.textContent?.trim()).toBe(
        'Claim 42.pdf',
      );
      expect(cards[0].querySelector('.nxs-card__media nxs-thumbnail')).not.toBeNull();
      expect(cards[0].querySelector('.nxs-card__actions nxs-favorite-toggle')).not.toBeNull();
    });

    it('falls back to the built-in card when nothing is registered under the ID', async () => {
      await renderGrid();
      const navigate = vi.spyOn(component['router'], 'navigateByUrl');

      const cards = el().querySelectorAll<HTMLElement>('.result-grid nxs-card');
      expect(cards).toHaveLength(2);
      expect(el().querySelector('.result-grid lib-extension-outlet nxs-card')).toBeNull();
      cards[0].querySelector<HTMLElement>('button.nxs-card__open')?.click();
      expect(navigate).toHaveBeenCalledWith('/doc/a');
      cards[1].querySelector<HTMLInputElement>('.nxs-card__select input')?.click();
      expect(mockSelectionService.toggle).toHaveBeenCalledWith('b', 'Claims');
    });
  });

  describe('the AI error banner', () => {
    const el = () => fixture.nativeElement as HTMLElement;

    async function renderAiError(
      providers: (Provider | EnvironmentProviders)[] = [],
    ): Promise<void> {
      TestBed.resetTestingModule();
      await configure({}, { rendered: true, providers });
      fixture = createStartedSearch();
      component = fixture.componentInstance;
      component.aiSearchMode.set(true);
      component.aiError.set('The AI search is unavailable');
      // An outlet learns from a promise that its ID is unregistered, so it settles twice.
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      await fixture.whenStable();
    }

    it('shows the message through the registered banner ID, with no built-in banner beside it', async () => {
      await renderAiError([
        provideNxsComponents(),
        provideSatoriExtensions({
          components: { [NXS_PRIMITIVE_IDS.banner]: ProbeBannerComponent },
        }),
      ]);

      expect(el().querySelectorAll('lib-extension-outlet lib-test-probe-banner')).toHaveLength(1);
      expect(el().querySelector('lib-test-probe-banner .probe-message')?.textContent?.trim()).toBe(
        'The AI search is unavailable',
      );
      expect(el().querySelector('.ai-error nxs-banner')).toBeNull();
    });

    // The app registers the built-in banner under the ID, so the outlet resolves to it and the
    // fallback never renders. The layout wrapper must hold it anyway, or the margin is lost.
    it('keeps the layout wrapper around the built-in banner the app registers under the ID', async () => {
      await renderAiError([provideNxsComponents()]);

      expect(el().querySelector('.ai-error lib-extension-outlet nxs-banner')).not.toBeNull();
      expect(el().querySelector('.ai-error nxs-banner')?.textContent).toContain(
        'The AI search is unavailable',
      );
    });

    it('falls back to the built-in banner when nothing is registered under the ID', async () => {
      await renderAiError();

      expect(el().querySelector('lib-test-probe-banner')).toBeNull();
      const banner = el().querySelector('.ai-error nxs-banner');
      expect(banner?.getAttribute('role')).toBe('alert');
      expect(banner?.textContent).toContain('The AI search is unavailable');
    });
  });
});
