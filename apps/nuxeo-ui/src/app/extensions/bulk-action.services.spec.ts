import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import { EMPTY, Subject, of } from 'rxjs';

import {
  NXS_PUBLISH_DIALOG_ID,
  NxsPublishDialogComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionComponentRegistry } from '@nuxeo/satori-platform/extensions';
import {
  CLIPBOARD_STORAGE_KEY,
  DocumentDetailService,
  SelectionService,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  BulkAddToClipboardActionService,
  BulkAddToCollectionActionService,
  BulkCompareActionService,
  BulkDownloadZipActionService,
  BulkPublishActionService,
} from './bulk-action.services';

@Component({ selector: 'app-custom-publish-dialog', template: '' })
class CustomPublishDialogComponent {}

describe('BulkPublishActionService', () => {
  let selected: { id: string; name: string; notCollectable?: boolean }[];
  let dialog: { open: jasmine.Spy };
  let snackBar: { open: jasmine.Spy };

  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const lastOpen = () => dialog.open.calls.mostRecent().args as [unknown, { data: unknown }];

  beforeEach(() => {
    selected = [{ id: 'doc-1', name: 'Quarterly report' }];
    dialog = {
      open: jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) }),
    };
    snackBar = { open: jasmine.createSpy('open') };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: SelectionService, useValue: { targets: () => selected } },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: TranslateService, useValue: { instant: (key: string) => `t:${key}` } },
      ],
    });
  });

  it('opens the packaged publish dialog for the selected document, with translated renditions', async () => {
    TestBed.inject(BulkPublishActionService).execute();
    await settle();

    const [component, config] = lastOpen();
    expect(component).toBe(NxsPublishDialogComponent);
    expect(config.data).toEqual({
      documentUid: 'doc-1',
      documentTitle: 'Quarterly report',
      renditions: [
        { name: 'thumbnail', label: 't:rendition.thumbnail' },
        { name: 'pdf', label: 't:rendition.pdf' },
        { name: 'zipExport', label: 't:rendition.zip-export' },
        { name: 'xmlExport', label: 't:rendition.xml-export' },
      ],
    });
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('opens what is registered under the publish dialog ID instead', async () => {
    TestBed.inject(ExtensionComponentRegistry).register({
      [NXS_PUBLISH_DIALOG_ID]: CustomPublishDialogComponent,
    });

    TestBed.inject(BulkPublishActionService).execute();
    await settle();

    expect(lastOpen()[0]).toBe(CustomPublishDialogComponent);
  });

  it('says it is publishing the first of several, and opens the dialog for that one', async () => {
    selected = [
      { id: 'doc-1', name: 'Quarterly report' },
      { id: 'doc-2', name: 'Annual report' },
    ];

    TestBed.inject(BulkPublishActionService).execute();
    await settle();

    expect(snackBar.open).toHaveBeenCalledWith(
      't:app.message.opening-publish-dialog-for-the-first-selected',
      't:common.dismiss',
      { duration: 3000 },
    );
    expect(lastOpen()[1].data).toEqual(jasmine.objectContaining({ documentUid: 'doc-1' }));
  });

  it('does nothing with an empty selection', async () => {
    selected = [];

    TestBed.inject(BulkPublishActionService).execute();
    await settle();

    expect(dialog.open).not.toHaveBeenCalled();
  });
});

