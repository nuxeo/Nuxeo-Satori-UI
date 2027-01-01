import { LOCALE_ID, Provider, provideZonelessChangeDetection, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, firstValueFrom, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  ADMIN_ACCESS_CHECKS,
  BrowseContextService,
  BrowseService,
  CURRENT_USERNAME,
  DirectoryService,
  DocumentDetailService,
  DocumentImportService,
  PERMISSION_DENIED_KEY,
  SelectionService,
  TagService,
  UserService,
  type AuditEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { BrowseComponent } from './browse';
import { NxsToastService, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';

function doc(overrides: Partial<NuxeoDocument> & Pick<NuxeoDocument, 'uid'>): NuxeoDocument {
  return {
    title: 'Document',
    type: 'File',
    path: '/default-domain/workspaces/ws-1/document',
    lastModified: '2026-01-01T00:00:00.000Z',
    properties: {},
    ...overrides,
  };
}

const folder = doc({
  uid: 'ws-1',
  title: 'Workspace',
  type: 'Workspace',
  path: '/default-domain/workspaces/ws-1',
  facets: ['Folderish'],
  contextParameters: { permissions: ['Read', 'Write', 'AddChildren', 'Remove'] },
});

const emptyAuditLog = {
  entries: [] as AuditEntry[],
  totalSize: 0,
  currentPageSize: 0,
  currentPageIndex: 0,
  numberOfPages: 0,
};

/** The filters argument of a load with nothing filtered: every field present and empty. */
const NO_FILTERS = {
  text: '',
  types: [],
  modifiedFrom: null,
  modifiedTo: null,
  createdFrom: null,
  createdTo: null,
  authors: [],
  contributors: [],
  states: [],
  natures: [],
  coverages: [],
  subjects: [],
  sizes: [],
  flags: [],
};

type BrowseReturn<K extends keyof BrowseService> = ReturnType<BrowseService[K]>;
type DetailReturn<K extends keyof DocumentDetailService> = ReturnType<DocumentDetailService[K]>;

const browse = {
  getByPath: vi.fn((): BrowseReturn<'getByPath'> => EMPTY),
  getBrowseFolderContents: vi.fn((): BrowseReturn<'getBrowseFolderContents'> => EMPTY),
  // Default EMPTY: the folder scan never resolves, so the toolbar filters fall back to the
  // loaded page exactly as they did before cross-folder filtering existed. A spec that wants the
  // whole-folder behaviour overrides this with its own `of({ entries, truncated })`.
  getBrowseFolderTypes: vi.fn((): BrowseReturn<'getBrowseFolderTypes'> => EMPTY),
  getBrowseFolderContributors: vi.fn((): BrowseReturn<'getBrowseFolderContributors'> => EMPTY),
  getFolderContext: vi.fn((): BrowseReturn<'getFolderContext'> => EMPTY),
  getChildren: vi.fn((): BrowseReturn<'getChildren'> => EMPTY),
  hasChildCollections: vi.fn((): BrowseReturn<'hasChildCollections'> => of(false)),
  getTrashedChildren: vi.fn((): BrowseReturn<'getTrashedChildren'> => EMPTY),
  restoreDocument: vi.fn((): BrowseReturn<'restoreDocument'> => EMPTY),
  startCsvExport: vi.fn((): BrowseReturn<'startCsvExport'> => EMPTY),
  pollAndDownloadCsv: vi.fn((): BrowseReturn<'pollAndDownloadCsv'> => EMPTY),
};

const detail = {
  getFullDocument: vi.fn((): DetailReturn<'getFullDocument'> => EMPTY),
  getDocumentPermissions: vi.fn((): DetailReturn<'getDocumentPermissions'> => EMPTY),
  fetchThumbnail: vi.fn((): DetailReturn<'fetchThumbnail'> => EMPTY),
  getAuditLog: vi.fn((): DetailReturn<'getAuditLog'> => of({ ...emptyAuditLog })),
  trashDocument: vi.fn((_uid: string): DetailReturn<'trashDocument'> => EMPTY),
};

const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
const directoryEntries = vi.fn((_name: string, _lang?: string) => of([] as unknown[]));
const l10nEntries = vi.fn((_name: string) => of([] as unknown[]));
const searchUsers = vi.fn((_query: string, _size?: number) => of({ entries: [] as unknown[] }));

/**
 * The filtering, sorting, cell-rendering and folder-navigation state this
 * component owns, and the bulk-delete paths `browse.spec.ts` stops short of.
 */
describe('BrowseComponent — listing state', () => {
  let component: BrowseComponent;
  let fixture: ComponentFixture<BrowseComponent>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let dialogOpen: ReturnType<typeof vi.fn>;
  let selection: SelectionService;
  let originalCreate: typeof URL.createObjectURL;
  let originalRevoke: typeof URL.revokeObjectURL;
  let revoked: string[];

  beforeEach(async () => {
    vi.clearAllMocks();
    toast = { show: vi.fn(), error: vi.fn() };
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(false) }));
    // `vi.clearAllMocks()` clears recorded calls but keeps implementations, and the
    // component issues its first folder request from the constructor — so without
    // this reset each test inherits the previous test's listing.
    browse.getBrowseFolderContents.mockReturnValue(EMPTY);
    browse.getFolderContext.mockReturnValue(EMPTY);
    browse.getByPath.mockReturnValue(EMPTY);
    browse.hasChildCollections.mockReturnValue(of(false));
    detail.getFullDocument.mockReturnValue(EMPTY);
    detail.trashDocument.mockReturnValue(EMPTY);
    detail.fetchThumbnail.mockReturnValue(EMPTY);
    detail.getAuditLog.mockReturnValue(of({ ...emptyAuditLog }));

    revoked = [];
    originalCreate = URL.createObjectURL;
    originalRevoke = URL.revokeObjectURL;
    let counter = 0;
    URL.createObjectURL = vi.fn(() => `blob:mock/${counter++}`);
    URL.revokeObjectURL = vi.fn((url: string) => revoked.push(url));

    manifest.set({ extensionLayers: [] });
    await buildComponent();
    selection = TestBed.inject(SelectionService);
    selection.clear();
  });

  /**
   * Configures the TestBed and creates the component.
   *
   * Extracted so a test can rebuild with an overridden `LOCALE_ID` without restating fifteen
   * providers. `extra` is appended last, and Angular's injector takes the final provider for a
   * token, so a caller can override any of these.
   */
  async function buildComponent(extra: Provider[] = []): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.overrideProvider(NxsToastService, { useValue: toast });
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), testTranslateModule(), BrowseComponent],
      providers: [
        provideNxsViewerLauncher(),
        provideZonelessChangeDetection(),
        provideRouter([{ path: '**', children: [] }], withDisabledInitialNavigation()),
        { provide: BrowseService, useValue: browse },
        { provide: DocumentImportService, useValue: { importFiles: () => EMPTY } },
        { provide: DocumentDetailService, useValue: detail },
        {
          provide: DirectoryService,
          useValue: {
            getEventTypes: vi.fn(() => of([])),
            getEventCategories: vi.fn(() => of([])),
            getEntries: directoryEntries,
            getAllL10nEntries: l10nEntries,
          },
        },
        { provide: UserService, useValue: { searchUsersPaged: searchUsers } },
        { provide: TagService, useValue: { searchTags: vi.fn(() => of([])) } },
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
        {
          provide: ADMIN_ACCESS_CHECKS,
          useValue: {
            isAdministrator: () => false,
            isPowerUser: () => false,
            hasAdministrationAccess: () => false,
          },
        },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: AppConfigService, useValue: { manifest } },
        ...extra,
      ],
    })
      .overrideComponent(BrowseComponent, { set: { imports: [], template: '<div></div>' } })
      .compileComponents();

    fixture = TestBed.createComponent(BrowseComponent);
    component = fixture.componentInstance;
  }

  afterEach(() => {
    fixture.destroy();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  // ── Filters ──

  it('filters the listing by type, contributor and modified date range', () => {
    component.entries.set([
      doc({
        uid: 'a',
        title: 'Alpha',
        type: 'File',
        lastModified: '2026-01-10T00:00:00.000Z',
        properties: { 'dc:lastContributor': 'jdoe' },
      }),
      doc({
        uid: 'b',
        title: 'Beta',
        type: 'Note',
        lastModified: '2026-03-10T00:00:00.000Z',
        properties: { 'dc:lastContributor': 'asmith' },
      }),
    ]);

    component.columnFilters.set({ type: ['Note'] });
    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['b']);

    component.columnFilters.set({ contributor: ['jdoe'] });
    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['a']);

    component.columnFilters.set({ modified: { from: '2026-02-01', to: null } });
    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['b']);

    component.columnFilters.set({ modified: { from: null, to: '2026-01-10' } });
    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['a']);
  });

  it('excludes an entry with no contributor from a contributor filter', () => {
    component.entries.set([doc({ uid: 'a', title: 'Alpha', properties: {} })]);

    component.columnFilters.set({ contributor: ['jdoe'] });

    expect(component.filteredEntries()).toEqual([]);
  });

  describe('what the column filters offer', () => {
    const loaded = async (key: string): Promise<{ value: string; label: string }[]> =>
      (await firstValueFrom(component.loadFilterOptions(key))) as {
        value: string;
        label: string;
      }[];

    it('gives the name a text filter and a Type button, and the date columns a date range', () => {
      const byKey = Object.fromEntries(component.listColumns().map((c) => [c.key, c]));
      expect(byKey['title'].filters?.map((f) => [f.key, f.kind, f.buttonLabel ?? null])).toEqual([
        ['title', 'text', null],
        ['type', 'options', 'Type'],
      ]);
      expect(byKey['title'].filters?.[0].fieldLabel).toBe('Enter the name');
    });

    it('offers the Type filter beside the name and on the Type column too; the list draws one', () => {
      component.applyColumns(component.columns().map((c) => c.key));
      const byKey = Object.fromEntries(component.listColumns().map((c) => [c.key, c]));
      // Both are defined, so a narrow list that drops the Type column still has the button on the
      // name; the list draws the column's own funnel while the column is there.
      expect(byKey['title'].filters?.map((f) => [f.key, f.buttonLabel ?? null])).toEqual([
        ['title', null],
        ['type', 'Type'],
      ]);
      expect(byKey['type'].filters?.map((f) => [f.key, f.buttonLabel ?? null])).toEqual([
        ['type', null],
      ]);
    });

    it('has a filter for every optional column but Version', () => {
      component.applyColumns(component.columns().map((c) => c.key));
      const filtered = component
        .listColumns()
        .filter((c) => c.filters?.length)
        .map((c) => c.key);
      expect(filtered).toEqual([
        'title',
        'type',
        'modified',
        'size',
        'lastContributor',
        'state',
        'created',
        'author',
        'nature',
        'coverage',
        'subjects',
        'flags',
      ]);
    });

    it('offers fixed lifecycle states, size bands and flags, in words', async () => {
      expect((await loaded('state')).map((o) => o.value)).toEqual([
        'project',
        'approved',
        'obsolete',
        'deleted',
      ]);
      expect(await loaded('size')).toEqual([
        { value: 'small', label: 'Small (under 1 MB)' },
        { value: 'medium', label: 'Medium (1 to 10 MB)' },
        { value: 'large', label: 'Large (10 to 100 MB)' },
        { value: 'huge', label: 'Huge (over 100 MB)' },
      ]);
      expect(await loaded('flags')).toEqual([
        { value: 'locked', label: 'Locked' },
        { value: 'favorite', label: 'Favorite' },
      ]);
    });

    it('offers the users, by id, named by their own name or else their id', async () => {
      searchUsers.mockReturnValueOnce(
        of({
          entries: [
            { id: 'sam', properties: { firstName: 'Sam', lastName: 'Patel' } },
            { id: 'qa-admin', properties: { firstName: '', lastName: '' } },
          ],
        }),
      );
      expect(await loaded('author')).toEqual([
        { value: 'sam', label: 'Sam Patel' },
        { value: 'qa-admin', label: 'qa-admin' },
      ]);
      expect(searchUsers).toHaveBeenCalledWith('', 100);
    });

    it('offers the people who last changed what is in the folder', async () => {
      browse.getBrowseFolderContributors.mockReturnValueOnce(of(['alex', 'sam']));
      expect(await loaded('contributor')).toEqual([
        { value: 'alex', label: 'alex' },
        { value: 'sam', label: 'sam' },
      ]);
    });

    it('offers the contributors of the rows when no query can read them (the repository root)', async () => {
      // The root answers none, so its rows are all there is.
      browse.getBrowseFolderContributors.mockReturnValueOnce(of([]));
      component.entries.set([
        doc({ uid: 'a', title: 'Alpha', properties: { 'dc:lastContributor': 'sam' } }),
        doc({ uid: 'b', title: 'Beta', properties: { 'dc:lastContributor': 'alex' } }),
        doc({ uid: 'c', title: 'Gamma', properties: { 'dc:lastContributor': 'sam' } }),
        doc({ uid: 'd', title: 'Delta', properties: {} }),
      ]);

      expect(await loaded('contributor')).toEqual([
        { value: 'alex', label: 'alex' },
        { value: 'sam', label: 'sam' },
      ]);
    });

    it('prefers the folder’s own contributors to the rows when a query could read them', async () => {
      browse.getBrowseFolderContributors.mockReturnValueOnce(of(['alex']));
      component.entries.set([
        doc({ uid: 'a', title: 'Alpha', properties: { 'dc:lastContributor': 'sam' } }),
      ]);

      expect(await loaded('contributor')).toEqual([{ value: 'alex', label: 'alex' }]);
    });

    it('offers the nature vocabulary, labelled as the directory labels it', async () => {
      directoryEntries.mockReturnValueOnce(
        of([
          { id: 'a/b', displayLabel: 'A > B', label: 'b' },
          { id: 'c', displayLabel: '', label: 'C' },
          { id: 'd', displayLabel: '', label: '' },
        ]),
      );
      expect(await loaded('nature')).toEqual([
        { value: 'a/b', label: 'A > B' },
        { value: 'c', label: 'C' },
        { value: 'd', label: 'd' },
      ]);
      expect(directoryEntries.mock.calls.at(-1)?.[0]).toBe('nature');
    });

    it.each([
      ['coverage', 'l10ncoverage'],
      ['subjects', 'l10nsubjects'],
    ])(
      'offers the %s vocabulary, a child as parent/child as a document stores it',
      async (key, directory) => {
        l10nEntries.mockReturnValueOnce(
          of([
            { id: 'france', properties: { parent: 'europe', label_en: 'France' } },
            { id: 'europe', properties: { label_en: 'Europe' } },
            { id: 'africa', properties: { label_en: 'Africa' } },
          ]),
        );
        expect(await loaded(key)).toEqual([
          { value: 'africa', label: 'Africa' },
          { value: 'europe', label: 'Europe' },
          { value: 'europe/france', label: 'Europe/France' },
        ]);
        expect(l10nEntries).toHaveBeenLastCalledWith(directory);
      },
    );

    it('offers the types on the page at once, and the folder’s as they arrive', async () => {
      component.entries.set([doc({ uid: 'a', type: 'Note' }), doc({ uid: 'b', type: 'File' })]);
      expect(await loaded('type')).toEqual([
        { value: 'File', label: 'File' },
        { value: 'Note', label: 'Note' },
      ]);
    });

    it('offers nothing for a filter it does not know', async () => {
      expect(await loaded('mystery')).toEqual([]);
    });
  });

  it('clearFilters restores the full listing', () => {
    component.entries.set([
      doc({ uid: 'a', title: 'Alpha', type: 'File' }),
      doc({ uid: 'b', title: 'Beta', type: 'Note' }),
    ]);
    component.columnFilters.set({
      title: 'alpha',
      type: ['File'],
      contributor: ['jdoe'],
      modified: { from: '2026-01-01', to: '2026-12-31' },
    });
    expect(component.filteredEntries()).toEqual([]);

    component.clearFilters();

    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['a', 'b']);
    expect(component.columnFilters()).toEqual({});
  });

  describe('the column filters, judged in the browser where no query reproduces the listing', () => {
    const uids = (): string[] => component.filteredEntries().map((d) => d.uid);

    beforeEach(() => {
      component.entries.set([
        doc({
          uid: 'a',
          title: 'Alpha plan',
          type: 'File',
          state: 'project',
          lastModified: '2026-01-10T00:00:00.000Z',
          properties: {
            'dc:created': '2025-06-15T10:00:00.000Z',
            'dc:creator': 'sam',
            'dc:lastContributor': 'sam',
            'dc:nature': 'article',
            'dc:coverage': 'europe',
            'dc:subjects': ['art/cinema', 'sciences'],
            'file:content': { length: 500 },
          },
        }),
        doc({
          uid: 'b',
          title: 'Beta report',
          type: 'Note',
          state: 'approved',
          lastModified: '2026-03-10T00:00:00.000Z',
          properties: {
            'dc:created': '2026-02-01T10:00:00.000Z',
            'dc:creator': 'alex',
            'dc:lastContributor': 'nora',
            'dc:nature': 'memo',
            'dc:coverage': 'africa',
            'dc:subjects': ['art'],
            'file:content': { length: 5 * 1_048_576 },
          },
        }),
        doc({ uid: 'c', title: 'Gamma folder', type: 'Folder', state: 'project', properties: {} }),
      ]);
    });

    it('matches the name by substring, ignoring case', () => {
      component.columnFilters.set({ title: 'PLAN' });
      expect(uids()).toEqual(['a']);
    });

    it('matches any of several types', () => {
      component.columnFilters.set({ type: ['File', 'Folder'] });
      expect(uids()).toEqual(['a', 'c']);
    });

    it('matches the creation date range, the whole last day included', () => {
      component.columnFilters.set({ created: { from: '2026-01-01', to: null } });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ created: { from: null, to: '2025-06-15' } });
      expect(uids()).toEqual(['a']);
    });

    it('leaves out a document with no creation date from a creation range', () => {
      component.columnFilters.set({ created: { from: '2000-01-01', to: null } });
      expect(uids()).not.toContain('c');
    });

    it('matches the creator and the last contributor', () => {
      component.columnFilters.set({ author: ['alex'] });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ contributor: ['sam', 'nora'] });
      expect(uids()).toEqual(['a', 'b']);
    });

    it('matches the lifecycle state', () => {
      component.columnFilters.set({ state: ['approved'] });
      expect(uids()).toEqual(['b']);
    });

    it('matches the nature and the coverage', () => {
      component.columnFilters.set({ nature: ['memo'] });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ coverage: ['europe'] });
      expect(uids()).toEqual(['a']);
    });

    it('matches a document holding any of the chosen subjects', () => {
      component.columnFilters.set({ subjects: ['sciences'] });
      expect(uids()).toEqual(['a']);
      component.columnFilters.set({ subjects: ['art', 'sciences'] });
      expect(uids()).toEqual(['a', 'b']);
    });

    it('matches size bands from the content length, and leaves out what has none', () => {
      component.columnFilters.set({ size: ['small'] });
      expect(uids()).toEqual(['a']);
      component.columnFilters.set({ size: ['medium'] });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ size: ['large', 'huge'] });
      expect(uids()).toEqual([]);
    });

    it('requires every filter to match', () => {
      component.columnFilters.set({
        type: ['File', 'Note'],
        state: ['approved'],
        author: ['alex'],
      });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ type: ['File'], state: ['approved'] });
      expect(uids()).toEqual([]);
    });

    it('judges the Flags filter by the lock and the favorites a row carries', () => {
      component.entries.set([
        doc({ uid: 'a', title: 'Alpha', lockOwner: 'jdoe' }),
        doc({
          uid: 'b',
          title: 'Beta',
          contextParameters: { favorites: { isFavorite: true } },
        }),
        // A row with neither (a freshly pasted copy) is neither locked nor a favorite.
        doc({ uid: 'c', title: 'Gamma' }),
      ]);

      component.columnFilters.set({ flags: ['locked'] });
      expect(uids()).toEqual(['a']);
      component.columnFilters.set({ flags: ['favorite'] });
      expect(uids()).toEqual(['b']);
      component.columnFilters.set({ flags: ['locked', 'favorite'] });
      expect(uids()).toEqual(['a', 'b']);
    });

    it('ignores a filter value of the wrong shape', () => {
      component.columnFilters.set({ type: 'File', modified: ['x'], created: 'oops' });
      expect(uids()).toEqual(['a', 'b', 'c']);
    });
  });

  it('navigating to a new folder clears filters and selection', () => {
    component.entries.set([doc({ uid: 'a', title: 'Alpha' }), doc({ uid: 'b', title: 'Beta' })]);
    component.columnFilters.set({
      title: 'alpha',
      type: ['File'],
      contributor: ['jdoe'],
      modified: { from: '2026-01-01', to: '2026-12-31' },
    });
    selection.toggle('a', 'Alpha');

    expect(component.filteredEntries().length).toBe(0);
    expect(selection.selectedCount()).toBe(1);

    // Simulate what the NavigationEnd handler does
    component['resetBrowseTabState']();

    expect(component.columnFilters()).toEqual({});
    expect(selection.selectedCount()).toBe(0);
  });

  it('distinctTypes lists each type present in the listing once, sorted', () => {
    component.entries.set([
      doc({ uid: 'a', type: 'Note' }),
      doc({ uid: 'b', type: 'File' }),
      doc({ uid: 'c', type: 'Note' }),
    ]);

    expect(component.distinctTypes()).toEqual(['File', 'Note']);
  });

  // ── Sorting ──

  it('never sorts the page itself, whatever order is set', () => {
    component.entries.set([doc({ uid: 'z', title: 'Zebra' }), doc({ uid: 'a', title: 'Alpha' })]);
    component.listSort.set({ key: 'title', direction: 'asc' });

    expect(component.filteredEntries().map((d) => d.uid)).toEqual(['z', 'a']);
  });

  it('sends each sortable column as its Nuxeo property, and a new order from page one', () => {
    component.pageIndex.set(2);
    const cases: [string, string][] = [
      ['title', 'dc:title'],
      ['modified', 'dc:modified'],
      ['lastContributor', 'dc:lastContributor'],
      ['created', 'dc:created'],
      ['author', 'dc:creator'],
    ];
    for (const [key, sortBy] of cases) {
      browse.getBrowseFolderContents.mockClear();
      component.onListSortChange({ key, direction: 'desc' });
      expect(component.pageIndex()).toBe(0);
      expect(browse.getBrowseFolderContents).toHaveBeenCalledWith(
        expect.any(String),
        50,
        { currentPageIndex: 0, sort: [{ sortBy, sortOrder: 'DESC' }] },
        // The filters ride along on every load, so re-ordering a filtered listing keeps it
        // filtered. None are set here, which is itself the assertion: a sort is not a filter.
        NO_FILTERS,
      );
    }
  });

  it('sends no sort for a cleared order, nor for a column the server cannot sort by', () => {
    component.onListSortChange(null);
    expect(browse.getBrowseFolderContents).toHaveBeenLastCalledWith(
      expect.any(String),
      50,
      { currentPageIndex: 0, sort: [] },
      NO_FILTERS,
    );

    component.onListSortChange({ key: 'version', direction: 'asc' });
    expect(browse.getBrowseFolderContents).toHaveBeenLastCalledWith(
      expect.any(String),
      50,
      { currentPageIndex: 0, sort: [] },
      NO_FILTERS,
    );
  });

  it('marks only the columns the server sorts by as sortable', () => {
    component.applyColumns(['title', 'type', 'modified', 'lastContributor', 'version', 'author']);
    const sortable = Object.fromEntries(
      component.listColumns().map((column) => [column.key, column.sortable]),
    );
    expect(sortable['title']).toBe(true);
    expect(sortable['modified']).toBe(true);
    expect(sortable['lastContributor']).toBe(true);
    expect(sortable['author']).toBe(true);
    expect(sortable['type']).toBe(false);
    expect(sortable['version']).toBe(false);
  });

  it('ignores a request for the page on screen or a negative one', () => {
    browse.getBrowseFolderContents.mockClear();
    component.goToPage(0);
    component.goToPage(-1);
    expect(browse.getBrowseFolderContents).not.toHaveBeenCalled();
  });

  it('writes the list’s selection back to the shared service with titles and types', () => {
    component.entries.set([
      doc({ uid: 'a', title: 'Alpha', type: 'Note' }),
      doc({ uid: 'b', title: 'Beta', type: 'File' }),
    ]);
    component.onListSelectionChange(['a', 'b']);
    expect([...selection.selectedIds()]).toEqual(['a', 'b']);
    expect(selection.selectedItems().map((item) => [item.name, item.type])).toEqual([
      ['Alpha', 'Note'],
      ['Beta', 'File'],
    ]);

    component.onListSelectionChange(['b']);
    expect([...selection.selectedIds()]).toEqual(['b']);
    expect(component.listSelectedIds()).toEqual(['b']);
  });

  // ── Cell values ──

  it('getCellValue renders every packaged column key and blanks an unknown one', () => {
    const entry = doc({
      uid: 'a',
      title: 'Alpha',
      type: 'Note',
      state: 'approved',
      lastModified: '2026-03-01T00:00:00.000Z',
      properties: {
        'dc:lastContributor': 'jdoe',
        'dc:creator': 'asmith',
        'dc:nature': 'contract',
        'dc:coverage': 'europe',
        'dc:subjects': ['legal', 'finance'],
        'dc:created': '2026-02-01T00:00:00.000Z',
        'uid:major_version': 2,
        'uid:minor_version': 3,
      },
    });

    expect(component.getCellValue(entry, 'title')).toBe('Alpha');
    expect(component.getCellValue(entry, 'type')).toBe('Note');
    // Explicit `'en-US'` rather than a bare `toLocaleDateString()`. The bare form reads the
    // machine's locale, so it agreed with the old hardcoded implementation on any host — on a
    // day-first host it expected `1/3/2026` where the column must render `3/1/2026`.
    //
    // This alone does NOT prove the locale is forwarded: the default `LOCALE_ID` in a TestBed is
    // `en-US`, so a hardcoded `'en-US'` would still pass. The proof is
    // `getCellValue formats dates in the injected LOCALE_ID` below.
    expect(component.getCellValue(entry, 'modified')).toBe(
      new Date('2026-03-01T00:00:00.000Z').toLocaleDateString('en-US'),
    );
    expect(component.getCellValue(entry, 'lastContributor')).toBe('jdoe');
    // The lifecycle state, not the nature: State and Nature are different columns.
    expect(component.getCellValue(entry, 'state')).toBe('approved');
    expect(component.getCellValue(entry, 'version')).toBe('2.3');
    expect(component.getCellValue(entry, 'created')).toBe(
      new Date('2026-02-01T00:00:00.000Z').toLocaleDateString('en-US'),
    );
    expect(component.getCellValue(entry, 'author')).toBe('asmith');
    expect(component.getCellValue(entry, 'nature')).toBe('contract');
    expect(component.getCellValue(entry, 'coverage')).toBe('europe');
    expect(component.getCellValue(entry, 'subjects')).toBe('legal, finance');
    expect(component.getCellValue(entry, 'flags')).toBe('');
  });

  it('getCellValue formats dates in the injected LOCALE_ID, not a hardcoded one', async () => {
    // The differential assertion. Every other date expectation in this file runs under the
    // TestBed's default `LOCALE_ID` of `en-US`, which the previous hardcoded `'en-US'`
    // implementation also produced — so none of them could distinguish a forwarded locale from an
    // ignored one. Rebuilding with `de` and asserting the German literal can only pass if
    // `getCellValue` reads the injected token.
    // LOCAL-time fixtures, with no `Z` and a midday clock, so the calendar day is the same in
    // every host time zone. `getCellValue` renders browse columns as instants in the host zone —
    // correct for a modification timestamp — so a UTC-midnight fixture would render as the
    // PREVIOUS day anywhere west of UTC. An earlier version of this test used
    // `2026-03-01T00:00:00.000Z` and asserted `1.3.2026`, which passes in Europe and fails in
    // `America/Los_Angeles` as `28.2.2026` — a host-time-zone assertion wearing a locale label.
    const entry = doc({
      uid: 'a',
      lastModified: '2026-03-01T12:00:00',
      properties: { 'dc:created': '2026-02-01T12:00:00' },
    });

    expect(component.getCellValue(entry, 'modified')).toBe('3/1/2026');

    await buildComponent([{ provide: LOCALE_ID, useValue: 'de' }]);

    // German orders the parts day-first and uses dots. Written as literals rather than computed
    // from the same API the implementation calls, so the assertion states the expected output
    // instead of re-deriving it.
    expect(component.getCellValue(entry, 'modified')).toBe('1.3.2026');
    expect(component.getCellValue(entry, 'created')).toBe('1.2.2026');
  });

  it('getCellValue blanks every optional column for a document with no properties', () => {
    const bare = doc({ uid: 'a', title: 'Alpha', lastModified: '' });

    for (const key of [
      'modified',
      'lastContributor',
      'state',
      'version',
      'created',
      'author',
      'nature',
      'coverage',
      'subjects',
    ]) {
      expect(component.getCellValue(bare, key)).toBe('');
    }
  });

  it('getCellValue defaults a missing minor version to zero rather than undefined', () => {
    const entry = doc({ uid: 'a', properties: { 'uid:major_version': 1 } });

    expect(component.getCellValue(entry, 'version')).toBe('1.0');
  });

  // The wording moved when this switched to `Intl.RelativeTimeFormat`: "now" rather than
  // "just now", "yesterday" rather than "a day ago". Both are what English actually says, and
  // the reason for the change is that the old phrasing was built by concatenation and so could
  // not be translated at all. See `formatRelativeTime`.
  it('relativeTime describes minutes, hours and days, and blanks an absent date', () => {
    const now = Date.now();

    expect(component.relativeTime('')).toBe('');
    expect(component.relativeTime(new Date(now - 30_000).toISOString())).toBe('now');
    expect(component.relativeTime(new Date(now - 5 * 60_000).toISOString())).toBe('5 minutes ago');
    expect(component.relativeTime(new Date(now - 3_600_000).toISOString())).toBe('1 hour ago');
    expect(component.relativeTime(new Date(now - 5 * 3_600_000).toISOString())).toBe('5 hours ago');
    expect(component.relativeTime(new Date(now - 86_400_000).toISOString())).toBe('yesterday');
    expect(component.relativeTime(new Date(now - 3 * 86_400_000).toISOString())).toBe('3 days ago');
  });

  it('docState falls back to Project when the document declares no nature', () => {
    expect(component.docState()).toBe('Project');

    component.currentDoc.set(doc({ uid: 'ws-1' }));
    expect(component.docState()).toBe('Project');

    component.currentDoc.set(doc({ uid: 'ws-1', properties: { 'dc:nature': 'contract' } }));
    expect(component.docState()).toBe('contract');
  });

  it('docCreator and lastContributor blank out an absent Dublin Core value', () => {
    const bare = doc({ uid: 'a' });

    expect(component.docCreator(bare)).toBe('');
    expect(component.lastContributor(bare)).toBe('');
    expect(component.avatarInitials(component.docCreator(bare))).toBe('?');
  });

  it('docIcon maps the document type to an icon', () => {
    expect(component.docIcon(doc({ uid: 'a', type: 'Folder' }))).toBeTruthy();
    expect(component.docIcon(doc({ uid: 'a', type: 'File' }))).toBeTruthy();
  });

  // ── Folderish predicates ──

  it('treats Favorites and facet-folderish documents as folders, and files as not', () => {
    expect(component.isFolderish(doc({ uid: 'a', type: 'Favorites' }))).toBe(true);
    expect(component.isFolderish(doc({ uid: 'a', type: 'Folder', facets: ['Folderish'] }))).toBe(
      true,
    );
    expect(component.isFolderish(doc({ uid: 'a', type: 'File', facets: [] }))).toBe(false);
  });

  it('isCurrentFolderish follows the browsed document', () => {
    expect(component.isCurrentFolderish()).toBe(false);

    component.currentDoc.set(folder);
    expect(component.isCurrentFolderish()).toBe(true);

    component.currentDoc.set(doc({ uid: 'f', type: 'File', facets: [] }));
    expect(component.isCurrentFolderish()).toBe(false);
  });

  it('canCreateContentHere refuses Favorites, domains and the restricted domain container', () => {
    component.currentDoc.set(folder);
    expect(component.canCreateContentHere()).toBe(true);

    component.currentDoc.set(
      doc({ ...folder, type: 'Favorites', contextParameters: { permissions: ['AddChildren'] } }),
    );
    expect(component.canCreateContentHere()).toBe(false);

    component.currentDoc.set(
      doc({
        uid: 'dom-1',
        type: 'Domain',
        path: '/default-domain',
        facets: ['Folderish'],
        contextParameters: { permissions: ['AddChildren'] },
      }),
    );
    expect(component.canCreateContentHere()).toBe(false);

    component.currentDoc.set(
      doc({
        uid: 'dc',
        type: 'Folder',
        path: '/default-domain',
        facets: ['Folderish'],
        contextParameters: { permissions: ['AddChildren'] },
      }),
    );
    expect(component.canCreateContentHere()).toBe(false);
  });

  it('keeps Edit in the row menu of a collection visible in the listing, and only there', () => {
    component.entries.set([doc({ uid: 'a', type: 'File' })]);
    expect(component.rowMenus()['a']?.map((entry) => entry.id) ?? []).not.toContain(
      'collection.edit',
    );

    component.entries.set([doc({ uid: 'c', type: 'Collection' })]);
    expect(component.rowMenus()['c']?.map((entry) => entry.id)).toContain('collection.edit');

    component.columnFilters.set({ type: ['File'] });
    expect(component.rowMenus()['c']).toBeUndefined();
  });

  it('opens a collection row’s Edit', () => {
    const edit = vi
      .spyOn(component, 'openEditCollectionDialog')
      .mockImplementation(() => undefined);
    const collection = doc({ uid: 'c', type: 'Collection' });
    component.onRowAction({
      action: { id: 'collection.edit', label: 'Edit' },
      document: collection,
    });
    expect(edit).toHaveBeenCalledWith(collection);
  });

  it('shows the header actions only with a checked row or an active row', () => {
    component.currentDoc.set(folder);
    component.entries.set([doc({ uid: 'a' }), doc({ uid: 'b' })]);
    expect(component.hasHeaderTargets()).toBe(false);
    expect(component.headerEntries()).toEqual([]);

    component.onActiveRowChange('a');
    expect(component.targetCount()).toBe(1);

    selection.selectAll(['a', 'b']);
    expect(component.targetCount()).toBe(2);

    selection.clear();
    component.onActiveRowChange(null);
    expect(component.hasHeaderTargets()).toBe(false);
  });

  it('toggleSelection hands the selection no preview: the popup draws its own', () => {
    const entry = doc({ uid: 'a', title: 'Alpha', type: 'Note' });
    component.entries.set([entry]);
    detail.fetchThumbnail.mockReturnValue(of(new Blob(['x'])));
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [entry], totalSize: 1 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();

    component.toggleSelection('a');

    expect(selection.selectedItems()[0]).toEqual({
      id: 'a',
      name: 'Alpha',
      preview: null,
      type: 'Note',
    });
  });

  it('toggleSelection falls back to the uid for an id that is not in the listing', () => {
    component.toggleSelection('ghost');

    expect(selection.selectedItems()[0]).toEqual({
      id: 'ghost',
      name: 'ghost',
      preview: null,
      type: undefined,
    });
  });

  // ── Navigation ──

  it('resets the tab state and reloads for the folder the router navigated to', async () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();
    component.activeTabIndex.set(2);
    component.permissionsLoaded.set(true);
    component.goToPage(3);
    browse.getBrowseFolderContents.mockClear();

    await TestBed.inject(Router).navigateByUrl('/browse/default-domain/workspaces/other');
    fixture.detectChanges();

    // Another folder starts on its first page, whatever page the last one was on.
    expect(component.pageIndex()).toBe(0);
    expect(component.activeTabIndex()).toBe(0);
    expect(component.permissionsLoaded()).toBe(false);
    expect(component.browsePath()).toBe('/default-domain/workspaces/other');
    expect(browse.getBrowseFolderContents).toHaveBeenCalledWith(
      '/default-domain/workspaces/other',
      50,
      { currentPageIndex: 0, sort: [] },
      NO_FILTERS,
    );
  });

  it('ignores a navigation that does not change the browsed folder', async () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();

    await TestBed.inject(Router).navigateByUrl('/browse/default-domain/workspaces/other');
    fixture.detectChanges();
    const callsAfterFirst = browse.getBrowseFolderContents.mock.calls.length;

    await TestBed.inject(Router).navigateByUrl('/browse/default-domain/workspaces/other');
    fixture.detectChanges();

    expect(browse.getBrowseFolderContents.mock.calls.length).toBe(callsAfterFirst);
  });

  // ── Clipboard paste reconciliation ──

  it('keeps an optimistically pasted row until the server listing includes it', () => {
    const pasted = doc({ uid: 'copy-1', title: 'Copied' });
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();
    expect(component.currentDoc()?.uid).toBe('ws-1');

    TestBed.inject(BrowseContextService).notifyClipboardPasteComplete({
      targetUid: 'ws-1',
      documents: [pasted],
      action: 'copy',
    });
    fixture.detectChanges();
    expect(component.entries().map((e) => e.uid)).toEqual(['copy-1']);

    component.loadContent();
    expect(component.entries().map((e) => e.uid)).toEqual(['copy-1']);

    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [pasted], totalSize: 1 }));
    component.loadContent();
    expect(component.entries().map((e) => e.uid)).toEqual(['copy-1']);
    expect(component.totalSize()).toBe(1);
  });

  it('does not duplicate a pasted row that the server listing already contains', () => {
    const pasted = doc({ uid: 'copy-1', title: 'Copied' });
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [pasted], totalSize: 1 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();

    TestBed.inject(BrowseContextService).notifyClipboardPasteComplete({
      targetUid: 'ws-1',
      documents: [pasted],
      action: 'move',
    });
    fixture.detectChanges();

    expect(component.entries().map((e) => e.uid)).toEqual(['copy-1']);
    expect(component.totalSize()).toBe(1);
  });

  it('ignores a paste that landed in a folder other than the one on screen', () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();
    expect(component.currentDoc()?.uid).toBe('ws-1');

    TestBed.inject(BrowseContextService).notifyClipboardPasteComplete({
      targetUid: 'some-other-folder',
      documents: [doc({ uid: 'copy-1' })],
      action: 'copy',
    });
    fixture.detectChanges();

    expect(component.entries()).toEqual([]);
  });

  it('reloads the folder from the server a moment after a paste, for eventual consistency', () => {
    vi.useFakeTimers();
    try {
      const pasted = doc({ uid: 'copy-1', title: 'Copied' });
      browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
      browse.getFolderContext.mockReturnValue(of(folder));
      component.loadContent();
      fixture.detectChanges();

      TestBed.inject(BrowseContextService).notifyClipboardPasteComplete({
        targetUid: 'ws-1',
        documents: [pasted],
        action: 'copy',
      });
      fixture.detectChanges();
      browse.getBrowseFolderContents.mockClear();
      browse.getBrowseFolderContents.mockReturnValue(
        of({ folder, entries: [pasted], totalSize: 1 }),
      );

      vi.advanceTimersByTime(1499);
      expect(browse.getBrowseFolderContents).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(browse.getBrowseFolderContents).toHaveBeenCalledTimes(1);
      expect(component.entries().map((e) => e.uid)).toEqual(['copy-1']);
      expect(component.totalSize()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not touch the listing for a paste that produced no documents', () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();
    fixture.detectChanges();

    TestBed.inject(BrowseContextService).notifyClipboardPasteComplete({
      targetUid: 'ws-1',
      documents: [],
      action: 'copy',
    });
    fixture.detectChanges();

    expect(component.entries()).toEqual([]);
    expect(component.totalSize()).toBe(0);
  });

  /**
   * Each row's `nxs-thumbnail` fetches, shows and revokes its own image, so the page must not mint
   * an object URL for one: the blob-URL rule is held in one place.
   */
  it('mints no object URL for a listing thumbnail, on load or on reload', () => {
    const entry = doc({ uid: 'a', title: 'Alpha' });
    detail.fetchThumbnail.mockReturnValue(of(new Blob(['x'])));
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [entry], totalSize: 1 }));
    browse.getFolderContext.mockReturnValue(of(folder));

    component.loadContent();
    component.loadContent();

    expect(detail.fetchThumbnail).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(revoked).toEqual([]);
  });

  // ── Bulk delete ──

  it('blocks a bulk delete that includes a Collections folder with child collections', () => {
    const collectionsFolder = doc({
      uid: 'cols-1',
      title: 'Collections',
      type: 'Collections',
      contextParameters: { permissions: ['Remove'] },
    });
    const file = doc({ uid: 'f-1', contextParameters: { permissions: ['Remove'] } });
    component.entries.set([collectionsFolder, file]);
    selection.selectAll(['cols-1', 'f-1']);
    browse.hasChildCollections.mockReturnValue(of(true));
    detail.trashDocument.mockReturnValue(of(doc({ uid: 'f-1' })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(browse.hasChildCollections).toHaveBeenCalledWith('cols-1');
    expect(toast.error).toHaveBeenCalledWith(
      'Remove all collections from this folder before deleting it.',
      { duration: 5000 },
    );
    expect(detail.trashDocument).toHaveBeenCalledTimes(1);
    expect(detail.trashDocument).toHaveBeenCalledWith('f-1');
  });

  it('treats a failed child-collection check as blocking, rather than deleting anyway', () => {
    const collectionsFolder = doc({
      uid: 'cols-1',
      type: 'Collections',
      contextParameters: { permissions: ['Remove'] },
    });
    component.entries.set([collectionsFolder]);
    selection.selectAll(['cols-1']);
    browse.hasChildCollections.mockReturnValue(throwError(() => ({ status: 500 })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(detail.trashDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      'Remove all collections from this folder before deleting it.',
      { duration: 5000 },
    );
  });

  it('deletes an empty Collections folder in a bulk selection', () => {
    const collectionsFolder = doc({
      uid: 'cols-1',
      type: 'Collections',
      contextParameters: { permissions: ['Remove'] },
    });
    component.entries.set([collectionsFolder]);
    selection.selectAll(['cols-1']);
    browse.hasChildCollections.mockReturnValue(of(false));
    detail.trashDocument.mockReturnValue(of(collectionsFolder));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(detail.trashDocument).toHaveBeenCalledWith('cols-1');
    expect(toast.show).toHaveBeenCalledWith('Moved to trash');
  });

  it('skips selected documents the user cannot remove and reports how many', () => {
    component.entries.set([
      doc({ uid: 'a', contextParameters: { permissions: ['Read'] } }),
      doc({ uid: 'b', contextParameters: { permissions: ['Remove'] } }),
    ]);
    selection.selectAll(['a', 'b']);
    detail.trashDocument.mockReturnValue(of(doc({ uid: 'b' })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(toast.error).toHaveBeenCalledWith('Skipped 1 item without delete permission', {
      duration: 5000,
    });
    expect(detail.trashDocument).toHaveBeenCalledTimes(1);
    expect(detail.trashDocument).toHaveBeenCalledWith('b');
  });

  it('reports permission denied when no selected document may be removed', () => {
    component.entries.set([doc({ uid: 'a', contextParameters: { permissions: ['Read'] } })]);
    selection.selectAll(['a']);
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(detail.trashDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('reports the count that failed when a bulk delete only partly succeeds', () => {
    component.entries.set([
      doc({ uid: 'a', contextParameters: { permissions: ['Remove'] } }),
      doc({ uid: 'b', contextParameters: { permissions: ['Remove'] } }),
    ]);
    selection.selectAll(['a', 'b']);
    detail.trashDocument.mockImplementation((uid: string) =>
      uid === 'a' ? of(doc({ uid: 'a' })) : throwError(() => ({ status: 500 })),
    );
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(toast.show).toHaveBeenCalledWith('Moved to trash');
    expect(toast.error).toHaveBeenCalledWith('Failed to delete 1 item', { duration: 5000 });
  });

  it('reports a wholly failed bulk delete and keeps the selection', () => {
    component.entries.set([doc({ uid: 'a', contextParameters: { permissions: ['Remove'] } })]);
    selection.selectAll(['a']);
    detail.trashDocument.mockReturnValue(throwError(() => ({ status: 500 })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(toast.error).toHaveBeenCalledWith('Failed to delete');
    expect(selection.selectedIds()).toEqual(new Set(['a']));
  });

  it('pluralises the confirmation message for more than one trashed document', () => {
    component.entries.set([
      doc({ uid: 'a', contextParameters: { permissions: ['Remove'] } }),
      doc({ uid: 'b', contextParameters: { permissions: ['Remove'] } }),
    ]);
    selection.selectAll(['a', 'b']);
    detail.trashDocument.mockImplementation((uid: string) => of(doc({ uid })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(toast.show).toHaveBeenCalledWith('2 documents moved to trash');
    expect(selection.selectedIds()).toEqual(new Set());
  });

  it('does not delete anything when the bulk confirmation is dismissed', () => {
    component.entries.set([doc({ uid: 'a', contextParameters: { permissions: ['Remove'] } })]);
    selection.selectAll(['a']);
    dialogOpen.mockReturnValue({ afterClosed: () => of(false) });

    component.deleteDocument();

    expect(detail.trashDocument).not.toHaveBeenCalled();
    expect([...toast.show.mock.calls, ...toast.error.mock.calls]).toEqual([]);
  });

  // ── Single-document delete ──

  it('navigates to the parent folder after trashing the browsed document', () => {
    component.currentDoc.set(folder);
    detail.trashDocument.mockReturnValue(of(folder));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const treeRefresh = vi.spyOn(TestBed.inject(BrowseContextService), 'requestTreeRefresh');

    component.deleteDocument();

    expect(detail.trashDocument).toHaveBeenCalledWith('ws-1');
    expect(toast.show).toHaveBeenCalledWith('Moved to trash');
    expect(treeRefresh).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/browse/default-domain/workspaces');
  });

  it('refuses to trash a browsed document the user cannot remove', () => {
    component.currentDoc.set(doc({ ...folder, contextParameters: { permissions: ['Read'] } }));

    component.deleteDocument();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(detail.trashDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('reports a failed check for child collections instead of deleting the folder', () => {
    component.currentDoc.set(
      doc({
        uid: 'cols-1',
        type: 'Collections',
        path: '/default-domain/workspaces/Collections',
        contextParameters: { permissions: ['Remove'] },
      }),
    );
    component.entries.set([]);
    browse.hasChildCollections.mockReturnValue(throwError(() => ({ status: 500 })));

    component.deleteDocument();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to verify folder contents');
  });

  it('does nothing when there is neither a selection nor a browsed document', () => {
    component.deleteDocument();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(detail.trashDocument).not.toHaveBeenCalled();
  });

  it('reports the skipped count when some selected documents fail to load and none are removable', () => {
    component.entries.set([doc({ uid: 'a', contextParameters: { permissions: ['Read'] } })]);
    selection.selectAll(['a', 'b']);
    detail.getFullDocument.mockReturnValue(throwError(() => ({ status: 404 })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteDocument();

    expect(toast.error).toHaveBeenCalledWith('Skipped 1 item that could not be loaded', {
      duration: 5000,
    });
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
    expect(detail.trashDocument).not.toHaveBeenCalled();
  });

  // ── Collection rows ──

  it('isCollectionEntry recognises a collection row', () => {
    expect(component.isCollectionEntry(doc({ uid: 'c', type: 'Collection' }))).toBe(true);
    expect(component.isCollectionEntry(doc({ uid: 'f', type: 'File' }))).toBe(false);
  });

  it('openEditCollectionDialog refuses a collection the freshly loaded document cannot write', () => {
    const collection = doc({ uid: 'col-1', type: 'Collection' });
    detail.getFullDocument.mockReturnValue(
      of(doc({ ...collection, contextParameters: { permissions: ['Read'] } })),
    );

    component.openEditCollectionDialog(collection);

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('openEditCollectionDialog reloads the listing after a confirmed edit', () => {
    const collection = doc({ uid: 'col-1', type: 'Collection' });
    detail.getFullDocument.mockReturnValue(
      of(doc({ ...collection, contextParameters: { permissions: ['Write'] } })),
    );
    dialogOpen.mockReturnValue({ afterClosed: () => of(doc({ uid: 'col-1', title: 'Renamed' })) });
    const treeRefresh = vi.spyOn(TestBed.inject(BrowseContextService), 'requestTreeRefresh');
    const load = vi.spyOn(component, 'loadContent');

    component.openEditCollectionDialog(collection);

    expect(treeRefresh).toHaveBeenCalled();
    expect(load).toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('Collection updated');
  });

  it('openEditCollectionDialog reports a non-permission load failure distinctly', () => {
    detail.getFullDocument.mockReturnValue(throwError(() => ({ status: 500 })));

    component.openEditCollectionDialog(doc({ uid: 'col-1', type: 'Collection' }));

    expect(toast.error).toHaveBeenCalledWith('Failed to load collection');
  });

  it('deleteCollectionEntry refuses a collection the freshly loaded document cannot remove', () => {
    const collection = doc({ uid: 'col-1', type: 'Collection' });
    detail.getFullDocument.mockReturnValue(
      of(doc({ ...collection, contextParameters: { permissions: ['Read'] } })),
    );

    component.deleteCollectionEntry(collection);

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(detail.trashDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('deleteCollectionEntry reports a non-permission trash failure distinctly', () => {
    const collection = doc({ uid: 'col-1', type: 'Collection' });
    detail.getFullDocument.mockReturnValue(
      of(doc({ ...collection, contextParameters: { permissions: ['Remove'] } })),
    );
    detail.trashDocument.mockReturnValue(throwError(() => ({ status: 500 })));
    dialogOpen.mockReturnValue({ afterClosed: () => of(true) });

    component.deleteCollectionEntry(collection);

    expect(toast.error).toHaveBeenCalledWith('Failed to delete collection');
  });

  it('deleteCollectionEntry leaves the collection alone when the confirmation is dismissed', () => {
    const collection = doc({ uid: 'col-1', type: 'Collection' });
    detail.getFullDocument.mockReturnValue(
      of(doc({ ...collection, contextParameters: { permissions: ['Remove'] } })),
    );
    dialogOpen.mockReturnValue({ afterClosed: () => of(false) });

    component.deleteCollectionEntry(collection);

    expect(detail.trashDocument).not.toHaveBeenCalled();
  });

  it('deleteCollectionEntry reports a non-permission load failure distinctly', () => {
    detail.getFullDocument.mockReturnValue(throwError(() => ({ status: 500 })));

    component.deleteCollectionEntry(doc({ uid: 'col-1', type: 'Collection' }));

    expect(toast.error).toHaveBeenCalledWith('Failed to load collection');
  });
});
