import { provideZonelessChangeDetection, signal, type WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi, type MockInstance } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  EXTENSION_SLOTS,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';
import {
  BrowseService,
  DirectoryService,
  DocumentDetailService,
  SelectionService,
  TagService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';

import { BrowseComponent } from './browse';
import { mountHeaderActions } from './browse.spec-host';
import { testTranslateModule } from '@agentic-ui/testing/i18n';

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class {
  observe(): void {
    /* no-op */
  }
  unobserve(): void {
    /* no-op */
  }
  disconnect(): void {
    /* no-op */
  }
};

const WRITE = ['Read', 'Write', 'ReadWrite', 'AddChildren', 'Remove', 'Everything'];

const folder: NuxeoDocument = {
  uid: 'ws-1',
  title: 'Workspace',
  type: 'Workspace',
  path: '/default-domain/workspaces/ws-1',
  state: 'project',
  facets: ['Folderish'],
  lastModified: '2026-08-24T10:00:00.000Z',
  properties: {},
  contextParameters: { permissions: WRITE },
};

const file: NuxeoDocument = {
  uid: 'file-1',
  title: 'Readme.md',
  type: 'File',
  path: '/default-domain/workspaces/ws-1/readme',
  state: 'project',
  facets: ['Versionable', 'Downloadable', 'Commentable'],
  lastModified: '2026-08-24T10:00:00.000Z',
  properties: { 'file:content': { name: 'readme.md', data: 'blob' } },
  contextParameters: { permissions: WRITE },
};

const file2: NuxeoDocument = {
  ...file,
  uid: 'file-2',
  title: 'Second',
  path: `${folder.path}/second`,
};

const sub: NuxeoDocument = {
  ...folder,
  uid: 'sub-1',
  title: 'Sub',
  type: 'Folder',
  path: `${folder.path}/sub`,
};

/** The file, read in full as Browse reads a target: a favourite, so Favourite is pressed. */
const favourite: NuxeoDocument = {
  ...file,
  contextParameters: { permissions: WRITE, favorites: { isFavorite: true } },
};

/**
 * NXSAT-880: what a manifest's `group` and `pressedRule` do to Browse's header, through the only
 * route a customer has — the manifest signal `AppConfigService` publishes — and that a manifest
 * written before them renders exactly as it did.
 */
describe('BrowseComponent — header actions from a manifest', () => {
  let fixture: ComponentFixture<BrowseComponent>;
  let headerHost: ReturnType<typeof mountHeaderActions>;
  let component: BrowseComponent;
  let selection: SelectionService;
  let manifest: WritableSignal<{ extensionLayers: readonly unknown[] }>;
  let warn: MockInstance<typeof console.warn>;

  async function render(layers: readonly unknown[] = []) {
    manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: layers });
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [BrowseComponent, testTranslateModule()],
      providers: [
        provideNxsViewerLauncher(),
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: BrowseService,
          useValue: {
            // The page's folder tree reads the repository; it stays loading, which no spec here looks at.
            getNavTreeBootstrap: vi.fn(() => EMPTY),
            getByPath: vi.fn(() => of(folder)),
            getBrowseFolderTypes: vi.fn(() => EMPTY),
            getBrowseFolderContents: vi.fn(() =>
              of({ folder, entries: [file, file2, sub], totalSize: 3 }),
            ),
            getFolderContext: vi.fn(() => of(folder)),
            getChildren: vi.fn(() => of({ entries: [], totalSize: 0 })),
            getTrashedChildren: vi.fn(() => EMPTY),
          },
        },
        {
          provide: DocumentDetailService,
          useValue: {
            getFullDocument: vi.fn((uid: string) => (uid === file.uid ? of(favourite) : EMPTY)),
            getDocumentPermissions: vi.fn(() => EMPTY),
            fetchThumbnail: vi.fn(() => EMPTY),
            getAuditLog: vi.fn(() => of({ entries: [], totalSize: 0 })),
          },
        },
        {
          provide: DirectoryService,
          useValue: {
            getEventTypes: vi.fn(() => of([])),
            getEventCategories: vi.fn(() => of([])),
            getEntries: vi.fn(() => of([])),
            getAllL10nEntries: vi.fn(() => of([])),
          },
        },
        { provide: TagService, useValue: { searchTags: vi.fn(() => of([])) } },
        {
          provide: MatDialog,
          useValue: { open: vi.fn(() => ({ afterClosed: () => of(false) })) },
        },
        { provide: AppConfigService, useValue: { manifest } },
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.headerActions]: [...PACKAGED_HEADER_ACTIONS] },
        }),
      ],
    }).compileComponents();

    selection = TestBed.inject(SelectionService);
    selection.resetUiState();
    fixture = TestBed.createComponent(BrowseComponent);
    headerHost = mountHeaderActions(fixture);
    component = fixture.componentInstance;
    await settle();
    component.entries.set([file, file2, sub]);
    component.onActiveRowChange(file.uid);
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    headerHost.detect();
    await fixture.whenStable();
    fixture.detectChanges();
    headerHost.detect();
  }

  afterEach(() => {
    fixture?.destroy();
    selection?.resetUiState();
    warn?.mockRestore();
  });

  const short = (id: string) => id.replace('app.headerActions.', '');
  /** What the bar is given, reduced to what this ticket decides: section, group and toggle state. */
  const layout = () =>
    component.headerEntries().map((entry) => ({
      id: short(entry.id),
      overflow: entry.overflow,
      group: entry.group,
      pressed: entry.pressed,
    }));
  /** The entries a divider follows in one section, as the bar draws them. */
  const dividersAfter = (overflow: boolean) => {
    const section = component.headerEntries().filter((entry) => !!entry.overflow === overflow);
    return section
      .filter((entry, index) => {
        const next = section[index + 1];
        return !!entry.group && !!next?.group && entry.group !== next.group;
      })
      .map((entry) => short(entry.id));
  };
  /** Only our own console lines: Angular and the config service warn with their own. */
  const reports = () =>
    warn.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.includes('[agentic-ui-extensions]'));
  const entry = (id: string) =>
    component.headerEntries().find((candidate) => candidate.id === `app.headerActions.${id}`);

  /**
   * Today's output, written out: the one-target header for a favourite file, as NXSAT-882 shipped
   * it. Checked against the code before NXSAT-880 as well as after it.
   */
  const TODAY = [
    { id: 'copyLink', overflow: false, group: 'target', pressed: undefined },
    { id: 'addToCollection', overflow: false, group: 'target', pressed: undefined },
    { id: 'preview', overflow: false, group: 'target', pressed: undefined },
    { id: 'showDetails', overflow: false, group: 'details', pressed: false },
    { id: 'download', overflow: true, group: 'download', pressed: undefined },
    { id: 'startProcess', overflow: true, group: 'work', pressed: undefined },
    { id: 'favorite', overflow: true, group: 'work', pressed: true },
    { id: 'edit', overflow: true, group: 'work', pressed: undefined },
    { id: 'rename', overflow: true, group: 'work', pressed: undefined },
    { id: 'lock', overflow: true, group: 'work', pressed: undefined },
    { id: 'addToClipboard', overflow: true, group: 'organise', pressed: undefined },
    { id: 'move', overflow: true, group: 'organise', pressed: undefined },
    { id: 'copy', overflow: true, group: 'organise', pressed: undefined },
    { id: 'export', overflow: true, group: 'organise', pressed: undefined },
    { id: 'delete', overflow: true, group: 'organise', pressed: undefined },
    { id: 'information', overflow: true, group: 'manage', pressed: undefined },
    { id: 'manageVersions', overflow: true, group: 'manage', pressed: undefined },
    { id: 'permissions', overflow: true, group: 'manage', pressed: undefined },
    { id: 'history', overflow: true, group: 'manage', pressed: undefined },
    { id: 'share', overflow: true, group: 'manage', pressed: undefined },
    { id: 'subscribe', overflow: true, group: 'manage', pressed: false },
  ];

  it('renders the packaged header exactly as before with no manifest', async () => {
    await render();
    expect(layout()).toEqual(TODAY);
    expect(dividersAfter(false)).toEqual(['preview']);
    expect(dividersAfter(true)).toEqual(['download', 'lock', 'delete']);
  });

  it('renders a manifest written before NXSAT-880 exactly as before', async () => {
    await render([
      {
        $name: 'acme',
        overrides: {
          'app.headerActions.copyLink': { label: 'Copy URL', order: 15 },
          'app.headerActions.export': { visible: false },
          'app.headerActions.share': { rule: null },
        },
        slots: {
          headerActions: [
            {
              id: 'acme.headerActions.archive',
              label: 'Archive',
              icon: 'archive',
              order: 325,
              overflow: true,
              rule: 'app.rules.hasSelection',
            },
          ],
        },
      },
    ]);
    const expected = TODAY.filter((row) => row.id !== 'export');
    expected.splice(
      expected.findIndex((row) => row.id === 'copy'),
      0,
      { id: 'acme.headerActions.archive', overflow: true, group: 'organise', pressed: undefined },
    );
    expect(layout()).toEqual(expected);
    expect(entry('copyLink')?.label).toBe('Copy URL');
    expect(dividersAfter(true)).toEqual(['download', 'lock', 'delete']);
    expect(reports()).toEqual([]);
  });

  it('moves the menu’s divider when a manifest puts Delete in the manage group', async () => {
    await render([{ overrides: { 'app.headerActions.delete': { group: 'manage' } } }]);
    expect(entry('delete')?.group).toBe('manage');
    expect(dividersAfter(true)).toEqual(['download', 'lock', 'export']);
  });

  it('drops the row’s divider when a slots entry puts Show details in the target group', async () => {
    await render([
      { slots: { headerActions: [{ id: 'app.headerActions.showDetails', group: 'target' }] } },
    ]);
    expect(dividersAfter(false)).toEqual([]);
  });

  it('takes an entry out of every group with group: null', async () => {
    await render([{ overrides: { 'app.headerActions.download': { group: null } } }]);
    expect(entry('download')?.group).toBeUndefined();
    expect(dividersAfter(true)).toEqual(['lock', 'delete']);
  });

  it('makes Copy link a toggle from a manifest, announced as aria-pressed', async () => {
    await render([{ overrides: { 'app.headerActions.copyLink': { pressedRule: 'core.true' } } }]);
    expect(entry('copyLink')?.pressed).toBe(true);
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-action-id="app.headerActions.copyLink"]',
    );
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    // Preview, untouched, is still a plain button.
    const preview = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-action-id="app.headerActions.preview"]',
    );
    expect(preview).not.toBeNull();
    expect(preview?.hasAttribute('aria-pressed')).toBe(false);
  });

  it('lets an added toggle read the target’s state through a rule', async () => {
    await render([
      {
        slots: {
          headerActions: [
            {
              id: 'acme.headerActions.star',
              label: 'Star',
              icon: 'star',
              order: 35,
              rule: 'app.rules.hasSingleSelection',
              pressedRule: 'app.rules.isFavorite',
            },
            {
              id: 'acme.headerActions.unstarred',
              label: 'Unstarred',
              icon: 'star',
              order: 36,
              rule: 'app.rules.hasSingleSelection',
              pressedRule: { type: 'core.not', parameters: ['app.rules.isFavorite'] },
            },
          ],
        },
      },
    ]);
    const added = (id: string) => component.headerEntries().find((e) => e.id === id);
    expect(added('acme.headerActions.star')?.pressed).toBe(true);
    expect(added('acme.headerActions.unstarred')?.pressed).toBe(false);
  });

  it('lets a manifest pressedRule win over Browse’s own state, and null make a plain button', async () => {
    await render([
      {
        overrides: {
          'app.headerActions.favorite': { pressedRule: 'core.false' },
          'app.headerActions.showDetails': { pressedRule: null },
        },
      },
    ]);
    expect(entry('favorite')?.pressed).toBe(false);
    component.runHeaderEntry({ id: 'app.headerActions.showDetails', label: 'Show details' });
    await settle();
    expect(component.panelOpen()).toBe(true);
    expect(entry('showDetails')).not.toHaveProperty('pressed');
  });

  it('shows a toggle with an unknown rule as not pressed, and says so', async () => {
    await render([
      { overrides: { 'app.headerActions.copyLink': { pressedRule: 'app.rules.isFavourite' } } },
    ]);
    expect(entry('copyLink')?.pressed).toBe(false);
    expect(reports()).toContain(
      '[agentic-ui-extensions] app.headerActions.copyLink.pressedRule: unknown rule' +
        ' "app.rules.isFavourite"; shown not pressed',
    );
  });

  it('ignores a bad group, keeping the packaged one, and reports it', async () => {
    await render([{ $name: 'acme', overrides: { 'app.headerActions.delete': { group: 7 } } }]);
    expect(entry('delete')?.group).toBe('organise');
    expect(reports()).toContain(
      '[agentic-ui-extensions] overrides.app.headerActions.delete in acme: "group" must be a' +
        ' non-blank string, or null for no group, not a number, so "group" is ignored; nothing' +
        ' else is left in the override, so it changes nothing',
    );
  });
});
