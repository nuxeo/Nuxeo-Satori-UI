import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import {
  NXS_PUBLISH_DIALOG_ID,
  NxsPublishDialogComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionComponentRegistry } from '@nuxeo/satori-platform/extensions';
import { SelectionService } from '@nuxeo/satori-platform/nuxeo-client';

import { BulkAddToCollectionActionService, BulkPublishActionService } from './bulk-action.services';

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
