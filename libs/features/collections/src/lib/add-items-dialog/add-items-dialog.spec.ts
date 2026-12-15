import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { CollectionService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { AddItemsDialogComponent } from './add-items-dialog';

function file(uid: string, title: string, folders: string[] | null, type = 'File'): NuxeoDocument {
  return {
    uid,
    title,
    type,
    path: '/x',
    lastModified: '',
    properties: {},
    contextParameters: {
      breadcrumb: {
        entries:
          folders === null
            ? [
                { uid: 'd', title: 'Domain' },
                { uid, title },
              ]
            : [
                { uid: 'd', title: 'Domain' },
                ...folders.map((name) => ({ uid: name, title: name })),
                { uid, title },
              ],
      },
    },
  } as unknown as NuxeoDocument;
}

const CONTRACT = file('f-1', 'Contract.pdf', ['Workspaces', 'Legal']);
const INVOICE = file('f-2', 'Invoice.docx', ['Workspaces', 'Finance']);
const LOOSE = file('f-3', 'Loose note', null, 'Note');
const ALREADY_IN = file('f-9', 'Already in.pdf', ['Workspaces']);

describe('AddItemsDialogComponent', () => {
  let fixture: ComponentFixture<AddItemsDialogComponent>;
  const close = vi.fn();
  const findFiles = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('.row')];
  const names = (): string[] =>
    rows().map((r) => r.querySelector('.name')?.textContent?.trim() ?? '');
  const buttons = (): HTMLButtonElement[] => [...el().querySelectorAll('button')];
  const addButton = (): HTMLButtonElement =>
    buttons().find((b) => /^Add\b/.test(b.textContent?.trim() ?? '')) as HTMLButtonElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function search(text: string, wait = 300): Promise<void> {
    const box = el().querySelector('input[type=search]') as HTMLInputElement;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await settle();
    await vi.advanceTimersByTimeAsync(wait);
    await settle();
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    close.mockClear();
    findFiles.mockReset();
    findFiles.mockReturnValue(of([CONTRACT, INVOICE, LOOSE, ALREADY_IN]));
    await TestBed.configureTestingModule({
      imports: [AddItemsDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: CollectionService, useValue: { findFiles } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { collectionName: 'Brand assets', memberIds: ['f-9'] },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AddItemsDialogComponent);
    await settle();
    await vi.advanceTimersByTimeAsync(0);
    await settle();
  });

  afterEach(() => vi.useRealTimers());

  it('names the collection in its heading', () => {
    expect(el().querySelector('h2')?.textContent?.trim()).toBe('Add items to “Brand assets”');
  });

  it('lists the files that are not already in the collection, at once', () => {
    expect(findFiles).toHaveBeenCalledWith('', expect.any(Set));
    expect(names()).toEqual(['Contract.pdf', 'Invoice.docx', 'Loose note']);
  });

  it('draws each file with its own kind of icon, not one for every file', () => {
    const icons = rows().map((r) =>
      r.querySelector('mat-icon.icon')?.getAttribute('data-mat-icon-name'),
    );

    // Contract.pdf, Invoice.docx, and a Note: a PDF, a Word and the note's own icon.
    expect(icons).toEqual(['pdf', 'word', 'notepad']);
  });

  it('shows each file’s folders under its name, and "Repository" for one in no folder', () => {
    expect(rows().map((r) => r.querySelector('.meta')?.textContent?.trim())).toEqual([
      'Workspaces / Legal',
      'Workspaces / Finance',
      'Repository',
    ]);
  });

  it('names the search box, and says it searches by name', () => {
    const box = el().querySelector('input[type=search]') as HTMLInputElement;
    expect(box.getAttribute('aria-label')).toBe('Search files');
    expect(box.placeholder).toBe('Search files by name or folder');
  });

  it('keeps Add off until a file is ticked, then says how many', async () => {
    expect(addButton().textContent?.trim()).toBe('Add');
    expect(addButton().disabled).toBe(true);

    (rows()[0].querySelector('input[type=checkbox]') as HTMLInputElement).click();
    await settle();
    expect(addButton().textContent?.trim()).toBe('Add 1 item');
    expect(addButton().disabled).toBe(false);

    (rows()[1].querySelector('input[type=checkbox]') as HTMLInputElement).click();
    await settle();
    expect(addButton().textContent?.trim()).toBe('Add 2 items');
  });

  it('closes with the documents ticked when Add is pressed', async () => {
    (rows()[0].querySelector('input[type=checkbox]') as HTMLInputElement).click();
    (rows()[2].querySelector('input[type=checkbox]') as HTMLInputElement).click();
    await settle();
    addButton().click();

    expect(close).toHaveBeenCalledWith([CONTRACT, LOOSE]);
  });

  describe('searching', () => {
    it('waits for a pause in typing before it asks again', async () => {
      findFiles.mockClear();
      const box = el().querySelector('input[type=search]') as HTMLInputElement;
      box.value = 'inv';
      box.dispatchEvent(new Event('input'));
      await settle();
      await vi.advanceTimersByTimeAsync(100);
      expect(findFiles).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(200);
      expect(findFiles).toHaveBeenCalledWith('inv', expect.any(Set));
    });

    it('lists what the new search found', async () => {
      findFiles.mockReturnValue(of([INVOICE]));
      await search('invoice');

      expect(names()).toEqual(['Invoice.docx']);
    });

    it('keeps the files ticked while the search changes', async () => {
      (rows()[0].querySelector('input[type=checkbox]') as HTMLInputElement).click();
      await settle();

      findFiles.mockReturnValue(of([INVOICE]));
      await search('invoice');
      (rows()[0].querySelector('input[type=checkbox]') as HTMLInputElement).click();
      await settle();
      expect(addButton().textContent?.trim()).toBe('Add 2 items');

      findFiles.mockReturnValue(of([CONTRACT, INVOICE, LOOSE]));
      await search('');
      expect(
        rows().map((r) => (r.querySelector('input[type=checkbox]') as HTMLInputElement).checked),
      ).toEqual([true, true, false]);

      addButton().click();
      expect(close).toHaveBeenCalledWith([CONTRACT, INVOICE]);
    });

    it('says no file matches when a search finds none', async () => {
      findFiles.mockReturnValue(of([]));
      await search('zzz');

      expect(el().querySelector('.empty')?.textContent?.trim()).toBe('No files match your search.');
    });

    it('says every file is already in the collection when nothing is typed and nothing is left', async () => {
      findFiles.mockReturnValue(of([ALREADY_IN]));
      await search('x');
      await search('');

      expect(el().querySelector('.empty')?.textContent?.trim()).toBe(
        'Every file you can see is already in this collection.',
      );
    });

    it('says so, and lists nothing, when the search fails', async () => {
      findFiles.mockReturnValue(throwError(() => new Error('down')));
      await search('anything');

      expect(el().querySelector('.status')?.textContent?.trim()).toBe(
        'The files could not be loaded.',
      );
      expect(names()).toEqual([]);
    });

    it('claims nothing is missing before a search has answered, or after one failed', async () => {
      const answer = new Subject<NuxeoDocument[]>();
      findFiles.mockReturnValue(answer);
      await search('zzz');
      expect(el().querySelector('.empty')).toBeNull();

      answer.error(new Error('down'));
      await settle();
      expect(el().querySelector('.empty')).toBeNull();
      expect(el().querySelector('.status')?.textContent?.trim()).toBe(
        'The files could not be loaded.',
      );
    });

    it('clears the failure when the next search starts, so it is not said beside new results', async () => {
      findFiles.mockReturnValue(throwError(() => new Error('down')));
      await search('anything');
      expect(el().querySelector('.status')?.textContent?.trim()).toBe(
        'The files could not be loaded.',
      );

      findFiles.mockReturnValue(of([INVOICE]));
      await search('invoice');

      expect(names()).toEqual(['Invoice.docx']);
      expect(el().querySelector('.status')?.textContent?.trim() ?? '').toBe('');
    });

    it('asks to leave out the files already in the collection', async () => {
      expect(findFiles).toHaveBeenCalledWith('', new Set(['f-9']));
    });
  });
});
