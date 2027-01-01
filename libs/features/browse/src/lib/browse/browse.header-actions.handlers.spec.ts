import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  EMPTY_EXTENSION_RULE_CONTEXT,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  BrowseService,
  DirectoryService,
  DocumentChanges,
  DocumentDetailService,
  type DocumentChange,
  SelectionService,
  TagService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { NxsToastService, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';

import { BrowseComponent } from './browse';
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
/**
 * What each Browse header action does when run (NXSAT-882): the handlers behind the
 * `headerActions` slot, their outcomes and their failures.
 */
describe('BrowseComponent — header action handlers', () => {
  let fixture: ComponentFixture<BrowseComponent>;
  let component: BrowseComponent;
  let selection: SelectionService;
  let getFullDocument: ReturnType<typeof vi.fn>;
  /** What the next dialog closes with. */
  let dialogResult: unknown = false;
  let dialogOpen: ReturnType<typeof vi.spyOn>;

  async function render(full: (uid: string) => NuxeoDocument | undefined = () => undefined) {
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
            getByPath: vi.fn(() => of(folder)),
            getBrowseFolderTypes: vi.fn(() => EMPTY),
            getBrowseFolderContents: vi.fn(() =>
              of({ folder, entries: [file, file2, sub], totalSize: 3 }),
            ),
            getFolderContext: vi.fn(() => of(folder)),
            getChildren: vi.fn(() => of({ entries: [], totalSize: 0 })),
            getTrashedChildren: vi.fn(() => EMPTY),
            copyDocuments: vi.fn(() => of([])),
            moveDocuments: vi.fn(() => of([])),
          },
        },
        {
          provide: DocumentDetailService,
          useValue: {
            getFullDocument,
            getDocumentPermissions: vi.fn(() => EMPTY),
            fetchThumbnail: vi.fn(() => EMPTY),
            getAuditLog: vi.fn(() => of({ entries: [], totalSize: 0 })),
            addToFavorites: vi.fn(() => of({})),
            removeFromFavorites: vi.fn(() => of({})),
            lockDocument: vi.fn(() => of({})),
            unlockDocument: vi.fn(() => of({})),
            subscribe: vi.fn(() => of({})),
            unsubscribe: vi.fn(() => of({})),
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
          useValue: { open: vi.fn(() => ({ afterClosed: () => of(dialogResult) })) },
        },
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.headerActions]: PACKAGED_HEADER_ACTIONS },
        }),
      ],
    }).compileComponents();

    selection = TestBed.inject(SelectionService);
    selection.resetUiState();
    fixture = TestBed.createComponent(BrowseComponent);
    component = fixture.componentInstance;
    await settle();
    component.entries.set([file, file2, sub]);
    // The component imports MatDialogModule, which provides its own MatDialog: stub that one.
    dialogOpen = vi
      .spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
      .mockImplementation(() => ({ afterClosed: () => of(dialogResult) }) as never);
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    fixture?.destroy();
    selection?.resetUiState();
  });

  const detail = () =>
    TestBed.inject(DocumentDetailService) as unknown as Record<string, ReturnType<typeof vi.fn>>;
  const browse = () =>
    TestBed.inject(BrowseService) as unknown as Record<string, ReturnType<typeof vi.fn>>;
  const dialog = () => ({ open: dialogOpen });
  const toast = () => fixture.debugElement.injector.get(NxsToastService);
  const run = (id: string) =>
    component.runHeaderEntry({ id: `app.headerActions.${id}`, label: id });

  /** `file` as the one target, read in full with `state` merged in. */
  async function target(state: Partial<NuxeoDocument> = {}) {
    const full: NuxeoDocument = { ...file, ...state };
    await render((uid) => (uid === file.uid ? full : undefined));
    component.onActiveRowChange(file.uid);
    await settle();
    return full;
  }

  beforeEach(() => {
    dialogResult = false;
  });

  it('runs every single-target entry through its handler', async () => {
    await target();
    const handlers = {
      download: vi.spyOn(component, 'downloadEntry').mockImplementation(() => undefined),
      edit: vi.spyOn(component, 'editEntry').mockImplementation(() => undefined),
      rename: vi.spyOn(component, 'renameEntry').mockImplementation(() => undefined),
      share: vi.spyOn(component, 'openShareDialog').mockImplementation(() => undefined),
      export: vi.spyOn(component, 'openExportDialog').mockImplementation(() => undefined),
    };
    for (const id of Object.keys(handlers)) run(id);
    for (const [id, spy] of Object.entries(handlers)) {
      expect(spy, id).toHaveBeenCalledWith(expect.objectContaining({ uid: file.uid }));
    }
  });

  it('offers the open folder its own Edit and Delete with nothing targeted, and not with a target', async () => {
    await render();
    component.currentDoc.set(folder);
    await settle();
    const header = (): HTMLElement =>
      (fixture.nativeElement as HTMLElement).querySelector('.header-actions') as HTMLElement;
    const named = (name: string) => header().querySelector(`button[aria-label="${name}"]`);
    expect(named('Edit')).not.toBeNull();
    expect(named('Delete')).not.toBeNull();
    const edit = vi.spyOn(component, 'openEditDialog').mockImplementation(() => undefined);
    (named('Edit') as HTMLButtonElement).click();
    expect(edit).toHaveBeenCalled();

    component.onActiveRowChange(file.uid);
    await settle();
    expect(named('Edit')).toBeNull();
    expect(named('Delete')).toBeNull();
  });

  it('says what is selected in Card view, and clears it, as the list does', async () => {
    await render();
    component.setViewMode('card');
    component.onListSelectionChange([file.uid, file2.uid]);
    await settle();
    const summary = (fixture.nativeElement as HTMLElement).querySelector('.card-selection');
    expect(summary?.getAttribute('role')).toBe('status');
    expect(summary?.textContent).toContain('2 items selected.');
    (summary?.querySelector('.card-selection__clear') as HTMLButtonElement).click();
    await settle();
    expect(selection.selectedCount()).toBe(0);
    expect((fixture.nativeElement as HTMLElement).querySelector('.card-selection')).toBeNull();
  });

  it('Information opens the details panel', async () => {
    await target();
    component.panelOpen.set(false);
    run('information');
    expect(component.panelOpen()).toBe(true);
  });

  it('Copy link says so when the clipboard refuses', async () => {
    await target();
    vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(false);
    const error = vi.spyOn(toast(), 'error');
    run('copyLink');
    expect(error).toHaveBeenCalledWith('The link could not be copied.');
  });

  describe('Favourite, Lock and Notify Me', () => {
    it('adds to favourites, says so, and reads the target again', async () => {
      await target();
      const show = vi.spyOn(toast(), 'show');
      getFullDocument.mockClear();
      run('favorite');
      await settle();
      expect(detail()['addToFavorites']).toHaveBeenCalledWith(file.uid);
      expect(show).toHaveBeenCalledWith(expect.stringContaining('Readme.md'));
      expect(getFullDocument).toHaveBeenCalledWith(file.uid);
    });

    it('reads the listing again after a favourite or a lock, so the Flags column follows', async () => {
      await target();
      const reads = (): number => browse()['getBrowseFolderContents'].mock.calls.length;

      const afterRender = reads();
      run('favorite');
      await settle();
      expect(reads()).toBe(afterRender + 1);

      run('lock');
      await settle();
      expect(reads()).toBe(afterRender + 2);
    });

    it('does not read the listing again when a lock fails', async () => {
      await target();
      detail()['lockDocument'].mockReturnValue(throwError(() => ({ status: 500 })));
      const before = browse()['getBrowseFolderContents'].mock.calls.length;

      run('lock');
      await settle();

      expect(browse()['getBrowseFolderContents'].mock.calls.length).toBe(before);
    });

    it('takes a favourite out, and reports a failure', async () => {
      await target({
        contextParameters: { ...file.contextParameters, favorites: { isFavorite: true } },
      });
      detail()['removeFromFavorites'].mockReturnValue(throwError(() => new Error('boom')));
      const error = vi.spyOn(toast(), 'error');
      run('favorite');
      await settle();
      expect(detail()['removeFromFavorites']).toHaveBeenCalledWith(file.uid);
      expect(error).toHaveBeenCalledTimes(1);
    });

    it('locks an unlocked target and unlocks a locked one', async () => {
      await target();
      const show = vi.spyOn(toast(), 'show');
      run('lock');
      await settle();
      expect(detail()['lockDocument']).toHaveBeenCalledWith(file.uid);
      expect(show).toHaveBeenCalledTimes(1);

      await target({ lockOwner: 'jane' });
      run('unlock');
      await settle();
      expect(detail()['unlockDocument']).toHaveBeenCalledWith(file.uid);
    });

    it.each([
      [403, false, 'lockDocument'],
      [403, true, 'unlockDocument'],
      [409, false, 'lockDocument'],
      [409, true, 'unlockDocument'],
      [500, false, 'lockDocument'],
    ])('reports a %s from %s as its own message', async (status, locked, call) => {
      await target(locked ? { lockOwner: 'jane' } : {});
      detail()[call].mockReturnValue(throwError(() => ({ status })));
      const error = vi.spyOn(toast(), 'error');
      run(locked ? 'unlock' : 'lock');
      await settle();
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0][0]).not.toMatch(/^common\.|^browse\./);
    });

    it('subscribes, unsubscribes, and reports a failure', async () => {
      await target();
      run('subscribe');
      await settle();
      expect(detail()['subscribe']).toHaveBeenCalledWith(file.uid);

      await target({
        contextParameters: { ...file.contextParameters, subscribedNotifications: ['modification'] },
      });
      detail()['unsubscribe'].mockReturnValue(throwError(() => new Error('boom')));
      const error = vi.spyOn(toast(), 'error');
      run('subscribe');
      await settle();
      expect(detail()['unsubscribe']).toHaveBeenCalledWith(file.uid);
      expect(error).toHaveBeenCalledTimes(1);
    });

    it('stays busy until the target is read again, and keeps the new state if that read fails', async () => {
      await target();
      expect(component.headerEntries().find((e) => e.id.endsWith('.favorite'))?.pressed).toBe(
        false,
      );
      const reread = new Subject<NuxeoDocument>();
      getFullDocument.mockReturnValue(reread);
      run('favorite');
      await settle();
      const favourite = () =>
        component.headerEntries().find((e) => e.id === 'app.headerActions.favorite');
      expect(favourite()?.disabled).toBe(true);
      // A second click while the read is out does not add it again.
      run('favorite');
      expect(detail()['addToFavorites']).toHaveBeenCalledTimes(1);

      reread.error(new Error('offline'));
      await settle();
      expect(favourite()?.disabled).toBe(false);
      expect(favourite()?.pressed).toBe(true);
    });

    it('lets a slow first read of the target not overwrite the read after a toggle', async () => {
      await render();
      const first = new Subject<NuxeoDocument>();
      getFullDocument.mockReturnValueOnce(first);
      component.onActiveRowChange(file.uid);
      await settle();
      const favourite = {
        ...file,
        contextParameters: { ...file.contextParameters, favorites: { isFavorite: true } },
      };
      getFullDocument.mockReturnValue(of(favourite));
      (component as unknown as { refreshTarget(uid: string): void }).refreshTarget(file.uid);
      await settle();
      first.next(file);
      first.complete();
      await settle();
      expect(
        component.headerEntries().find((e) => e.id === 'app.headerActions.favorite')?.pressed,
      ).toBe(true);
    });

    it('lets a toggle on a target the user has left not cancel the read of the new one', async () => {
      await render();
      component.onActiveRowChange(file.uid);
      await settle();
      // The user moves to file2 while its read is still on its way.
      const second = new Subject<NuxeoDocument>();
      getFullDocument.mockReturnValueOnce(second);
      component.onActiveRowChange(file2.uid);
      await settle();
      // The toggle on file finishes now and asks to read file again: it is no longer the target.
      getFullDocument.mockClear();
      (component as unknown as { refreshTarget(uid: string): void }).refreshTarget(file.uid);
      expect(getFullDocument).not.toHaveBeenCalled();
      const favourite = {
        ...file2,
        contextParameters: { ...file2.contextParameters, favorites: { isFavorite: true } },
      };
      second.next(favourite);
      second.complete();
      await settle();
      const entry = component.headerEntries().find((e) => e.id === 'app.headerActions.favorite');
      expect(entry?.disabled).toBe(false);
      expect(entry?.pressed).toBe(true);
    });

    it('keeps the lock and subscription it made when the read after it fails', async () => {
      await target();
      getFullDocument.mockReturnValue(throwError(() => new Error('offline')));
      run('lock');
      await settle();
      const entry = (id: string) =>
        component.headerEntries().find((e) => e.id === `app.headerActions.${id}`);
      expect(entry('unlock')).toBeDefined();
      run('unlock');
      await settle();
      expect(detail()['unlockDocument']).toHaveBeenCalledWith(file.uid);
      expect(entry('lock')).toBeDefined();

      run('subscribe');
      await settle();
      expect(entry('subscribe')?.pressed).toBe(true);
      run('subscribe');
      await settle();
      expect(detail()['unsubscribe']).toHaveBeenCalledWith(file.uid);
    });

    it('ignores a second toggle while the first is in flight', async () => {
      await target();
      detail()['lockDocument'].mockReturnValue(EMPTY.pipe());
      const pending = new (await import('rxjs')).Subject<unknown>();
      detail()['lockDocument'].mockReturnValue(pending);
      run('lock');
      run('lock');
      run('favorite');
      run('subscribe');
      expect(detail()['lockDocument']).toHaveBeenCalledTimes(1);
      expect(detail()['addToFavorites']).not.toHaveBeenCalled();
      expect(detail()['subscribe']).not.toHaveBeenCalled();
      pending.complete();
    });
  });

  describe('Move, Copy and Delete', () => {
    it('moves several checked documents in one operation and clears the selection', async () => {
      await render();
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
      const show = vi.spyOn(toast(), 'show');
      run('move');
      await settle();
      expect(browse()['moveDocuments']).toHaveBeenCalledWith([file.uid, file2.uid], 'dest-1');
      expect(show).toHaveBeenCalledWith(expect.stringContaining('Archive'));
      expect(selection.selectedCount()).toBe(0);
    });

    it('copies several and keeps the selection', async () => {
      await render();
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
      run('copy');
      await settle();
      expect(browse()['copyDocuments']).toHaveBeenCalledWith([file.uid, file2.uid], 'dest-1');
      expect(selection.selectedCount()).toBe(2);
    });

    it.each([
      ['copy', 'copyDocuments', { status: 500 }],
      ['move', 'moveDocuments', { status: 500 }],
      ['move', 'moveDocuments', { status: 403 }],
    ])('reports a failed %s', async (operation, call, err) => {
      await render();
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
      browse()[call].mockReturnValue(throwError(() => err));
      const error = vi.spyOn(toast(), 'error');
      run(operation);
      await settle();
      expect(error).toHaveBeenCalledTimes(1);
    });

    it('does nothing when the picker is cancelled, or with no target', async () => {
      await render();
      component.copyOrMoveTargets('move');
      expect(dialog().open).not.toHaveBeenCalled();
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      run('move');
      await settle();
      expect(browse()['moveDocuments']).not.toHaveBeenCalled();
    });

    it('offers no checked folder, nor anything inside one, as the destination for several', async () => {
      await render();
      component.onListSelectionChange([file.uid, sub.uid]);
      await settle();
      dialogResult = { uid: 'inner', title: 'Inner', path: `${sub.path}/inner` };
      run('move');
      await settle();
      const data = (dialogOpen.mock.calls.at(-1) as unknown[])[1] as {
        data: { excludePaths?: readonly string[] };
      };
      expect(data.data.excludePaths).toEqual([sub.path]);
      expect(browse()['moveDocuments']).not.toHaveBeenCalled();
    });

    it('keeps a folder checked on an earlier page out of the destinations', async () => {
      await render();
      component.onListSelectionChange([sub.uid]);
      await settle();
      // The next page: the folder is no longer among the rows.
      component.entries.set([file2]);
      component.onListSelectionChange([sub.uid, file2.uid]);
      await settle();
      dialogResult = { uid: 'inner', title: 'Inner', path: `${sub.path}/inner` };
      run('move');
      await settle();
      const data = (dialogOpen.mock.calls.at(-1) as unknown[])[1] as {
        data: { excludePaths?: readonly string[] };
      };
      expect(data.data.excludePaths).toEqual([sub.path]);
      expect(browse()['moveDocuments']).not.toHaveBeenCalled();
    });

    it('keeps a folder checked in Card view on an earlier page out of the destinations', async () => {
      await render();
      component.setViewMode('card');
      component.toggleSelection(sub.uid);
      await settle();
      // The next page: the folder is no longer among the cards.
      component.entries.set([file2]);
      component.toggleSelection(file2.uid);
      await settle();
      dialogResult = { uid: 'inner', title: 'Inner', path: `${sub.path}/inner` };
      run('move');
      await settle();
      const data = (dialogOpen.mock.calls.at(-1) as unknown[])[1] as {
        data: { excludePaths?: readonly string[] };
      };
      expect(data.data.excludePaths).toEqual([sub.path]);
      expect(browse()['moveDocuments']).not.toHaveBeenCalled();
    });

    it.each([
      ['move', 'moveDocuments'],
      ['copy', 'copyDocuments'],
    ])(
      'cancels a %s of several still pending when Browse is left, and does not touch the next page',
      async (operation, call) => {
        await render();
        component.onListSelectionChange([file.uid, file2.uid]);
        await settle();
        dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
        const pending = new Subject<unknown>();
        browse()[call].mockReturnValue(pending);
        const show = vi.spyOn(toast(), 'show');
        const error = vi.spyOn(toast(), 'error');
        run(operation);
        await settle();
        expect(browse()[call]).toHaveBeenCalledWith([file.uid, file2.uid], 'dest-1');
        expect(pending.observed).toBe(true);

        // The picker has closed and its `afterClosed()` has completed: only the request is left.
        fixture.destroy();
        expect(pending.observed).toBe(false);

        pending.next([]);
        pending.complete();
        expect(selection.selectedCount()).toBe(2);
        expect(show).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      },
    );

    it('takes only the moved rows out of the selection, keeping one checked while the move ran', async () => {
      await render();
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
      const pending = new Subject<unknown>();
      browse()['moveDocuments'].mockReturnValue(pending);
      run('move');
      await settle();
      // The user checks another row before the move answers.
      selection.toggle(sub.uid, sub.title, null, sub.type);
      pending.next([]);
      pending.complete();
      await settle();
      expect([...selection.selectedIds()]).toEqual([sub.uid]);
    });

    it.each([
      ['move', 'moveDocuments'],
      ['copy', 'copyDocuments'],
    ] as const)(
      'cancels a %s of one row still pending when Browse is left, and does not touch the next page',
      async (operation, call) => {
        await render();
        component.onListSelectionChange([file.uid]);
        await settle();
        dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
        const pending = new Subject<unknown>();
        browse()[call].mockReturnValue(pending);
        const show = vi.spyOn(toast(), 'show');
        const error = vi.spyOn(toast(), 'error');
        component.copyOrMoveEntry(operation, file);
        await settle();
        expect(browse()[call]).toHaveBeenCalledWith([file.uid], 'dest-1');
        expect(pending.observed).toBe(true);

        fixture.destroy();
        expect(pending.observed).toBe(false);

        pending.next([]);
        pending.complete();
        expect(selection.isSelected(file.uid)).toBe(true);
        expect(show).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      },
    );

    it('cancels a row’s trash still pending when Browse is left, and does not touch the next page', async () => {
      await render();
      component.onListSelectionChange([file.uid]);
      await settle();
      dialogResult = true;
      const pending = new Subject<unknown>();
      const trashDocument = vi.fn(() => pending);
      detail()['trashDocument'] = trashDocument;
      const show = vi.spyOn(toast(), 'show');
      const error = vi.spyOn(toast(), 'error');
      component.trashEntry(file);
      await settle();
      expect(trashDocument).toHaveBeenCalledWith(file.uid);
      expect(pending.observed).toBe(true);

      fixture.destroy();
      expect(pending.observed).toBe(false);

      pending.next({});
      pending.complete();
      expect(selection.isSelected(file.uid)).toBe(true);
      expect(show).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it('moves one target through the row action', async () => {
      await target();
      const entry = vi.spyOn(component, 'copyOrMoveEntry').mockImplementation(() => undefined);
      run('copy');
      expect(entry).toHaveBeenCalledWith('copy', expect.objectContaining({ uid: file.uid }));
    });

    it('deletes one target as the row menu does, several as a batch', async () => {
      await target();
      const trash = vi.spyOn(component, 'trashEntry').mockImplementation(() => undefined);
      run('delete');
      expect(trash).toHaveBeenCalledWith(expect.objectContaining({ uid: file.uid }));

      const batch = vi.spyOn(component, 'deleteDocument').mockImplementation(() => undefined);
      component.onListSelectionChange([file.uid, file2.uid]);
      await settle();
      run('delete');
      expect(batch).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * The full-screen viewer runs these handlers on the file on screen, which is not Browse's target
   * once the user has stepped (NXSAT-872). They must act on the context's document and flip the
   * state its context carries, and report what they did through `DocumentChanges`.
   */
  describe('run with another document in focus', () => {
    const context = (flags: Record<string, boolean> = {}): ExtensionRuleContext => ({
      ...EMPTY_EXTENSION_RULE_CONTEXT,
      document: file2,
      selectionCount: 1,
      flags,
    });
    const execute = (id: string, flags: Record<string, boolean> = {}) =>
      TestBed.inject(ExtensionActionRegistry).execute(
        { id: `app.headerActions.${id}`, label: id },
        context(flags),
      );

    it('moves, copies and trashes the context’s document, not the target', async () => {
      await target();
      const entry = vi.spyOn(component, 'copyOrMoveEntry').mockImplementation(() => undefined);
      const trash = vi.spyOn(component, 'trashEntry').mockImplementation(() => undefined);
      execute('move');
      execute('copy');
      execute('delete');
      expect(entry).toHaveBeenCalledWith('move', file2);
      expect(entry).toHaveBeenCalledWith('copy', file2);
      expect(trash).toHaveBeenCalledWith(file2);
    });

    it('exports the context’s document, not the target', async () => {
      await target();
      const dialog = vi.spyOn(component, 'openExportDialog').mockImplementation(() => undefined);
      execute('export');
      expect(dialog).toHaveBeenCalledWith(file2);
    });

    it('offers every folder but the one the document is in now, wherever Browse is', async () => {
      await target();
      // The viewer's file was moved to B earlier: its read path says so, Browse is still in A.
      const movedPath = '/default-domain/workspaces/B/second';
      const moved: ExtensionRuleContext = { ...context(), document: { ...file2, path: movedPath } };
      TestBed.inject(ExtensionActionRegistry).execute(
        { id: 'app.headerActions.move', label: 'move' },
        moved,
      );
      const data = dialogOpen.mock.calls.at(-1)?.[1]?.data as { currentParentPath?: string };
      // Load-bearing: B is "already here", not Browse's folder A.
      expect(data.currentParentPath).toBe('/default-domain/workspaces/B');
      expect(component.currentDoc()?.path).not.toBe('/default-domain/workspaces/B');
    });

    it('flips the state the context carries, and reports the change', async () => {
      await target({ contextParameters: { permissions: WRITE, favorites: { isFavorite: true } } });
      const changes: DocumentChange[] = [];
      TestBed.inject(DocumentChanges).changes.subscribe((change) => changes.push(change));
      // The target is a favourite; the viewer's document is not, and is locked.
      execute('favorite', { favorite: false });
      expect(detail()['addToFavorites']).toHaveBeenCalledWith(file2.uid);
      expect(detail()['removeFromFavorites']).not.toHaveBeenCalled();
      execute('unlock', { locked: true });
      expect(detail()['unlockDocument']).toHaveBeenCalledWith(file2.uid);
      execute('subscribe', { subscribed: false });
      expect(detail()['subscribe']).toHaveBeenCalledWith(file2.uid);
      expect(changes).toEqual([
        { uid: file2.uid, kind: 'updated' },
        { uid: file2.uid, kind: 'updated' },
        { uid: file2.uid, kind: 'updated' },
      ]);
    });

    it('says a toggle is in flight until the server has answered, and refuses a second meanwhile', async () => {
      await target();
      const answer = new Subject<unknown>();
      detail()['lockDocument'] = vi.fn(() => answer);
      const changes = TestBed.inject(DocumentChanges);
      execute('lock', { locked: false });
      expect(changes.inFlight()).toEqual(new Set([file2.uid]));
      // The viewer disables the toggles on this; pressed anyway, Browse refuses it.
      execute('favorite', { favorite: false });
      expect(detail()['addToFavorites']).not.toHaveBeenCalled();
      answer.next({});
      answer.complete();
      expect(changes.inFlight().size).toBe(0);
    });

    it.each([
      ['favorite', 'addToFavorites', { favorite: false }],
      ['lock', 'lockDocument', { locked: false }],
      ['subscribe', 'subscribe', { subscribed: false }],
    ] as const)(
      'ends the in-flight %s when its request fails, so the toggles are not held disabled',
      async (id, call, flags) => {
        await target();
        const answer = new Subject<unknown>();
        detail()[call] = vi.fn(() => answer);
        const changes = TestBed.inject(DocumentChanges);
        execute(id, flags);
        expect(changes.inFlight()).toEqual(new Set([file2.uid]));
        answer.error({ status: 500 });
        // Load-bearing: the failure ends it, as a success does.
        expect(changes.inFlight().size).toBe(0);
      },
    );

    it('reports a rename and a trash once the server has taken them', async () => {
      await target();
      const changes: DocumentChange[] = [];
      TestBed.inject(DocumentChanges).changes.subscribe((change) => changes.push(change));
      dialogResult = { ...file2, title: 'Renamed' };
      execute('rename');
      expect(changes).toEqual([{ uid: file2.uid, kind: 'updated' }]);

      detail()['trashDocument'] = vi.fn(() => of({}));
      dialogResult = true;
      component.trashEntry(file2);
      expect(changes.at(-1)).toEqual({ uid: file2.uid, kind: 'removed' });
    });

    it('reports a move as moved, so the viewer steps on to the next file (NXSAT-941)', async () => {
      await target();
      const changes: DocumentChange[] = [];
      TestBed.inject(DocumentChanges).changes.subscribe((change) => changes.push(change));
      dialogResult = {
        uid: 'dest-1',
        title: 'Archive',
        path: '/default-domain/workspaces/Archive',
      };
      execute('move');
      expect(browse()['moveDocuments']).toHaveBeenCalledWith([file2.uid], 'dest-1');
      // Load-bearing: `moved`, not `updated`, which leaves the viewer on the moved file.
      expect(changes).toEqual([{ uid: file2.uid, kind: 'moved' }]);
    });
  });

  describe('Permissions on a folder', () => {
    it('opens the Permissions tab here when the folder is the one open', async () => {
      await render();
      const tab = vi.spyOn(component, 'onTabChange').mockImplementation(() => undefined);
      component.openPermissions({ ...folder, path: component.currentDoc()?.path ?? folder.path });
      expect(tab).toHaveBeenCalledWith(1);
    });

    it('goes to another folder in Browse to show its tab', async () => {
      await render();
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      run('permissions');
      component.openPermissions(sub);
      expect(navigate).toHaveBeenCalledWith([
        '/browse',
        'default-domain',
        'workspaces',
        'ws-1',
        'sub',
      ]);
    });

    it('keeps ?, # and % in a folder’s name as part of its path', async () => {
      await render();
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      component.openPermissions({ ...sub, path: `${folder.path}/Q1 #2? 50%` });
      const commands = navigate.mock.calls[0][0] as string[];
      expect(commands.at(-1)).toBe('Q1 #2? 50%');
      const url = router.serializeUrl(router.createUrlTree(commands));
      expect(router.parseUrl(url).root.children['primary'].segments.at(-1)?.path).toBe(
        'Q1 #2? 50%',
      );
    });
  });

  describe('History on a folder', () => {
    it('opens the History tab here when the folder is the one open', async () => {
      await render();
      const tab = vi.spyOn(component, 'onTabChange').mockImplementation(() => undefined);
      component.openHistory({ ...folder, path: component.currentDoc()?.path ?? folder.path });
      // Load-bearing: History's tab, not Permissions'.
      expect(tab).toHaveBeenCalledWith(2);
    });

    it('goes to another folder in Browse to show its History tab', async () => {
      await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      component.openHistory(sub);
      expect(navigate).toHaveBeenCalledWith([
        '/browse',
        'default-domain',
        'workspaces',
        'ws-1',
        'sub',
      ]);
    });
  });

  it('offers Publish the document’s renditions, or the standard ones', async () => {
    await target();
    const open = dialog().open;
    component.openPublishDialog({
      ...file,
      contextParameters: {
        ...file.contextParameters,
        renditions: [{ name: 'pdf' }, { name: 'custom' }],
      },
    });
    component.openPublishDialog(file);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    type Rendition = { name: string; label: string };
    const names: Rendition[][] = open.mock.calls.map(
      (call: unknown[]) => (call[1] as { data: { renditions: Rendition[] } }).data.renditions,
    );
    expect(names[0].map((r) => r.name)).toEqual(['pdf', 'custom']);
    expect(names[0][1].label).toBe('custom');
    expect(names[1].map((r) => r.name)).toEqual(['thumbnail', 'pdf', 'zipExport', 'xmlExport']);
  });

  it('refuses to edit an immutable document, as Rename does', async () => {
    await target();
    const error = vi.spyOn(toast(), 'error');
    component.editEntry({ ...file, facets: [...(file.facets ?? []), 'Immutable'] });
    expect(error).toHaveBeenCalledTimes(1);
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('reads the target again after a rename, so the header and panel show the new title', async () => {
    await target();
    dialogResult = { ...file, title: 'Renamed.md' };
    getFullDocument.mockClear();
    component.renameEntry(file);
    await settle();
    expect(getFullDocument).toHaveBeenCalledWith(file.uid);
  });

  it('reloads the panel target’s activity, not the folder’s, when the listing reloads', async () => {
    await target();
    component.panelOpen.set(true);
    await settle();
    const audit = detail()['getAuditLog'];
    dialogResult = { uid: 'dest-1', title: 'Archive', path: '/archive' };
    audit.mockClear();
    component.copyOrMoveEntry('copy', file);
    await settle();
    expect(browse()['copyDocuments']).toHaveBeenCalled();
    expect(audit).toHaveBeenCalled();
    expect(audit.mock.calls.every((call: unknown[]) => call[0] === file.uid)).toBe(true);
  });

  it('shows no details for one checked document it has not read, rather than the folder', async () => {
    await render();
    selection.toggle('off-page', 'Elsewhere', null, 'File', false);
    await settle();
    expect(component.detailsDoc()).toBeNull();
    expect(component.canTag()).toBe(false);
  });

  it('keeps the selection across pages (NXSAT-865) and shows its count and Clear in the list', async () => {
    await render();
    component.onListSelectionChange([file.uid, file2.uid]);
    component.goToPage(1);
    component.onListSortChange({ key: 'title', direction: 'asc' } as never);
    await settle();
    expect(selection.selectedCount()).toBe(2);
    // The header replaces the shell's selection bar here, so the list shows the message itself.
    const list = fixture.debugElement.query((el) => el.name === 'nxs-document-list')
      ?.componentInstance as { showSelectionMessage: () => boolean } | undefined;
    expect(list?.showSelectionMessage()).toBe(true);
  });

  it('clears one document’s activity before showing another’s, even when that read fails', async () => {
    await target();
    const audit = detail()['getAuditLog'];
    audit.mockReturnValue(of({ entries: [{ id: 'a-1' }], totalSize: 1 }));
    component.panelOpen.set(true);
    await settle();
    expect(component.activityEntries().length).toBe(1);

    audit.mockReturnValue(throwError(() => new Error('boom')));
    component.onActiveRowChange(file2.uid);
    await settle();
    expect(audit).toHaveBeenLastCalledWith(file2.uid, 5, 0);
    expect(component.activityEntries()).toEqual([]);
  });

  it('lets only the latest activity read land, after A, B and A again', async () => {
    type Log = { entries: { id: number }[]; totalSize: number };
    await target();
    const audit = detail()['getAuditLog'];
    const reads: { uid: string; read: Subject<Log> }[] = [];
    audit.mockImplementation((uid: string) => {
      const read = new Subject<Log>();
      reads.push({ uid, read });
      return read;
    });
    component.panelOpen.set(true);
    await settle();
    component.onActiveRowChange(file2.uid);
    await settle();
    component.onActiveRowChange(file.uid);
    await settle();
    const ofA = reads.filter((entry) => entry.uid === file.uid);
    expect(ofA.length).toBeGreaterThanOrEqual(2);
    const [first, latest] = [ofA[0].read, ofA.at(-1)!.read];

    // The first read of A answers last: it describes A before B, not what is on screen.
    first.next({ entries: [{ id: 1 }], totalSize: 1 });
    first.error(new Error('late'));
    await settle();
    expect(component.activityEntries()).toEqual([]);
    expect(component.activityLoading()).toBe(true);

    latest.next({ entries: [{ id: 2 }], totalSize: 1 });
    await settle();
    expect(component.activityEntries().map((entry) => entry.id)).toEqual([2]);
    expect(component.activityLoading()).toBe(false);
  });

  it('keeps the row state when reading the target fails', async () => {
    await render((uid) => (uid === file.uid ? file : undefined));
    getFullDocument.mockReturnValue(throwError(() => new Error('boom')));
    component.onActiveRowChange(file.uid);
    await settle();
    expect(component.singleTarget()?.uid).toBe(file.uid);
  });
});