describe('BulkAddToCollectionActionService', () => {
  let selected: { id: string; name: string; notCollectable?: boolean }[];
  let dialog: { open: jasmine.Spy };
  let snackBar: { open: jasmine.Spy };

  beforeEach(() => {
    selected = [];
    dialog = { open: jasmine.createSpy('open') };
    snackBar = { open: jasmine.createSpy('open') };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: SelectionService, useValue: { targets: () => selected } },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: TranslateService, useValue: { instant: (key: string) => `t:${key}` } },
      ],
    });
  });

  it('says to select a file first, and opens no picker, when nothing is selected', () => {
    TestBed.inject(BulkAddToCollectionActionService).execute();

    expect(dialog.open).not.toHaveBeenCalled();
    expect(snackBar.open).toHaveBeenCalledOnceWith(
      't:app.message.select-a-file-first',
      't:common.dismiss',
      { duration: 3000 },
    );
  });

  it('opens the picker for the selected files, and says nothing else', async () => {
    selected = [
      { id: 'doc-1', name: 'Contract.pdf' },
      { id: 'doc-2', name: 'Invoice.docx' },
    ];

    TestBed.inject(BulkAddToCollectionActionService).execute();
    for (let waited = 0; dialog.open.calls.count() === 0 && waited < 50; waited++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    expect(dialog.open).toHaveBeenCalledTimes(1);
    const [, config] = dialog.open.calls.mostRecent().args as [unknown, { data: unknown }];
    expect(config.data).toEqual({
      documents: [
        { id: 'doc-1', title: 'Contract.pdf' },
        { id: 'doc-2', title: 'Invoice.docx' },
      ],
    });
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('leaves out what Nuxeo refuses, keeps folders, and says so when nothing is left', async () => {
    selected = [{ id: 'd-1', name: 'Domain', notCollectable: true }];
    TestBed.inject(BulkAddToCollectionActionService).execute();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(snackBar.open).toHaveBeenCalledTimes(1);
    expect(snackBar.open.calls.mostRecent().args[0]).toBe('t:app.message.not-collectable');

    selected = [
      { id: 'd-1', name: 'Domain', notCollectable: true },
      { id: 'f-1', name: 'Folder' },
      { id: 'doc-1', name: 'Contract.pdf' },
    ];
    TestBed.inject(BulkAddToCollectionActionService).execute();
    for (let waited = 0; dialog.open.calls.count() === 0 && waited < 50; waited++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const [, config] = dialog.open.calls.mostRecent().args as [unknown, { data: unknown }];
    expect(config.data).toEqual({
      documents: [
        { id: 'f-1', title: 'Folder' },
        { id: 'doc-1', title: 'Contract.pdf' },
      ],
    });
  });
});

/** The handlers act on `targets()`: the checked rows, or the active row when none is checked. */
describe('bulk handlers on the targets', () => {
  let targets: { id: string; name: string; preview: null; type?: string }[];
  let snackBar: { open: jasmine.Spy };
  let snackBarAction: Subject<void>;
  let dialog: { open: jasmine.Spy };
  let detail: { bulkDownload: jasmine.Spy };

  beforeEach(() => {
    targets = [];
    snackBarAction = new Subject<void>();
    snackBar = {
      open: jasmine.createSpy('open').and.callFake(() => ({ onAction: () => snackBarAction })),
    };
    dialog = { open: jasmine.createSpy('open') };
    detail = { bulkDownload: jasmine.createSpy('bulkDownload').and.returnValue(EMPTY) };
    localStorage.removeItem(CLIPBOARD_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: SelectionService, useValue: { targets: () => targets } },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: DocumentDetailService, useValue: detail },
        { provide: TranslateService, useValue: { instant: (key: string) => `t:${key}` } },
      ],
    });
  });

  afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

  it('Add to Clipboard does nothing with no target, and adds the active row when there is one', () => {
    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(snackBar.open).not.toHaveBeenCalled();
    expect(localStorage.getItem(CLIPBOARD_STORAGE_KEY)).toBeNull();

    targets = [{ id: 'doc-1', name: 'Contract.pdf', preview: null, type: 'File' }];
    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]')).toEqual([
      { uid: 'doc-1', title: 'Contract.pdf', type: 'File' },
    ]);
    // One document: its name, and Undo in place of Dismiss.
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      't:shared-ui.viewer-host.added-to-clipboard',
    );
    expect(snackBar.open.calls.mostRecent().args[1]).toBe('t:shared-ui.viewer-host.undo');
  });

  it('Add to Clipboard Undo takes that one document off the clipboard again, and nothing else', () => {
    localStorage.setItem(
      CLIPBOARD_STORAGE_KEY,
      JSON.stringify([{ uid: 'earlier', title: 'Earlier' }]),
    );
    targets = [{ id: 'doc-1', name: 'Contract.pdf', preview: null, type: 'File' }];
    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]').length).toBe(2);

    snackBarAction.next();

    expect(JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]')).toEqual([
      { uid: 'earlier', title: 'Earlier' },
    ]);
  });

  it('Add to Clipboard offers no Undo for a document that was already there', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'doc-1', title: 'One' }]));
    targets = [{ id: 'doc-1', name: 'One', preview: null }];
    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      't:app.message.selected-items-are-already-in-clipboard',
    );
    expect(snackBar.open.calls.mostRecent().args[1]).toBe('t:common.dismiss');
  });

  it('Add to Clipboard adds every target not there yet, and says when all are there', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'doc-1', title: 'One' }]));
    targets = [
      { id: 'doc-1', name: 'One', preview: null },
      { id: 'doc-2', name: 'Two', preview: null },
      { id: 'doc-3', name: 'Three', preview: null },
    ];
    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(
      JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]').map(
        (item: { uid: string }) => item.uid,
      ),
    ).toEqual(['doc-1', 'doc-2', 'doc-3']);
    expect(snackBar.open.calls.mostRecent().args[0]).toBe('t:common.count.added-to-clipboard-many');

    TestBed.inject(BulkAddToClipboardActionService).execute();
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      't:app.message.selected-items-are-already-in-clipboard',
    );
  });

  it('Add to Clipboard says nothing was added when storage refuses the write', () => {
    targets = [{ id: 'doc-1', name: 'Contract.pdf', preview: null, type: 'File' }];
    spyOn(Storage.prototype, 'setItem').and.throwError(
      new DOMException('The quota has been exceeded.', 'QuotaExceededError'),
    );
    TestBed.inject(BulkAddToClipboardActionService).execute();
    // Load-bearing: not "Added 1 item to clipboard." for an item that was not kept.
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      't:app.message.failed-to-add-clipboard-items',
    );
  });

  it('Download zip asks for nothing with no target, and downloads the targets otherwise', () => {
    TestBed.inject(BulkDownloadZipActionService).execute();
    expect(detail.bulkDownload).not.toHaveBeenCalled();

    targets = [
      { id: 'doc-1', name: 'One', preview: null },
      { id: 'doc-2', name: 'Two', preview: null },
    ];
    TestBed.inject(BulkDownloadZipActionService).execute();
    expect(detail.bulkDownload.calls.mostRecent().args[0]).toEqual(['doc-1', 'doc-2']);
  });

  it('Compare says two are needed, and opens no dialog, for a single target', () => {
    targets = [{ id: 'doc-1', name: 'One', preview: null }];
    TestBed.inject(BulkCompareActionService).execute();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      't:app.message.select-at-least-two-documents-to-compare',
    );
  });
});
