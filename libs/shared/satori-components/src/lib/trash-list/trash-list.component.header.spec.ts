import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import {
  DocumentDetailService,
  TrashService,
  type NuxeoDocument,
  type NuxeoDocumentList,
  type TrashSearchParams,
} from '@nuxeo/satori-platform/nuxeo-client';
import { of, throwError, type Observable } from 'rxjs';
import { vi, type MockInstance } from 'vitest';

import { NxsToastService, type NxsToastOptions } from '../toast/toast.service';
import { NxsTrashListComponent, type NxsTrashListControl } from './trash-list.component';

/**
 * NXSAT-883: what a page header that offers the trash's actions needs from the list — a two-way
 * selection, an active row, its own selection bar turned off, and a control to restore and delete
 * through — and the Undo a restore now offers.
 */
function doc(n: number): NuxeoDocument {
  return {
    'entity-type': 'document',
    uid: `uid-${n}`,
    title: `Note ${n}`,
    type: 'Note',
    path: `/ws/note-${n}`,
    isTrashed: true,
    properties: { 'dc:created': '2026-10-01T10:00:00.000Z' },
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

type Internals = {
  setSelected(uid: string, on: boolean): void;
  restore(docs: readonly NuxeoDocument[]): void;
  purge(docs: readonly NuxeoDocument[]): void;
  documents(): readonly NuxeoDocument[];
  goToPage(index: number): void;
  setView(view: 'table' | 'grid' | 'list'): void;
};

describe('NxsTrashListComponent for a page header', () => {
  let fixture: ComponentFixture<NxsTrashListComponent>;
  let searchTrash: ReturnType<
    typeof vi.fn<(params: TrashSearchParams) => Observable<NuxeoDocumentList>>
  >;
  let restoreDocument: ReturnType<typeof vi.fn<(uid: string) => Observable<unknown>>>;
  let moveToTrash: ReturnType<typeof vi.fn<(uid: string) => Observable<unknown>>>;
  let permanentlyDelete: ReturnType<typeof vi.fn<(uid: string) => Observable<void>>>;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let toastShow: MockInstance<NxsToastService['show']>;
  let toastError: MockInstance<NxsToastService['error']>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const internals = (): Internals => fixture.componentInstance as unknown as Internals;
  const titles = (): string[] =>
    internals()
      .documents()
      .map((d) => d.title);

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function create(inputs: Record<string, unknown> = {}): Promise<void> {
    fixture = TestBed.createComponent(NxsTrashListComponent);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    await render();
  }

  /** The options the last `show` was called with. */
  const lastShowOptions = (): NxsToastOptions | undefined => toastShow.mock.calls.at(-1)?.[1];

  beforeEach(async () => {
    searchTrash = vi.fn(() => of(page([doc(1), doc(2), doc(3)])));
    restoreDocument = vi.fn(() => of({}));
    moveToTrash = vi.fn(() => of({}));
    permanentlyDelete = vi.fn(() => of(undefined));
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(true) }));
    toastShow = vi.spyOn(NxsToastService.prototype, 'show').mockImplementation(() => undefined);
    toastError = vi.spyOn(NxsToastService.prototype, 'error').mockImplementation(() => undefined);
    await TestBed.configureTestingModule({
      imports: [NxsTrashListComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: TrashService,
          useValue: { searchTrash, restoreDocument, moveToTrash, permanentlyDelete },
        },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        {
          provide: DocumentDetailService,
          useValue: { fetchThumbnail: () => throwError(() => ({ status: 404 })) },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('selection binding', () => {
    it('checks the rows it is given, and tells both the handler and the output what the user checks', async () => {
      const handler = vi.fn();
      await create({ selectedIds: ['uid-2'], selectionHandler: handler });
      const checked = () =>
        [...el().querySelectorAll('tr.nxs-document-list__row')].map(
          (row) => row.getAttribute('aria-selected') === 'true',
        );
      expect(checked()).toEqual([false, true, false]);
      // Bound from outside: nothing echoes back.
      expect(handler).not.toHaveBeenCalled();

      const emitted: (readonly string[])[] = [];
      fixture.componentInstance.selectedIds.subscribe((ids) => emitted.push(ids));
      internals().setSelected('uid-3', true);
      expect(handler).toHaveBeenLastCalledWith(['uid-2', 'uid-3']);
      expect(emitted.at(-1)).toEqual(['uid-2', 'uid-3']);
      // The same selection again is not news.
      internals().setSelected('uid-3', true);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('keeps the selection across pages (NXSAT-865), and ends it with another search, saying so', async () => {
      const handler = vi.fn();
      await create({ selectedIds: ['uid-1', 'uid-3'], selectionHandler: handler });
      searchTrash.mockReturnValue(of(page([doc(4), doc(5)])));
      internals().goToPage(1);
      await render();
      expect(fixture.componentInstance.selectedIds()).toEqual(['uid-1', 'uid-3']);
      expect(handler).not.toHaveBeenCalled();

      fixture.componentRef.setInput('filters', {
        fullText: 'x',
        path: '/',
        author: '',
        sizeRanges: [],
      });
      await render();
      expect(handler).toHaveBeenLastCalledWith([]);
    });
  });

  describe('own selection bar', () => {
    it('shows it for a selection by default, as before', async () => {
      await create({ selectedIds: ['uid-1'] });
      expect(el().querySelector('.nxs-trash-list__selection')).not.toBeNull();
    });

    it('keeps only the count and Clear selection when the host offers the actions in its header', async () => {
      const handler = vi.fn();
      await create({ selectedIds: ['uid-1'], hideSelectionBar: true, selectionHandler: handler });
      const bar = el().querySelector('.nxs-trash-list__selection');
      expect(bar?.querySelector('.nxs-trash-list__selection-count')?.textContent).toContain(
        '1 selected',
      );
      expect(el().querySelector('.nxs-trash-list__restore-selected')).toBeNull();
      expect(el().querySelector('.nxs-trash-list__purge-selected')).toBeNull();
      // The rows' own menus stay.
      expect(el().querySelectorAll('tr.nxs-document-list__row')).toHaveLength(3);

      bar?.querySelector<HTMLButtonElement>('button')?.click();
      await render();
      expect(handler).toHaveBeenLastCalledWith([]);
      expect(el().querySelector('.nxs-trash-list__selection')).toBeNull();
    });

    it('keeps the count in the grid view too, where there is no table message', async () => {
      await create({ selectedIds: ['uid-1', 'uid-2'], hideSelectionBar: true });
      internals().setView('grid');
      await render();
      expect(el().querySelector('.nxs-trash-list__selection-count')?.textContent).toContain(
        '2 selected',
      );
    });

    it('leaves the bar out where the table already says what is selected', async () => {
      searchTrash.mockReturnValue(
        of({
          ...page([doc(1), doc(2), doc(3)]),
          totalSize: 90,
          resultsCount: 90,
          isNextPageAvailable: true,
        }),
      );
      await create({ selectedIds: ['uid-1'], hideSelectionBar: true });
      expect(el().querySelector('.nxs-trash-list__selection')).toBeNull();
    });
  });

  describe('active row', () => {
    const row = (n: number): HTMLElement =>
      el().querySelectorAll<HTMLElement>('tr.nxs-document-list__row')[n];

    it('makes a clicked row active rather than opening it, when activatable', async () => {
      const opened = vi.fn();
      const active = vi.fn();
      await create({ activatable: true, activeHandler: active, openHandler: opened });
      row(1).click();
      await render();
      expect(active).toHaveBeenLastCalledWith('uid-2');
      expect(fixture.componentInstance.activeId()).toBe('uid-2');
      expect(row(1).getAttribute('aria-current')).toBe('true');
      expect(opened).not.toHaveBeenCalled();
    });

    it('ends the active row when a row is checked', async () => {
      const active = vi.fn();
      await create({ activatable: true, activeHandler: active });
      row(0).click();
      await render();
      expect(active).toHaveBeenLastCalledWith('uid-1');
      // The user ticks a row in the table: the selection is what the page acts on now.
      row(2).querySelector<HTMLInputElement>('mat-checkbox input')!.click();
      await render();
      expect(active).toHaveBeenLastCalledWith(null);
      expect(fixture.componentInstance.selectedIds()).toEqual(['uid-3']);
    });

    it('has an active row by default, as the list has had since NXSAT-865', async () => {
      const opened = vi.fn();
      const active = vi.fn();
      await create({ activeHandler: active, openHandler: opened });
      row(0).click();
      await render();
      expect(active).toHaveBeenLastCalledWith('uid-1');
      expect(opened).not.toHaveBeenCalled();
    });

    it('ends the active row on leaving the table, so no header acts on a row nothing marks', async () => {
      const active = vi.fn();
      await create({ activeHandler: active });
      row(1).click();
      await render();
      expect(active).toHaveBeenLastCalledWith('uid-2');
      internals().setView('grid');
      await render();
      expect(active).toHaveBeenLastCalledWith(null);
      expect(fixture.componentInstance.activeId()).toBeNull();
      internals().setView('table');
      await render();
      expect(fixture.componentInstance.activeId()).toBeNull();
      expect(row(1).getAttribute('aria-current')).toBeNull();
    });

    it('ends the active row when activation is turned off', async () => {
      const active = vi.fn();
      await create({ activeHandler: active });
      row(0).click();
      await render();
      fixture.componentRef.setInput('activatable', false);
      await render();
      expect(active).toHaveBeenLastCalledWith(null);
      expect(fixture.componentInstance.activeId()).toBeNull();
    });

    it('opens a clicked row when activatable is turned off', async () => {
      const opened = vi.fn();
      const active = vi.fn();
      await create({ activatable: false, openHandler: opened, activeHandler: active });
      row(0).click();
      await render();
      expect(opened).toHaveBeenCalledWith(doc(1));
      expect(active).not.toHaveBeenCalled();
      expect(row(0).getAttribute('aria-current')).toBeNull();
    });
  });

  describe('control', () => {
    it('hands the host a control that restores and deletes what is on the page, by id', async () => {
      let control: NxsTrashListControl | null = null;
      await create({ controlHandler: (c: NxsTrashListControl | null) => (control = c) });
      expect(control).not.toBeNull();

      control!.restore(['uid-2', 'uid-missing']);
      await render();
      expect(restoreDocument.mock.calls.map(([uid]) => uid)).toEqual(['uid-2']);

      control!.purge(['uid-1']);
      await render();
      expect(dialogOpen).toHaveBeenCalledTimes(1);
      expect(permanentlyDelete).toHaveBeenCalledWith('uid-1');
    });

    it('takes the control back when it is destroyed, or handed to another host', async () => {
      const first = vi.fn();
      const second = vi.fn();
      await create({ controlHandler: first });
      fixture.componentRef.setInput('controlHandler', second);
      await render();
      expect(first).toHaveBeenLastCalledWith(null);
      expect(second).toHaveBeenLastCalledWith(
        expect.objectContaining({ restore: expect.any(Function) }),
      );
      fixture.destroy();
      expect(second).toHaveBeenLastCalledWith(null);
    });

    it('reaches a document checked on an earlier page (NXSAT-865)', async () => {
      let control: NxsTrashListControl | null = null;
      await create({ controlHandler: (c: NxsTrashListControl | null) => (control = c) });
      searchTrash.mockReturnValue(of(page([doc(4), doc(5)])));
      internals().goToPage(1);
      await render();
      expect(titles()).toEqual(['Note 4', 'Note 5']);

      control!.restore(['uid-2', 'uid-4']);
      await render();
      expect(restoreDocument.mock.calls.map(([uid]) => uid).sort()).toEqual(['uid-2', 'uid-4']);
    });

    it('does nothing for ids the list has never shown', async () => {
      let control: NxsTrashListControl | null = null;
      await create({ controlHandler: (c: NxsTrashListControl | null) => (control = c) });
      control!.restore([]);
      control!.purge(['uid-9']);
      expect(restoreDocument).not.toHaveBeenCalled();
      expect(dialogOpen).not.toHaveBeenCalled();
    });
  });

  describe('Undo after a restore', () => {
    it('offers Undo on a snackbar with no Dismiss button', async () => {
      await create();
      internals().restore([doc(2)]);
      await render();
      expect(toastShow).toHaveBeenCalledWith(
        'Restored “Note 2” to its original location.',
        expect.objectContaining({
          dismissible: false,
          action: expect.objectContaining({ label: 'Undo' }),
        }),
      );
      expect(lastShowOptions()?.duration).toBeUndefined();
    });

    it('moves the documents back to the trash and puts them back where they were', async () => {
      await create();
      internals().restore([doc(1), doc(3)]);
      await render();
      expect(titles()).toEqual(['Note 2']);
      expect(toastShow.mock.calls.at(-1)?.[0]).toBe(
        '2 items restored to their original locations.',
      );

      // The index has caught up with the Undo by the next search.
      searchTrash.mockReturnValue(of(page([doc(1), doc(2), doc(3)])));
      lastShowOptions()?.action?.run();
      await render();
      expect(moveToTrash.mock.calls.map(([uid]) => uid)).toEqual(['uid-1', 'uid-3']);
      expect(titles()).toEqual(['Note 1', 'Note 2', 'Note 3']);
      expect(el().querySelector('.nxs-trash-list__count')?.textContent).toContain(
        '3 trashed documents',
      );
    });

    it('puts back only what was on the page, leaving one checked on another page to the refresh', async () => {
      let control: NxsTrashListControl | null = null;
      await create({ controlHandler: (c: NxsTrashListControl | null) => (control = c) });
      searchTrash.mockReturnValue(of(page([doc(4), doc(5)])));
      internals().goToPage(1);
      await render();
      // uid-2 was checked on the first page; uid-4 is on this one.
      control!.restore(['uid-2', 'uid-4']);
      await render();
      expect(titles()).toEqual(['Note 5']);

      searchTrash.mockReturnValue(of(page([doc(4), doc(5)])));
      lastShowOptions()?.action?.run();
      await render();
      expect(moveToTrash.mock.calls.map(([uid]) => uid).sort()).toEqual(['uid-2', 'uid-4']);
      expect(titles()).toEqual(['Note 4', 'Note 5']);
    });

    it('puts nothing in by hand after another search, and shows what the refresh finds', async () => {
      await create();
      internals().restore([doc(2)]);
      await render();
      searchTrash.mockReturnValue(of(page([doc(7)])));
      fixture.componentRef.setInput('filters', {
        fullText: 'x',
        path: '/',
        author: '',
        sizeRanges: [],
      });
      await render();
      expect(titles()).toEqual(['Note 7']);

      const calls = searchTrash.mock.calls.length;
      lastShowOptions()?.action?.run();
      await render();
      expect(moveToTrash).toHaveBeenCalledWith('uid-2');
      // Note 2 does not match the new search: it is not inserted, and the page is searched again.
      expect(titles()).toEqual(['Note 7']);
      expect(searchTrash.mock.calls.length).toBeGreaterThan(calls);
    });

    it('keeps the documents an Undo put back while the index still leaves them out', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        await create();
        internals().restore([doc(2)]);
        await render();
        // The index lags behind the Undo: the next search still lacks the document.
        searchTrash.mockReturnValue(of(page([doc(1), doc(3)])));
        lastShowOptions()?.action?.run();
        await render();
        expect(titles()).toEqual(['Note 1', 'Note 2', 'Note 3']);
        const calls = searchTrash.mock.calls.length;
        searchTrash.mockReturnValue(of(page([doc(1), doc(2), doc(3)])));
        await vi.advanceTimersByTimeAsync(1600);
        await render();
        expect(searchTrash.mock.calls.length).toBeGreaterThan(calls);
        expect(titles()).toEqual(['Note 1', 'Note 2', 'Note 3']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('says which could not go back, and leaves those restored', async () => {
      moveToTrash.mockImplementation((uid) =>
        uid === 'uid-1' ? throwError(() => ({ status: 403 })) : of({}),
      );
      await create();
      internals().restore([doc(1)]);
      await render();
      lastShowOptions()?.action?.run();
      await render();
      expect(toastError).toHaveBeenCalledWith('Could not move “Note 1” back to the trash.');
      expect(titles()).toEqual(['Note 2', 'Note 3']);
    });

    it('says how many of several could not go back', async () => {
      moveToTrash.mockImplementation((uid) =>
        uid === 'uid-1' ? throwError(() => ({ status: 403 })) : of({}),
      );
      await create();
      internals().restore([doc(1), doc(2)]);
      await render();
      searchTrash.mockReturnValue(of(page([doc(2), doc(3)])));
      lastShowOptions()?.action?.run();
      await render();
      expect(toastError).toHaveBeenCalledWith('Could not move 1 of 2 items back to the trash.');
      expect(titles()).toEqual(['Note 2', 'Note 3']);
    });

    it('offers no Undo when a restore partly failed, and keeps the failed one listed and selected', async () => {
      restoreDocument.mockImplementation((uid) =>
        uid === 'uid-2' ? throwError(() => ({ status: 500 })) : of({}),
      );
      const handler = vi.fn();
      await create({ selectedIds: ['uid-1', 'uid-2'], selectionHandler: handler });
      internals().restore([doc(1), doc(2)]);
      await render();
      expect(toastShow).not.toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledWith('Could not restore 1 of 2 documents.');
      expect(handler).toHaveBeenLastCalledWith(['uid-2']);
      expect(titles()).toEqual(['Note 2', 'Note 3']);
    });
  });

  it('deletes permanently with the guide’s snackbar, without a Dismiss button or an Undo', async () => {
    await create();
    internals().purge([doc(1)]);
    await render();
    expect(toastShow).toHaveBeenCalledWith('Permanently deleted “Note 1”.', {
      dismissible: false,
    });
    // No Undo: nothing could bring the document back, and the toast's 8 s comes with the plain form.
    expect(lastShowOptions()?.action).toBeUndefined();
    expect(lastShowOptions()?.duration).toBeUndefined();
    expect(moveToTrash).not.toHaveBeenCalled();
  });

  it('says how many it deleted permanently, in the same snackbar', async () => {
    await create();
    internals().purge([doc(1), doc(3)]);
    await render();
    expect(toastShow).toHaveBeenCalledWith('Permanently deleted 2 items.', { dismissible: false });
  });
});
