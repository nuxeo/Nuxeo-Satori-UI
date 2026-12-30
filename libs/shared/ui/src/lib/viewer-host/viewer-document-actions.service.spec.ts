import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Subject, of, throwError, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NxsFolderPickerDialogComponent,
  NxsRenameDialogComponent,
  NxsToastService,
} from '@nuxeo/satori-platform/components';
import {
  ExtensionComponentRegistry,
  PACKAGED_HEADER_ACTIONS,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  BrowseService,
  DocumentChanges,
  DocumentDetailService,
  SelectionService,
  type DocumentChange,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { EditMetadataDialogComponent } from '../edit-metadata-dialog/edit-metadata-dialog';
import { ExportService } from '../export-dialog/export.service';
import { ShareDialogComponent } from '../share-dialog/share-dialog.component';
import { ViewerDocumentActions } from './viewer-document-actions.service';
import {
  VIEWER_PERMISSIONS_SCREEN_CONFIG,
  ViewerPermissionsScreenComponent,
} from './viewer-permissions-screen.component';

const WRITE = ['Read', 'Write', 'ReadWrite', 'Remove', 'Everything'];

function file(uid: string, overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid,
    title: `${uid}.pdf`,
    type: 'File',
    path: `/default-domain/workspaces/Claims/${uid}.pdf`,
    lastModified: '2026-12-01T00:00:00Z',
    facets: ['Versionable'],
    properties: { 'dc:title': `${uid}.pdf`, 'dc:description': 'Figures' },
    contextParameters: { permissions: WRITE },
    ...overrides,
  };
}

function context(
  doc: NuxeoDocument | null,
  flags: Record<string, boolean> = {},
): ExtensionRuleContext {
  return {
    document: doc,
    selection: [],
    selectionCount: doc ? 1 : 0,
    flags,
  } as unknown as ExtensionRuleContext;
}

/** The IDs the menu has to answer from any page (the story's list), and Publish, as Browse. */
const DOCUMENT_ACTION_IDS = [
  'app.headerActions.startProcess',
  'app.headerActions.favorite',
  'app.headerActions.edit',
  'app.headerActions.rename',
  'app.headerActions.lock',
  'app.headerActions.unlock',
  'app.headerActions.move',
  'app.headerActions.copy',
  'app.headerActions.export',
  'app.headerActions.delete',
  'app.headerActions.manageVersions',
  'app.headerActions.permissions',
  'app.headerActions.share',
  'app.headerActions.publish',
  'app.headerActions.subscribe',
];

