import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { DocumentDetailService } from '@nuxeo/satori-platform/nuxeo-client';

import type { ExportDialogData, ExportDialogResult } from './export-dialog.component';
import { ExportService, type ExportRequest } from './export.service';

const blob = (text: string): Blob => new Blob([text]);

describe('ExportService', () => {
  let service: ExportService;
  let result: ExportDialogResult | undefined;
  const open = vi.fn();
  const details = {
    fetchThumbnail: vi.fn(() => of(blob('png'))),
    fetchPdfRendition: vi.fn(() => of(blob('pdf'))),
    exportZip: vi.fn(() => of(blob('zip'))),
    exportXml: vi.fn(() => of(blob('xml'))),
    bulkDownload: vi.fn(() => of(blob('bulk'))),
  };
  const one: ExportRequest = { targets: [{ uid: 'd-1', title: 'Report' }], renditions: true };
  const several: ExportRequest = {
    targets: [
      { uid: 'a', title: 'A' },
      { uid: 'b', title: 'B' },
    ],
    renditions: false,
  };
  const names = async (type: Parameters<ExportService['files']>[0], request: ExportRequest) =>
    (await firstValueFrom(service.files(type, request))).map((file) => file.filename);

  beforeEach(() => {
    vi.clearAllMocks();
    result = undefined;
    open.mockImplementation(() => ({ afterClosed: () => of(result) }));
    TestBed.configureTestingModule({
      imports: [testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialog, useValue: { open } },
        { provide: DocumentDetailService, useValue: details },
      ],
    });
    service = TestBed.inject(ExportService);
  });

  it('hands the dialog an export function that reads each format for the request', async () => {
    service.open(one, vi.fn());
    const data = open.mock.calls[0][1].data as ExportDialogData;

    const files = await firstValueFrom(data.exportFn('pdf'));

    expect(files.map((file) => file.filename)).toEqual(['Report.pdf']);
  });

  it('reads each format of one document from its own service call, named after its title', async () => {
    expect(await names('thumbnail', one)).toEqual(['Report.png']);
    expect(details.fetchThumbnail).toHaveBeenCalledWith('d-1');
    expect(await names('pdf', one)).toEqual(['Report.pdf']);
    expect(details.fetchPdfRendition).toHaveBeenCalledWith('d-1');
    expect(await names('zip', one)).toEqual(['Report.zip']);
    expect(details.exportZip).toHaveBeenCalledWith('d-1', 'Report.zip');
    expect(await names('xml', one)).toEqual(['Report.xml']);
    expect(details.exportXml).toHaveBeenCalledWith('d-1');
  });

  it('makes one ZIP of several, by a bulk download', async () => {
    expect(await names('zip', several)).toEqual(['export.zip']);
    expect(details.bulkDownload).toHaveBeenCalledWith(['a', 'b']);
    expect(details.exportZip).not.toHaveBeenCalled();
  });

  it('makes an XML file for each of several', async () => {
    expect(await names('xml', several)).toEqual(['A.xml', 'B.xml']);
    expect(details.exportXml).toHaveBeenCalledTimes(2);
  });

  it('uses a page’s own ZIP where it has one, as a collection does', async () => {
    const zip = vi.fn(() => of(blob('collection')));

    expect(await names('zip', { ...one, zip })).toEqual(['Report.zip']);
    expect(zip).toHaveBeenCalled();
    expect(details.exportZip).not.toHaveBeenCalled();
  });

  it('opens the dialog with the targets and whether renditions are on offer', () => {
    service.open(several, vi.fn());

    const data = open.mock.calls[0][1].data as ExportDialogData;
    expect(data.targets).toEqual(several.targets);
    expect(data.renditions).toBe(false);
  });

  it('says what is being exported, for one document, once the dialog closes with formats', () => {
    result = { formats: ['pdf', 'zip'] };
    const notify = vi.fn();

    service.open(one, notify);

    expect(notify).toHaveBeenCalledWith(
      'Exporting “Report” as PDF and ZIP export. The download starts shortly.',
    );
  });

  it('says how many items, for several', () => {
    result = { formats: ['xml'] };
    const notify = vi.fn();

    service.open(several, notify);

    expect(notify).toHaveBeenCalledWith(
      'Exporting 2 items as XML export. The download starts shortly.',
    );
  });

  it('says nothing when the dialog is cancelled', () => {
    const notify = vi.fn();

    service.open(one, notify);

    expect(notify).not.toHaveBeenCalled();
  });
});
