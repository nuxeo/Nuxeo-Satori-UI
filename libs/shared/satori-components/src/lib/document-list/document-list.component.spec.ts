import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DIR_DOCUMENT, Directionality } from '@angular/cdk/bidi';
import {
  Component,
  provideZonelessChangeDetection,
  signal,
  type EnvironmentProviders,
  type Provider,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  DocumentDetailService,
  SelectionMessageService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { of, Subject, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';

import type { NxsMenuAction } from '../action-menu/action-menu.component';
import type { NxsErrorStatus } from '../error-state/error-status';
import type {
  NxsColumnFilterOption,
  NxsColumnFilterValue,
} from '../column-filter/column-filter.model';
import type { NxsPickableColumn } from '../column-picker/column-picker.component';
import { provideNxsComponents } from '../provide-nxs-components';
import { NxsToastService } from '../toast/toast.service';
import {
  NxsDocumentListComponent,
  type NxsDocumentListColumn,
  type NxsDocumentListRowAction,
  type NxsDocumentListSort,
} from './document-list.component';

function doc(n: number, overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid: `uid-${n}`,
    title: `Report ${n}`,
    type: 'File',
    path: `/default-domain/workspaces/ws/report-${n}`,
    lastModified: '2026-03-04T10:00:00.000Z',
    properties: { 'dc:lastContributor': 'jdoe', 'dc:created': '2026-01-02T00:00:00.000Z' },
    ...overrides,
  } as NuxeoDocument;
}

const COLUMNS: readonly NxsDocumentListColumn[] = [
  { key: 'title', label: 'Title', sortable: true },
  { key: 'type', label: 'Type' },
  { key: 'modified', label: 'Modified', sortable: true },
  { key: 'lastContributor', label: 'Last contributor', sortable: true },
];

@Component({
  standalone: true,
  imports: [NxsDocumentListComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-document-list
      [documents]="documents()"
      [columns]="columns()"
      label="Contents of Reports"
      [sort]="sort()"
      [(selectedIds)]="selected"
      [selectable]="selectable()"
      [pageIndex]="pageIndex()"
      [pageSize]="pageSize()"
      [pageSizeOptions]="pageSizeOptions()"
      [totalSize]="totalSize()"
      [hasNextPage]="hasNextPage()"
      [loading]="loading()"
      [busy]="busy()"
      [contextKey]="contextKey()"
      [error]="error()"
      errorHeading="The folder could not be loaded"
      [emptyHeading]="emptyHeading()"
      [rowActions]="rowActions()"
      [dropEnabled]="dropEnabled()"
      [activeRow]="activeRow()"
      [folderOpens]="folderOpens()"
      [aiSuggestions]="aiSuggestions()"
      [selectAllItems]="selectAllItems()"
      [showSelectionMessage]="showSelectionMessage()"
      [(filters)]="filters"
      [loadFilterOptions]="loadFilterOptions()"
      [pickableColumns]="pickableColumns()"
      [requiredColumns]="requiredColumns()"
      [defaultColumns]="defaultColumns()"
      (columnsChange)="chosenColumns.push($event)"
      (activeRowChange)="activeRows.push($event?.uid ?? null)"
      (rowFocused)="focused.push($event.uid)"
      (sortChange)="sorts.push($event)"
      (pageChange)="pages.push($event)"
      (pageSizeChange)="sizes.push($event)"
      (open)="opened.push($event.uid)"
      (rowAction)="actions.push($event)"
      (filesDropped)="dropped.push($event)"
      (retry)="retries = retries + 1"
    />
  `,
})
class HostComponent {
  readonly documents = signal<readonly NuxeoDocument[]>([doc(1), doc(2), doc(3), doc(4)]);
  readonly columns = signal(COLUMNS);
  readonly sort = signal<NxsDocumentListSort | null>(null);
  readonly selected = signal<readonly string[]>([]);
  readonly selectable = signal(true);
  readonly pageIndex = signal(0);
  readonly pageSize = signal(50);
  readonly pageSizeOptions = signal<readonly number[]>([]);
  readonly totalSize = signal(-2);
  readonly hasNextPage = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly contextKey = signal('');
  readonly error = signal<NxsErrorStatus | null>(null);
  readonly emptyHeading = signal('');
  readonly rowActions = signal<Readonly<Record<string, readonly NxsMenuAction[]>>>({});
  readonly dropEnabled = signal(false);
  readonly activeRow = signal(false);
  readonly folderOpens = signal<((document: NuxeoDocument) => boolean) | null>(null);
  readonly aiSuggestions = signal<((document: NuxeoDocument) => number) | null>(null);
  readonly activeRows: (string | null)[] = [];
  readonly selectAllItems = signal<(() => Observable<readonly string[]>) | null>(null);
  readonly showSelectionMessage = signal(true);
  readonly filters = signal<Readonly<Record<string, NxsColumnFilterValue>>>({});
  readonly loadFilterOptions = signal<
    ((key: string) => Observable<readonly NxsColumnFilterOption[]>) | null
  >(null);
  readonly pickableColumns = signal<readonly NxsPickableColumn[] | null>(null);
  readonly requiredColumns = signal<readonly string[]>(['title']);
  readonly defaultColumns = signal<readonly string[]>([]);
  readonly chosenColumns: (readonly string[])[] = [];
  readonly focused: string[] = [];
  readonly sorts: (NxsDocumentListSort | null)[] = [];
  readonly pages: number[] = [];
  readonly sizes: number[] = [];
  readonly opened: string[] = [];
  readonly actions: NxsDocumentListRowAction[] = [];
  readonly dropped: (readonly File[])[] = [];
  retries = 0;
}

describe('NxsDocumentListComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let announce: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLTableRowElement[] => [
    ...el().querySelectorAll<HTMLTableRowElement>('tr.nxs-document-list__row'),
  ];
  const headers = (): HTMLTableCellElement[] => [
    ...el().querySelectorAll<HTMLTableCellElement>('th'),
  ];
  const header = (label: string): HTMLTableCellElement => {
    const match = headers().find((th) => th.textContent?.trim() === label);
    if (!match) throw new Error(`no header ${label}`);
    return match;
  };
  const checkbox = (row: number): HTMLInputElement =>
    rows()[row].querySelector('input[type="checkbox"]') as HTMLInputElement;
  const pageCheckbox = (): HTMLInputElement =>
    el().querySelector('th input[type="checkbox"]') as HTMLInputElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function key(target: HTMLElement, name: string, init: KeyboardEventInit = {}): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
  }

  async function configure(providers: (Provider | EnvironmentProviders)[] = []): Promise<void> {
    announce = vi.fn().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: LiveAnnouncer, useValue: { announce } },
        {
          provide: DocumentDetailService,
          useValue: { fetchThumbnail: () => throwError(() => ({ status: 404 })) },
        },
        ...providers,
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  }

  describe('rows', () => {
    beforeEach(() => configure([provideNxsComponents()]));

    describe('selection across pages', () => {
      const scopeButton = (): HTMLButtonElement | null =>
        el().querySelector('.nxs-document-list__scope');
      const menuItems = (): string[] =>
        [...document.querySelectorAll('.mat-mdc-menu-item')].map((item) =>
          (item.textContent ?? '').replace(/\s+/g, ' ').trim(),
        );
      const message = (): string | undefined =>
        el().querySelector('.nxs-document-list__selection span')?.textContent?.trim();
      const clear = (): HTMLButtonElement | null => el().querySelector('.nxs-document-list__clear');
      const everyId = Array.from({ length: 124 }, (_, i) => `uid-${i + 1}`);
      // The newest menu panel: earlier tests leave theirs in the overlay.
      const menuItem = (index: number): HTMLElement =>
        [...document.querySelectorAll('.mat-mdc-menu-panel')]
          .at(-1)!
          .querySelectorAll<HTMLElement>('.mat-mdc-menu-item')[index];

      describe('with one page', () => {
        it('has no scope menu and no selection message, and the header checkbox is "Select all"', async () => {
          checkbox(0).click();
          await render();

          expect(scopeButton()).toBeNull();
          expect(message()).toBeUndefined();
          expect(pageCheckbox().getAttribute('aria-label')).toBe('Select all');
        });
      });

      describe('when the server did not count the items', () => {
        it('still offers Select all items, without a total in the menu', async () => {
          host.totalSize.set(-2);
          host.hasNextPage.set(true);
          host.selectAllItems.set(() => of(everyId));
          await render();
          pageCheckbox().click();
          await render();

          expect(menuItems()).toEqual(['Select this page 4 items · Page 1', 'Select all items']);
        });
      });

      describe('with several pages', () => {
        beforeEach(async () => {
          host.totalSize.set(124);
          host.selectAllItems.set(() => of(everyId));
          await render();
        });

        it('ignores a late "Select all items" answer once the results are a different set', async () => {
          const answer = new Subject<readonly string[]>();
          host.selectAllItems.set(() => answer);
          await render();
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          host.totalSize.set(7);
          await render();
          answer.next(everyId);
          await render();

          expect(host.selected()).toEqual([]);
        });

        it('says it is selecting while Select all items is still reading, then says what was selected', async () => {
          const answer = new Subject<readonly string[]>();
          host.selectAllItems.set(() => answer);
          await render();
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          expect(TestBed.inject(SelectionMessageService).message()).toBe('Selecting all items…');

          answer.next(everyId);
          await render();

          expect(TestBed.inject(SelectionMessageService).message()).toBe(
            'All 124 items selected across 3 pages.',
          );
        });

        it('does not check a row again that was unchecked while Select all items was loading', async () => {
          const answer = new Subject<readonly string[]>();
          host.selectAllItems.set(() => answer);
          await render();
          checkbox(0).click();
          checkbox(1).click();
          await render();
          scopeButton()?.click();
          await render();
          menuItem(1).click();
          await render();

          checkbox(1).click();
          await render();
          answer.next(everyId);
          await render();

          expect(host.selected()).toEqual(['uid-1']);
        });

        it('labels the header checkbox for the page, and offers the Selection scope menu', () => {
          expect(pageCheckbox().getAttribute('aria-label')).toBe('Select this page');
          expect(scopeButton()?.getAttribute('aria-label')).toBe('Selection scope');
        });

        it('draws the button as Satori’s dropdown triangle, which points up while the menu is open', async () => {
          const icon = scopeButton()?.querySelector('mat-icon');
          expect(icon?.getAttribute('data-mat-icon-name')).toBe('arrow_submenu_down');
          expect(scopeButton()?.getAttribute('aria-expanded')).toBe('false');

          scopeButton()?.click();
          await render();

          expect(scopeButton()?.getAttribute('aria-expanded')).toBe('true');
        });

        it('names the header checkbox for what pressing it does: clear, once anything is selected', async () => {
          expect(pageCheckbox().getAttribute('aria-label')).toBe('Select this page');

          host.selected.set(['uid-99']);
          await render();

          expect(pageCheckbox().getAttribute('aria-label')).toBe('Clear selection');
        });

        it('opens the menu when the checkbox is pressed with nothing selected', async () => {
          pageCheckbox().click();
          await render();

          expect(menuItems()).toEqual([
            'Select this page 4 items · Page 1 of 3',
            'Select all items 124 items · All 3 pages',
          ]);
          expect(document.querySelector('.nxs-document-list__scope-note')?.textContent).toContain(
            'The checkbox selects this page only.',
          );
          expect(host.selected()).toEqual([]);
        });

        it('selects the page from the menu, and says so beside the list', async () => {
          pageCheckbox().click();
          await render();
          menuItem(0).click();
          await render();

          expect(host.selected()).toEqual(['uid-1', 'uid-2', 'uid-3', 'uid-4']);
          expect(message()).toBe('4 items selected on this page (Page 1 of 3).');
        });

        it('selects every item across the pages from the menu', async () => {
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          expect(host.selected()).toHaveLength(124);
          expect(message()).toBe('All 124 items selected across 3 pages.');
        });

        it('clears the selection when the checkbox is pressed with something selected', async () => {
          checkbox(1).click();
          await render();
          expect(message()).toBe('1 item selected.');

          pageCheckbox().click();
          await render();

          expect(host.selected()).toEqual([]);
          expect(message()).toBeUndefined();
        });

        it('has a Clear selection button only while something is selected', async () => {
          expect(clear()).toBeNull();
          checkbox(0).click();
          await render();
          expect(clear()?.textContent?.trim()).toBe('Clear selection');

          clear()?.click();
          await render();

          expect(host.selected()).toEqual([]);
          expect(clear()).toBeNull();
        });

        it('says "on this page" only for a selection made with Select this page, as the design does', async () => {
          checkbox(0).click();
          checkbox(1).click();
          await render();
          expect(message()).toBe('2 items selected.');

          // With a selection the checkbox clears it, so the menu is opened from its own button.
          scopeButton()?.click();
          await render();
          menuItem(0).click();
          await render();
          expect(message()).toBe('4 items selected on this page (Page 1 of 3).');

          // Picking one row on its own goes back to the plain count.
          checkbox(2).click();
          await render();
          expect(message()).toBe('3 items selected.');
        });

        it('says the full count once a selection holds rows from another page', async () => {
          scopeButton()?.click();
          await render();
          menuItem(0).click();
          await render();
          expect(message()).toBe('4 items selected on this page (Page 1 of 3).');

          host.selected.update((ids) => [...ids, 'uid-99']);
          await render();
          expect(message()).toBe('5 items selected.');
        });

        it('says so, and keeps the selection, when Select all items fails', async () => {
          host.selectAllItems.set(() => throwError(() => new Error('boom')));
          await render();
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          expect(host.selected()).toEqual([]);
          expect(document.body.textContent).toContain('Could not select all items. Try again.');
        });

        it('says nothing when Select all items was answered for results that have since changed', async () => {
          host.selectAllItems.set(() =>
            throwError(() => Object.assign(new Error('stale'), { name: 'SelectAllStaleError' })),
          );
          await render();
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          expect(host.selected()).toEqual([]);
          expect(document.body.textContent).not.toContain('Could not select all items');
        });

        it('drops the "All N items" wording once the page changes what is selected', async () => {
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();
          expect(message()).toBe('All 124 items selected across 3 pages.');

          host.selected.update((ids) => ids.slice(0, 3));
          await render();
          expect(message()).toBe('3 items selected.');
        });

        it('names the limit when the list is larger than Select all items will read', async () => {
          host.selectAllItems.set(() =>
            throwError(() => Object.assign(new Error('limit'), { name: 'SelectAllLimitError' })),
          );
          await render();
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();

          expect(document.body.textContent).toContain('too many items to select at once');
        });

        it('publishes the words for the app’s selection bar, and clears them with the selection', async () => {
          const published = TestBed.inject(SelectionMessageService);
          pageCheckbox().click();
          await render();
          menuItem(1).click();
          await render();
          expect(published.message()).toBe('All 124 items selected across 3 pages.');

          clear()?.click();
          await render();
          expect(published.message()).toBeNull();
        });

        it('can leave the message to the app’s bar: nothing above the rows, the words still published', async () => {
          host.showSelectionMessage.set(false);
          checkbox(0).click();
          await render();

          expect(el().querySelector('.nxs-document-list__selection')).toBeNull();
          expect(TestBed.inject(SelectionMessageService).message()).toBe('1 item selected.');
        });

        it('stops publishing when the list goes away', async () => {
          checkbox(0).click();
          await render();
          expect(TestBed.inject(SelectionMessageService).message()).not.toBeNull();

          fixture.destroy();

          expect(TestBed.inject(SelectionMessageService).message()).toBeNull();
        });

        it('says "N items selected" for a selection that is not all on this page', async () => {
          host.selected.set(['uid-1', 'elsewhere-9']);
          await render();

          expect(message()).toBe('2 items selected.');
        });

        it('keeps the selection when the page changes', async () => {
          checkbox(0).click();
          await render();
          host.pageIndex.set(1);
          host.documents.set([doc(5), doc(6)]);
          await render();

          expect(host.selected()).toEqual(['uid-1']);
          expect(message()).toBe('1 item selected.');
        });

        it('offers only this page when the page cannot supply every id', async () => {
          host.selectAllItems.set(null);
          await render();
          pageCheckbox().click();
          await render();

          expect(menuItems()).toEqual(['Select this page 4 items · Page 1 of 3']);
        });
      });
    });

    describe('the active row', () => {
      const nameButton = (row: number): HTMLButtonElement =>
        rows()[row].querySelector('.nxs-document-list__open') as HTMLButtonElement;
      const cell = (row: number): HTMLElement =>
        rows()[row].querySelector('td.mat-column-modified') as HTMLElement;

      beforeEach(async () => {
        host.activeRow.set(true);
        await render();
      });

      it('marks the row that was clicked, instead of opening it', async () => {
        cell(1).click();
        await render();

        expect(host.activeRows).toEqual(['uid-2']);
        expect(rows()[1].classList).toContain('nxs-document-list__row--active');
        expect(rows()[1].getAttribute('aria-current')).toBe('true');
        expect(host.opened).toEqual([]);
      });

      it('ends the mark when its row leaves the rows, and marks it again when it comes back', async () => {
        cell(1).click();
        await render();
        // Another folder: the active row's document is not among the new rows.
        host.documents.set([doc(5), doc(6)]);
        await render();
        expect(host.activeRows).toEqual(['uid-2', null]);
        // Back to the first folder: the row is not marked, and a click marks it again.
        host.documents.set([doc(1), doc(2), doc(3), doc(4)]);
        await render();
        expect(rows()[1].classList).not.toContain('nxs-document-list__row--active');
        cell(1).click();
        await render();
        expect(host.activeRows).toEqual(['uid-2', null, 'uid-2']);
      });

      it('ends the mark when activation is turned off, and marks a clicked row again once it is back on', async () => {
        cell(1).click();
        await render();
        host.activeRow.set(false);
        await render();
        expect(host.activeRows).toEqual(['uid-2', null]);
        host.activeRow.set(true);
        await render();
        expect(rows()[1].classList).not.toContain('nxs-document-list__row--active');
        cell(1).click();
        await render();
        expect(host.activeRows).toEqual(['uid-2', null, 'uid-2']);
      });

      it('keeps the mark when the same rows come again (a refresh)', async () => {
        cell(1).click();
        await render();
        host.documents.set([doc(1), doc(2), doc(3), doc(4)]);
        await render();
        expect(host.activeRows).toEqual(['uid-2']);
        expect(rows()[1].classList).toContain('nxs-document-list__row--active');
      });

      it('still opens a file from its name', async () => {
        nameButton(2).click();
        await render();

        expect(host.opened).toEqual(['uid-3']);
      });

      it('carries the mark to the row focus moves to', async () => {
        cell(0).click();
        rows()[2].focus();
        await render();

        expect(host.activeRows).toEqual(['uid-1', 'uid-3']);
        expect(rows()[2].classList).toContain('nxs-document-list__row--active');
        expect(rows()[0].classList).not.toContain('nxs-document-list__row--active');
      });

      it('does not mark a row while another is checked', async () => {
        checkbox(0).click();
        await render();
        cell(1).click();
        await render();

        expect(host.activeRows).toEqual([]);
      });

      it('clears the mark when a row is checked', async () => {
        cell(1).click();
        await render();
        checkbox(3).click();
        await render();

        expect(host.activeRows).toEqual(['uid-2', null]);
        expect(rows()[1].classList).not.toContain('nxs-document-list__row--active');
      });

      it('clears the mark on Escape, and only then', async () => {
        cell(1).click();
        await render();
        rows()[1].focus();
        key(rows()[1], 'Escape');
        await render();

        expect(host.activeRows).toEqual(['uid-2', null]);
        key(rows()[1], 'Escape');
        expect(host.activeRows).toEqual(['uid-2', null]);
      });

      it('clears the mark on one Escape pressed in the row’s own controls, and returns to the row', async () => {
        cell(1).click();
        await render();
        const row = rows()[1];
        row.focus();
        key(row, 'ArrowRight');
        expect(document.activeElement).toBe(checkbox(1));

        key(checkbox(1), 'Escape');
        await render();

        expect(host.activeRows).toEqual(['uid-2', null]);
        expect(document.activeElement).toBe(row);
      });

      it('clears the mark on a click on blank space, not on one in a row', async () => {
        cell(0).click();
        await render();
        el()
          .querySelector('.nxs-document-list__scroller')
          ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await render();
        expect(host.activeRows).toEqual(['uid-1', null]);

        cell(0).click();
        await render();
        cell(1).click();
        await render();
        expect(host.activeRows).toEqual(['uid-1', null, 'uid-1', 'uid-2']);
      });

      it('is off by default: a click on a row opens it, as before', async () => {
        host.activeRow.set(false);
        await render();
        cell(1).click();
        await render();

        expect(host.opened).toEqual(['uid-2']);
        expect(host.activeRows).toEqual([]);
      });
    });

    describe('rows that were focused', () => {
      it('says which row took focus, for a page that shows a preview', async () => {
        rows()[1].focus();
        rows()[3].focus();
        await render();

        expect(host.focused).toEqual(['uid-2', 'uid-4']);
      });
    });

    describe('folder names and AI suggestions', () => {
      beforeEach(async () => {
        host.documents.set([
          doc(1, { title: 'Open folder', type: 'Folder' }),
          doc(2, { title: 'Hidden folder', type: 'Folder' }),
          doc(3, { title: 'Terms.pdf' }),
        ]);
        host.folderOpens.set((document) => document.uid === 'uid-1');
        host.aiSuggestions.set((document) =>
          document.uid === 'uid-3' ? 2 : document.uid === 'uid-1' ? 1 : 0,
        );
        await render();
      });

      it('makes a folder name a link only where the page can open the folder', () => {
        expect(rows()[0].querySelector('.nxs-document-list__open')).not.toBeNull();
        expect(rows()[1].querySelector('.nxs-document-list__open')).toBeNull();
        expect(rows()[1].querySelector('.nxs-document-list__plain-name')?.textContent).toContain(
          'Hidden folder',
        );
      });

      it('always makes a file name a link', () => {
        expect(rows()[2].querySelector('.nxs-document-list__open')).not.toBeNull();
      });

      it('does not open a folder the page cannot open, from the keyboard or a row click either', async () => {
        host.opened.length = 0;
        rows()[1].focus();
        key(rows()[1], 'Enter');
        rows()[1].click();
        await render();
        expect(host.opened).toEqual([]);

        key(rows()[0], 'Enter');
        expect(host.opened).toEqual(['uid-1']);
      });

      it('shows a sparkle with the number of suggestions, one or several, and none otherwise', () => {
        const label = (row: number): string | undefined =>
          rows()[row].querySelector('.nxs-document-list__ai')?.textContent?.trim();
        expect(label(0)).toBe('1 AI suggestion to review');
        expect(label(2)).toBe('2 AI suggestions to review');
        expect(label(1)).toBeUndefined();
      });
    });

    describe('skip to pagination', () => {
      beforeEach(async () => {
        host.hasNextPage.set(true);
        await render();
      });

      const skip = (): HTMLButtonElement | null => el().querySelector('.nxs-document-list__skip');

      it('comes before the rows, and moves focus to the pager', async () => {
        const link = skip();
        expect(link?.textContent?.trim()).toBe('Skip to pagination');
        expect(
          Boolean(
            (link?.compareDocumentPosition(rows()[0]) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        ).toBe(true);

        link?.click();
        await render();

        expect(document.activeElement?.closest('nxs-pager')).not.toBeNull();
      });

      it('still moves focus into the pager on a one-page list', async () => {
        host.totalSize.set(4);
        await render();
        skip()?.click();
        await render();

        expect(document.activeElement?.closest('nxs-pager')).not.toBeNull();
      });

      it('is not offered while loading, or with nothing to page through', async () => {
        host.loading.set(true);
        await render();
        expect(skip()).toBeNull();

        host.loading.set(false);
        host.documents.set([]);
        await render();
        expect(skip()).toBeNull();
      });
    });

    describe('file type icons', () => {
      const iconOf = (row: number): string | null | undefined =>
        rows()
          [row].querySelector('.nxs-document-list__title mat-icon')
          ?.getAttribute('data-mat-icon-name');
      const missingIn = (row: number): SVGElement | null =>
        rows()[row].querySelector<SVGElement>('svg.nxs-document-list__icon--missing');

      beforeEach(async () => {
        host.documents.set([
          doc(1, { title: 'Terms.pdf' }),
          doc(2, { title: 'Letter.DOCX' }),
          doc(3, { title: 'Model.dwg' }),
          doc(4, { title: 'Contract review' }),
          doc(5, { title: 'Version 1.2', type: 'Note' }),
          doc(6, {
            title: 'Quarterly',
            properties: { 'file:content': { name: 'q4.xlsx' } },
          }),
          doc(7, { title: 'Archive.zip', type: 'Folder' }),
        ]);
        await render();
      });

      it('goes by the extension of a file, in any case', () => {
        expect(iconOf(0)).toBe('pdf');
        expect(iconOf(1)).toBe('word');
      });

      it('prefers the name of the stored file to the title', () => {
        expect(iconOf(5)).toBe('excel');
      });

      it('shows a dashed "missing" icon, named for the gap, for an extension Satori has no icon for', () => {
        const missing = missingIn(2);
        expect(missing).not.toBeNull();
        expect(missing?.querySelector('title')?.textContent?.trim()).toBe(
          'No Satori icon for this file type',
        );
        expect(missing?.querySelector('path[stroke-dasharray]')).not.toBeNull();
        expect(rows()[2].querySelector('.nxs-document-list__title mat-icon')).toBeNull();
        expect(missingIn(0)).toBeNull();
      });

      it('uses the type icon where there is no extension, and for notes and folders', () => {
        expect(iconOf(3)).toBe('page');
        expect(missingIn(3)).toBeNull();
        expect(iconOf(4)).toBe('notepad');
        expect(missingIn(4)).toBeNull();
        expect(iconOf(6)).toBe('folder');
        expect(missingIn(6)).toBeNull();
      });
    });

    it('renders one row per document, named by its own title', () => {
      expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual([
        'Report 1',
        'Report 2',
        'Report 3',
        'Report 4',
      ]);
      expect(el().querySelector('table')?.getAttribute('aria-label')).toBe('Contents of Reports');
    });

    it.each([
      ['distinct titles keep their own', ['A', 'B', 'C'], ['A', 'B', 'C']],
      [
        'a repeated title says which of them each is',
        ['A', 'A', 'B'],
        ['A (1 of 2)', 'A (2 of 2)', 'B'],
      ],
      [
        'three of one title, apart',
        ['A', 'B', 'A', 'A'],
        ['A (1 of 3)', 'B', 'A (2 of 3)', 'A (3 of 3)'],
      ],
      [
        'titles differing only in case read the same',
        ['Report', 'report'],
        ['Report (1 of 2)', 'report (2 of 2)'],
      ],
      ['surrounding space is not a difference', ['A ', ' A'], ['A (1 of 2)', 'A (2 of 2)']],
      [
        'a title that only starts like another is distinct',
        ['Report', 'Report 2'],
        ['Report', 'Report 2'],
      ],
    ])('names each row uniquely on its page: %s', async (_case, titles, names) => {
      host.documents.set(titles.map((title, i) => doc(i + 1, { title })));
      host.rowActions.set({ 'uid-1': [{ id: 'acme.edit', label: 'Edit' }] });
      await render();
      expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual(names);
      expect(rows().map((_, i) => checkbox(i).getAttribute('aria-label'))).toEqual(
        names.map((name) => `Select ${name}`),
      );
      expect(rows()[0].querySelector('nxs-action-menu button')?.getAttribute('aria-label')).toBe(
        `Actions for ${names[0]}`,
      );
      // What the eye reads is the title alone.
      expect(
        rows().map((row) => row.querySelector('.nxs-document-list__open')?.textContent?.trim()),
      ).toEqual(titles.map((title) => title.trim()));
    });

    it('gives every checkbox the name of its own document', () => {
      expect(rows().map((_, i) => checkbox(i).getAttribute('aria-label'))).toEqual([
        'Select Report 1',
        'Select Report 2',
        'Select Report 3',
        'Select Report 4',
      ]);
      expect(pageCheckbox().getAttribute('aria-label')).toBe('Select all');
    });

    it('numbers rows across pages, the header being row one', async () => {
      host.pageIndex.set(2);
      host.pageSize.set(4);
      host.totalSize.set(20);
      await render();
      expect(rows().map((row) => row.getAttribute('aria-rowindex'))).toEqual([
        '10',
        '11',
        '12',
        '13',
      ]);
      expect(el().querySelector('table')?.getAttribute('aria-rowcount')).toBe('21');
    });

    it('says the row count is unknown when the server did not count', () => {
      expect(el().querySelector('table')?.getAttribute('aria-rowcount')).toBe('-1');
    });

    it.each(['  ', '\u200b', ' \u2060 '])(
      'falls back to the path for a document whose title shows nothing (%j)',
      async (title) => {
        host.documents.set([doc(9, { title })]);
        await render();
        expect(rows()[0].getAttribute('aria-label')).toBe('/default-domain/workspaces/ws/report-9');
      },
    );

    it('keeps a page of fifty rows to one Tab stop, row menus included', async () => {
      const many = Array.from({ length: 50 }, (_, i) => doc(i + 1));
      host.documents.set(many);
      host.rowActions.set(
        Object.fromEntries(many.map((d) => [d.uid, [{ id: 'acme.edit', label: 'Edit' }]])),
      );
      await render();
      const tabbable = [...el().querySelectorAll<HTMLElement>('tbody *, tbody')].filter(
        (node) =>
          node.tabIndex >= 0 &&
          (node.matches('a[href], button, input, [tabindex]') || node.hasAttribute('tabindex')) &&
          node.getAttribute('tabindex') !== '-1',
      );
      expect(tabbable).toHaveLength(1);
      expect(tabbable[0]).toBe(rows()[0]);
    });

    it('takes a control that arrives after its row out of the Tab sequence too', async () => {
      // A component resolved by ID renders in a later pass than its row, with nothing the list
      // tracks having changed.
      const late = document.createElement('button');
      late.textContent = 'Late';
      rows()[0].querySelector('td:nth-child(3)')?.append(late);
      expect(late.tabIndex).toBe(0);
      fixture.componentRef.changeDetectorRef.markForCheck();
      await render();
      expect(late.getAttribute('tabindex')).toBe('-1');
    });

    it('renders the type through the registered tag, and the contributor through the avatar', () => {
      const cells = rows()[0].querySelectorAll('td');
      expect(cells[2].querySelector('lib-extension-outlet nxs-tag')?.textContent?.trim()).toBe(
        'File',
      );
      expect(cells[4].querySelector('lib-extension-outlet nxs-avatar')).not.toBeNull();
      expect(cells[4].textContent).toContain('jdoe');
    });
  });

  describe('sorting', () => {
    beforeEach(() => configure());

    it('makes only sortable columns sort controls, with aria-sort on those alone', () => {
      expect(header('Title').getAttribute('aria-sort')).toBe('none');
      expect(header('Modified').getAttribute('aria-sort')).toBe('none');
      expect(header('Type').hasAttribute('aria-sort')).toBe(false);
      expect(header('Type').querySelector('[role="button"], button')).toBeNull();
    });

    it('marks the active column with its direction and every other sortable one "none"', async () => {
      host.sort.set({ key: 'modified', direction: 'desc' });
      await render();
      expect(header('Modified').getAttribute('aria-sort')).toBe('descending');
      expect(header('Title').getAttribute('aria-sort')).toBe('none');
      expect(header('Last contributor').getAttribute('aria-sort')).toBe('none');
    });

    it('asks for the order and announces it, naming the column', async () => {
      (header('Title').querySelector('.mat-sort-header-container') as HTMLElement).click();
      await render();
      expect(host.sorts).toEqual([{ key: 'title', direction: 'asc' }]);
      expect(announce).toHaveBeenCalledWith('Sorted by Title, ascending', 'polite');
    });

    it('announces a descending order and a cleared one', async () => {
      host.sort.set({ key: 'title', direction: 'asc' });
      await render();
      const control = header('Title').querySelector('.mat-sort-header-container') as HTMLElement;
      control.click();
      await render();
      expect(host.sorts.at(-1)).toEqual({ key: 'title', direction: 'desc' });
      expect(announce).toHaveBeenLastCalledWith('Sorted by Title, descending', 'polite');

      host.sort.set({ key: 'title', direction: 'desc' });
      await render();
      control.click();
      await render();
      expect(host.sorts.at(-1)).toBeNull();
      expect(announce).toHaveBeenLastCalledWith(
        'Sort cleared, showing the default order',
        'polite',
      );
    });

    it('describes each sort control by the column it sorts', () => {
      const describedBy = header('Modified')
        .querySelector('.mat-sort-header-container')
        ?.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy ?? '')?.textContent).toBe('Sort by Modified');
    });

    it('never reorders the page itself', async () => {
      host.sort.set({ key: 'title', direction: 'desc' });
      await render();
      expect(rows().map((row) => row.dataset['uid'])).toEqual(['uid-1', 'uid-2', 'uid-3', 'uid-4']);
    });
  });

  describe('keyboard', () => {
    beforeEach(() => configure());

    it('moves the single Tab stop with the arrow keys, Home and End', async () => {
      rows()[0].focus();
      key(rows()[0], 'ArrowDown');
      await render();
      expect(document.activeElement).toBe(rows()[1]);
      expect(rows().map((row) => row.tabIndex)).toEqual([-1, 0, -1, -1]);

      key(rows()[1], 'End');
      await render();
      expect(document.activeElement).toBe(rows()[3]);
      key(rows()[3], 'ArrowDown');
      await render();
      expect(document.activeElement).toBe(rows()[3]);

      key(rows()[3], 'Home');
      await render();
      expect(document.activeElement).toBe(rows()[0]);
      key(rows()[0], 'ArrowUp');
      await render();
      expect(document.activeElement).toBe(rows()[0]);
    });

    it('selects with Space and extends with Shift+Arrow from where it started', async () => {
      rows()[1].focus();
      key(rows()[1], ' ');
      await render();
      expect(host.selected()).toEqual(['uid-2']);

      key(rows()[1], 'ArrowDown', { shiftKey: true });
      key(rows()[2], 'ArrowDown', { shiftKey: true });
      await render();
      expect(host.selected()).toEqual(['uid-2', 'uid-3', 'uid-4']);

      // Moving back shrinks the range rather than adding to it.
      key(rows()[3], 'ArrowUp', { shiftKey: true });
      await render();
      expect(host.selected()).toEqual(['uid-2', 'uid-3']);
    });

    it('deselects with Space again, and Shift+Space selects to the anchor', async () => {
      rows()[0].focus();
      key(rows()[0], ' ');
      key(rows()[0], ' ');
      await render();
      expect(host.selected()).toEqual([]);

      key(rows()[0], ' ');
      key(rows()[0], 'ArrowDown');
      key(rows()[1], 'ArrowDown');
      key(rows()[2], ' ', { shiftKey: true });
      await render();
      expect(host.selected()).toEqual(['uid-1', 'uid-2', 'uid-3']);
    });

    it('opens with Enter', () => {
      key(rows()[2], 'Enter');
      expect(host.opened).toEqual(['uid-3']);
    });

    it('selects the whole page with Ctrl or Cmd+A, keeping other pages’ selection', async () => {
      host.selected.set(['elsewhere']);
      await render();
      key(rows()[0], 'a', { ctrlKey: true });
      await render();
      expect(host.selected()).toEqual(['elsewhere', 'uid-1', 'uid-2', 'uid-3', 'uid-4']);
    });

    it('moves between a row’s controls with Right and Left, and Escape returns to the row', async () => {
      host.rowActions.set({ 'uid-1': [{ id: 'acme.edit', label: 'Edit' }] });
      await render();
      const row = rows()[0];
      row.focus();
      key(row, 'ArrowRight');
      expect(document.activeElement).toBe(checkbox(0));
      key(checkbox(0), 'ArrowRight');
      expect((document.activeElement as HTMLElement).classList).toContain(
        'nxs-document-list__open',
      );
      key(document.activeElement as HTMLElement, 'ArrowRight');
      expect(document.activeElement?.closest('nxs-action-menu')).not.toBeNull();
      key(document.activeElement as HTMLElement, 'ArrowLeft');
      key(document.activeElement as HTMLElement, 'ArrowLeft');
      key(document.activeElement as HTMLElement, 'ArrowLeft');
      expect(document.activeElement).toBe(row);

      key(row, 'ArrowRight');
      key(document.activeElement as HTMLElement, 'Escape');
      expect(document.activeElement).toBe(row);
    });

    it('leaves Space and Enter on a control to the control', async () => {
      key(checkbox(0), 'Enter');
      key(checkbox(0), ' ');
      await render();
      expect(host.opened).toEqual([]);
      expect(host.selected()).toEqual([]);
    });

    it('starts a new page at its first row', async () => {
      rows()[0].focus();
      key(rows()[0], 'End');
      await render();
      host.documents.set([doc(7), doc(8)]);
      await render();
      expect(rows().map((row) => row.tabIndex)).toEqual([0, -1]);
    });
  });

  /**
   * Right-to-left, "forward along the row" is Left. The component reads `Directionality`, which
   * the shell's `syncDocumentDirection` writes from the active language, so this provides
   * `DIR_DOCUMENT` and lets the real `Directionality` resolve from it — a hand-made double would
   * assert the double's behaviour rather than CDK's.
   *
   * Untested until Arabic and Hebrew were advertised: the branch existed and nothing set `dir`,
   * so it had never run.
   */
  describe('keyboard, right to left', () => {
    beforeEach(async () => {
      const rtlDocument = document.implementation.createHTMLDocument('rtl');
      rtlDocument.documentElement.dir = 'rtl';
      await configure([provideNxsComponents(), { provide: DIR_DOCUMENT, useValue: rtlDocument }]);
    });

    it('reads rtl from Directionality', () => {
      expect(TestBed.inject(Directionality).value).toBe('rtl');
    });

    it('moves along a row with Left and back with Right', async () => {
      host.rowActions.set({ 'uid-1': [{ id: 'acme.edit', label: 'Edit' }] });
      await render();
      const row = rows()[0];
      row.focus();

      key(row, 'ArrowLeft');
      expect(document.activeElement).toBe(checkbox(0));
      key(checkbox(0), 'ArrowLeft');
      expect((document.activeElement as HTMLElement).classList).toContain(
        'nxs-document-list__open',
      );
      key(document.activeElement as HTMLElement, 'ArrowRight');
      expect(document.activeElement).toBe(checkbox(0));
      key(checkbox(0), 'ArrowRight');
      expect(document.activeElement).toBe(row);
    });

    it('leaves Up and Down alone, which do not mirror', async () => {
      rows()[0].focus();
      key(rows()[0], 'ArrowDown');
      await render();
      expect(document.activeElement).toBe(rows()[1]);
      key(rows()[1], 'ArrowUp');
      await render();
      expect(document.activeElement).toBe(rows()[0]);
    });
  });

  describe('pointer selection', () => {
    beforeEach(() => configure());

    it('toggles a row with its checkbox, and the row says it is selected', async () => {
      checkbox(1).click();
      await render();
      expect(host.selected()).toEqual(['uid-2']);
      expect(checkbox(1).checked).toBe(true);
      expect(rows().map((row) => row.getAttribute('aria-selected'))).toEqual([
        'false',
        'true',
        'false',
        'false',
      ]);
    });

    it('selects a range with Shift and a second checkbox', async () => {
      checkbox(0).click();
      await render();
      checkbox(3).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: true }));
      checkbox(3).click();
      await render();
      expect(host.selected()).toEqual(['uid-1', 'uid-2', 'uid-3', 'uid-4']);
      // The checkbox shows what the range made it, not only its own toggle.
      expect(rows().map((_, i) => checkbox(i).checked)).toEqual([true, true, true, true]);
    });

    it('hands the stylesheet the narrower grids the design drops columns to', async () => {
      host.columns.set([
        { key: 'title', label: 'Name' },
        { key: 'modified', label: 'Modified' },
        { key: 'size', label: 'Size' },
      ]);
      await render();
      const table = el().querySelector('table') as HTMLElement;
      const grid = (name: string): string => table.style.getPropertyValue(name).trim();

      // Checkbox, name, Modified, Size (the host's columns): Modified goes first, then Size.
      expect(grid('--nxs-document-list-grid')).toBe('40px minmax(164px, 1fr) 140px 96px');
      expect(grid('--nxs-document-list-grid-narrow')).toBe('40px minmax(164px, 1fr) 96px');
      expect(grid('--nxs-document-list-grid-narrowest')).toBe('40px minmax(164px, 1fr)');
    });

    it('keeps the rows as wide as their columns need, so the list scrolls instead of squeezing the name', async () => {
      host.columns.set([
        { key: 'title', label: 'Name' },
        { key: 'modified', label: 'Modified' },
        { key: 'size', label: 'Size' },
        { key: 'mystery', label: 'Other' },
      ]);
      await render();
      const table = el().querySelector('table') as HTMLElement;
      // 40 + 164 + 140 + 96 + 96 (an unnamed column's smallest) and four 16px gaps, 40px of padding.
      expect(table.style.getPropertyValue('--nxs-document-list-min').trim()).toBe('640px');
    });

    it('starts a Shift range from nothing after the page clears a Select all items selection', async () => {
      host.totalSize.set(124);
      host.selectAllItems.set(() => of(Array.from({ length: 124 }, (_, i) => `uid-${i + 1}`)));
      await render();
      pageCheckbox().click();
      await render();
      (document.querySelectorAll('.mat-mdc-menu-item')[1] as HTMLElement).click();
      await render();
      expect(host.selected()).toHaveLength(124);

      // The app bar's Clear selection: the page empties the selection, not the list.
      host.selected.set([]);
      await render();
      checkbox(3).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: true }));
      checkbox(3).click();
      await render();

      expect(host.selected()).toEqual(['uid-1', 'uid-2', 'uid-3', 'uid-4']);
    });

    it('selects the page from the header, then clears it, sparing other pages', async () => {
      host.selected.set(['elsewhere']);
      await render();
      pageCheckbox().click();
      await render();
      expect(host.selected()).toEqual(['elsewhere', 'uid-1', 'uid-2', 'uid-3', 'uid-4']);
      expect(pageCheckbox().checked).toBe(true);

      pageCheckbox().click();
      await render();
      expect(host.selected()).toEqual(['elsewhere']);
    });

    it('shows the header checkbox indeterminate for part of the page', async () => {
      host.selected.set(['uid-2']);
      await render();
      expect(pageCheckbox().indeterminate).toBe(true);
    });

    it('opens on a plain click and selects with Ctrl, Cmd or Shift', async () => {
      rows()[0]
        .querySelectorAll('td')[3]
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(host.opened).toEqual(['uid-1']);

      rows()[1]
        .querySelectorAll('td')[3]
        .dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
      rows()[3]
        .querySelectorAll('td')[3]
        .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
      await render();
      expect(host.opened).toEqual(['uid-1']);
      expect(host.selected()).toEqual(['uid-2', 'uid-3', 'uid-4']);
    });

    it('opens from the title, once', async () => {
      (rows()[2].querySelector('.nxs-document-list__open') as HTMLButtonElement).click();
      expect(host.opened).toEqual(['uid-3']);
    });

    it('shows no checkboxes and ignores selection keys when not selectable', async () => {
      host.selectable.set(false);
      await render();
      expect(el().querySelector('mat-checkbox')).toBeNull();
      expect(rows().some((row) => row.hasAttribute('aria-selected'))).toBe(false);
      key(rows()[0], ' ');
      key(rows()[0], 'a', { metaKey: true });
      await render();
      expect(host.selected()).toEqual([]);
    });
  });

  describe('states', () => {
    beforeEach(() => configure());

    it('shows a named loader in place of the rows, and keeps the pager disabled', async () => {
      host.loading.set(true);
      host.pageIndex.set(1);
      await render();
      expect(rows()).toHaveLength(0);
      expect(el().querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe(
        'Loading documents',
      );
      expect((el().querySelector('.nxs-pager__previous') as HTMLButtonElement).disabled).toBe(true);
    });

    it('keeps the rows while busy, marking the table and dimming it, unlike loading', async () => {
      await render();
      expect(el().querySelector('table')?.getAttribute('aria-busy')).toBeNull();
      expect(el().querySelector('.nxs-document-list__frame--busy')).toBeNull();

      host.busy.set(true);
      await render();
      expect(rows()).toHaveLength(4);
      expect(el().querySelector('table')?.getAttribute('aria-busy')).toBe('true');
      expect(el().querySelector('.nxs-document-list__frame--busy')).not.toBeNull();
      expect(el().querySelector('[role="progressbar"]')).toBeNull();

      host.busy.set(false);
      await render();
      expect(el().querySelector('table')?.getAttribute('aria-busy')).toBeNull();
    });

    it('lets a 403 read as a refusal, not as the host’s "could not be loaded"', async () => {
      host.error.set(403);
      await render();
      const state = el().querySelector('nxs-error-state');
      expect(state?.getAttribute('data-status')).toBe('403');
      expect(state?.querySelector('h2')?.textContent?.trim()).toBe('You do not have access');
      expect(state?.textContent).not.toContain('could not be loaded');
      expect(state?.querySelector('button')).toBeNull();
    });

    it('lets a 404 say the folder is gone', async () => {
      host.error.set(404);
      await render();
      expect(el().querySelector('nxs-error-state h2')?.textContent?.trim()).toBe('Not found');
    });

    it('names a server error with the host’s heading and offers Retry', async () => {
      host.error.set(500);
      await render();
      const state = el().querySelector('nxs-error-state');
      expect(state?.querySelector('h2')?.textContent?.trim()).toBe(
        'The folder could not be loaded',
      );
      (state?.querySelector('button') as HTMLButtonElement).click();
      expect(host.retries).toBe(1);
      expect(el().querySelector('nxs-pager nav')).toBeNull();
    });

    it('shows an empty state, with the host’s heading or its own', async () => {
      host.documents.set([]);
      await render();
      expect(el().querySelector('nxs-empty-state h2')?.textContent?.trim()).toBe(
        'Nothing here yet',
      );

      host.emptyHeading.set('This folder is empty');
      await render();
      expect(el().querySelector('nxs-empty-state h2')?.textContent?.trim()).toBe(
        'This folder is empty',
      );
    });

    it('keeps Previous on an empty page past the end, and does not call the folder empty', async () => {
      host.documents.set([]);
      host.pageIndex.set(1);
      await render();
      expect(el().querySelector('nxs-empty-state')).toBeNull();
      expect(el().querySelector('.nxs-pager__range')?.textContent?.trim()).toBe('No more items');
      (el().querySelector('.nxs-pager__previous') as HTMLButtonElement).click();
      expect(host.pages).toEqual([0]);
    });

    it('pages through the pager', async () => {
      host.hasNextPage.set(true);
      await render();
      (el().querySelector('.nxs-pager__next') as HTMLButtonElement).click();
      expect(host.pages).toEqual([1]);
    });

    it('offers no page-size select unless the host passes sizes', async () => {
      await render();
      expect(el().querySelector('nxs-pager mat-select')).toBeNull();
    });

    it('passes the sizes to the pager and reports the one chosen', async () => {
      host.pageSizeOptions.set([25, 50, 100]);
      await render();
      expect(el().querySelector('nxs-pager mat-select')).not.toBeNull();

      (el().querySelector('nxs-pager mat-select') as HTMLElement).click();
      fixture.detectChanges();
      const option = [...document.querySelectorAll<HTMLElement>('mat-option')].find(
        (o) => o.textContent?.trim() === '25',
      );
      option?.click();
      await fixture.whenStable();

      expect(host.sizes).toEqual([25]);
    });
  });

  describe('cells', () => {
    beforeEach(() => configure());

    it('reads packaged keys and Nuxeo properties, and blanks what is not text', async () => {
      host.columns.set([
        { key: 'title', label: 'Title' },
        { key: 'version', label: 'Version' },
        { key: 'subjects', label: 'Subjects' },
        { key: 'author', label: 'Author' },
        { key: 'dc:source', label: 'Source' },
        { key: 'dc:format', label: 'Format' },
        { key: 'unknown', label: 'Unknown' },
        { key: 'created', label: 'Created' },
      ]);
      host.documents.set([
        doc(1, {
          properties: {
            'uid:major_version': 2,
            'uid:minor_version': 1,
            'dc:subjects': ['art', 'science'],
            'dc:creator': 'asmith',
            'dc:source': 'Scanner',
            'dc:format': { nested: true },
            'dc:created': '2026-01-02T00:00:00.000Z',
          },
        }),
      ]);
      await render();
      const cells = [...rows()[0].querySelectorAll('td')].map((td) => td.textContent?.trim());
      expect(cells.slice(2)).toEqual([
        '2.1',
        'art, science',
        'asmith',
        'Scanner',
        '',
        '',
        'Jan 2, 2026',
      ]);
    });

    it('shows the lifecycle state in State, not the nature', async () => {
      host.columns.set([
        { key: 'title', label: 'Title' },
        { key: 'state', label: 'State' },
        { key: 'nature', label: 'Nature' },
      ]);
      host.documents.set([
        doc(1, { state: 'approved', properties: { 'dc:nature': 'invoice' } }),
        doc(2, { state: 'project', properties: {} }),
        doc(3, { state: 'someCustomState', properties: { 'dc:nature': 'article' } }),
        doc(4, { properties: {} }),
      ]);
      await render();
      const cells = rows().map((row) =>
        [...row.querySelectorAll('td')].slice(2).map((td) => td.textContent?.trim()),
      );
      expect(cells).toEqual([
        ['Approved', 'invoice'],
        ['Project', ''],
        // A state with no wording of its own reads as Nuxeo names it.
        ['someCustomState', 'article'],
        ['', ''],
      ]);
    });

    it('shows Locked and Favorite in Flags, from the lock and the favorites enricher', async () => {
      host.columns.set([
        { key: 'title', label: 'Title' },
        { key: 'flags', label: 'Flags' },
      ]);
      host.documents.set([
        doc(1),
        doc(2, { lockOwner: 'Administrator', lockCreated: '2026-01-01T00:00:00.000Z' }),
        doc(3, { contextParameters: { favorites: { isFavorite: true } } }),
        doc(4, {
          lockOwner: 'Administrator',
          contextParameters: { favorites: { isFavorite: true } },
        }),
        doc(5, { contextParameters: { favorites: { isFavorite: false } } }),
      ]);
      await render();
      const cells = rows().map((row) => row.querySelectorAll('td')[2].textContent?.trim());
      expect(cells).toEqual(['', 'Locked', 'Favorite', 'Locked, Favorite', '']);
    });

    it('falls back to the built-in tag and avatar without the registered components', async () => {
      // The outlet learns the ID is unregistered from a promise, after the first render.
      await new Promise((resolve) => setTimeout(resolve));
      await render();
      const cells = rows()[0].querySelectorAll('td');
      expect(cells[2].querySelector('lib-extension-outlet nxs-tag')).toBeNull();
      expect(cells[2].querySelector('nxs-tag')?.textContent?.trim()).toBe('File');
      expect(cells[4].querySelector('nxs-avatar')?.textContent?.trim()).toBe('J');
    });

    it('marks folders so they read as folders', async () => {
      host.documents.set([doc(1, { type: 'Folder', facets: ['Folderish'] })]);
      await render();
      expect(rows()[0].classList).toContain('nxs-document-list__row--folder');
      expect(rows()[0].querySelector('mat-icon')?.classList).toContain(
        'nxs-document-list__icon--folder',
      );
    });
  });

  describe('row actions', () => {
    beforeEach(() => configure());

    it('adds a menu only to the rows that have actions, named for the row', async () => {
      host.rowActions.set({ 'uid-2': [{ id: 'acme.edit', label: 'Edit' }] });
      await render();
      expect(rows()[0].querySelector('nxs-action-menu button')).toBeNull();
      const trigger = rows()[1].querySelector('nxs-action-menu button') as HTMLButtonElement;
      expect(trigger.getAttribute('aria-label')).toBe('Actions for Report 2');

      trigger.click();
      await render();
      (document.querySelector('[data-action-id="acme.edit"]') as HTMLButtonElement).click();
      expect(host.actions.map((a) => [a.action.id, a.document.uid])).toEqual([
        ['acme.edit', 'uid-2'],
      ]);
      // Choosing from the menu does not also open the row.
      expect(host.opened).toEqual([]);
    });

    it('gives every header cell text, the selection and actions columns included', async () => {
      host.rowActions.set({ 'uid-2': [{ id: 'acme.edit', label: 'Edit' }] });
      await render();
      // axe's empty-table-header wants text in the cell; an aria-label on the checkbox is not enough.
      expect(headers().filter((th) => !th.textContent?.trim())).toEqual([]);
      expect(el().querySelector('th.nxs-document-list__select')?.textContent?.trim()).toBe(
        'Selection',
      );
    });

    it('drops the actions column when no row has actions', () => {
      expect(el().querySelector('th.nxs-document-list__actions')).toBeNull();
    });
  });

  describe('dropping files', () => {
    beforeEach(() => configure());

    function drag(type: string, files: File[] = [], kinds = ['Files']): DragEvent {
      const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(event, 'dataTransfer', {
        value: { types: kinds, files, dropEffect: 'none' },
      });
      return event;
    }

    const list = (): HTMLElement => el().querySelector('nxs-document-list') as HTMLElement;

    it('highlights while files are over it, and emits them on drop', async () => {
      host.dropEnabled.set(true);
      await render();
      list().dispatchEvent(drag('dragenter'));
      list().dispatchEvent(drag('dragenter'));
      list().dispatchEvent(drag('dragleave'));
      await render();
      expect(el().querySelector('.nxs-document-list__drop')?.textContent?.trim()).toBe(
        'Drop files to upload them here',
      );

      const file = new File(['x'], 'scan.pdf');
      const dropEvent = drag('drop', [file]);
      list().dispatchEvent(dropEvent);
      await render();
      expect(dropEvent.defaultPrevented).toBe(true);
      expect(host.dropped).toEqual([[file]]);
      expect(el().querySelector('.nxs-document-list__drop')).toBeNull();
    });

    it('ignores a drag of text, and any drag while dropping is off', async () => {
      host.dropEnabled.set(true);
      await render();
      const text = drag('dragenter', [], ['text/plain']);
      list().dispatchEvent(text);
      expect(text.defaultPrevented).toBe(false);

      host.dropEnabled.set(false);
      await render();
      const files = drag('drop', [new File(['x'], 'a.txt')]);
      list().dispatchEvent(files);
      await render();
      expect(files.defaultPrevented).toBe(false);
      expect(host.dropped).toEqual([]);
      expect(el().querySelector('.nxs-document-list__drop')).toBeNull();
    });
  });

  describe('column filters', () => {
    const FILTERED: readonly NxsDocumentListColumn[] = [
      {
        key: 'title',
        label: 'Title',
        sortable: true,
        filters: [
          { key: 'title', kind: 'text', title: 'Name', fieldLabel: 'Enter the name' },
          { key: 'type', kind: 'options', title: 'Type', buttonLabel: 'Type' },
        ],
      },
      { key: 'type', label: 'Kind' },
      {
        key: 'modified',
        label: 'Modified',
        sortable: true,
        filters: [{ key: 'modified', kind: 'date-range', title: 'Modified' }],
      },
      {
        key: 'created',
        label: 'Created',
        filters: [{ key: 'created', kind: 'date-range', title: 'Created' }],
      },
      { key: 'lastContributor', label: 'Last contributor', sortable: true },
    ];
    const OPTIONS: readonly NxsColumnFilterOption[] = [
      { value: 'File', label: 'File' },
      { value: 'Note', label: 'Note' },
    ];

    // A filterable header also holds its funnels' words, so its text starts with the label.
    const headerOf = (label: string): HTMLTableCellElement => {
      const match = headers().find((th) => th.textContent?.trim().startsWith(label));
      if (!match) throw new Error(`no header starting ${label}`);
      return match;
    };
    const funnel = (name: string): HTMLButtonElement | null =>
      el().querySelector(`button.nxs-document-list__filter[aria-label^="${name}"]`);
    const box = (): HTMLElement | null => document.querySelector('.nxs-column-filter__panel');
    const boxButton = (text: string): HTMLButtonElement => {
      const match = [...(box()?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent?.trim() === text,
      );
      if (!match) throw new Error(`no box button reading ${text}`);
      return match as HTMLButtonElement;
    };
    const boxInput = (): HTMLInputElement =>
      box()?.querySelector('input[type="text"]') as HTMLInputElement;
    const boxOptions = (): string[] =>
      [...(box()?.querySelectorAll('mat-checkbox') ?? [])].map((n) => n.textContent?.trim() ?? '');
    async function type(text: string): Promise<void> {
      boxInput().value = text;
      boxInput().dispatchEvent(new Event('input', { bubbles: true }));
      await render();
    }
    async function openFunnel(name: string): Promise<void> {
      funnel(name)?.click();
      await render();
    }

    beforeEach(async () => {
      await configure([provideNxsComponents()]);
      host.columns.set(FILTERED);
      host.loadFilterOptions.set(() => of(OPTIONS));
      await render();
    });

    afterEach(() => {
      // An open box lives in the overlay, outside the fixture.
      document.querySelector('.cdk-overlay-container')?.replaceChildren();
    });

    it('draws a filter that also has a column of its own once, by width: the column’s, with the name’s held back', async () => {
      // Type has a button on the name and, here, a funnel on its own shown column.
      host.columns.set([
        FILTERED[0],
        { key: 'type', label: 'Kind', filters: [{ key: 'type', kind: 'options', title: 'Type' }] },
        FILTERED[2],
      ]);
      await render();

      const nameButton = headerOf('Title').querySelector('.nxs-document-list__filter--text');
      expect(nameButton?.classList).toContain('nxs-document-list__filter--fallback');
      const kindFunnel = headerOf('Kind').querySelector('.nxs-document-list__filter');
      expect(kindFunnel?.classList).not.toContain('nxs-document-list__filter--fallback');
    });

    it('does not hold back the name’s Type button when no Type column is there', () => {
      expect(
        headerOf('Title').querySelector('.nxs-document-list__filter--text')?.classList,
      ).not.toContain('nxs-document-list__filter--fallback');
    });

    it('puts focus back on the funnel when a click on the backdrop closes the box', async () => {
      await openFunnel('Filter by Title');
      expect(box()).not.toBeNull();

      (document.querySelector('.cdk-overlay-backdrop') as HTMLElement).click();
      await render();

      expect(box()).toBeNull();
      expect(document.activeElement).toBe(funnel('Filter by Title'));
    });

    it('closes an open box when the loader replaces the table, so it cannot be applied to what follows', async () => {
      await openFunnel('Filter by Title');
      expect(box()).not.toBeNull();

      host.loading.set(true);
      await render();

      expect(box()).toBeNull();
    });

    it('keeps the table, and claims nothing, while the rows that replace an empty answer load', async () => {
      // A filter matched nothing; clearing it asked for the unfiltered rows, which are not here yet.
      host.filters.set({ title: 'zzz' });
      host.documents.set([]);
      await render();
      expect(el().querySelector('.nxs-document-list__no-match')).not.toBeNull();

      host.filters.set({});
      host.busy.set(true);
      await render();

      // Not the empty-folder message, and not the no-match one: the answer is still on its way.
      expect(el().querySelector('nxs-empty-state')).toBeNull();
      expect(el().querySelector('.nxs-document-list__no-match')).toBeNull();
      expect(el().querySelector('table')).not.toBeNull();
      expect(headers().length).toBeGreaterThan(0);

      host.busy.set(false);
      await render();
      expect(el().querySelector('nxs-empty-state')).not.toBeNull();
    });

    it('keeps an open box while the rows stay and only reload (busy)', async () => {
      await openFunnel('Filter by Title');

      host.busy.set(true);
      await render();

      expect(box()).not.toBeNull();
    });

    it('closes an open box when the list becomes another folder’s', async () => {
      host.contextKey.set('/folder-a');
      await render();
      await openFunnel('Filter by Title');
      expect(box()).not.toBeNull();

      host.contextKey.set('/folder-b');
      await render();

      expect(box()).toBeNull();
    });

    describe('Undo after Filters cleared', () => {
      // The message and its Undo live in the toast service the list provides for itself.
      const undo = async (): Promise<() => void> => {
        host.filters.set({ title: 'zzz' });
        host.documents.set([]);
        await render();
        const toast = fixture.debugElement
          .query(By.css('nxs-document-list'))
          .injector.get(NxsToastService);
        const show = vi.spyOn(toast, 'show');
        (el().querySelector('.nxs-document-list__no-match button') as HTMLButtonElement).click();
        await render();
        expect(host.filters()).toEqual({});
        const options = show.mock.calls.at(-1)?.[1] as { action: { run: () => void } };
        return options.action.run;
      };

      it('puts the filters back while nothing has changed', async () => {
        const run = await undo();
        run();
        expect(host.filters()).toEqual({ title: 'zzz' });
      });

      it('does nothing once the list is another folder’s', async () => {
        host.contextKey.set('/folder-a');
        await render();
        const run = await undo();

        host.contextKey.set('/folder-b');
        await render();
        run();

        expect(host.filters()).toEqual({});
      });

      it('does nothing once a filter was applied since', async () => {
        const run = await undo();
        // With no filters and no rows the list is an empty state, not a table: give it rows again.
        host.documents.set([doc(1)]);
        await render();
        await openFunnel('Filter by Title');
        await type('later');
        boxButton('Apply').click();
        await render();
        expect(host.filters()).toEqual({ title: 'later' });

        run();

        expect(host.filters()).toEqual({ title: 'later' });
      });
    });

    it('puts a funnel after the label of each filterable header, named for its column', () => {
      expect(funnel('Filter by Title')).not.toBeNull();
      expect(funnel('Filter by Type')).not.toBeNull();
      expect(funnel('Filter by Modified')).not.toBeNull();
      expect(funnel('Filter by Created')).not.toBeNull();
      expect(el().querySelectorAll('button.nxs-document-list__filter')).toHaveLength(4);
    });

    it('gives a column with no filters a plain header', () => {
      expect(headerOf('Kind').querySelector('button')).toBeNull();
      expect(headerOf('Last contributor').querySelector('.nxs-document-list__filter')).toBeNull();
    });

    it('shows a word beside the funnel that has one', () => {
      expect(funnel('Filter by Type')?.textContent?.trim()).toBe('Type');
      expect(funnel('Filter by Title')?.textContent?.trim()).toBe('');
    });

    it('opens the filter box from its funnel, and marks the funnel expanded', async () => {
      expect(funnel('Filter by Title')?.getAttribute('aria-expanded')).toBe('false');
      await openFunnel('Filter by Title');
      expect(box()).not.toBeNull();
      expect(box()?.querySelector('.nxs-column-filter__title')?.textContent?.trim()).toBe('Name');
      expect(funnel('Filter by Title')?.getAttribute('aria-expanded')).toBe('true');
    });

    it('closes the box when its funnel is pressed again', async () => {
      await openFunnel('Filter by Title');
      await openFunnel('Filter by Title');
      expect(box()).toBeNull();
    });

    it('swaps one box for another when a different funnel is pressed', async () => {
      await openFunnel('Filter by Title');
      await openFunnel('Filter by Type');
      expect(box()?.querySelector('.nxs-column-filter__title')?.textContent?.trim()).toBe('Type');
      expect(document.querySelectorAll('.nxs-column-filter__panel')).toHaveLength(1);
    });

    it('does not sort when a funnel is pressed', async () => {
      await openFunnel('Filter by Title');
      expect(host.sorts).toEqual([]);
    });

    it('puts what Apply returns in the filters, keyed by the filter, and closes the box', async () => {
      await openFunnel('Filter by Title');
      await type('invoice');
      boxButton('Apply').click();
      await render();
      expect(host.filters()).toEqual({ title: 'invoice' });
      expect(box()).toBeNull();
    });

    it('marks an applied filter: the label underlined, the funnel solid and pressed', async () => {
      await openFunnel('Filter by Title');
      await type('invoice');
      boxButton('Apply').click();
      await render();
      expect(headerOf('Title').querySelector('.nxs-document-list__label--filtered')).not.toBeNull();
      const applied = funnel('Filter by Title, on');
      expect(applied?.classList).toContain('nxs-document-list__filter--on');
      expect(applied?.querySelector('svg.nxs-document-list__filter-solid')).not.toBeNull();
      expect(funnel('Filter by Modified')?.querySelector('mat-icon')).not.toBeNull();
    });

    it('underlines the word of a labelled funnel while its own filter is on', async () => {
      host.filters.set({ type: ['Note'] });
      await render();
      expect(funnel('Filter by Type, on')?.classList).toContain('nxs-document-list__filter--on');
      expect(headerOf('Title').querySelector('.nxs-document-list__label--filtered')).toBeNull();
    });

    it('starts a box from the applied value', async () => {
      host.filters.set({ title: 'plan' });
      await render();
      await openFunnel('Filter by Title');
      expect(boxInput().value).toBe('plan');
    });

    it('drops a filter whose Apply leaves nothing to filter by', async () => {
      host.filters.set({ title: 'plan' });
      await render();
      await openFunnel('Filter by Title');
      await type('  ');
      boxButton('Apply').click();
      await render();
      expect(host.filters()).toEqual({});
    });

    it('removes only its own filter on Clear', async () => {
      host.filters.set({ title: 'plan', type: ['Note'] });
      await render();
      await openFunnel('Filter by Title');
      boxButton('Clear').click();
      await render();
      expect(host.filters()).toEqual({ type: ['Note'] });
      expect(box()).toBeNull();
    });

    it('asks the host for the options of a checkbox-list filter, by its key', async () => {
      const load = vi.fn(() => of(OPTIONS));
      host.loadFilterOptions.set(load);
      await render();
      await openFunnel('Filter by Type');
      expect(load).toHaveBeenCalledWith('type');
      expect(boxOptions()).toEqual(['File', 'Note']);
    });

    it('does not ask for options for a text or date filter', async () => {
      const load = vi.fn(() => of(OPTIONS));
      host.loadFilterOptions.set(load);
      await render();
      await openFunnel('Filter by Title');
      await openFunnel('Filter by Modified');
      expect(load).not.toHaveBeenCalled();
    });

    it('shows the options as they arrive, after saying it is loading', async () => {
      const options = new Subject<readonly NxsColumnFilterOption[]>();
      host.loadFilterOptions.set(() => options);
      await render();
      await openFunnel('Filter by Type');
      expect(box()?.textContent).toContain('Loading options');
      options.next(OPTIONS);
      await render();
      expect(box()?.textContent).not.toContain('Loading options');
      expect(boxOptions()).toEqual(['File', 'Note']);
    });

    it('says the options could not be loaded when the host fails', async () => {
      host.loadFilterOptions.set(() => throwError(() => new Error('down')));
      await render();
      await openFunnel('Filter by Type');
      expect(box()?.textContent).toContain('The options could not be loaded.');
    });

    it('stops listening for options once the box is closed', async () => {
      const options = new Subject<readonly NxsColumnFilterOption[]>();
      host.loadFilterOptions.set(() => options);
      await render();
      await openFunnel('Filter by Type');
      await openFunnel('Filter by Type');
      expect(options.observed).toBe(false);
    });

    it('offers no options when the host gave no loader', async () => {
      host.loadFilterOptions.set(null);
      await render();
      await openFunnel('Filter by Type');
      expect(box()?.textContent).toContain('No options.');
    });

    it('closes on Escape and gives focus back to the funnel', async () => {
      await openFunnel('Filter by Title');
      boxInput().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await render();
      expect(box()).toBeNull();
      expect(document.activeElement).toBe(funnel('Filter by Title'));
    });

    it('closes from the box’s own close button', async () => {
      await openFunnel('Filter by Title');
      (box()?.querySelector('button[aria-label="Close"]') as HTMLButtonElement).click();
      await render();
      expect(box()).toBeNull();
    });

    it('closes on a click outside, without applying what was typed', async () => {
      await openFunnel('Filter by Title');
      await type('draft');
      (document.querySelector('.cdk-overlay-backdrop') as HTMLElement).click();
      await render();
      expect(box()).toBeNull();
      expect(host.filters()).toEqual({});
    });

    describe('when the filters leave nothing', () => {
      beforeEach(async () => {
        host.filters.set({ title: 'zzz' });
        host.documents.set([]);
        await render();
      });

      it('keeps the header, so a filter can be changed, and says nothing matches', () => {
        expect(funnel('Filter by Title, on')).not.toBeNull();
        expect(el().querySelector('.nxs-document-list__no-match')?.textContent).toContain(
          'No items match these filters.',
        );
        expect(el().querySelector('nxs-empty-state')).toBeNull();
      });

      it('moves focus to the header before the message it was pressed in goes', async () => {
        const clear = el().querySelector(
          '.nxs-document-list__no-match button',
        ) as HTMLButtonElement;
        clear.focus();
        expect(document.activeElement).toBe(clear);

        clear.click();
        // The host answers a cleared filter with busy rows, which removes the message.
        host.busy.set(true);
        await render();

        expect(el().querySelector('.nxs-document-list__no-match')).toBeNull();
        const active = document.activeElement as HTMLElement | null;
        expect(active).not.toBe(document.body);
        expect(headerOf('Title').contains(active)).toBe(true);
      });

      it('does not say nothing matches on a later page that is only empty', async () => {
        // The last member of a filtered final page was removed: the earlier pages still match.
        host.pageIndex.set(2);
        await render();
        expect(el().querySelector('.nxs-document-list__no-match')).toBeNull();
        expect(el().querySelector('table')).not.toBeNull();

        host.pageIndex.set(0);
        await render();
        expect(el().querySelector('.nxs-document-list__no-match')).not.toBeNull();
      });

      it('clears every filter from the message, and says so', async () => {
        host.filters.set({ title: 'zzz', type: ['Note'] });
        await render();
        (el().querySelector('.nxs-document-list__no-match button') as HTMLButtonElement).click();
        await render();
        expect(host.filters()).toEqual({});
      });
    });

    it('still shows the empty state for an empty list with no filters', async () => {
      host.filters.set({});
      host.documents.set([]);
      await render();
      expect(el().querySelector('.nxs-document-list__no-match')).toBeNull();
      expect(el().querySelector('nxs-empty-state')).not.toBeNull();
    });

    describe('sorting a filterable header', () => {
      const sortButton = (label: string): HTMLButtonElement =>
        headerOf(label).querySelector('button.nxs-document-list__sort') as HTMLButtonElement;

      it('sorts through a button of its own, beside the funnels, not around them', () => {
        expect(sortButton('Title')).not.toBeNull();
        expect(sortButton('Title').querySelector('button')).toBeNull();
        expect(sortButton('Title').getAttribute('aria-label')).toBe('Sort by Title');
      });

      it('keeps the arrow in the header as a hint until the column is the sort', async () => {
        const arrow = (): Element | null =>
          headerOf('Title').querySelector('.nxs-document-list__sort-arrow');
        // Drawn (so the header keeps its width) but only as a hint, shown on hover and focus.
        expect(arrow()).not.toBeNull();
        expect(arrow()?.classList).toContain('nxs-document-list__sort-arrow--hint');
        expect(arrow()?.getAttribute('aria-hidden')).toBe('true');

        host.sort.set({ key: 'title', direction: 'asc' });
        await render();
        expect(arrow()?.classList).not.toContain('nxs-document-list__sort-arrow--hint');
      });

      it('runs the cycle: ascending, descending, then the source’s own order', async () => {
        sortButton('Title').click();
        expect(host.sorts.at(-1)).toEqual({ key: 'title', direction: 'asc' });
        host.sort.set({ key: 'title', direction: 'asc' });
        await render();
        expect(headerOf('Title').getAttribute('aria-sort')).toBe('ascending');
        expect(headerOf('Title').querySelector('.nxs-document-list__sort-arrow')).not.toBeNull();

        sortButton('Title').click();
        expect(host.sorts.at(-1)).toEqual({ key: 'title', direction: 'desc' });
        host.sort.set({ key: 'title', direction: 'desc' });
        await render();
        expect(headerOf('Title').getAttribute('aria-sort')).toBe('descending');
        expect(
          headerOf('Title').querySelector('.nxs-document-list__sort-arrow--desc'),
        ).not.toBeNull();

        sortButton('Title').click();
        expect(host.sorts.at(-1)).toBeNull();
        host.sort.set(null);
        await render();
        expect(headerOf('Title').getAttribute('aria-sort')).toBe('none');
      });

      it('starts again at ascending when another column was the sort', async () => {
        host.sort.set({ key: 'modified', direction: 'desc' });
        await render();
        sortButton('Title').click();
        expect(host.sorts.at(-1)).toEqual({ key: 'title', direction: 'asc' });
      });

      it('announces the order, as the Material header does', async () => {
        sortButton('Title').click();
        await render();
        expect(announce).toHaveBeenCalledWith('Sorted by Title, ascending', 'polite');
      });
    });
  });

  describe('choosing visible columns', () => {
    const CHOICES: readonly NxsPickableColumn[] = [
      { key: 'title', label: 'Title', visible: true },
      { key: 'type', label: 'Type', visible: true },
      { key: 'modified', label: 'Modified', visible: true },
      { key: 'lastContributor', label: 'Last contributor', visible: false },
    ];
    const chooser = (): HTMLButtonElement | null =>
      el().querySelector('button.nxs-document-list__columns');
    const picker = (): HTMLElement | null => el().querySelector('.nxs-column-picker__panel');

    beforeEach(() => configure([provideNxsComponents()]));

    it('has no chooser button until the host offers columns', () => {
      expect(chooser()).toBeNull();
      expect(headers().at(-1)?.classList).not.toContain('nxs-document-list__actions');
    });

    it('ends the header with a button named for what it does, even with no row menus', async () => {
      host.pickableColumns.set(CHOICES);
      await render();
      expect(chooser()?.getAttribute('aria-label')).toBe('Choose visible columns');
      expect(chooser()?.getAttribute('aria-haspopup')).toBe('dialog');
      expect(chooser()?.getAttribute('aria-expanded')).toBe('false');
      expect(headers().at(-1)).toBe(chooser()?.closest('th'));
    });

    it('opens the panel under the button and marks the button expanded', async () => {
      host.pickableColumns.set(CHOICES);
      await render();
      chooser()?.click();
      await render();
      expect(picker()).not.toBeNull();
      expect(chooser()?.getAttribute('aria-expanded')).toBe('true');
      expect(picker()?.textContent).toContain('Title is always shown.');
    });

    it('emits the chosen keys on Apply and closes', async () => {
      host.pickableColumns.set(CHOICES);
      host.defaultColumns.set(['title', 'type', 'modified']);
      await render();
      chooser()?.click();
      await render();
      const boxes = [...(picker()?.querySelectorAll('mat-checkbox') ?? [])];
      (boxes[3].querySelector('input') as HTMLInputElement).click();
      await render();
      const apply = [...(picker()?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent?.trim() === 'Apply',
      ) as HTMLButtonElement;
      apply.click();
      await render();
      expect(host.chosenColumns).toEqual([['title', 'type', 'modified', 'lastContributor']]);
      expect(picker()).toBeNull();
    });

    it('closes without emitting on Escape', async () => {
      host.pickableColumns.set(CHOICES);
      await render();
      chooser()?.click();
      await render();
      (picker()?.querySelector('input') as HTMLInputElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await render();
      expect(picker()).toBeNull();
      expect(host.chosenColumns).toEqual([]);
    });

    it('closes the panel when the button is pressed again', async () => {
      host.pickableColumns.set(CHOICES);
      await render();
      chooser()?.click();
      await render();
      expect(picker()).not.toBeNull();
      host.pickableColumns.set(CHOICES);
      chooser()?.click();
      await render();
      // Closed: the panel is gone and the button says so, which a present attribute alone would not.
      expect(picker()).toBeNull();
      expect(chooser()?.getAttribute('aria-expanded')).toBe('false');
    });
  });
});