describe('ViewerDocumentActions', () => {
  let actions: ViewerDocumentActions;
  let changes: DocumentChanges;
  let seen: DocumentChange[];
  let dialogResult: Observable<unknown>;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let detail: Record<string, ReturnType<typeof vi.fn>>;
  let browse: Record<string, ReturnType<typeof vi.fn>>;
  let exports: { open: ReturnType<typeof vi.fn> };

  const run = (id: string, ctx: ExtensionRuleContext) => {
    const handler = actions.handler(id);
    expect(handler, `${id} should have a handler`).toBeDefined();
    handler?.execute(ctx);
  };
  const openedWith = (component: unknown) =>
    dialog.open.mock.calls.find(([opened]) => opened === component);

  beforeEach(() => {
    dialogResult = of(undefined);
    dialog = { open: vi.fn(() => ({ afterClosed: () => dialogResult })) };
    toast = { show: vi.fn(), error: vi.fn() };
    detail = {
      getFullDocument: vi.fn((uid: string) => of(file(uid))),
      trashDocument: vi.fn(() => of({})),
      lockDocument: vi.fn(() => of({})),
      unlockDocument: vi.fn(() => of({})),
      subscribe: vi.fn(() => of({})),
      unsubscribe: vi.fn(() => of({})),
      addToFavorites: vi.fn(() => of({})),
      removeFromFavorites: vi.fn(() => of({})),
    };
    browse = {
      copyDocuments: vi.fn(() => of([])),
      moveDocuments: vi.fn(() => of([])),
      hasChildCollections: vi.fn(() => of(false)),
    };
    exports = { open: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        ViewerDocumentActions,
        { provide: MatDialog, useValue: dialog },
        { provide: NxsToastService, useValue: toast },
        { provide: DocumentDetailService, useValue: detail },
        { provide: BrowseService, useValue: browse },
        { provide: ExportService, useValue: exports },
      ],
    });
    actions = TestBed.inject(ViewerDocumentActions);
    changes = TestBed.inject(DocumentChanges);
    seen = [];
    changes.changes.subscribe((change) => seen.push(change));
  });

  afterEach(() => vi.restoreAllMocks());

  it('answers every document action of the header that the viewer offers', () => {
    for (const id of DOCUMENT_ACTION_IDS) expect(actions.handles(id), id).toBe(true);
    // Each is a packaged header action: none is invented here.
    const packaged = new Set(PACKAGED_HEADER_ACTIONS.map((action) => action.id));
    for (const id of DOCUMENT_ACTION_IDS) expect(packaged.has(id), id).toBe(true);
  });

  it('answers none of what the viewer does itself, leaves out, or runs on a selection', () => {
    for (const id of [
      'app.headerActions.information',
      'app.headerActions.showDetails',
      'app.headerActions.download',
      'app.headerActions.copyLink',
      'app.headerActions.preview',
      'app.bulkActions.addToClipboard',
      'app.bulkActions.compare',
      'app.headerActions.restore',
      'app.headerActions.deletePermanently',
      'toString',
    ]) {
      expect(actions.handles(id), id).toBe(false);
      expect(actions.handler(id), id).toBeUndefined();
    }
  });

  it('does nothing without a document in focus', () => {
    run('app.headerActions.rename', context(null));
    run('app.headerActions.delete', context(null));
    expect(dialog.open).not.toHaveBeenCalled();
  });

  describe('Rename', () => {
    it('opens the rename dialog for the document and reports the change once it is saved', () => {
      const renamed = new Subject<unknown>();
      dialogResult = renamed;
      run('app.headerActions.rename', context(file('a')));

      expect(openedWith(NxsRenameDialogComponent)?.[1]).toEqual({
        data: { documentId: 'a', title: 'a.pdf' },
      });
      // Load-bearing: nothing is reported before the server has accepted it.
      expect(seen).toEqual([]);
      renamed.next({ uid: 'a', title: 'Renamed.pdf' });
      expect(seen).toEqual([{ uid: 'a', kind: 'updated' }]);
      expect(toast.show).toHaveBeenCalledWith('Renamed to "Renamed.pdf"');
    });

    it('gives a ticked document its new name in the selection, and no other', () => {
      const selection = TestBed.inject(SelectionService);
      selection.selectAll(['a', 'b'], { a: 'a.pdf', b: 'b.pdf' });
      dialogResult = of({ uid: 'a', title: 'Renamed.pdf' });
      run('app.headerActions.rename', context(file('a')));
      expect([...selection.selectedIds()]).toEqual(['a', 'b']);
      expect(Object.fromEntries(selection.selectedLabels())).toEqual({
        a: 'Renamed.pdf',
        b: 'b.pdf',
      });
    });

    it('reports nothing when the dialog is cancelled', () => {
      run('app.headerActions.rename', context(file('a')));
      expect(seen).toEqual([]);
      expect(toast.show).not.toHaveBeenCalled();
    });

    it('refuses an immutable document, whose rule a manifest may have cleared', () => {
      run('app.headerActions.rename', context(file('a', { facets: ['Immutable'] })));
      expect(dialog.open).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe('Edit', () => {
    it('opens the metadata dialog with the document’s fields and reports the change', () => {
      dialogResult = of({ uid: 'a' });
      run('app.headerActions.edit', context(file('a')));
      const [, config] = openedWith(EditMetadataDialogComponent) ?? [];
      expect((config as { data: { uid: string; description: string } }).data).toMatchObject({
        uid: 'a',
        title: 'a.pdf',
        description: 'Figures',
      });
      expect(seen).toEqual([{ uid: 'a', kind: 'updated' }]);
    });

    it('gives a ticked document its edited title in the selection', () => {
      const selection = TestBed.inject(SelectionService);
      selection.selectAll(['a', 'b'], { a: 'a.pdf', b: 'b.pdf' });
      dialogResult = of({ uid: 'a', title: 'Edited.pdf' });
      run('app.headerActions.edit', context(file('a')));
      expect(Object.fromEntries(selection.selectedLabels())).toEqual({
        a: 'Edited.pdf',
        b: 'b.pdf',
      });
    });

    it('refuses a document the user may not write', () => {
      run(
        'app.headerActions.edit',
        context(file('a', { contextParameters: { permissions: ['Read'] } })),
      );
      expect(dialog.open).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe('Delete', () => {
    it('asks first, then moves the document to the trash and reports it removed', () => {
      dialogResult = of(true);
      run('app.headerActions.delete', context(file('a')));
      expect(openedWith(ConfirmDialogComponent)).toBeDefined();
      expect(detail['trashDocument']).toHaveBeenCalledWith('a');
      expect(seen).toEqual([{ uid: 'a', kind: 'removed' }]);
      expect(toast.show).toHaveBeenCalled();
    });

    it('takes only the deleted document out of the selection, before reporting it removed', () => {
      const selection = TestBed.inject(SelectionService);
      selection.selectAll(['a', 'b']);
      let selectedWhenReported: string[] = [];
      changes.changes.subscribe(() => (selectedWhenReported = [...selection.selectedIds()]));
      dialogResult = of(true);
      run('app.headerActions.delete', context(file('a')));
      expect([...selection.selectedIds()]).toEqual(['b']);
      expect(selectedWhenReported).toEqual(['b']);
    });

    it('leaves a selection without the document as it is', () => {
      const selection = TestBed.inject(SelectionService);
      selection.selectAll(['b']);
      dialogResult = of(true);
      run('app.headerActions.delete', context(file('a')));
      expect([...selection.selectedIds()]).toEqual(['b']);
    });

    it('does nothing when the confirmation is declined', () => {
      dialogResult = of(false);
      run('app.headerActions.delete', context(file('a')));
      expect(detail['trashDocument']).not.toHaveBeenCalled();
      expect(seen).toEqual([]);
    });

    it('says a refusal as such and reports nothing', () => {
      dialogResult = of(true);
      detail['trashDocument'].mockReturnValue(throwError(() => ({ status: 403 })));
      run('app.headerActions.delete', context(file('a')));
      expect(seen).toEqual([]);
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/permission/i));
    });
  });

  describe('Move and Copy', () => {
    it('moves to the folder chosen, from the one the document is in, and reports it moved', () => {
      dialogResult = of({ uid: 'folder', title: 'Archive', path: '/default-domain/Archive' });
      run('app.headerActions.move', context(file('a')));
      const [, config] = openedWith(NxsFolderPickerDialogComponent) ?? [];
      expect((config as { data: { currentParentPath?: string } }).data.currentParentPath).toBe(
        '/default-domain/workspaces/Claims',
      );
      expect(browse['moveDocuments']).toHaveBeenCalledWith(['a'], 'folder');
      // Load-bearing (NXSAT-941): `moved`, not `updated`, so the viewer steps on to the next file.
      expect(seen).toEqual([{ uid: 'a', kind: 'moved' }]);
    });

    it('reports the copy created, not the document on screen changed: the copy is another document', () => {
      dialogResult = of({ uid: 'folder', title: 'Archive', path: '/default-domain/Archive' });
      browse['copyDocuments'].mockReturnValue(of([file('a-copy')]));
      run('app.headerActions.copy', context(file('a')));
      expect(browse['copyDocuments']).toHaveBeenCalledWith(['a'], 'folder');
      expect(seen).toEqual([{ uid: 'a-copy', kind: 'created' }]);
      expect(toast.show).toHaveBeenCalled();
    });
  });

  describe('Publish', () => {
    /** The publish dialog resolves lazily (a customer's may replace it): held until released. */
    function holdTheDialog(): () => Promise<void> {
      let release: () => void = () => undefined;
      vi.spyOn(TestBed.inject(ExtensionComponentRegistry), 'resolve').mockReturnValue(
        new Promise((resolve) => (release = () => resolve(null))),
      );
      return async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
    }

    it('opens the dialog once it has loaded, while the file is still on screen', async () => {
      const loaded = holdTheDialog();
      actions.handler('app.headerActions.publish', () => true)?.execute(context(file('a')));
      await loaded();
      expect(dialog.open).toHaveBeenCalledTimes(1);
    });

    it('opens nothing when the viewer closed, or moved on, while the dialog was loading', async () => {
      const loaded = holdTheDialog();
      let onScreen = true;
      actions.handler('app.headerActions.publish', () => onScreen)?.execute(context(file('a')));
      onScreen = false;
      await loaded();
      expect(dialog.open).not.toHaveBeenCalled();
    });
  });

  describe('the toggles', () => {
    it('locks an unlocked document, in flight meanwhile, and reports it updated', () => {
      const answer = new Subject<unknown>();
      detail['lockDocument'].mockReturnValue(answer);
      run('app.headerActions.lock', context(file('a'), { locked: false }));
      expect(changes.inFlight().has('a')).toBe(true);
      // A second change while one is in flight is refused, as Browse refuses it.
      run('app.headerActions.lock', context(file('a'), { locked: false }));
      expect(detail['lockDocument']).toHaveBeenCalledTimes(1);
      // Nor a favourite meanwhile, of this document or another, as Browse.
      run('app.headerActions.favorite', context(file('b'), { favorite: false }));
      expect(detail['addToFavorites']).not.toHaveBeenCalled();

      answer.next({});
      answer.complete();
      expect(changes.inFlight().has('a')).toBe(false);
      expect(seen).toEqual([{ uid: 'a', kind: 'updated' }]);
    });

    it('unlocks a locked document, by the state the menu showed', () => {
      run('app.headerActions.unlock', context(file('a'), { locked: true }));
      expect(detail['unlockDocument']).toHaveBeenCalledWith('a');
      expect(detail['lockDocument']).not.toHaveBeenCalled();
    });

    it('says why a lock was refused, and is no longer in flight', () => {
      detail['lockDocument'].mockReturnValue(throwError(() => ({ status: 409 })));
      run('app.headerActions.lock', context(file('a'), { locked: false }));
      expect(seen).toEqual([]);
      expect(changes.inFlight().size).toBe(0);
      expect(toast.error).toHaveBeenCalled();
    });

    it('adds to and removes from the favourites by the state shown', () => {
      run('app.headerActions.favorite', context(file('a'), { favorite: false }));
      expect(detail['addToFavorites']).toHaveBeenCalledWith('a');
      run('app.headerActions.favorite', context(file('b'), { favorite: true }));
      expect(detail['removeFromFavorites']).toHaveBeenCalledWith('b');
      expect(seen).toEqual([
        { uid: 'a', kind: 'updated' },
        { uid: 'b', kind: 'updated' },
      ]);
    });

    it('subscribes and unsubscribes by the state shown', () => {
      run('app.headerActions.subscribe', context(file('a'), { subscribed: false }));
      run('app.headerActions.subscribe', context(file('b'), { subscribed: true }));
      expect(detail['subscribe']).toHaveBeenCalledWith('a');
      expect(detail['unsubscribe']).toHaveBeenCalledWith('b');
      expect(seen.map((change) => change.uid)).toEqual(['a', 'b']);
    });
  });

  it('exports the document on screen, with its renditions', () => {
    run('app.headerActions.export', context(file('a')));
    expect(exports.open).toHaveBeenCalledWith(
      { targets: [{ uid: 'a', title: 'a.pdf' }], renditions: true },
      expect.any(Function),
    );
  });

  it('shares the document’s own address', () => {
    run('app.headerActions.share', context(file('a')));
    const [, config] = openedWith(ShareDialogComponent) ?? [];
    expect((config as { data: { title: string; url: string } }).data).toEqual({
      title: 'a.pdf',
      url: expect.stringMatching(/\/doc\/a$/),
    });
  });

  it('opens the document page at Start Process and Versions', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    run('app.headerActions.startProcess', context(file('a')));
    run('app.headerActions.manageVersions', context(file('a')));
    expect(navigate.mock.calls).toEqual([
      [['/doc', 'a'], { queryParams: { open: 'startProcess' } }],
      [['/doc', 'a'], { queryParams: { open: 'versions' } }],
    ]);
  });

  describe('Permissions', () => {
    it('opens the file’s Permissions screen over the viewer, and leaves the page', () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      run('app.headerActions.permissions', context(file('a')));

      // Load-bearing: the screen is a layer over the viewer, so the page (and the viewer) stay.
      expect(navigate).not.toHaveBeenCalled();
      const [, config] = openedWith(ViewerPermissionsScreenComponent) ?? [];
      expect(config).toEqual({
        ...VIEWER_PERMISSIONS_SCREEN_CONFIG,
        // Load-bearing: the dialog is named, as its heading does not name it.
        ariaLabel: 'Permissions',
        data: { uid: 'a', title: 'a.pdf', kind: 'permissions' },
      });
    });

    it('opens the file’s History screen over the viewer, named History', () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      run('app.headerActions.history', context(file('a')));

      expect(navigate).not.toHaveBeenCalled();
      const [, config] = openedWith(ViewerPermissionsScreenComponent) ?? [];
      expect(config).toEqual({
        ...VIEWER_PERMISSIONS_SCREEN_CONFIG,
        ariaLabel: 'History',
        data: { uid: 'a', title: 'a.pdf', kind: 'history' },
      });
    });

    it('has the viewer read the file again when Back closes a screen that changed something', () => {
      const closed = new Subject<unknown>();
      dialogResult = closed;
      run('app.headerActions.permissions', context(file('a')));
      expect(seen).toEqual([]);
      closed.next(true);
      expect(seen).toEqual([{ uid: 'a', kind: 'updated' }]);
    });

    it('reports nothing when the screen closes with nothing changed', () => {
      dialogResult = of(false);
      run('app.headerActions.permissions', context(file('a')));
      expect(seen).toEqual([]);
    });

    it('opens nothing for a file that is no longer on screen', () => {
      actions.handler('app.headerActions.permissions', () => false)?.execute(context(file('a')));
      expect(dialog.open).not.toHaveBeenCalled();
    });
  });

  it('ends what is under way when the viewer host goes', () => {
    detail['lockDocument'].mockReturnValue(NEVER);
    run('app.headerActions.lock', context(file('a'), { locked: false }));
    expect(changes.inFlight().has('a')).toBe(true);
    TestBed.resetTestingModule();
    expect(changes.inFlight().has('a')).toBe(false);
  });
});
