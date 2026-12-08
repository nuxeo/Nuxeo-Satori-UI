import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  CollectionService,
  DocumentDetailService,
  type CollectionSummary,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  AddToCollectionDialogComponent,
  type AddToCollectionDialogData,
} from './add-to-collection-dialog';

function summary(uid: string, title: string, memberIds: string[]): CollectionSummary {
  return {
    uid,
    title,
    itemCount: memberIds.length,
    memberIds,
    modified: '2026-08-01T00:00:00.000Z',
    creator: 'someone',
    doc: { uid, title } as NuxeoDocument,
  };
}

describe('AddToCollectionDialogComponent', () => {
  let fixture: ComponentFixture<AddToCollectionDialogComponent>;
  const close = vi.fn();
  const getSummaries = vi.fn();
  const removeMembers = vi.fn();
  const addToCollection = vi.fn();
  const createCollection = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('.row')];
  const metas = (): string[] =>
    rows().map((r) => r.querySelector('.meta')?.textContent?.trim() ?? '');
  const box = (index: number): HTMLInputElement =>
    rows()[index].querySelector('input[type=checkbox]') as HTMLInputElement;
  const status = (): string => el().querySelector('.status')?.textContent?.trim() ?? '';

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(documents: AddToCollectionDialogData['documents']): Promise<void> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AddToCollectionDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: CollectionService, useValue: { getSummaries, removeMembers } },
        { provide: DocumentDetailService, useValue: { addToCollection, createCollection } },
        { provide: MAT_DIALOG_DATA, useValue: { documents } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AddToCollectionDialogComponent);
    await settle();
  }

  async function type(text: string): Promise<void> {
    const input = el().querySelector('input[type=search]') as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(() => {
    close.mockClear();
    getSummaries.mockReset();
    removeMembers.mockReset();
    addToCollection.mockReset();
    createCollection.mockReset();
    getSummaries.mockReturnValue(
      of([
        summary('c-1', 'Marketing', ['f-1']),
        summary('c-2', 'Engineering', ['f-1', 'f-2']),
        summary('c-3', 'Legal', []),
      ]),
    );
    addToCollection.mockImplementation(() => of({}));
    removeMembers.mockReturnValue(of(undefined));
  });

  describe('with nothing selected', () => {
    beforeEach(async () => open([]));

    it('says to select a file first, lists no collection and reads none', () => {
      expect(el().querySelector('.empty')?.textContent?.trim()).toBe(
        'Select a file first, then choose Add to collection.',
      );
      expect(rows()).toHaveLength(0);
      expect(getSummaries).not.toHaveBeenCalled();
      expect(el().querySelector('.subtitle')?.textContent?.trim() ?? '').toBe('');
    });

    it('offers nothing to create, and Done still closes it', async () => {
      await type('Launch');
      expect(el().querySelector('.create')).toBeNull();

      [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Done')?.click();
      expect(close).toHaveBeenLastCalledWith(false);
    });
  });

  describe('for one file', () => {
    beforeEach(async () => open([{ id: 'f-1', title: 'Contract.pdf' }]));

    it('names the file under the heading', () => {
      expect(el().querySelector('h2')?.textContent?.trim()).toBe('Add to collection');
      expect(el().querySelector('.subtitle')?.textContent?.trim()).toBe('Contract.pdf');
    });

    it('lists every collection with its size, ticking those that hold the file', () => {
      expect(rows().map((r) => r.querySelector('.name')?.textContent?.trim())).toEqual([
        'Marketing',
        'Engineering',
        'Legal',
      ]);
      expect(metas()).toEqual(['1 item', '2 items', '0 items']);
      expect([0, 1, 2].map((i) => box(i).checked)).toEqual([true, true, false]);
    });

    it('filters the collections by what is typed, whatever its case', async () => {
      await type('LEG');
      expect(rows().length).toBe(1);
      expect(el().querySelector('.name')?.textContent?.trim()).toBe('Legal');
    });

    it('puts the file in a collection at once when its box is ticked, and says so', async () => {
      box(2).click();
      await settle();

      expect(addToCollection).toHaveBeenCalledWith('f-1', 'c-3');
      expect(status()).toBe('Added 1 item to “Legal”.');
      expect(metas()[2]).toBe('1 item');
      expect(box(2).checked).toBe(true);
    });

    it('takes the file out of a collection at once when its box is cleared, and says it is kept', async () => {
      box(0).click();
      await settle();

      expect(removeMembers).toHaveBeenCalledWith('c-1', ['f-1']);
      expect(status()).toBe('Removed 1 item from “Marketing”. The files are not deleted.');
      expect(metas()[0]).toBe('0 items');
    });

    it('says so, and reads the collections again, when a change fails', async () => {
      addToCollection.mockReturnValue(throwError(() => new Error('conflict')));
      getSummaries.mockClear();
      box(2).click();
      await settle();

      expect(status()).toBe('The change could not be made. Try again.');
      expect(getSummaries).toHaveBeenCalledTimes(1);
    });

    it('will not close while a change is on its way, and closes once it has finished', async () => {
      const pending = new Subject<void>();
      addToCollection.mockReturnValue(pending);
      const done = (): HTMLButtonElement =>
        [...el().querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Done',
        ) as HTMLButtonElement;
      box(2).click();
      await settle();

      expect(done().disabled).toBe(true);
      done().click();
      expect(close).not.toHaveBeenCalled();
      expect((TestBed.inject(MatDialogRef) as { disableClose?: boolean }).disableClose).toBe(true);

      pending.next();
      pending.complete();
      await settle();
      expect(done().disabled).toBe(false);
      expect((TestBed.inject(MatDialogRef) as { disableClose?: boolean }).disableClose).toBe(false);
    });

    it('closes saying whether anything changed', async () => {
      el().querySelector<HTMLButtonElement>('button')?.click();
      expect(close).toHaveBeenLastCalledWith(false);

      box(2).click();
      await settle();
      [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Done')?.click();
      expect(close).toHaveBeenLastCalledWith(true);
    });

    it('offers to create what was typed, unless a collection already has that name', async () => {
      await type('Launch');
      expect(el().querySelector('.create')?.textContent?.trim()).toContain('Create “Launch”');

      await type('marketing');
      expect(el().querySelector('.create')).toBeNull();
    });

    it('creates the collection, puts the file in it, and lists it first', async () => {
      createCollection.mockReturnValue(of({ uid: 'c-new', title: 'Launch' }));
      await type('Launch');
      (el().querySelector('.create') as HTMLButtonElement).click();
      await settle();

      expect(createCollection).toHaveBeenCalledWith('Launch');
      expect(addToCollection).toHaveBeenCalledWith('f-1', 'c-new');
      expect(status()).toBe('Created “Launch” and added 1 item.');
      expect(rows()[0].querySelector('.name')?.textContent?.trim()).toBe('Launch');
      expect(box(0).checked).toBe(true);
    });

    it('says when no collection matches and nothing can be created', async () => {
      getSummaries.mockReturnValue(of([]));
      await open([{ id: 'f-1', title: 'Contract.pdf' }]);

      expect(el().querySelector('.empty')?.textContent?.trim()).toBe(
        'No collections match. Type a name to create one.',
      );
    });
  });

  describe('for several files', () => {
    beforeEach(async () =>
      open([
        { id: 'f-1', title: 'A' },
        { id: 'f-2', title: 'B' },
      ]),
    );

    it('says how many files are chosen', () => {
      expect(el().querySelector('.subtitle')?.textContent?.trim()).toBe('2 files selected');
    });

    it('shows a collection holding only some of them as mixed, with how many are in', () => {
      expect(metas()).toEqual(['1 item · 1 of 2 already in', '2 items', '0 items']);
      expect(box(0).indeterminate).toBe(true);
      expect([box(1).checked, box(1).indeterminate]).toEqual([true, false]);
    });

    it('adds only the files a mixed collection is missing', async () => {
      box(0).click();
      await settle();

      expect(addToCollection).toHaveBeenCalledTimes(1);
      expect(addToCollection).toHaveBeenCalledWith('f-2', 'c-1');
      expect(status()).toBe('Added 1 item to “Marketing”.');
    });

    it('adds every file to an empty collection, one after another', async () => {
      box(2).click();
      await settle();

      expect(addToCollection.mock.calls).toEqual([
        ['f-1', 'c-3'],
        ['f-2', 'c-3'],
      ]);
      expect(status()).toBe('Added 2 items to “Legal”.');
    });
  });
});
