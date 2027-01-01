import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  EXTENSION_SLOTS,
  ExtensionOutletComponent,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';
import {
  BrowseService,
  DirectoryService,
  DocumentDetailService,
  SelectionService,
  TagService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { NxsViewerLauncher, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';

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

/** A Domain carries `NotCollectionMember`, so Nuxeo refuses it in a collection. */
const domain: NuxeoDocument = {
  ...folder,
  uid: 'domain-1',
  title: 'Domain',
  type: 'Domain',
  path: '/default-domain',
  facets: ['Folderish', 'NotCollectionMember', 'SuperSpace'],
};

/**
 * The Browse header's item actions (NXSAT-882): the row of icon actions and the More menu, resolved
 * from the packaged `headerActions` slot for the checked rows or the active row.
 */
describe('BrowseComponent — header actions', () => {
  let fixture: ComponentFixture<BrowseComponent>;
  let headerHost: ReturnType<typeof mountHeaderActions>;
  let component: BrowseComponent;
  let selection: SelectionService;
  let getFullDocument: ReturnType<typeof vi.fn>;

  async function render(
    full: (uid: string) => NuxeoDocument | undefined = () => undefined,
    extra: readonly ExtensionActionDescriptor[] = [],
  ) {
    getFullDocument = vi.fn((uid: string) => {
      const doc = full(uid);
      return doc ? of(doc) : EMPTY;
    });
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
            getFullDocument,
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
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.headerActions]: [...PACKAGED_HEADER_ACTIONS, ...extra] },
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
  });

  const inline = () => component.headerEntries().filter((entry) => !entry.overflow);
  const menu = () => component.headerEntries().filter((entry) => entry.overflow);
  const ids = (entries: readonly { id: string }[]) =>
    entries.map((entry) => entry.id.replace('app.headerActions.', ''));

  it('offers nothing, and keeps the folder controls, with no checked row and no active row', async () => {
    await render();

    expect(component.headerEntries()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.header-actions__divider')).toBeNull();
  });

  it('lays out the single-target row and menu in the guide’s order and groups', async () => {
    await render((uid) => (uid === file.uid ? file : undefined));
    component.onActiveRowChange(file.uid);
    await settle();

    expect(ids(inline())).toEqual(['copyLink', 'addToCollection', 'preview', 'showDetails']);
    expect(inline().map((entry) => entry.group)).toEqual(['target', 'target', 'target', 'details']);
    expect(ids(menu())).toEqual([
      'download',
      'startProcess',
      'favorite',
      'edit',
      'rename',
      'lock',
      'addToClipboard',
      'move',
      'copy',
      'export',
      'delete',
      'information',
      'manageVersions',
      'permissions',
      'history',
      'share',
      'subscribe',
    ]);
    // One divider between each pair of neighbouring groups: Download | work | organise | manage.
    const groups = menu().map((entry) => entry.group);
    expect([...new Set(groups)]).toEqual(['download', 'work', 'organise', 'manage']);
    expect(fixture.nativeElement.querySelector('.header-actions__divider')).not.toBeNull();
  });

  it('keeps three actions in the row with several checked: Copy link and Preview move into the menu, disabled', async () => {
    await render();
    selection.toggle(file.uid, file.title, null, file.type, false);
    selection.toggle(file2.uid, file2.title, null, file2.type, false);
    await settle();

    // Add to collection applies; the menu's first two entries take the two empty slots.
    expect(ids(inline())).toEqual(['addToCollection', 'downloadZip', 'addToClipboard']);
    const more = menu();
    // The refused pair lead the menu, in their own order, drawn disabled.
    expect(ids(more).slice(0, 2)).toEqual(['copyLink', 'preview']);
    expect(more.slice(0, 2).every((entry) => entry.disabled)).toBe(true);
    expect(ids(more)).toContain('compare');
    // What moved up is no longer in the menu.
    expect(ids(more)).not.toContain('downloadZip');
    expect(ids(more)).not.toContain('addToClipboard');
    // Show details is for one target, so it is not drawn.
    expect(ids(component.headerEntries())).not.toContain('showDetails');
    for (const single of ['download', 'information', 'edit', 'rename', 'publish']) {
      expect(ids(more)).not.toContain(single);
    }
    // Export is for several as well, between Copy and Delete: the dialog says "Export N items".
    expect(ids(more)).toEqual(expect.arrayContaining(['move', 'copy', 'export', 'delete']));
  });

  it('puts the row back when one file is checked again, and the promoted actions return to the menu', async () => {
    await render();
    selection.toggle(file.uid, file.title, null, file.type, false);
    selection.toggle(file2.uid, file2.title, null, file2.type, false);
    await settle();
    selection.toggle(file2.uid, file2.title, null, file2.type, false);
    await settle();

    expect(ids(inline())).toEqual(['copyLink', 'addToCollection', 'preview', 'showDetails']);
    expect(ids(menu())).not.toContain('copyLink');
    expect(ids(menu())).toContain('download');
    expect(menu().some((entry) => entry.disabled && /copyLink|preview/.test(entry.id))).toBe(false);
  });

  it('moves the eye into the menu, disabled, for a folder, and promotes the first menu action', async () => {
    await render();
    selection.toggle(sub.uid, sub.title, null, sub.type, false);
    await settle();

    const row = ids(inline());
    expect(row).not.toContain('preview');
    // Copy link and Add to collection stay; one menu action fills the third slot, before Show details.
    expect(row.slice(0, 2)).toEqual(['copyLink', 'addToCollection']);
    expect(row).toHaveLength(4);
    const first = menu()[0];
    expect(first.id).toBe('app.headerActions.preview');
    expect(first.disabled).toBe(true);
  });

  it('offers Add to collection for folders, which Nuxeo lets a collection hold', async () => {
    await render();
    selection.toggle(sub.uid, sub.title, null, sub.type, false);
    await settle();

    const add = component
      .headerEntries()
      .find((entry) => entry.id === 'app.headerActions.addToCollection');
    expect(add?.disabled).toBe(false);
    expect(add?.tooltip).toBeNull();
  });

  it('disables Add to collection, saying why, when Nuxeo refuses every target', async () => {
    await render();
    selection.toggle(domain.uid, domain.title, null, domain.type, true);
    await settle();

    const add = component
      .headerEntries()
      .find((entry) => entry.id === 'app.headerActions.addToCollection');
    expect(add?.disabled).toBe(true);
    expect(add?.tooltip).toBe("Can't be added to a collection");

    // A collectable document among the targets makes it available again.
    selection.toggle(sub.uid, sub.title, null, sub.type, false);
    await settle();
    const again = component
      .headerEntries()
      .find((entry) => entry.id === 'app.headerActions.addToCollection');
    expect(again?.disabled).toBe(false);
    expect(again?.tooltip).toBeNull();
  });

  it('marks a checked row as refused by its NotCollectionMember facet, not by being a folder', async () => {
    await render();
    component.entries.set([file, file2, sub, domain]);
    component.onListSelectionChange([sub.uid, domain.uid]);
    await settle();
    const flags = Object.fromEntries(
      selection.selectedItems().map((item) => [item.id, !!item.notCollectable]),
    );
    expect(flags).toEqual({ [sub.uid]: false, [domain.uid]: true });
  });

  it('shows Favourite pressed and Unlock in place of Lock once the target’s state is read', async () => {
    const favourite: NuxeoDocument = {
      ...file,
      lockOwner: 'Administrator',
      lockCreated: '2026-08-24T10:00:00.000Z',
      contextParameters: { permissions: WRITE, favorites: { isFavorite: true } },
    };
    await render((uid) => (uid === file.uid ? favourite : undefined));
    component.onActiveRowChange(file.uid);
    await settle();

    expect(getFullDocument).toHaveBeenCalledWith(file.uid);
    const entry = (id: string) =>
      component.headerEntries().find((candidate) => candidate.id === `app.headerActions.${id}`);
    expect(entry('favorite')?.pressed).toBe(true);
    expect(entry('favorite')?.disabled).toBe(false);
    expect(entry('unlock')).toBeDefined();
    expect(entry('lock')).toBeUndefined();
  });

  it('keeps the toggles disabled until the target’s state has arrived', async () => {
    await render(() => undefined);
    component.onActiveRowChange(file.uid);
    await settle();

    const favourite = component
      .headerEntries()
      .find((entry) => entry.id === 'app.headerActions.favorite');
    expect(favourite?.disabled).toBe(true);
  });

  describe('the target’s name in the labels (NXSAT-879)', () => {
    /** What the header passes the bar rendered by ID, as the registered implementation gets it. */
    const outletInputs = (): Readonly<Record<string, unknown>> => {
      // The bar is in the header template, which the spec mounts beside the page, so it is read off
      // the element rather than from the fixture's debug tree.
      const ng = (globalThis as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      const outlet = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('lib-extension-outlet'),
      ]
        .map((element) => ng.getComponent(element) as ExtensionOutletComponent)
        .find((candidate) => candidate.componentId() === 'nxs.primitives.actionBar');
      if (!outlet) throw new Error('no action bar outlet');
      return outlet.componentInputs() ?? {};
    };

    it('passes the active row’s name to the bar rendered by ID, and a blank one for a checked row', async () => {
      await render();
      component.onActiveRowChange(file.uid);
      await settle();
      expect(outletInputs()['targetName']).toBe('Readme.md');
      selection.toggle('x-1', 'Other', null, 'File', false);
      await settle();
      expect(outletInputs()['targetName']).toBe('');
    });

    /** A header button's accessible name: its aria-label, else its text minus what is hidden. */
    const nameOf = (id: string): string => {
      const button = (fixture.nativeElement as HTMLElement).querySelector(
        `.header-actions__bar button[data-action-id="app.headerActions.${id}"]`,
      );
      if (!button) throw new Error(`no header button ${id}`);
      const label = button.getAttribute('aria-label');
      if (label) return label;
      const copy = button.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    };

    it('names the active row in each header button, and leaves the menu entries plain', async () => {
      await render((uid) => (uid === file.uid ? file : undefined));
      component.onActiveRowChange(file.uid);
      await settle();

      expect(component.headerTargetName()).toBe('Readme.md');
      expect(nameOf('copyLink')).toBe('Copy link “Readme.md”');
      expect(nameOf('addToCollection')).toBe('Add to collection “Readme.md”');
      expect(nameOf('preview')).toBe('Preview “Readme.md”');
      expect(nameOf('showDetails')).toBe('Show details “Readme.md”');
      // The entries themselves stay plain: the bar adds the name, and only to its row.
      expect(component.headerEntries().map((entry) => entry.label)).not.toContain(
        'Copy link “Readme.md”',
      );
    });

    it('names a row by its path when it has no title, as the list does', async () => {
      await render();
      component.entries.set([{ ...file, title: ' ' }, file2, sub]);
      component.onActiveRowChange(file.uid);
      await settle();
      expect(component.headerTargetName()).toBe(file.path);
    });

    it('goes back to the plain names once a row is checked', async () => {
      await render();
      component.onActiveRowChange(file.uid);
      await settle();
      selection.toggle(file.uid, file.title, null, file.type, false);
      await settle();

      expect(component.targetCount()).toBe(1);
      expect(component.headerTargetName()).toBe('');
      expect(nameOf('copyLink')).toBe('Copy link');
    });

    it('keeps the names plain with several rows checked', async () => {
      await render();
      component.onActiveRowChange(file.uid);
      selection.toggle(file.uid, file.title, null, file.type, false);
      selection.toggle(file2.uid, file2.title, null, file2.type, false);
      await settle();

      expect(component.headerTargetName()).toBe('');
      expect(nameOf('addToCollection')).toBe('Add to collection');
    });

    it('drops the name when the active row ends', async () => {
      await render();
      component.onActiveRowChange(file.uid);
      await settle();
      component.onActiveRowChange(null);
      await settle();
      expect(component.headerTargetName()).toBe('');
    });
  });

  it('hands the active row to SelectionService, and ends it when a row is checked', async () => {
    await render();
    component.onActiveRowChange(file.uid);
    await settle();
    expect(selection.targets().map((target) => target.id)).toEqual([file.uid]);
    expect(selection.pageActions()).toBe(true);

    selection.toggle(file2.uid, file2.title, null, file2.type, false);
    await settle();
    expect(selection.targets().map((target) => target.id)).toEqual([file2.uid]);
  });

  it('withdraws the page actions flag on destroy, so the shell bar comes back elsewhere', async () => {
    await render();
    expect(selection.pageActions()).toBe(true);
    fixture.destroy();
    expect(selection.pageActions()).toBe(false);
  });

  it('Copy link copies the address the row opens at: a file in the viewer over its folder', async () => {
    await render();
    const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
    component.onActiveRowChange(file.uid);
    await settle();

    component.runHeaderEntry({ id: 'app.headerActions.copyLink', label: 'Copy link' });

    expect(copy).toHaveBeenCalledTimes(1);
    const url = new URL(copy.mock.calls[0][0] as string);
    // Load-bearing: `/doc/file-1` is the old document page, not where a click on the row opens it.
    expect(url.pathname).toMatch(/\/browse\/default-domain\/workspaces\/ws-1$/);
    expect(url.searchParams.get('preview')).toBe('file-1');
    expect(component.documentLink(sub)).toMatch(/\/browse\/default-domain\/workspaces\/ws-1\/sub$/);
  });

  it('Preview opens the full-screen viewer on the row, among the listing’s files (NXSAT-871)', async () => {
    await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const viewer = TestBed.inject(NxsViewerLauncher);
    component.onActiveRowChange(file2.uid);
    await settle();

    component.runHeaderEntry({ id: 'app.headerActions.preview', label: 'Preview' });

    // The folder is left out; the files keep the listing's order, and the viewer opens on the row.
    expect(viewer.session()).toEqual({ id: expect.any(Number), files: [file, file2], index: 1 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('opens a file’s name in the viewer, a folder in Browse and a Note on its page', async () => {
    const note: NuxeoDocument = {
      ...file,
      uid: 'note-1',
      title: 'Minutes',
      type: 'Note',
      path: `${folder.path}/minutes`,
      properties: { 'note:note': 'Agenda' },
    };
    await render();
    component.entries.set([sub, file, note, file2]);
    await settle();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const viewer = TestBed.inject(NxsViewerLauncher);
    const name = (uid: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        `tr[data-uid="${uid}"] .nxs-document-list__open`,
      ) as HTMLButtonElement;

    name(file2.uid).focus();
    name(file2.uid).click();
    // The Note is left out: Previous file from file2 goes to file, never to "No preview".
    expect(viewer.session()).toEqual({
      id: expect.any(Number),
      files: [file, file2],
      index: 1,
    });
    expect(navigate).not.toHaveBeenCalled();
    viewer.close();
    await settle();
    expect(document.activeElement).toBe(name(file2.uid));

    component.onRowClick(note);
    expect(navigate).toHaveBeenCalledWith('/doc/note-1');
    expect(viewer.session()).toBeNull();

    // Preview on a Note opens its page too, as it did before the viewer.
    navigate.mockClear();
    component.previewEntry(note);
    expect(navigate).toHaveBeenCalledWith('/doc/note-1');
    expect(viewer.session()).toBeNull();

    component.onRowClick(sub);
    expect(navigate).toHaveBeenCalledWith(`/browse${sub.path}`);
    expect(viewer.session()).toBeNull();
  });

  it('opens a document’s Start Process, Permissions, versions and History on its page', async () => {
    await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.onActiveRowChange(file.uid);
    await settle();

    component.runHeaderEntry({ id: 'app.headerActions.startProcess', label: 'Start Process' });
    component.runHeaderEntry({ id: 'app.headerActions.permissions', label: 'Permissions' });
    component.runHeaderEntry({ id: 'app.headerActions.manageVersions', label: 'Manage Versions' });
    component.runHeaderEntry({ id: 'app.headerActions.history', label: 'History' });

    expect(navigate.mock.calls.map((call) => call[1]?.queryParams?.['open'])).toEqual([
      'startProcess',
      'permissions',
      'versions',
      'history',
    ]);
  });

  it('Show details opens the details panel on the target, not the folder', async () => {
    await render((uid) => (uid === file.uid ? file : undefined));
    component.currentDoc.set(folder);
    component.onActiveRowChange(file.uid);
    await settle();

    component.runHeaderEntry({ id: 'app.headerActions.showDetails', label: 'Show details' });
    await settle();

    expect(component.panelOpen()).toBe(true);
    expect(component.detailsDoc()?.uid).toBe(file.uid);
    expect(
      component.headerEntries().find((entry) => entry.id === 'app.headerActions.showDetails')
        ?.pressed,
    ).toBe(true);
  });

  it('keeps a contributed action’s own tooltip, and Add to collection’s when it applies', async () => {
    await render(undefined, [
      {
        id: 'acme.headerActions.archive',
        label: 'Archive',
        icon: 'archive',
        tooltip: 'Archive needs a records licence',
        rule: 'app.rules.hasSelection',
      },
    ]);
    component.onActiveRowChange(file.uid);
    await settle();
    const entry = (id: string) => component.headerEntries().find((e) => e.id === id);
    expect(entry('acme.headerActions.archive')?.tooltip).toBe('Archive needs a records licence');
    expect(entry('app.headerActions.addToCollection')?.tooltip).toBeNull();
  });

  it('offers a collection neither Preview, Start Process nor Permissions, which its page cannot open', async () => {
    const collection: NuxeoDocument = {
      ...file,
      uid: 'col-1',
      title: 'Claims',
      type: 'Collection',
      facets: ['Collection', 'NotCollectionMember'],
    };
    await render((uid) => (uid === collection.uid ? collection : undefined));
    component.entries.set([file, collection]);
    component.onActiveRowChange(collection.uid);
    await settle();
    expect(ids(menu())).not.toContain('startProcess');
    expect(ids(menu())).not.toContain('permissions');
    expect(ids(inline())).not.toContain('preview');

    component.onActiveRowChange(file.uid);
    await settle();
    expect(ids(menu())).toEqual(expect.arrayContaining(['startProcess', 'permissions']));
    expect(ids(inline())).toContain('preview');
  });

  it('ends the active row when the list view changes to cards', async () => {
    await render();
    component.onActiveRowChange(file.uid);
    component.setViewMode('card');
    await settle();

    expect(component.activeRowId()).toBeNull();
    expect(component.headerEntries()).toEqual([]);
  });
});
