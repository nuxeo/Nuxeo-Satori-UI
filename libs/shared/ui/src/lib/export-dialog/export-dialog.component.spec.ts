import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';

import {
  ExportDialogComponent,
  type ExportDialogData,
  type ExportFile,
  type ExportType,
} from './export-dialog.component';

const file = (name: string): ExportFile => ({ blob: new Blob([name]), filename: name });

describe('ExportDialogComponent', () => {
  let fixture: ComponentFixture<ExportDialogComponent>;
  const close = vi.fn();
  const exportFn = vi.fn((type: ExportType) => of([file(`out.${type}`)]));

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const boxes = (): HTMLInputElement[] => [
    ...el().querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
  ];
  const buttons = (): HTMLButtonElement[] => [...el().querySelectorAll('button')];
  const button = (label: string): HTMLButtonElement =>
    buttons().find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  const hints = (): string[] =>
    [...el().querySelectorAll('.export-hint')].map((h) => h.textContent?.trim() ?? '');

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(data: Partial<ExportDialogData> = {}): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), ExportDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            targets: [{ uid: 'd-1', title: 'Brand guidelines.pdf' }],
            renditions: true,
            exportFn,
            ...data,
          } satisfies ExportDialogData,
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ExportDialogComponent);
    await settle();
  }

  beforeEach(() => {
    close.mockClear();
    exportFn.mockClear();
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  it('is titled with the document’s name, and lists the four formats with a hint each, none ticked', async () => {
    await open();

    expect(el().querySelector('h2')?.textContent?.trim()).toBe('Export “Brand guidelines.pdf”');
    expect([...el().querySelectorAll('mat-checkbox')].map((c) => c.textContent?.trim())).toEqual([
      'Thumbnail',
      'PDF',
      'ZIP export',
      'XML export',
    ]);
    expect(hints()).toEqual([
      'A small image preview of the file.',
      'A PDF rendition of the file.',
      'The files and folder structure in a ZIP archive.',
      'The metadata as an XML file.',
    ]);
    expect(el().querySelector('.export-intro')?.textContent?.trim()).toBe(
      'Choose the formats to export.',
    );
    expect(boxes().every((box) => !box.checked)).toBe(true);
  });

  it('takes a format off the list when its box is unticked', async () => {
    await open();
    boxes()[2].click();
    boxes()[3].click();
    await settle();
    boxes()[2].click();
    await settle();

    button('Export').click();
    await settle();

    expect(exportFn.mock.calls.map(([type]) => type)).toEqual(['xml']);
  });

  it('describes each box by its hint, on the input a screen reader reaches', async () => {
    await open();

    expect(boxes().map((box) => box.getAttribute('aria-describedby'))).toEqual([
      'export-hint-thumbnail',
      'export-hint-pdf',
      'export-hint-zip',
      'export-hint-xml',
    ]);
  });

  it('counts the items in the title when there are several', async () => {
    await open({
      targets: [
        { uid: 'a', title: 'A' },
        { uid: 'b', title: 'B' },
        { uid: 'c', title: 'C' },
      ],
      renditions: false,
    });

    expect(el().querySelector('h2')?.textContent?.trim()).toBe('Export 3 items');
  });

  it('disables Thumbnail and PDF, saying why, when they are not renditions of one file', async () => {
    await open({ renditions: false });

    expect(boxes().map((box) => box.disabled)).toEqual([true, true, false, false]);
    expect(hints().slice(0, 2)).toEqual([
      'Available when one file is selected.',
      'Available when one file is selected.',
    ]);
  });

  it('has Cancel as a text button and a primary Export that is never disabled', async () => {
    await open();

    expect(button('Cancel')).toBeDefined();
    expect(button('Export').disabled).toBe(false);
    expect(button('Export').className).toContain('mat-mdc-unelevated-button');
  });

  it('says to choose a format, and focuses the first box, when Export is pressed with none ticked', async () => {
    await open({ renditions: false });

    button('Export').click();
    await settle();

    expect(el().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Choose at least one format to export.',
    );
    // The first box that can be ticked: Thumbnail and PDF are disabled here.
    expect(document.activeElement).toBe(boxes()[2]);
    expect(exportFn).not.toHaveBeenCalled();
  });

  it('takes the reminder away as soon as a box is ticked', async () => {
    await open();
    button('Export').click();
    await settle();

    boxes()[1].click();
    await settle();

    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('exports each ticked format, in the list’s order, and closes with them', async () => {
    await open();
    boxes()[3].click();
    boxes()[1].click();
    await settle();

    button('Export').click();
    await settle();

    expect(exportFn.mock.calls.map(([type]) => type)).toEqual(['pdf', 'xml']);
    expect(close).toHaveBeenCalledWith({ formats: ['pdf', 'xml'] });
  });

  it('hands every file to the browser to download', async () => {
    await open();
    exportFn.mockReturnValueOnce(of([file('a.xml'), file('b.xml')]));
    boxes()[3].click();
    await settle();
    const created: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      created.push(this.download);
    });

    button('Export').click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 700));

    // Downloads from an earlier test may still be on their timers, so look at this test's files.
    expect(created.filter((name) => ['a.xml', 'b.xml'].includes(name))).toEqual(['a.xml', 'b.xml']);
    click.mockRestore();
  });

  it('stays open and says so when the export fails', async () => {
    await open();
    exportFn.mockReturnValueOnce(throwError(() => new Error('boom')));
    boxes()[2].click();
    await settle();

    button('Export').click();
    await settle();

    expect(close).not.toHaveBeenCalled();
    expect(el().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Nothing was exported. Try again.',
    );
  });

  it('holds the controls still while the export is on its way, and ignores a second press', async () => {
    await open();
    const pending = new Subject<ExportFile[]>();
    exportFn.mockReturnValueOnce(pending);
    boxes()[2].click();
    await settle();

    button('Export').click();
    button('Export').click();
    await settle();

    expect(exportFn).toHaveBeenCalledTimes(1);
    expect(button('Cancel').disabled).toBe(true);

    pending.next([file('x.zip')]);
    pending.complete();
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
