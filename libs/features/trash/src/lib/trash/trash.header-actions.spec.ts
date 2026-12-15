import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
  NxsConfirmDialogComponent,
  NxsToastService,
  NxsTrashListComponent,
} from '@nuxeo/satori-platform/components';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  EXTENSION_SLOTS,
  ExtensionOutletComponent,
  ExtensionActionRegistry,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';
import {
  DocumentDetailService,
  SearchService,
  SelectionService,
  TrashService,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';
import { of, throwError, type Observable } from 'rxjs';
import { vi, type MockInstance } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { TrashComponent } from './trash.component';

function trashed(n: number): NuxeoDocument {
  return {
    'entity-type': 'document',
    uid: `uid-${n}`,
    title: `Report ${n}.pdf`,
    type: 'File',
    path: `/ws/report-${n}`,
    isTrashed: true,
    facets: ['Versionable', 'Downloadable'],
    properties: { 'file:content': { name: `report-${n}.pdf` }, 'dc:created': '2026-12-01' },
    contextParameters: { permissions: ['Read', 'Write', 'Remove', 'Everything'] },
  } as unknown as NuxeoDocument;
}

function page(docs: NuxeoDocument[]): NuxeoDocumentList {
  return {
    entries: docs,
    resultsCount: docs.length,
    totalSize: docs.length,
    currentPageSize: docs.length,
    currentPageIndex: 0,
    numberOfPages: 1,
  };
}

/** A manifest entry that only a trashed target shows, as a customer could write for the Trash. */
const ACME_ARCHIVE: ExtensionActionDescriptor = {
  id: 'acme.headerActions.archiveTrashed',
  label: 'Archive',
  icon: 'archive',
  order: 346,
  overflow: true,
  rule: {
    type: 'core.some',
    parameters: ['app.rules.isTrashed', 'app.rules.isTrashedSelection'],
  },
};

/**
 * NXSAT-883: the Trash page's header offers the `headerActions` slot for the checked rows, or the
 * active row: Restore, then Delete permanently in More, through the list's own operations.
 */
describe('TrashComponent — header actions', () => {
  let fixture: ComponentFixture<TrashComponent>;
  let component: TrashComponent;
  let selection: SelectionService;
  let searchTrash: ReturnType<typeof vi.fn<() => Observable<NuxeoDocumentList>>>;
  let restoreDocument: ReturnType<typeof vi.fn<(uid: string) => Observable<unknown>>>;
  let moveToTrash: ReturnType<typeof vi.fn<(uid: string) => Observable<unknown>>>;
  let permanentlyDelete: ReturnType<typeof vi.fn<(uid: string) => Observable<void>>>;
  let dialogOpen: MockInstance<MatDialog['open']>;
  let toastShow: MockInstance<NxsToastService['show']>;
  let toastError: MockInstance<NxsToastService['error']>;

  async function render(extra: readonly ExtensionActionDescriptor[] = []): Promise<void> {
    searchTrash = vi.fn(() => of(page([trashed(1), trashed(2), trashed(3)])));
    restoreDocument = vi.fn(() => of({}));
    moveToTrash = vi.fn(() => of({}));
    permanentlyDelete = vi.fn(() => of(undefined));
    toastShow = vi.spyOn(NxsToastService.prototype, 'show').mockImplementation(() => undefined);
    toastError = vi.spyOn(NxsToastService.prototype, 'error').mockImplementation(() => undefined);
    dialogOpen = vi
      .spyOn(MatDialog.prototype, 'open')
      .mockImplementation(
        () => ({ afterClosed: () => of(true) }) as unknown as ReturnType<MatDialog['open']>,
      );
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [TrashComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: { navigateByUrl: vi.fn(), url: '/trash' } },
        {
          provide: TrashService,
          useValue: { searchTrash, restoreDocument, moveToTrash, permanentlyDelete },
        },
        { provide: SearchService, useValue: { deleteSavedSearch: vi.fn(() => of({})) } },
        {
          provide: DocumentDetailService,
          useValue: { fetchThumbnail: () => throwError(() => ({ status: 404 })) },
        },
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.headerActions]: [...PACKAGED_HEADER_ACTIONS, ...extra] },
        }),
      ],
    }).compileComponents();
    selection = TestBed.inject(SelectionService);
    selection.resetUiState();
    fixture = TestBed.createComponent(TrashComponent);
    component = fixture.componentInstance;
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
    vi.restoreAllMocks();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const ids = (entries: readonly { id: string }[]) =>
    entries.map((entry) => entry.id.replace(/^app\.headerActions\./, ''));
  const inline = () => component.headerEntries().filter((entry) => !entry.overflow);
  const menu = () => component.headerEntries().filter((entry) => entry.overflow);
  const rows = (): HTMLElement[] => [
    ...el().querySelectorAll<HTMLElement>('tr.nxs-document-list__row'),
  ];
  const check = async (...n: number[]): Promise<void> => {
    for (const i of n) {
      rows()[i].querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
      await settle();
    }
  };

  it('offers nothing, and draws no divider, with no checked row and no active row', async () => {
    await render();
    expect(component.headerEntries()).toEqual([]);
    expect(el().querySelector('.header-actions__divider')).toBeNull();
    expect(el().querySelector('.header-actions__bar')).toBeNull();
  });

  it('turns the shell’s selection bar off while it is on screen, and back on when it goes', async () => {
    await render();
    expect(selection.pageActions()).toBe(true);
    fixture.destroy();
    expect(selection.pageActions()).toBe(false);
    expect(selection.activeItem()).toBeNull();
  });

  it('offers one active row Restore, first in the row, and Delete permanently in More', async () => {
    await render();
    rows()[1].click();
    await settle();

    expect(component.activeRowId()).toBe('uid-2');
    expect(selection.targets().map((target) => target.id)).toEqual(['uid-2']);
    expect(ids(inline())).toEqual(['restore']);
    expect(inline()[0]).toMatchObject({ label: 'Restore', icon: 'restore', group: 'target' });
    expect(ids(menu())).toEqual(['deletePermanently']);
    expect(menu()[0]).toMatchObject({
      label: 'Delete permanently',
      icon: 'trash_x',
      group: 'organise',
      // UX guide, Components, "Expired Records": its label is in the error colour.
      destructive: true,
    });
    expect(inline()[0].destructive).toBeUndefined();
    // The header offers them after Save as, behind a divider; neither selection bar is drawn.
    expect(el().querySelector('.header-actions__divider')).not.toBeNull();
    expect(el().querySelector('.header-actions__bar')).not.toBeNull();
    expect(el().querySelector('.nxs-trash-list__selection')).toBeNull();
  });

  describe('the target’s name in the labels (NXSAT-879)', () => {
    /** What the header passes the bar rendered by ID, as the registered implementation gets it. */
    const outletInputs = (): Readonly<Record<string, unknown>> => {
      const outlet = fixture.debugElement
        .queryAll(By.directive(ExtensionOutletComponent))
        .map((debug) => debug.componentInstance as ExtensionOutletComponent)
        .find((candidate) => candidate.componentId() === 'nxs.primitives.actionBar');
      if (!outlet) throw new Error('no action bar outlet');
      return outlet.componentInputs() ?? {};
    };

    it('passes the active row’s name to the bar rendered by ID, and a blank one for a checked row', async () => {
      await render();
      rows()[1].click();
      await settle();
      expect(outletInputs()['targetName']).toBe('Report 2.pdf');
      selection.toggle('x-1', 'Other', null, 'File', false);
      await settle();
      expect(outletInputs()['targetName']).toBe('');
    });

    /** A header button's accessible name: its aria-label, else its text minus what is hidden. */
    const nameOf = (id: string): string => {
      const button = el().querySelector(`.header-actions__bar button[data-action-id="${id}"]`);
      if (!button) throw new Error(`no header button ${id}`);
      const label = button.getAttribute('aria-label');
      if (label) return label;
      const copy = button.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    };
    const RESTORE = 'app.headerActions.restore';

    it('names the active row in each header button', async () => {
      await render();
      rows()[1].click();
      await settle();
      expect(component.headerTargetName()).toBe('Report 2.pdf');
      expect(nameOf(RESTORE)).toBe('Restore “Report 2.pdf”');
    });

    it('goes back to the plain names once a row is checked, even the active one', async () => {
      await render();
      rows()[1].click();
      await settle();
      await check(1);
      expect(component.targetCount()).toBe(1);
      expect(component.headerTargetName()).toBe('');
      expect(nameOf(RESTORE)).toBe('Restore');
    });

    it('drops the name for a selection written elsewhere while a row stays active', async () => {
      // The list ends its active row when a box is checked; a selection from elsewhere does not.
      await render();
      rows()[1].click();
      await settle();
      selection.toggle('uid-3', 'Report 3.pdf', null, 'File', false);
      await settle();
      expect(component.activeRowId()).toBe('uid-2');
      expect(component.headerTargetName()).toBe('');
      expect(nameOf(RESTORE)).toBe('Restore');
    });

    it('keeps the names plain with several rows checked', async () => {
      await render();
      await check(0, 2);
      expect(component.headerTargetName()).toBe('');
      expect(nameOf(RESTORE)).toBe('Restore');
    });
  });

  it('never offers a trashed target Copy link or Add to Clipboard', async () => {
    await render();
    rows()[0].click();
    await settle();
    const one = ids(component.headerEntries());
    await check(0, 1);
    const several = ids(component.headerEntries());
    for (const offered of [one, several]) {
      expect(offered).not.toContain('copyLink');
      expect(offered).not.toContain('addToClipboard');
      expect(offered).not.toContain('addToCollection');
      expect(offered).not.toContain('delete');
    }
  });

  it('offers several checked rows the same two, with the documents as the selection', async () => {
    await render();
    await check(0, 2);

    expect([...selection.selectedIds()]).toEqual(['uid-1', 'uid-3']);
    expect(selection.selectedLabels().get('uid-1')).toBe('Report 1.pdf');
    expect(ids(inline())).toEqual(['restore']);
    expect(ids(menu())).toEqual(['deletePermanently']);
    const context = component.headerActionContext();
    expect(context.document).toBeNull();
    expect(context.selectionCount).toBe(2);
    expect(context.selection.map((doc) => doc.uid)).toEqual(['uid-1', 'uid-3']);
    // The list keeps the count and Clear selection; the header has Restore and Delete permanently.
    expect(el().querySelector('.nxs-trash-list__selection-count')?.textContent).toContain(
      '2 selected',
    );
    expect(el().querySelector('.nxs-trash-list__restore-selected')).toBeNull();
  });

  it('keeps a row checked on another page a trashed target, with Restore, not live actions', async () => {
    await render();
    await check(0);
    // The next page has other documents: the checked one is no longer shown.
    searchTrash.mockReturnValue(of(page([trashed(4), trashed(5)])));
    const list = fixture.debugElement.query(By.directive(NxsTrashListComponent))
      .componentInstance as unknown as { goToPage(index: number): void };
    list.goToPage(1);
    await settle();
    expect(component.shownDocuments().map((doc) => doc.uid)).toEqual(['uid-4', 'uid-5']);
    // And one Select all items read from the server, never shown on any page.
    selection.toggle('uid-9', 'Report 9.pdf', null, 'File');
    await settle();

    const context = component.headerActionContext();
    expect(context.selectionCount).toBe(2);
    expect(context.selection.map((doc) => [doc.uid, doc.title, doc.isTrashed])).toEqual([
      ['uid-1', 'Report 1.pdf', true],
      ['uid-9', 'Report 9.pdf', true],
    ]);
    expect(ids(inline())).toEqual(['restore']);
    expect(ids(menu())).toEqual(['deletePermanently']);
  });

  it('passes a header action’s tooltip on to the bar', async () => {
    await render([{ ...ACME_ARCHIVE, tooltip: 'Moves the selection to the archive' }]);
    await check(0);
    expect(component.headerEntries().find((entry) => entry.id === ACME_ARCHIVE.id)?.tooltip).toBe(
      'Moves the selection to the archive',
    );
  });

  it('reads a descriptor’s own group and pressedRule (NXSAT-880)', async () => {
    await render([
      { ...ACME_ARCHIVE, group: 'records', pressedRule: 'app.rules.isTrashedSelection' },
      { ...ACME_ARCHIVE, id: 'acme.headerActions.plain', order: 347, pressedRule: null },
    ]);
    await check(0);
    const entry = (id: string) => component.headerEntries().find((e) => e.id === id);
    // Its own group, after Delete permanently's organise group: a divider between the two.
    expect(entry(ACME_ARCHIVE.id)).toMatchObject({ group: 'records', pressed: true });
    // The next one names no group and joins the one before it; null makes a plain button.
    expect(entry('acme.headerActions.plain')?.group).toBe('records');
    expect(entry('acme.headerActions.plain')).not.toHaveProperty('pressed');
    // Packaged entries are untouched: no toggle, the packaged groups.
    expect(inline()[0]).not.toHaveProperty('pressed');
    expect(entry('app.headerActions.deletePermanently')?.group).toBe('organise');
  });

  it('restores the targets through the list, with the guide’s plural snackbar and Undo', async () => {
    await render();
    await check(0, 2);
    component.runHeaderEntry(inline()[0]);
    await settle();

    expect(restoreDocument.mock.calls.map(([uid]) => uid)).toEqual(['uid-1', 'uid-3']);
    expect(toastShow).toHaveBeenCalledWith(
      '2 items restored to their original locations.',
      expect.objectContaining({ dismissible: false }),
    );
    // The restored rows leave the page and the shared selection.
    expect(selection.selectedCount()).toBe(0);
    expect(component.shownDocuments().map((doc) => doc.uid)).toEqual(['uid-2']);
    expect(component.headerEntries()).toEqual([]);

    toastShow.mock.calls.at(-1)?.[1]?.action?.run();
    await settle();
    expect(moveToTrash.mock.calls.map(([uid]) => uid)).toEqual(['uid-1', 'uid-3']);
  });

  it('restores the active row with the singular snackbar', async () => {
    await render();
    rows()[1].click();
    await settle();
    component.runHeaderEntry(inline()[0]);
    await settle();
    expect(restoreDocument.mock.calls.map(([uid]) => uid)).toEqual(['uid-2']);
    expect(toastShow).toHaveBeenCalledWith(
      'Restored “Report 2.pdf” to its original location.',
      expect.objectContaining({ dismissible: false, action: expect.anything() }),
    );
  });

  it('keeps a target that failed to restore listed and selected, with an error', async () => {
    await render();
    restoreDocument.mockImplementation((uid) =>
      uid === 'uid-3' ? throwError(() => ({ status: 500 })) : of({}),
    );
    await check(0, 2);
    component.runHeaderEntry(inline()[0]);
    await settle();

    expect(toastError).toHaveBeenCalledWith('Could not restore 1 of 2 documents.');
    expect([...selection.selectedIds()]).toEqual(['uid-3']);
    expect(component.shownDocuments().map((doc) => doc.uid)).toEqual(['uid-2', 'uid-3']);
    expect(ids(inline())).toEqual(['restore']);
  });

  it('deletes permanently after the "I understand" dialog, with a snackbar but no Undo', async () => {
    await render();
    rows()[0].click();
    await settle();
    component.runHeaderEntry(menu()[0]);
    await settle();

    expect(dialogOpen).toHaveBeenCalledWith(
      NxsConfirmDialogComponent,
      expect.objectContaining({
        width: '480px',
        data: expect.objectContaining({
          acknowledgement: 'I understand this cannot be undone.',
          destructive: true,
        }),
      }),
    );
    expect(permanentlyDelete).toHaveBeenCalledWith('uid-1');
    expect(toastShow).toHaveBeenCalledWith('Permanently deleted “Report 1.pdf”.', {
      dismissible: false,
    });
    expect(toastShow.mock.calls.at(-1)?.[1]?.action).toBeUndefined();
  });

  it('lets a manifest add a Trash-only entry by rule, and a customer handler run it', async () => {
    await render([ACME_ARCHIVE]);
    const run = vi.fn();
    TestBed.inject(ExtensionActionRegistry).register({
      'acme.headerActions.archiveTrashed': { execute: run },
    });
    await check(0, 1);
    expect(ids(menu())).toEqual(['deletePermanently', 'acme.headerActions.archiveTrashed']);
    // Only the packaged Delete permanently is drawn as destructive; a manifest entry is not.
    expect(menu()[1].destructive).toBeUndefined();
    // An entry a manifest adds joins the group of the entry before it.
    expect(menu()[1].group).toBe('organise');
    component.runHeaderEntry(menu()[1]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('hands the list the shared selection and active row, with its own bar off', async () => {
    await render();
    const inputs = (component as unknown as { listInputs(): Record<string, unknown> }).listInputs();
    expect(inputs).toMatchObject({ activatable: true, hideSelectionBar: true, selectedIds: [] });
    selection.toggle('uid-2', 'Report 2.pdf');
    await settle();
    expect(rows()[1].getAttribute('aria-selected')).toBe('true');
  });
});
