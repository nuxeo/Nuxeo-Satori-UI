import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DateAdapter } from '@angular/material/core';
import { enUS, fr, de, nl, ja, th, zhCN } from 'date-fns/locale';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  Component,
  ElementRef,
  forwardRef,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { By } from '@angular/platform-browser';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule, provideNoopAnimations } from '@angular/platform-browser/animations';
import { Observable, Subject, of, throwError, timer } from 'rxjs';
import { map } from 'rxjs/operators';
import { vi } from 'vitest';

import {
  BrowseService,
  ContentModelService,
  DirectoryService,
  DocumentImportService,
  DOMAIN_CONTAINER_GUIDANCE_KEY,
  RESTRICTED_IMPORT_LOCATION_MESSAGE_KEY,
  type DirectoryEntry,
  type ImportProgress,
  type L10nDirectoryEntry,
  type NuxeoContentModel,
  type NuxeoDoctypeDefinition,
  type NuxeoFacetDefinition,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { DocumentLayoutFormComponent } from '@agentic-ui/shared/document-layouts';

import { CreateImportDialogComponent } from './create-import-dialog.component';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { NxsToastService } from '@nuxeo/satori-platform/components';

const PARENT_PATH = '/default-domain/workspaces/ws';

const folderDoc: NuxeoDocument = {
  uid: 'ws-1',
  title: 'Demo',
  type: 'Workspace',
  path: '/default-domain/workspaces/demo',
  lastModified: '2026-01-01T00:00:00.000Z',
  properties: {},
  contextParameters: { subtypes: ['File', 'Folder'] },
};

const mockDialogRef = {
  close: vi.fn(),
  updateSize: vi.fn(),
};

/**
 * Typed against the real service, so `mock.calls` carries the actual argument tuple.
 *
 * With a bare `vi.fn(() => of([]))` the parameter list is empty, which made
 * `mock.calls[0][1]` — the entries array these tests assert on — a type error and
 * `undefined` at the type level. No gate type-checked a spec, so it went unnoticed.
 */
const mockImportService = {
  getDefaultImportParentPath: vi.fn<DocumentImportService['getDefaultImportParentPath']>(() =>
    of(PARENT_PATH),
  ),
  stageFileInBatch: vi.fn(),
  createBlobHoldingDocumentReliable: vi.fn(),
  createBlobHoldingDocumentFromBatch: vi.fn(),
  createBlobHoldingDocument: vi.fn(),
  createChildDocument: vi.fn(),
  importFiles: vi.fn<DocumentImportService['importFiles']>(() => of([])),
  importFilesWithProperties: vi.fn<DocumentImportService['importFilesWithProperties']>(() =>
    of([]),
  ),
  importCsvFile: vi.fn<DocumentImportService['importCsvFile']>(() =>
    of('<p>Imported 2 documents</p>'),
  ),
};

const mockBrowseService = {
  getFolderContext: vi.fn<BrowseService['getFolderContext']>(() =>
    of({
      uid: 'ws-1',
      title: 'Workspace',
      type: 'Workspace',
      path: PARENT_PATH,
      lastModified: '',
      properties: {},
      contextParameters: { subtypes: ['File', 'Picture', 'Note'] },
    }),
  ),
  getChildren: vi.fn<BrowseService['getChildren']>(() =>
    of({ entries: [], totalSize: 0, currentPageSize: 0, currentPageIndex: 0, numberOfPages: 0 }),
  ),
};

/**
 * Nuxeo's content model, which the dialog reads to tell which types keep a main file. Empty by
 * default, so every test that does not name a type hierarchy sees the stock-name behaviour.
 */
const mockContentModelService = {
  getContentModel: vi.fn<ContentModelService['getContentModel']>(() =>
    of({ doctypes: {}, facets: [], schemas: [] }),
  ),
};

/** A customer type that extends File, the way `/config/types` describes it. */
const RENTAL_CONTRACT_DOCTYPES: Record<string, NuxeoDoctypeDefinition> = {
  File: { parent: 'Document', schemas: ['common', 'dublincore', 'file', 'files'] },
  RentalContract: { parent: 'File' },
};

/**
 * A customer type that gets the `file` schema from a facet it declares, with the facet's schemas
 * left out of its own. The local Nuxeo lists them there too; leaving them out proves the dialog
 * hands the facet definitions to the check.
 */
const SCANNED_INVOICE_MODEL: Pick<NuxeoContentModel, 'doctypes' | 'facets'> = {
  doctypes: {
    Invoice: { parent: 'Document', facets: ['Downloadable', 'Scanned'], schemas: ['common'] },
  },
  facets: [
    { name: 'Downloadable' },
    { name: 'Scanned', schemas: [{ name: 'file', '@prefix': '' }] },
  ],
};

/**
 * Workspace and Section as the local Nuxeo reports them: both carry the `file` schema for their own
 * use, and both are containers, not documents with a main file.
 */
const CONTAINER_DOCTYPES: Record<string, NuxeoDoctypeDefinition> = {
  ...RENTAL_CONTRACT_DOCTYPES,
  Folder: { parent: 'Document', facets: ['Folderish', 'NXTag'], schemas: ['common', 'dublincore'] },
  Workspace: {
    parent: 'Folder',
    facets: ['Folderish', 'NXTag', 'SuperSpace'],
    schemas: ['file', 'webcontainer', 'publishing', 'files', 'common', 'dublincore', 'facetedTag'],
  },
  Section: {
    parent: 'Folder',
    facets: ['Folderish', 'NXTag', 'SuperSpace', 'PublishSpace'],
    schemas: ['file', 'common', 'dublincore', 'facetedTag'],
  },
};

function useDoctypes(
  doctypes: Record<string, NuxeoDoctypeDefinition>,
  facets: NuxeoFacetDefinition[] = [],
): void {
  mockContentModelService.getContentModel.mockReturnValue(of({ doctypes, facets, schemas: [] }));
}

/** A content model that has not answered yet; call the result to make it answer. */
function useUnansweredContentModel(): (doctypes: Record<string, NuxeoDoctypeDefinition>) => void {
  const pending = new Subject<NuxeoContentModel>();
  mockContentModelService.getContentModel.mockReturnValue(pending.asObservable());
  return (doctypes) => pending.next({ doctypes, facets: [], schemas: [] });
}

// `vi.clearAllMocks()` keeps a mock's implementation, so a test that names a type hierarchy
// would otherwise leak it into every test after it.
afterEach(() => useDoctypes({}));

const mockDirectoryService = {
  getEntries: vi.fn(() => of([])),
  getAllL10nEntries: vi.fn(() => of([])),
};

function pictureType() {
  return { type: 'Picture', label: 'Picture' };
}

function jpegFile(name = 'photo.jpg') {
  return new File(['jpeg-bytes'], name, { type: 'image/jpeg' });
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/**
 * Stands in for the create layout form, which has its own spec: the dialog finds it by the real
 * component's token, so these tests decide what it holds, whether it passes, and when it is ready.
 */
@Component({
  selector: 'lib-document-layout-form',
  standalone: true,
  template: '',
  providers: [
    { provide: DocumentLayoutFormComponent, useExisting: forwardRef(() => StubLayoutForm) },
  ],
})
class StubLayoutForm {
  readonly mode = input<string>('');
  readonly type = input<string | null>(null);
  readonly parentPath = input<string | null>(null);
  readonly disabled = input(false);
  readonly headingLevel = input(3);
  readonly ready = signal(true);
  properties: Record<string, unknown> = {};
  valid = true;
  readonly validate = vi.fn(() => this.valid);
  readonly changedProperties = vi.fn(() => ({ ...this.properties }));
  readonly showServerErrors = vi.fn((_errors: Readonly<Record<string, string>>): string[] => []);
}

const STUB_FORM = { imports: [StubLayoutForm], template: '<lib-document-layout-form />' };

function stubForm(fixture: ComponentFixture<CreateImportDialogComponent>): StubLayoutForm {
  return fixture.debugElement.query(By.directive(StubLayoutForm)).componentInstance;
}

describe('CreateImportDialogComponent (NXSAT-173)', () => {
  let component: CreateImportDialogComponent;
  let fixture: ComponentFixture<CreateImportDialogComponent>;

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { parentPath: PARENT_PATH } },
        { provide: DocumentImportService, useValue: mockImportService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    })
      .overrideComponent(CreateImportDialogComponent, {
        set: STUB_FORM,
      })
      .compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flushAsync();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('clearNature and clearCoverage remove selected vocabulary values', () => {
    component.nature = 'application-form';
    component.coverage = 'africa-algeria';

    component.clearNature();
    component.clearCoverage();

    expect(component.nature).toBeNull();
    expect(component.coverage).toBeNull();
  });

  it.each([
    { locale: enUS, input: '12/31/2026' },
    { locale: fr, input: '31/12/2026' },
    { locale: de, input: '31.12.2026' },
    { locale: nl, input: '31-12-2026' },
    { locale: ja, input: '2026/12/31' },
    { locale: th, input: '31/12/2026' },
    { locale: zhCN, input: '26-12-31' },
  ])(
    'accepts Expires "$input" using $locale.code and retains the parsed date',
    ({ locale, input }) => {
      fixture.debugElement.injector.get<DateAdapter<Date>>(DateAdapter).setLocale(locale);
      component.onExpiresInput({ target: { value: input } } as unknown as Event);
      expect(component.isExpiresValid()).toBe(true);
      expect(component.showExpiresError()).toBe(false);
      expect(component.expiresErrorMatcher.isErrorState()).toBe(false);
      expect([
        component.expires?.getFullYear(),
        component.expires?.getMonth(),
        component.expires?.getDate(),
      ]).toEqual([2026, 11, 31]);
    },
  );

  it('shows and blocks locale-invalid Expires text even when the model previously held a valid date', () => {
    fixture.debugElement.injector.get<DateAdapter<Date>>(DateAdapter).setLocale(de);
    component.expires = new Date(2026, 3, 3);
    component.onExpiresInput({ target: { value: '03/04/2026' } } as unknown as Event);
    expect(component.isExpiresValid()).toBe(false);
    expect(component.showExpiresError()).toBe(true);
    expect(component.expiresErrorMatcher.isErrorState()).toBe(true);
    // Material's ngModel turns an invalid adapter date into null. Non-empty raw text must
    // still block submission rather than clearing the stored expiry.
    component.onExpiresChange(null);
    expect(component.isExpiresValid()).toBe(false);
  });

  it('rejects invalid expiry input while typing', () => {
    component.onExpiresInput({ target: { value: '99/99/9999' } } as unknown as Event);

    expect(component.isExpiresValid()).toBe(false);
  });

  it('allows empty expiry but blocks incomplete input', () => {
    expect(component.isExpiresValid()).toBe(true);

    component.onExpiresInput({ target: { value: '01/15/' } } as unknown as Event);
    expect(component.isExpiresValid()).toBe(false);
  });

  it('blocks partial expiry input when datepicker parsing fails', () => {
    component.onExpiresInput({ target: { value: '01/15/' } } as unknown as Event);

    expect(component.isExpiresValid()).toBe(false);
  });

  it('validates complete mm/dd/yyyy dates deterministically', () => {
    component.onExpiresInput({ target: { value: '02/29/2024' } } as unknown as Event);
    expect(component.isExpiresValid()).toBe(true);

    component.onExpiresInput({ target: { value: '02/29/2023' } } as unknown as Event);
    expect(component.isExpiresValid()).toBe(false);

    component.onExpiresInput({ target: { value: '02/31/2024' } } as unknown as Event);
    expect(component.isExpiresValid()).toBe(false);
  });

  it('reports pending upload before batch staging completes', async () => {
    mockImportService.stageFileInBatch.mockReturnValue(
      timer(20).pipe(map(() => ({ batchId: 'batch-1', fileIndex: 0 }))),
    );

    component.startCreateFromType(pictureType());
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);

    expect(component.mainFileUploadPending()).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(component.mainFileUploadPending()).toBe(false);
  });

  it('stages main file on selection and completes upload progress', async () => {
    mockImportService.stageFileInBatch.mockImplementation((_file, options) => {
      options?.onProgress?.(42);
      options?.onProgress?.(100);
      return of({ batchId: 'batch-1', fileIndex: 0 });
    });

    component.startCreateFromType(pictureType());
    const file = jpegFile();
    component.onMainFileInputChange({
      target: { files: [file], value: '' },
    } as unknown as Event);

    await flushAsync();

    expect(mockImportService.stageFileInBatch).toHaveBeenCalledWith(file, expect.any(Object));
    expect(component.mainFile()).toBe(file);
    expect(component.mainFileUploadComplete()).toBe(true);
    expect(component.mainFileUploadPercent()).toBe(100);
  });

  it('sets contentError when immediate file upload fails', async () => {
    mockImportService.stageFileInBatch.mockReturnValue(
      throwError(() => ({ message: 'Upload failed' })),
    );

    component.startCreateFromType(pictureType());
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);

    await flushAsync();

    expect(component.contentError()).toBe('Upload failed');
    expect(component.error()).toBeNull();
    expect(component.mainFile()).toBeNull();
  });

  it('clearMainFile resets staged upload state', async () => {
    mockImportService.stageFileInBatch.mockReturnValue(of({ batchId: 'batch-1', fileIndex: 0 }));

    component.startCreateFromType(pictureType());
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);
    await flushAsync();

    component.clearMainFile();

    expect(component.mainFile()).toBeNull();
    expect(component.mainFileUploadComplete()).toBe(false);
    expect(component.mainFileUploadPercent()).toBe(0);
  });

  it('createDocument navigates to collection view for Collection type (Web UI parity)', async () => {
    const created: NuxeoDocument = {
      uid: 'col-1',
      title: 'My Collection',
      type: 'Collection',
      path: `${PARENT_PATH}/my-collection`,
      lastModified: '',
      properties: {},
    };
    mockImportService.createChildDocument.mockReturnValue(of(created));

    component.startCreateFromType({
      type: 'Collection',
      label: 'Collection',
    });
    stubForm(fixture).properties = { 'dc:title': 'My Collection' };
    component.createDocument();
    await flushAsync();

    expect(mockDialogRef.close).toHaveBeenCalledWith(
      expect.objectContaining({
        navigateToUrl: '/collections/col-1',
        refreshed: true,
      }),
    );
    expect(mockDialogRef.close).not.toHaveBeenCalledWith(
      expect.objectContaining({ navigateToUid: 'col-1' }),
    );
  });

  it('createDocument navigates to collection view when API omits type on create response', async () => {
    const created: NuxeoDocument = {
      uid: 'col-minimal',
      title: 'Minimal Collection',
      type: '',
      path: `${PARENT_PATH}/minimal-collection`,
      lastModified: '',
      properties: {},
    };
    mockImportService.createChildDocument.mockReturnValue(of(created));

    component.startCreateFromType({
      type: 'Collection',
      label: 'Collection',
    });
    stubForm(fixture).properties = { 'dc:title': 'Minimal Collection' };
    component.createDocument();
    await flushAsync();

    expect(mockDialogRef.close).toHaveBeenCalledWith(
      expect.objectContaining({
        navigateToUrl: '/collections/col-minimal',
      }),
    );
    expect(mockDialogRef.close).not.toHaveBeenCalledWith(
      expect.objectContaining({ navigateToUid: 'col-minimal' }),
    );
  });

  it('createDocument uses reliable blob create with staged batch when upload completed', async () => {
    const created: NuxeoDocument = {
      uid: 'doc-1',
      title: 'Photo',
      type: 'Picture',
      path: `${PARENT_PATH}/photo`,
      lastModified: '',
      properties: {},
    };

    mockImportService.stageFileInBatch.mockReturnValue(of({ batchId: 'batch-1', fileIndex: 0 }));
    mockImportService.createBlobHoldingDocumentReliable.mockReturnValue(of(created));

    component.startCreateFromType(pictureType());
    stubForm(fixture).properties = { 'dc:title': 'Photo' };
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);
    await flushAsync();

    component.createDocument();
    await flushAsync();

    expect(mockImportService.createBlobHoldingDocumentReliable).toHaveBeenCalledWith(
      PARENT_PATH,
      'Photo',
      'Picture',
      expect.any(Object),
      expect.any(File),
      { batchId: 'batch-1', fileIndex: 0 },
      expect.any(Object),
    );
    expect(mockImportService.createBlobHoldingDocument).not.toHaveBeenCalled();
    expect(mockDialogRef.close).toHaveBeenCalledWith(
      expect.objectContaining({ navigateToUid: 'doc-1', refreshed: true }),
    );
  });

  it('createDocument blocks submit while immediate upload is still pending', async () => {
    mockImportService.stageFileInBatch.mockReturnValue(
      timer(20).pipe(map(() => ({ batchId: 'batch-1', fileIndex: 0 }))),
    );

    component.startCreateFromType(pictureType());
    stubForm(fixture).properties = { 'dc:title': 'Photo' };
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);

    component.createDocument();
    await flushAsync();

    expect(component.contentError()).toBe('Please wait for the file upload to finish.');
    expect(mockImportService.createBlobHoldingDocumentReliable).not.toHaveBeenCalled();
  });

  it('routes blob create failures to contentError instead of dialog error', async () => {
    mockImportService.stageFileInBatch.mockReturnValue(of({ batchId: 'batch-1', fileIndex: 0 }));
    mockImportService.createBlobHoldingDocumentReliable.mockReturnValue(
      throwError(() => ({ message: 'File was not attached to the document' })),
    );

    component.startCreateFromType(pictureType());
    stubForm(fixture).properties = { 'dc:title': 'Photo' };
    component.onMainFileInputChange({
      target: { files: [jpegFile()], value: '' },
    } as unknown as Event);
    await flushAsync();

    component.createDocument();
    await flushAsync();

    expect(component.contentError()).toBe('File was not attached to the document');
    expect(component.error()).toBeNull();
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('runUpload routes failures to importError instead of dialog error', async () => {
    mockImportService.importFilesWithProperties.mockReturnValueOnce(
      throwError(() => ({ message: 'Upload failed' })),
    );

    component.uploads.stage([jpegFile('import.pdf')]);
    component.runUpload();
    await flushAsync();

    expect(component.importError()).toBe('Upload failed');
    expect(component.error()).toBeNull();
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });
});

describe('CreateImportDialogComponent import with properties (NXSAT-185)', () => {
  let component: CreateImportDialogComponent;
  let fixture: ComponentFixture<CreateImportDialogComponent>;

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { parentPath: PARENT_PATH } },
        { provide: DocumentImportService, useValue: mockImportService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    })
      .overrideComponent(CreateImportDialogComponent, {
        set: { imports: [], template: '<div></div>' },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flushAsync();
  });

  it('startImportProperties opens wizard with inferred Picture type for png', async () => {
    component.uploads.stage([jpegFile('photo.png')]);
    component.startImportProperties();

    expect(component.view()).toBe('importProperties');
    expect(component.importEntries()).toHaveLength(1);
    expect(component.importEntries()[0].docType).toBe('Picture');
    expect(component.importDocType()).toBe('Picture');
    expect(component.docTitle).toBe('photo');
  });

  it('close dismisses the dialog from import properties view', async () => {
    component.uploads.stage([jpegFile('photo.png')]);
    component.startImportProperties();

    component.close();

    expect(mockDialogRef.close).toHaveBeenCalledWith();
  });

  it('editImportNext advances and marks previous file visited', async () => {
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();
    component.docTitle = 'Alpha';

    component.editImportNext();

    expect(component.importFileIndex()).toBe(1);
    expect(component.importEntries()[0].visited).toBe(true);
    expect(component.importEntries()[0].state.title).toBe('Alpha');
    expect(component.docTitle).toBe('b');
  });

  it('editImportPrevious is blocked on the first file', async () => {
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();

    expect(component.canEditImportPrevious()).toBe(false);
    component.editImportPrevious();
    expect(component.importFileIndex()).toBe(0);
  });

  it('applyImportToAll copies metadata but preserves each file title (Web UI parity)', async () => {
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png'), jpegFile('c.png')]);
    component.startImportProperties();
    component.docTitle = 'Shared title';
    component.description = 'Shared description';
    component.toggleImportFileChecked(1, false);

    component.applyImportToAll();

    expect(component.importEntries()[0].state.title).toBe('Shared title');
    expect(component.importEntries()[0].state.description).toBe('Shared description');
    expect(component.importEntries()[1].state.title).toBe('b');
    expect(component.importEntries()[2].state.title).toBe('c');
    expect(component.importEntries()[2].state.description).toBe('Shared description');
    expect(component.importFileIndex()).toBe(2);
    expect(component.docTitle).toBe('c');
  });

  it('disables Apply To All once required metadata is filled for the batch', async () => {
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();

    expect(component.canApplyImportToAll()).toBe(true);

    component.applyImportToAll();
    expect(component.canApplyImportToAll()).toBe(false);
    expect(component.isImportBatchReadyToCreate()).toBe(true);
  });

  it('disables Apply To All on the last file when form is complete', async () => {
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();
    component.editImportNext();

    expect(component.canApplyImportToAll()).toBe(false);
    expect(component.isImportBatchReadyToCreate()).toBe(true);
  });

  it('disables Apply To All when only one file is staged', async () => {
    component.uploads.stage([jpegFile('a.png')]);
    component.startImportProperties();

    expect(component.canApplyImportToAll()).toBe(false);
  });

  describe('an invalid expiry on a file the user has navigated away from', () => {
    /** Type an unparseable expiry into the file on screen, as the input handler would. */
    const typeInvalidExpiry = () =>
      component.onExpiresInput({ target: { value: '99/99/9999' } } as unknown as Event);

    it('blocks the batch from a later file', async () => {
      // Next saves the entry without validating it, so file 1's invalid expiry used to survive
      // to `runImportWithProperties()` and serialize as `dc:expired: null`.
      component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
      component.startImportProperties();
      typeInvalidExpiry();
      expect(component.isExpiresValid()).toBe(false);

      component.editImportNext();

      expect(component.importFileIndex()).toBe(1);
      expect(component.isExpiresValid()).toBe(true);
      expect(component.isImportFormComplete()).toBe(true);
      expect(component.isImportBatchReadyToCreate()).toBe(false);
      expect(component.canCreateImportWithProperties()).toBe(false);
    });

    it('sends no request when the batch is run anyway', async () => {
      mockImportService.importFilesWithProperties.mockReturnValue(of([]));
      component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
      component.startImportProperties();
      typeInvalidExpiry();
      component.editImportNext();

      component.runImportWithProperties();
      await flushAsync();

      expect(mockImportService.importFilesWithProperties).not.toHaveBeenCalled();
    });

    it('stops blocking once that file is unchecked', async () => {
      component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
      component.startImportProperties();
      typeInvalidExpiry();
      component.editImportNext();
      expect(component.isImportBatchReadyToCreate()).toBe(false);

      component.toggleImportFileChecked(0, false);

      expect(component.isImportBatchReadyToCreate()).toBe(true);
    });

    it('still allows a batch whose other entries cleared Expires deliberately', async () => {
      component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
      component.startImportProperties();
      component.editImportNext();

      expect(component.importEntries()[0].state.expiresRawText).toBe('');
      expect(component.isImportBatchReadyToCreate()).toBe(true);
    });
  });

  it('runImportWithProperties sends per-file titles after applyImportToAll', async () => {
    mockImportService.importFilesWithProperties.mockReturnValue(of([]));
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();
    component.docTitle = 'Custom first';
    component.description = 'Shared description';
    component.applyImportToAll();
    component.runImportWithProperties();
    await flushAsync();

    const entries = mockImportService.importFilesWithProperties.mock.calls[0][1] as Array<{
      properties: Record<string, unknown>;
    }>;
    expect(entries[0].properties['dc:title']).toBe('Custom first');
    expect(entries[1].properties['dc:title']).toBe('b');
    expect(entries[0].properties['dc:description']).toBe('Shared description');
    expect(entries[1].properties['dc:description']).toBe('Shared description');
  });

  it('runImportWithProperties sends checked entries with metadata', async () => {
    const created: NuxeoDocument = {
      uid: 'doc-import-1',
      title: 'My photo',
      type: 'Picture',
      path: `${PARENT_PATH}/photo`,
      lastModified: '2026-01-01T00:00:00.000Z',
      properties: {},
    };
    mockImportService.importFilesWithProperties.mockReturnValue(of([created]));

    component.uploads.stage([jpegFile('photo.png')]);
    component.startImportProperties();
    component.docTitle = 'My photo';
    component.description = 'A picture';
    component.nature = 'article';
    // A day as the picker hands it over, local midnight: the import writer anchors it in UTC like
    // every other `dc:expired` writer, so this is `2027-12-31T00:00:00.000Z` in every zone and not
    // `2027-12-30T18:30:00.000Z` under the pinned one (NXSAT-727).
    component.onExpiresChange(new Date(2027, 11, 31));
    component.importFileIndex.set(0);

    component.runImportWithProperties();
    await flushAsync();

    expect(mockImportService.importFilesWithProperties).toHaveBeenCalledWith(
      PARENT_PATH,
      [
        expect.objectContaining({
          docType: 'Picture',
          properties: expect.objectContaining({
            'dc:title': 'My photo',
            'dc:description': 'A picture',
            'dc:nature': 'article',
            'dc:expired': '2027-12-31T00:00:00.000Z',
          }),
        }),
      ],
      expect.any(Object),
    );
    expect(mockDialogRef.close).toHaveBeenCalledWith(
      expect.objectContaining({ navigateToUid: 'doc-import-1' }),
    );
  });

  it('excludes unchecked files from runImportWithProperties', async () => {
    mockImportService.importFilesWithProperties.mockReturnValue(of([]));
    component.uploads.stage([jpegFile('a.png'), jpegFile('b.png')]);
    component.startImportProperties();
    component.toggleImportFileChecked(1, false);
    component.editImportNext();
    component.runImportWithProperties();
    await flushAsync();

    const entries = mockImportService.importFilesWithProperties.mock.calls[0][1] as unknown[];
    expect(entries).toHaveLength(1);
    expect((entries[0] as { file: File }).file.name).toBe('a.png');
  });

  it('formats staged file sizes for the import cards', () => {
    expect(component.formatFileSize(42875)).toBe('41.87 KB');
    expect(component.formatFileSize(0)).toBe('0 B');
  });

  it('shows metadata fields only when a blob type is selected', async () => {
    component.uploads.stage([jpegFile('photo.png')]);
    component.startImportProperties();
    expect(component.showImportBlobMetadataFields()).toBe(true);

    component.importDocType.set('');
    expect(component.showImportBlobMetadataFields()).toBe(false);
    expect(component.canCreateImportWithProperties()).toBe(false);
  });
});

describe('CreateImportDialogComponent CSV', () => {
  let fixture: ComponentFixture<CreateImportDialogComponent>;
  let component: CreateImportDialogComponent;

  async function createDialog(data: { parentPath?: string } = {}): Promise<void> {
    vi.clearAllMocks();
    mockImportService.getDefaultImportParentPath.mockReturnValue(of('/'));
    mockImportService.importCsvFile.mockReturnValue(of('<p>Imported 2 documents</p>'));
    mockBrowseService.getFolderContext.mockReturnValue(of(folderDoc));
    mockBrowseService.getChildren.mockReturnValue(
      of({ entries: [], totalSize: 0, currentPageSize: 0, currentPageIndex: 0, numberOfPages: 0 }),
    );

    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule(), NoopAnimationsModule],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: DocumentImportService, useValue: mockImportService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await Promise.resolve();
  }

  it('defaults to repository root when opened without browse context', async () => {
    await createDialog();
    expect(mockImportService.getDefaultImportParentPath).toHaveBeenCalled();
    expect(component.parentPath()).toBe('/');
  });

  it('uses browse parent path when provided', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    expect(component.parentPath()).toBe('/default-domain/workspaces/demo');
    expect(mockImportService.getDefaultImportParentPath).not.toHaveBeenCalled();
  });

  it('allows CSV import at repository root but blocks file import', async () => {
    await createDialog();
    expect(component.isAtRepositoryRoot()).toBe(true);
    expect(component.csvImportRestricted()).toBe(false);
    expect(component.importRestricted()).toBe(true);
  });

  it('blocks CSV import on the domain container path', async () => {
    await createDialog({ parentPath: '/default-domain' });
    expect(component.csvImportRestricted()).toBe(true);
    expect(component.importRestricted()).toBe(true);
  });

  it('allows file and CSV import inside a workspace', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    expect(component.csvImportRestricted()).toBe(false);
    expect(component.importRestricted()).toBe(false);
  });

  it('keeps Add properties disabled where the folder allows no type with a main file', async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.setActiveTab('import');
    component.creatableTypes.set([
      { type: 'Workspace', label: 'Workspace' },
      { type: 'Folder', label: 'Folder' },
    ]);
    component.uploads.stage([jpegFile('plan.jpg')]);
    fixture.detectChanges();
    const addProperties = (): HTMLButtonElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector('.btn-add-properties');

    expect(component.importTypesUnsettled()).toBe(false);
    expect(component.noImportBlobTypes()).toBe(true);
    expect(addProperties()?.disabled).toBe(true);
    component.startImportProperties();
    expect(component.importEntries()).toEqual([]);
    expect(component.view()).toBe('main');

    // The same folder with one type that keeps a main file opens the step as before.
    component.creatableTypes.set([
      { type: 'Workspace', label: 'Workspace' },
      { type: 'RentalContract', label: 'Rental Contract' },
    ]);
    fixture.detectChanges();
    expect(addProperties()?.disabled).toBe(false);
    component.startImportProperties();
    expect(component.importEntries().map((entry) => entry.docType)).toEqual(['RentalContract']);
    expect(component.view()).toBe('importProperties');
  });

  it('shows staged import cards and action buttons only after files are selected', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.setActiveTab('import');
    fixture.detectChanges();

    let el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.btn-add-properties')).toBeFalsy();
    expect(el.textContent).not.toContain('Add more files');

    component.uploads.stage([new File(['x'], 'Console error.png', { type: 'image/png' })]);
    fixture.detectChanges();

    el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Console error.png');
    expect(el.textContent).toContain('Add more files');
    expect(el.querySelector('.btn-add-properties')).toBeTruthy();
    const footerCreate = [...el.querySelectorAll('mat-dialog-actions button')].find(
      (button) => button.textContent?.trim() === 'Create',
    );
    expect(footerCreate).toBeTruthy();
  });

  it('switches to CSV tab and shows Web UI options', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.setActiveTab('csv');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Click to select a csv file or drag it to upload.');
    expect(el.textContent).toContain('Receive the import report by email.');
    expect(el.textContent).toContain('Apply Date, Author and Dublin Core properties.');
  });

  it('clears CSV file when switching to import tab', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.csvFile.set(new File(['name,type'], 'docs.csv', { type: 'text/csv' }));
    component.setActiveTab('import');
    expect(component.csvFile()).toBeNull();
  });

  it('clears upload files when switching to CSV tab', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.uploads.stage([new File(['x'], 'a.txt')]);
    component.setActiveTab('csv');
    expect(component.uploads.pending()).toEqual([]);
  });

  it('selects CSV via file input', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.setActiveTab('csv');
    const file = new File(['name,type'], 'docs.csv', { type: 'text/csv' });
    component.onCsvInputChange({ target: { files: [file], value: '' } } as unknown as Event);
    expect(component.csvFile()?.name).toBe('docs.csv');
  });

  it('selects CSV via drag and drop', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    const file = new File(['name,type'], 'docs.csv', { type: 'text/csv' });
    component.onCsvDrop({
      preventDefault: vi.fn(),
      dataTransfer: { files: [file] },
    } as unknown as DragEvent);
    expect(component.csvFile()?.name).toBe('docs.csv');
  });

  it('rejects non-CSV files from file input', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.onCsvInputChange({
      target: { files: [new File(['x'], 'notes.txt')], value: '' },
    } as unknown as Event);
    expect(component.csvFile()).toBeNull();
    expect(component.error()).toBe('Please select a .csv file.');
  });

  it('rejects non-CSV files from drag and drop', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    component.onCsvDrop({
      preventDefault: vi.fn(),
      dataTransfer: { files: [new File(['x'], 'notes.txt')] },
    } as unknown as DragEvent);
    expect(component.csvFile()).toBeNull();
    expect(component.error()).toBe('Please select a .csv file.');
  });

  it('runCsvImport calls CSV.Import with toggle values', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    const file = new File(['name,type'], 'docs.csv', { type: 'text/csv' });
    component.csvFile.set(file);
    component.csvSendReport.set(true);
    component.csvDocumentMode.set(true);

    component.runCsvImport();
    await Promise.resolve();

    expect(mockImportService.importCsvFile).toHaveBeenCalledWith({
      path: '/default-domain/workspaces/demo',
      file,
      sendReport: true,
      documentMode: true,
    });
    expect(component.view()).toBe('success');
    expect(component.successMessage()).toContain('Imported 2 documents');
    expect(component.csvFile()).toBeNull();
  });

  it('does not run CSV import when location is restricted', async () => {
    await createDialog({ parentPath: '/default-domain' });
    component.csvFile.set(new File(['name,type'], 'docs.csv', { type: 'text/csv' }));
    component.runCsvImport();
    await Promise.resolve();
    expect(mockImportService.importCsvFile).not.toHaveBeenCalled();
  });

  it('shows addon message when CSV.Import returns 404', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    mockImportService.importCsvFile.mockReturnValueOnce(
      throwError(() => ({ status: 404, message: 'Not Found' })),
    );
    component.csvFile.set(new File(['name,type'], 'docs.csv', { type: 'text/csv' }));

    component.runCsvImport();
    await Promise.resolve();

    expect(component.error()).toContain('Nuxeo CSV addon');
    expect(component.view()).toBe('main');
  });

  it('surfaces generic CSV import failures', async () => {
    await createDialog({ parentPath: '/default-domain/workspaces/demo' });
    mockImportService.importCsvFile.mockReturnValueOnce(
      throwError(() => ({ message: 'Invalid CSV format' })),
    );
    component.csvFile.set(new File(['bad'], 'docs.csv', { type: 'text/csv' }));

    component.runCsvImport();
    await Promise.resolve();

    expect(component.error()).toBe('Invalid CSV format');
  });
});

describe('CreateImportDialogComponent domain create (NXSAT-199)', () => {
  let fixture: ComponentFixture<CreateImportDialogComponent>;
  let component: CreateImportDialogComponent;

  const rootFolderDoc: NuxeoDocument = {
    uid: 'root-1',
    title: 'Root',
    type: 'Root',
    path: '/',
    lastModified: '',
    properties: {},
    contextParameters: { subtypes: ['Domain', 'Folder'] },
  };

  async function createDialog(): Promise<void> {
    vi.clearAllMocks();
    mockImportService.getDefaultImportParentPath.mockReturnValue(of('/'));
    mockBrowseService.getFolderContext.mockReturnValue(of(rootFolderDoc));
    mockBrowseService.getChildren.mockReturnValue(
      of({ entries: [], totalSize: 0, currentPageSize: 0, currentPageIndex: 0, numberOfPages: 0 }),
    );

    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule(), NoopAnimationsModule],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: DocumentImportService, useValue: mockImportService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    })
      .overrideComponent(CreateImportDialogComponent, {
        remove: { imports: [DocumentLayoutFormComponent] },
        add: { imports: [StubLayoutForm] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await Promise.resolve();
  }

  const createButton = (): HTMLButtonElement | undefined =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'mat-dialog-actions button',
      ),
    ).find((button) => button.textContent?.trim() === 'Create');

  it("renders the chosen type's create form, for the folder, read-only while busy", async () => {
    await createDialog();
    component.startCreateFromType({ type: 'Domain', label: 'Domain' });
    fixture.detectChanges();

    const form = stubForm(fixture);
    expect(form.mode()).toBe('create');
    expect(form.type()).toBe('Domain');
    expect(form.parentPath()).toBe('/');
    expect(form.disabled()).toBe(false);
    component.busy.set(true);
    fixture.detectChanges();
    expect(form.disabled()).toBe(true);
  });

  it('keeps Create disabled until the form is on screen', async () => {
    await createDialog();
    component.startCreateFromType({ type: 'Domain', label: 'Domain' });
    fixture.detectChanges();
    const form = stubForm(fixture);

    form.ready.set(false);
    fixture.detectChanges();
    expect(component.createFormReady()).toBe(false);
    expect(createButton()?.disabled).toBe(true);

    form.ready.set(true);
    fixture.detectChanges();
    expect(createButton()?.disabled).toBe(false);
  });

  it('keeps Create disabled for a type outside the stock four until the content model answers', async () => {
    const answer = useUnansweredContentModel();
    await createDialog();
    component.startCreateFromType({ type: 'Domain', label: 'Domain' });
    fixture.detectChanges();
    expect(createButton()?.disabled).toBe(true);

    component.createDocument();
    expect(stubForm(fixture).validate).not.toHaveBeenCalled();
    expect(mockImportService.createChildDocument).not.toHaveBeenCalled();

    answer({ Domain: { parent: 'Folder' }, Folder: { parent: 'Document' } });
    fixture.detectChanges();
    expect(createButton()?.disabled).toBe(false);
  });

  it('keeps Create enabled for a Workspace or Section, whose file schema is not a main file', async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    await createDialog();
    for (const type of ['Workspace', 'Section']) {
      component.startCreateFromType({ type, label: type });
      fixture.detectChanges();
      stubForm(fixture).ready.set(true);
      fixture.detectChanges();
      expect(component.hasContentField()).toBe(false);
      expect(component.createMissingMainFile()).toBe(false);
      expect(createButton()?.disabled).toBe(false);
    }
  });

  it('createDocument at repository root delegates Domain create to DocumentImportService', async () => {
    const created: NuxeoDocument = {
      uid: 'domain-1',
      title: 'Test Domain',
      type: 'Domain',
      path: '/Test Domain',
      lastModified: '',
      properties: { 'dc:title': 'Test Domain' },
    };
    mockImportService.createChildDocument.mockReturnValue(of(created));

    await createDialog();
    expect(component.parentPath()).toBe('/');

    component.startCreateFromType({ type: 'Domain', label: 'Domain' });
    fixture.detectChanges();
    stubForm(fixture).properties = { 'dc:title': 'Test Domain' };
    component.createDocument();
    await Promise.resolve();

    expect(mockImportService.createChildDocument).toHaveBeenCalledWith(
      '/',
      'Test Domain',
      'Domain',
      expect.objectContaining({ 'dc:title': 'Test Domain' }),
    );
    expect(mockDialogRef.close).toHaveBeenCalledWith(
      expect.objectContaining({
        navigateToPath: '/Test Domain',
        navigateToUrl: '/browse/Test%20Domain',
        refreshed: true,
      }),
    );
  });
});

const WS_PATH = '/default-domain/workspaces/demo';

/** An array of `File` already satisfies `FileList` once it carries `item()`. */
function fileList(files: File[]): FileList {
  return Object.assign([...files], { item: (index: number) => files[index] ?? null });
}

/**
 * A text input, not a file input: jsdom refuses a non-empty `value` on `type="file"`, and the
 * assertion that the component clears `value` after reading the selection needs a value to clear.
 */
function inputWith(value: string, files?: File[] | null): HTMLInputElement {
  const input = document.createElement('input');
  input.value = value;
  if (files !== undefined) {
    Object.defineProperty(input, 'files', { value: files === null ? null : fileList(files) });
  }
  return input;
}

function changeEvent(input: HTMLInputElement): Event {
  const event = new Event('change');
  Object.defineProperty(event, 'target', { value: input });
  return event;
}

function keyEvent(key: string): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, cancelable: true });
}

function folderEntry(path: string, title: string): NuxeoDocument {
  return {
    uid: `uid-${title}`,
    title,
    type: 'Folder',
    path,
    lastModified: '',
    properties: {},
    facets: ['Folderish'],
  };
}

function l10nEntry(
  id: string,
  parent: string,
  labelEn: string,
  extra: { ordering?: number; obsolete?: number } = {},
): L10nDirectoryEntry {
  return {
    id,
    directoryName: 'l10ncoverage',
    properties: {
      id,
      parent,
      ordering: extra.ordering ?? 0,
      obsolete: extra.obsolete ?? 0,
      label_en: labelEn,
    },
  };
}

const natureVocabulary: DirectoryEntry[] = [
  {
    id: 'contract',
    label: 'Contract',
    displayLabel: 'Contract',
    ordering: 1,
    obsolete: 0,
    directoryName: 'nature',
  },
];

const subjectVocabulary: L10nDirectoryEntry[] = [
  l10nEntry('art', '', 'Art'),
  l10nEntry('cinema', 'art', 'Cinema', { ordering: 2 }),
  l10nEntry('painting', 'art', 'Painting', { ordering: 1 }),
  l10nEntry('retired', 'art', 'Retired', { obsolete: 1 }),
];

const coverageVocabulary: L10nDirectoryEntry[] = [
  l10nEntry('africa', '', 'Africa'),
  l10nEntry('tanzania', 'africa', 'Tanzania'),
];

interface LocalMocks {
  getDefaultImportParentPath: ReturnType<
    typeof vi.fn<DocumentImportService['getDefaultImportParentPath']>
  >;
  getFolderContext: ReturnType<typeof vi.fn<BrowseService['getFolderContext']>>;
  getChildren: ReturnType<typeof vi.fn<BrowseService['getChildren']>>;
  getEntries: ReturnType<typeof vi.fn<DirectoryService['getEntries']>>;
  getAllL10nEntries: ReturnType<typeof vi.fn<DirectoryService['getAllL10nEntries']>>;
  createChildDocument: ReturnType<typeof vi.fn<DocumentImportService['createChildDocument']>>;
  createBlobHoldingDocumentReliable: ReturnType<
    typeof vi.fn<DocumentImportService['createBlobHoldingDocumentReliable']>
  >;
  stageFileInBatch: ReturnType<typeof vi.fn<DocumentImportService['stageFileInBatch']>>;
  importFiles: ReturnType<typeof vi.fn<DocumentImportService['importFiles']>>;
  importFilesWithProperties: ReturnType<
    typeof vi.fn<DocumentImportService['importFilesWithProperties']>
  >;
  importCsvFile: ReturnType<typeof vi.fn<DocumentImportService['importCsvFile']>>;
  close: ReturnType<typeof vi.fn>;
  updateSize: ReturnType<typeof vi.fn>;
  toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
}

describe('CreateImportDialogComponent location, vocabularies and file handling', () => {
  let component: CreateImportDialogComponent;
  let fixture: ComponentFixture<CreateImportDialogComponent>;
  let m: LocalMocks;

  function emptyPage() {
    return { entries: [], totalSize: 0, currentPageSize: 0, currentPageIndex: 0, numberOfPages: 0 };
  }

  function makeMocks(): LocalMocks {
    return {
      getDefaultImportParentPath: vi.fn<DocumentImportService['getDefaultImportParentPath']>(() =>
        of(WS_PATH),
      ),
      getFolderContext: vi.fn<BrowseService['getFolderContext']>(() =>
        of({
          uid: 'ws-1',
          title: 'Demo',
          type: 'Workspace',
          path: WS_PATH,
          lastModified: '',
          properties: {},
          contextParameters: { subtypes: ['File', 'Picture', 'Note', 'Folder'] },
        }),
      ),
      getChildren: vi.fn<BrowseService['getChildren']>(() => of(emptyPage())),
      getEntries: vi.fn<DirectoryService['getEntries']>(() => of(natureVocabulary)),
      getAllL10nEntries: vi.fn<DirectoryService['getAllL10nEntries']>((name: string) =>
        of(name === 'l10nsubjects' ? subjectVocabulary : coverageVocabulary),
      ),
      createChildDocument: vi.fn<DocumentImportService['createChildDocument']>(),
      createBlobHoldingDocumentReliable:
        vi.fn<DocumentImportService['createBlobHoldingDocumentReliable']>(),
      stageFileInBatch: vi.fn<DocumentImportService['stageFileInBatch']>(() =>
        of({ batchId: 'batch-1', fileIndex: 0 }),
      ),
      importFiles: vi.fn<DocumentImportService['importFiles']>(() => of([])),
      importFilesWithProperties: vi.fn<DocumentImportService['importFilesWithProperties']>(() =>
        of([]),
      ),
      importCsvFile: vi.fn<DocumentImportService['importCsvFile']>(() => of('<p>ok</p>')),
      close: vi.fn(),
      updateSize: vi.fn(),
      toast: { show: vi.fn(), error: vi.fn() },
    };
  }

  async function createDialog(
    data: {
      parentPath?: string | null;
      initialTab?: 'create' | 'import';
      initialType?: string;
    } = { parentPath: WS_PATH },
    tweak: (mocks: LocalMocks) => void = () => undefined,
  ): Promise<void> {
    TestBed.resetTestingModule();
    m = makeMocks();
    tweak(m);
    TestBed.overrideProvider(NxsToastService, { useValue: m.toast });

    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: m.close, updateSize: m.updateSize } },
        {
          provide: DocumentImportService,
          useValue: {
            getDefaultImportParentPath: m.getDefaultImportParentPath,
            createChildDocument: m.createChildDocument,
            createBlobHoldingDocumentReliable: m.createBlobHoldingDocumentReliable,
            stageFileInBatch: m.stageFileInBatch,
            importFiles: m.importFiles,
            importFilesWithProperties: m.importFilesWithProperties,
            importCsvFile: m.importCsvFile,
          },
        },
        {
          provide: BrowseService,
          useValue: { getFolderContext: m.getFolderContext, getChildren: m.getChildren },
        },
        {
          provide: DirectoryService,
          useValue: { getEntries: m.getEntries, getAllL10nEntries: m.getAllL10nEntries },
        },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    })
      .overrideComponent(CreateImportDialogComponent, { set: STUB_FORM })
      .compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flushAsync();
  }

  function dragEvent(files: File[] = []): DragEvent {
    const event = new Event('drop', { cancelable: true }) as DragEvent;
    Object.defineProperty(event, 'dataTransfer', { value: { files: fileList(files) } });
    return event;
  }

  describe('opened from the header’s Upload and Create menus', () => {
    it('opens on the Create tab unless the opener asks for Import', async () => {
      await createDialog({ parentPath: WS_PATH });
      expect(component.activeTab()).toBe('create');
      await createDialog({ parentPath: WS_PATH, initialTab: 'import' });
      expect(component.activeTab()).toBe('import');
    });

    it('starts the form for the type the opener names, once the folder allows it', async () => {
      await createDialog({ parentPath: WS_PATH, initialTab: 'create', initialType: 'Scan' });
      // The folder does not list that type yet.
      expect(component.selectedDocType()).toBeNull();

      component.creatableTypes.set([
        { type: 'Note', label: 'Note' },
        { type: 'Scan', label: 'Scan' },
      ]);
      fixture.detectChanges();

      expect(component.selectedDocType()).toEqual({ type: 'Scan', label: 'Scan' });
      expect(component.view()).toBe('templateForm');
    });

    it('starts nothing when the folder does not allow that type, and applies it only once', async () => {
      await createDialog({ parentPath: WS_PATH, initialType: 'Scan' });
      component.creatableTypes.set([{ type: 'Note', label: 'Note' }]);
      fixture.detectChanges();
      expect(component.selectedDocType()).toBeNull();

      component.creatableTypes.set([{ type: 'Scan', label: 'Scan' }]);
      fixture.detectChanges();
      expect(component.selectedDocType()?.type).toBe('Scan');

      // Back to the type list: the opener's choice is not applied a second time.
      component.selectedDocType.set(null);
      component.creatableTypes.set([
        { type: 'Scan', label: 'Scan' },
        { type: 'Note', label: 'Note' },
      ]);
      fixture.detectChanges();
      expect(component.selectedDocType()).toBeNull();
    });
  });

  describe('startup failures', () => {
    it('surfaces a path error and stops the spinner when the default folder cannot be resolved', async () => {
      await createDialog({}, (mocks) => {
        mocks.getDefaultImportParentPath.mockReturnValue(throwError(() => new Error('503')));
      });

      expect(component.pathError()).toBe(
        'Could not resolve a default folder. Open a folder in Browse first.',
      );
      expect(component.resolvingPath()).toBe(false);
      expect(component.parentPath()).toBeNull();
    });

    it('marks directories loaded even when the vocabulary fetch fails, so the form is usable', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getEntries.mockReturnValue(throwError(() => new Error('500')));
      });

      expect(component.directoriesLoaded()).toBe(true);
      expect(component.natureEntries()).toEqual([]);
    });

    /**
     * This threw `new Error('403')` — a plain `Error`, not an `HttpErrorResponse` — so despite its
     * message it never exercised a permission failure. It covers the fallback branch, and is named
     * for what it actually does now; the status-specific branches are covered below it.
     */
    it('reports an unrecognised folder-context failure as retryable, with no creatable types', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getFolderContext.mockReturnValue(throwError(() => new Error('boom')));
      });

      expect(component.typesLoadError()).toBe(
        'Could not load the document types for this folder. Check your connection and try again.',
      );
      expect(component.creatableTypes()).toEqual([]);
      expect(component.parentFolderType()).toBeNull();
      expect(component.loadingContext()).toBe(false);
    });

    it.each([401, 403])(
      'tells the user it is a permission problem on HTTP %i, not a load failure',
      async (status) => {
        await createDialog({ parentPath: WS_PATH }, (mocks) => {
          mocks.getFolderContext.mockReturnValue(
            throwError(
              () =>
                new HttpErrorResponse({
                  status,
                  statusText: 'Forbidden',
                  error: { message: "Privilege 'Read' is not granted to 'Anonymous'" },
                }),
            ),
          );
        });

        expect(component.typesLoadError()).toBe(
          'You do not have permission to add content to this folder. Pick a different location, or ask an administrator for access.',
        );
        expect(component.creatableTypes()).toEqual([]);
      },
    );

    it('tells the user the folder is gone on HTTP 404', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getFolderContext.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' })),
        );
      });

      expect(component.typesLoadError()).toBe(
        'This folder no longer exists. Go back and pick another location.',
      );
    });

    it('keeps the retryable wording for a server failure, which a retry may clear', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getFolderContext.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Server Error' })),
        );
      });

      expect(component.typesLoadError()).toBe(
        'Could not load the document types for this folder. Check your connection and try again.',
      );
    });

    it('empties the location suggestions when the children fetch fails', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getChildren.mockReturnValue(throwError(() => new Error('500')));
      });

      expect(component.locationSuggestions()).toEqual([]);
      expect(component.locationHighlightIndex()).toBe(-1);
      expect(component.loadingLocationSuggestions()).toBe(false);
    });

    it('skips the folder-context call entirely on the restricted domain container', async () => {
      await createDialog({ parentPath: '/default-domain' });

      expect(m.getFolderContext).not.toHaveBeenCalled();
      expect(component.creatableTypes()).toEqual([]);
      expect(component.typesLoadError()).toBeNull();
      expect(component.loadingContext()).toBe(false);
    });

    it('ignores a stale folder-context response when the location changed mid-flight', async () => {
      const slow = new Subject<NuxeoDocument>();
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getFolderContext.mockReturnValueOnce(slow.asObservable());
      });

      component.locationInput = '/default-domain/workspaces/other';
      component.commitLocationInput();
      fixture.detectChanges();
      await flushAsync();

      slow.next({
        uid: 'stale',
        title: 'Stale',
        type: 'Section',
        path: WS_PATH,
        lastModified: '',
        properties: {},
        contextParameters: { subtypes: ['Section'] },
      });

      expect(component.parentFolderType()).toBe('Workspace');
    });
  });

  describe('location picker', () => {
    it('opens the dropdown and lists only folderish children when the input ends with a slash', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getChildren.mockReturnValue(
          of({
            ...emptyPage(),
            entries: [
              folderEntry(`${WS_PATH}/alpha`, 'Alpha'),
              {
                uid: 'file-1',
                title: 'note.txt',
                type: 'File',
                path: `${WS_PATH}/note.txt`,
                lastModified: '',
                properties: {},
              },
            ],
          }),
        );
      });

      component.locationInput = `${WS_PATH}/`;
      component.onLocationInput();

      expect(component.locationDropdownOpen()).toBe(true);
      expect(component.locationSuggestions()).toEqual([
        { path: `${WS_PATH}/alpha`, title: 'Alpha' },
      ]);
      expect(component.locationHighlightIndex()).toBe(0);
      expect(m.getChildren).toHaveBeenLastCalledWith(WS_PATH, 50, 0);
    });

    it('closes the dropdown when the input no longer ends with a slash', async () => {
      await createDialog();
      component.locationDropdownOpen.set(true);
      component.locationHighlightIndex.set(3);

      component.locationInput = `${WS_PATH}/al`;
      component.onLocationInput();

      expect(component.locationDropdownOpen()).toBe(false);
      expect(component.locationHighlightIndex()).toBe(-1);
    });

    it('reopens the dropdown on focus only when the input ends with a slash', async () => {
      await createDialog();

      component.locationInput = WS_PATH;
      component.onLocationFocus();
      expect(component.locationDropdownOpen()).toBe(false);

      component.locationInput = `${WS_PATH}/`;
      component.onLocationFocus();
      expect(component.locationDropdownOpen()).toBe(true);
    });

    it('normalises a typed location, stripping trailing slashes and adding the leading one', async () => {
      await createDialog();

      component.locationInput = 'default-domain/workspaces/other///';
      component.commitLocationInput();

      expect(component.parentPath()).toBe('/default-domain/workspaces/other');
      expect(component.locationInput).toBe('/default-domain/workspaces/other');
      expect(component.locationDropdownOpen()).toBe(false);
    });

    it('ignores a blank location rather than resetting the parent to root', async () => {
      await createDialog();

      component.locationInput = '   ';
      component.commitLocationInput();

      expect(component.parentPath()).toBe(WS_PATH);
    });

    it('resolves an empty typed path to the repository root', async () => {
      await createDialog();

      component.selectLocationSuggestion('   ');

      expect(component.parentPath()).toBe('/');
    });

    function withTwoSuggestions(mocks: LocalMocks) {
      mocks.getChildren.mockReturnValue(
        of({
          ...emptyPage(),
          entries: [
            folderEntry(`${WS_PATH}/alpha`, 'Alpha'),
            folderEntry(`${WS_PATH}/beta`, 'Beta'),
          ],
        }),
      );
    }

    async function openDropdown(): Promise<void> {
      component.locationInput = `${WS_PATH}/`;
      component.onLocationInput();
    }

    it('cycles the highlight with the arrow keys and wraps at both ends', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      await openDropdown();

      const down = keyEvent('ArrowDown');
      component.onLocationKeydown(down);
      expect(component.locationHighlightIndex()).toBe(1);
      expect(down.defaultPrevented).toBe(true);

      component.onLocationKeydown(keyEvent('ArrowDown'));
      expect(component.locationHighlightIndex()).toBe(0);

      component.onLocationKeydown(keyEvent('ArrowUp'));
      expect(component.locationHighlightIndex()).toBe(1);

      component.onLocationKeydown(keyEvent('ArrowUp'));
      expect(component.locationHighlightIndex()).toBe(0);
    });

    it('opens the dropdown on ArrowDown when it is closed but the input ends with a slash', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      component.locationInput = `${WS_PATH}/`;

      component.onLocationKeydown(keyEvent('ArrowDown'));

      expect(component.locationDropdownOpen()).toBe(true);
      expect(component.locationSuggestions()).toHaveLength(2);
    });

    it('leaves the highlight alone on ArrowUp while the dropdown is closed', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      const before = component.locationHighlightIndex();
      const up = keyEvent('ArrowUp');

      component.onLocationKeydown(up);

      expect(component.locationHighlightIndex()).toBe(before);
      expect(component.locationDropdownOpen()).toBe(false);
      expect(up.defaultPrevented).toBe(false);
    });

    it('Enter picks the highlighted suggestion as the new parent path', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      await openDropdown();
      component.onLocationKeydown(keyEvent('ArrowDown'));

      component.onLocationKeydown(keyEvent('Enter'));

      expect(component.parentPath()).toBe(`${WS_PATH}/beta`);
      expect(component.locationDropdownOpen()).toBe(false);
    });

    it('Enter commits the typed text when the dropdown is closed', async () => {
      await createDialog();
      component.locationInput = '/default-domain/workspaces/typed';

      component.onLocationKeydown(keyEvent('Enter'));

      expect(component.parentPath()).toBe('/default-domain/workspaces/typed');
    });

    it('Escape closes the dropdown and clears the highlight', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      await openDropdown();
      const escape = keyEvent('Escape');

      component.onLocationKeydown(escape);
      expect(escape.defaultPrevented).toBe(true);

      expect(component.locationDropdownOpen()).toBe(false);
      expect(component.locationHighlightIndex()).toBe(-1);
    });

    it('ignores an unhandled key', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      await openDropdown();

      component.onLocationKeydown(keyEvent('a'));

      expect(component.locationDropdownOpen()).toBe(true);
      expect(component.locationHighlightIndex()).toBe(0);
    });

    it('the document Escape handler closes an open dropdown', async () => {
      await createDialog({ parentPath: WS_PATH }, withTwoSuggestions);
      await openDropdown();

      component.onEscapeKey();

      expect(component.locationDropdownOpen()).toBe(false);
      expect(component.locationHighlightIndex()).toBe(-1);
    });

    it('blur commits the typed location after the click grace period', async () => {
      vi.useFakeTimers();
      try {
        await createDialog();
        component.locationInput = '/default-domain/workspaces/blurred';
        component.locationDropdownOpen.set(true);

        component.onLocationBlur();
        expect(component.parentPath()).toBe(WS_PATH);

        vi.advanceTimersByTime(150);

        expect(component.locationDropdownOpen()).toBe(false);
        expect(component.parentPath()).toBe('/default-domain/workspaces/blurred');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('tab switching', () => {
    it('abandons an in-progress create form and returns to the type grid', async () => {
      await createDialog();
      component.startCreateFromType(pictureType());
      component.docTitle = 'Half typed';

      component.setActiveTab('import');

      expect(component.view()).toBe('main');
      expect(component.selectedDocType()).toBeNull();
      expect(component.docTitle).toBe('');
      expect(component.activeTab()).toBe('import');
    });

    it('clears the staged CSV file when moving to the import tab', async () => {
      await createDialog();
      component.csvFile.set(new File(['a,b'], 'x.csv'));
      component.dragOverCsv.set(true);

      component.setActiveTab('import');

      expect(component.csvFile()).toBeNull();
      expect(component.dragOverCsv()).toBe(false);
    });

    it('clears staged uploads when moving to the CSV tab', async () => {
      await createDialog();
      component.uploads.stage([jpegFile()]);

      component.setActiveTab('csv');

      expect(component.uploads.items()).toEqual([]);
    });

    it('clears both staged sets when returning to the create tab', async () => {
      await createDialog();
      component.uploads.stage([jpegFile()]);
      component.csvFile.set(new File(['a,b'], 'x.csv'));

      component.setActiveTab('create');

      expect(component.uploads.pending()).toEqual([]);
      expect(component.csvFile()).toBeNull();
    });

    it('does not open the create form for a restricted location', async () => {
      await createDialog({ parentPath: '/default-domain' });

      component.startCreateFromType(pictureType());

      expect(component.view()).toBe('main');
      expect(component.selectedDocType()).toBeNull();
    });

    it('goMain discards both the create form and the import wizard', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      component.goMain();

      expect(component.view()).toBe('main');
      expect(component.importEntries()).toEqual([]);
      expect(component.importFileIndex()).toBe(0);
      expect(component.importDocType()).toBe('');
    });
  });

  describe('dialog sizing and location hints', () => {
    it('shrinks the dialog for the success view and restores it on the way back', async () => {
      await createDialog();
      m.updateSize.mockClear();

      component.view.set('success');
      fixture.detectChanges();
      expect(m.updateSize).toHaveBeenLastCalledWith('440px');

      component.view.set('main');
      fixture.detectChanges();
      expect(m.updateSize).toHaveBeenLastCalledWith('960px', '680px');
    });

    it('gives domain-specific guidance when the parent is a Domain', async () => {
      await createDialog({ parentPath: '/my-domain' }, (mocks) => {
        mocks.getFolderContext.mockReturnValue(
          of({
            uid: 'dom-1',
            title: 'My Domain',
            type: 'Domain',
            path: '/my-domain',
            lastModified: '',
            properties: {},
            contextParameters: { subtypes: ['WorkspaceRoot'] },
          }),
        );
      });

      expect(component.importLocationHint()).toBe(DOMAIN_CONTAINER_GUIDANCE_KEY);
      expect(component.locationRestricted()).toBe(true);
    });

    it('gives the generic hint for a non-domain restricted location', async () => {
      await createDialog({ parentPath: '/default-domain' });

      expect(component.importLocationHint()).toBe(RESTRICTED_IMPORT_LOCATION_MESSAGE_KEY);
    });
  });

  describe('vocabulary pickers', () => {
    it('resolves nature, subject and coverage pills, falling back to the raw id', async () => {
      await createDialog();

      expect(component.naturePillLabel('contract')).toBe('Contract');
      expect(component.naturePillLabel('unknown')).toBe('unknown');
      expect(component.subjectPillLabel('cinema')).toBe('Art/Cinema');
      expect(component.subjectPillLabel('art')).toBe('Art');
      expect(component.subjectPillLabel('unknown')).toBe('unknown');
      expect(component.coveragePillLabel('tanzania')).toBe('Africa/Tanzania');
      expect(component.coveragePillLabel('africa')).toBe('Africa');
      expect(component.coveragePillLabel('unknown')).toBe('unknown');
    });

    it('does not double-prefix a label that already carries its parent', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getAllL10nEntries.mockImplementation((name: string) =>
          of(
            name === 'l10nsubjects'
              ? [l10nEntry('art', '', 'Art'), l10nEntry('cinema', 'art', 'Art/Cinema')]
              : coverageVocabulary,
          ),
        );
      });

      expect(component.subjectPillLabel('cinema')).toBe('Art/Cinema');
    });

    it('names a missing parent by its id', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getAllL10nEntries.mockImplementation((name: string) =>
          of(
            name === 'l10ncoverage'
              ? [l10nEntry('tanzania', 'africa', 'Tanzania')]
              : subjectVocabulary,
          ),
        );
      });

      expect(component.coveragePillLabel('tanzania')).toBe('africa/Tanzania');
      expect(component.coverageDisplayLabel()).toBe('');

      component.coverage = 'tanzania';
      expect(component.coverageDisplayLabel()).toBe('africa/Tanzania');
    });

    it('clears the selected nature and coverage', async () => {
      await createDialog();
      component.nature = 'contract';
      component.coverage = 'tanzania';

      component.clearNature();
      component.clearCoverage();

      expect(component.nature).toBeNull();
      expect(component.coverage).toBeNull();
    });

    it('removes a nature, coverage or subject chip through the handler its chip set calls', async () => {
      await createDialog();
      component.nature = 'contract';
      component.coverage = 'tanzania';
      component.subjects = ['cinema', 'art'];

      component.removeNatureChip();
      component.removeCoverageChip();
      component.removeSubjectChip({ id: 'cinema', label: 'Cinema', removeLabel: 'Remove Cinema' });

      expect(component.nature).toBeNull();
      expect(component.coverage).toBeNull();
      expect(component.subjects).toEqual(['art']);
    });

    it('groups subject children under their parent, ordered, dropping obsolete and parent rows', async () => {
      await createDialog();

      const groups = component.groupedSubjectOptions();

      expect(groups).toHaveLength(1);
      expect(groups[0].parentLabel).toBe('Art');
      expect(groups[0].entries.map((e) => e.id)).toEqual(['painting', 'cinema']);
    });

    it('filters the grouped options by label, id or parent label', async () => {
      await createDialog();

      component.subjectsPanelSearch = 'paint';
      expect(component.groupedSubjectOptions()[0].entries.map((e) => e.id)).toEqual(['painting']);

      component.subjectsPanelSearch = 'cinem';
      expect(component.groupedSubjectOptions()[0].entries.map((e) => e.id)).toEqual(['cinema']);

      component.subjectsPanelSearch = 'art';
      expect(component.groupedSubjectOptions()[0].entries.map((e) => e.id)).toEqual([
        'painting',
        'cinema',
      ]);

      component.subjectsPanelSearch = 'nothing-matches';
      expect(component.groupedSubjectOptions()).toEqual([]);
    });

    it('returns no groups when the vocabulary is empty', async () => {
      await createDialog({ parentPath: WS_PATH }, (mocks) => {
        mocks.getAllL10nEntries.mockReturnValue(of([]));
      });

      expect(component.groupedCoverageOptions()).toEqual([]);
    });

    it('filters the flat nature list by the panel search', async () => {
      await createDialog();

      component.naturePanelSearch = 'contr';
      expect(component.filteredNatureOptions().map((e) => e.id)).toEqual(['contract']);

      component.naturePanelSearch = 'zzz';
      expect(component.filteredNatureOptions()).toEqual([]);
    });

    it('refetches each vocabulary when its panel opens, and only then', async () => {
      await createDialog();
      const natureCalls = m.getEntries.mock.calls.length;
      const l10nCalls = m.getAllL10nEntries.mock.calls.length;

      component.naturePanelSearch = 'stale';
      component.subjectsPanelSearch = 'stale';
      component.coveragePanelSearch = 'stale';

      component.onNaturePanelOpen(false);
      component.onSubjectsPanelOpen(false);
      component.onCoveragePanelOpen(false);
      expect(m.getEntries.mock.calls.length).toBe(natureCalls);
      expect(m.getAllL10nEntries.mock.calls.length).toBe(l10nCalls);
      expect(component.naturePanelSearch).toBe('stale');

      component.onNaturePanelOpen(true);
      component.onSubjectsPanelOpen(true);
      component.onCoveragePanelOpen(true);

      expect(m.getEntries.mock.calls.length).toBe(natureCalls + 1);
      expect(m.getAllL10nEntries.mock.calls.slice(l10nCalls).map(([name]) => name)).toEqual([
        'l10nsubjects',
        'l10ncoverage',
      ]);
      expect(component.naturePanelSearch).toBe('');
      expect(component.subjectsPanelSearch).toBe('');
      expect(component.coveragePanelSearch).toBe('');
      expect(component.natureEntries().map((e) => e.id)).toEqual(['contract']);
    });

    it('addSubject appends once and removeSubject deletes', async () => {
      await createDialog();

      component.addSubject('cinema');
      component.addSubject('cinema');
      component.addSubject('');
      expect(component.subjects).toEqual(['cinema']);

      component.addSubject('painting');
      component.removeSubject('cinema');
      expect(component.subjects).toEqual(['painting']);
    });

    it('builds a removable chip per subject, labelled as the subject reads', async () => {
      await createDialog();
      component.subjects = ['cinema'];

      expect(component.subjectChips()).toEqual([
        expect.objectContaining({
          id: 'cinema',
          label: 'Art/Cinema',
          removeLabel: expect.any(String),
        }),
      ]);
    });

    it('shows the nature and coverage as one chip each, and none when unset', async () => {
      await createDialog();
      expect(component.natureChips()).toEqual([]);
      expect(component.coverageChips()).toEqual([]);

      component.nature = 'contract';
      component.coverage = 'tanzania';

      expect(component.natureChips()).toEqual([
        expect.objectContaining({ id: 'contract', label: component.naturePillLabel('contract') }),
      ]);
      expect(component.coverageChips()).toEqual([
        expect.objectContaining({ id: 'tanzania', label: component.coveragePillLabel('tanzania') }),
      ]);
    });
  });

  describe('display helpers', () => {
    it('labels each upload progress phase', async () => {
      await createDialog();

      expect(component.uploadProgressLabel({ phase: 'creating', percent: 10 })).toBe(
        'Creating document…',
      );
      expect(
        component.uploadProgressLabel({
          phase: 'uploading',
          percent: 10,
          fileCount: 3,
          fileIndex: 1,
        }),
      ).toBe('Uploading file 2 of 3…');
      expect(component.uploadProgressLabel({ phase: 'uploading', percent: 10 })).toBe('Uploading…');
      expect(
        component.uploadProgressLabel({
          phase: 'uploading',
          percent: 10,
          fileCount: 1,
          fileIndex: 0,
        }),
      ).toBe('Uploading…');
    });

    it('formats file sizes across each unit boundary', async () => {
      await createDialog();

      expect(component.formatFileSize(512)).toBe('512 B');
      expect(component.formatFileSize(2048)).toBe('2.00 KB');
      expect(component.formatFileSize(5 * 1024 * 1024)).toBe('5.00 MB');
      expect(component.formatFileSize(3 * 1024 ** 3)).toBe('3.00 GB');
      expect(component.formatFileSize(-1)).toBe('');
      expect(component.formatFileSize(Number.NaN)).toBe('');
    });

    it('reports the current wizard file name and empty when there is none', async () => {
      await createDialog();
      expect(component.currentImportFileLabel()).toBe('');

      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      component.startImportProperties();
      component.selectImportFile(1);

      expect(component.currentImportFileLabel()).toBe('b.jpg');
    });

    it('exposes a content field only for blob-holding types, and flags the missing file', async () => {
      await createDialog();
      expect(component.hasContentField()).toBe(false);
      expect(component.createMissingMainFile()).toBe(false);

      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      expect(component.hasContentField()).toBe(false);
      expect(component.createMissingMainFile()).toBe(false);

      component.startCreateFromType(pictureType());
      expect(component.hasContentField()).toBe(true);
      expect(component.createMissingMainFile()).toBe(true);

      component.mainFile.set(jpegFile());
      expect(component.createMissingMainFile()).toBe(false);
    });

    it('exposes a content field for a type that extends File, and flags its missing file', async () => {
      useDoctypes(RENTAL_CONTRACT_DOCTYPES);
      await createDialog();

      component.startCreateFromType({ type: 'RentalContract', label: 'Rental Contract' });
      expect(component.hasContentField()).toBe(true);
      expect(component.createMissingMainFile()).toBe(true);

      component.mainFile.set(jpegFile());
      expect(component.createMissingMainFile()).toBe(false);
    });

    it('offers a type that extends File for imported files, even when it is the only one allowed', async () => {
      useDoctypes(RENTAL_CONTRACT_DOCTYPES);
      await createDialog();
      component.creatableTypes.set([
        { type: 'RentalContract', label: 'Rental Contract' },
        { type: 'Folder', label: 'Folder' },
      ]);
      expect(component.importBlobTypeNames()).toEqual(['RentalContract']);

      component.uploads.stage([jpegFile('lease.jpg')]);
      component.startImportProperties();
      expect(component.importEntries().map((entry) => entry.docType)).toEqual(['RentalContract']);
    });

    it('exposes a content field for a type whose facet contributes the file schema', async () => {
      useDoctypes(SCANNED_INVOICE_MODEL.doctypes, SCANNED_INVOICE_MODEL.facets);
      await createDialog();

      component.startCreateFromType({ type: 'Invoice', label: 'Invoice' });
      expect(component.hasContentField()).toBe(true);
      expect(component.createMissingMainFile()).toBe(true);
    });

    it('offers a type whose facet contributes the file schema for imported files', async () => {
      useDoctypes(SCANNED_INVOICE_MODEL.doctypes, SCANNED_INVOICE_MODEL.facets);
      await createDialog();
      component.creatableTypes.set([
        { type: 'Invoice', label: 'Invoice' },
        { type: 'Folder', label: 'Folder' },
      ]);
      expect(component.importBlobTypeNames()).toEqual(['Invoice']);

      component.uploads.stage([jpegFile('invoice.jpg')]);
      component.startImportProperties();
      expect(component.importEntries().map((entry) => entry.docType)).toEqual(['Invoice']);
    });

    it('does not offer Workspace or Section for imported files', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await createDialog();
      component.creatableTypes.set([
        { type: 'Workspace', label: 'Workspace' },
        { type: 'Section', label: 'Section' },
        { type: 'RentalContract', label: 'Rental Contract' },
      ]);
      expect(component.importBlobTypeNames()).toEqual(['RentalContract']);

      component.uploads.stage([jpegFile('plan.jpg')]);
      component.startImportProperties();
      expect(component.importEntries().map((entry) => entry.docType)).toEqual(['RentalContract']);
    });

    it('decides on a type outside the stock four only once the content model answers', async () => {
      const answer = useUnansweredContentModel();
      await createDialog();
      component.startCreateFromType({ type: 'RentalContract', label: 'Rental Contract' });
      expect(component.mainFileUnsettled()).toBe(true);
      expect(component.hasContentField()).toBe(false);

      answer(RENTAL_CONTRACT_DOCTYPES);
      expect(component.mainFileUnsettled()).toBe(false);
      expect(component.hasContentField()).toBe(true);
      expect(component.createMissingMainFile()).toBe(true);
    });

    it('never waits for the content model on a stock type that keeps a file', async () => {
      useUnansweredContentModel();
      await createDialog();
      component.startCreateFromType(pictureType());
      expect(component.mainFileUnsettled()).toBe(false);
      expect(component.hasContentField()).toBe(true);
    });

    it("waits for it before choosing imported files' types where no stock type is allowed", async () => {
      const answer = useUnansweredContentModel();
      await createDialog();
      component.creatableTypes.set([
        { type: 'RentalContract', label: 'Rental Contract' },
        { type: 'Folder', label: 'Folder' },
      ]);
      component.uploads.stage([jpegFile('lease.jpg')]);
      expect(component.importTypesUnsettled()).toBe(true);
      component.startImportProperties();
      expect(component.importEntries()).toEqual([]);

      answer(RENTAL_CONTRACT_DOCTYPES);
      expect(component.importTypesUnsettled()).toBe(false);
      component.startImportProperties();
      expect(component.importEntries().map((entry) => entry.docType)).toEqual(['RentalContract']);
    });

    it('does not hold imported files back where a stock type is allowed', async () => {
      useUnansweredContentModel();
      await createDialog();
      component.creatableTypes.set([
        { type: 'File', label: 'File' },
        { type: 'RentalContract', label: 'Rental Contract' },
      ]);
      component.uploads.stage([jpegFile('scan.jpg')]);
      expect(component.importTypesUnsettled()).toBe(false);
      component.startImportProperties();
      expect(component.importEntries().map((entry) => entry.docType)).toEqual(['File']);
    });
  });

  describe('import wizard navigation', () => {
    it('selectImportFile saves the current form before switching, and ignores a no-op', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      component.startImportProperties();
      component.docTitle = 'Alpha';

      component.selectImportFile(0);
      expect(component.importEntries()[0].visited).toBe(false);

      component.selectImportFile(1);

      expect(component.importFileIndex()).toBe(1);
      expect(component.importEntries()[0].state.title).toBe('Alpha');
      expect(component.importEntries()[0].visited).toBe(true);
      expect(component.docTitle).toBe('b');
    });

    it('editImportPrevious steps back and reloads that file into the form', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      component.startImportProperties();
      component.editImportNext();
      component.docTitle = 'Beta';

      component.editImportPrevious();

      expect(component.importFileIndex()).toBe(0);
      expect(component.docTitle).toBe('a');
      expect(component.importEntries()[1].state.title).toBe('Beta');
    });

    it('editImportNext is blocked on the last file', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      expect(component.canEditImportNext()).toBe(false);
      component.editImportNext();
      expect(component.importFileIndex()).toBe(0);
    });

    it('applyImportToAll is a no-op when it is not available', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      component.applyImportToAll();

      expect(component.importEntries()[0].visited).toBe(false);
    });

    it('startImportProperties refuses a restricted location and an empty selection', async () => {
      await createDialog({ parentPath: '/default-domain' });
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();
      expect(component.view()).toBe('main');

      await createDialog();
      component.uploads.clear();
      component.startImportProperties();
      expect(component.view()).toBe('main');
    });

    it('surfaces the server message when the wizard create fails, without closing the dialog', async () => {
      await createDialog();
      m.importFilesWithProperties.mockReturnValue(
        throwError(() => ({ error: { message: 'Quota exceeded' } })),
      );
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      component.runImportWithProperties();
      await flushAsync();

      expect(component.importError()).toBe('Quota exceeded');
      expect(component.busy()).toBe(false);
      expect(component.uploadProgress()).toBeNull();
      expect(m.close).not.toHaveBeenCalled();
    });

    it('falls back to a generic message when the wizard failure carries none', async () => {
      await createDialog();
      m.importFilesWithProperties.mockReturnValue(throwError(() => ({})));
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      component.runImportWithProperties();
      await flushAsync();

      expect(component.importError()).toBe('Create failed');
    });

    it('does not call the API when every staged file is unchecked', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();
      component.toggleImportFileChecked(0, false);

      component.runImportWithProperties();
      await flushAsync();

      expect(m.importFilesWithProperties).not.toHaveBeenCalled();
    });

    it('reports upload progress to the wizard while the batch runs', async () => {
      await createDialog();
      const progress: ImportProgress = {
        phase: 'uploading',
        percent: 42,
        fileIndex: 0,
        fileCount: 1,
      };
      component.uploads.stage([jpegFile('a.jpg')]);
      component.startImportProperties();

      let seen: ImportProgress | null = null;
      m.importFilesWithProperties.mockImplementation((_path, _entries, options) => {
        options?.onProgress?.(progress);
        seen = component.uploadProgress();
        return of([]);
      });
      component.runImportWithProperties();
      await flushAsync();

      expect(seen).toEqual(progress);
      expect(component.uploadProgress()).toBeNull();
    });
  });

  describe('create form', () => {
    const folder = (title = 'Reports'): NuxeoDocument => ({
      uid: 'folder-1',
      title,
      type: 'Folder',
      path: `${WS_PATH}/${title}`,
      lastModified: '',
      properties: {},
    });

    it('writes the note body and mime type for a Note', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(
        of({
          uid: 'note-1',
          title: 'Minutes',
          type: 'Note',
          path: `${WS_PATH}/Minutes`,
          lastModified: '',
          properties: {},
        }),
      );

      component.startCreateFromType({ type: 'Note', label: 'Note' });
      stubForm(fixture).properties = { 'dc:title': 'Minutes' };
      component.noteFormat = 'text/html';
      component.createDocument();
      await flushAsync();

      const [, , , properties] = m.createChildDocument.mock.calls[0];
      expect(properties['note:note']).toBe('<p></p>');
      expect(properties['note:mime_type']).toBe('text/html');
      expect(m.close).toHaveBeenCalledWith(
        expect.objectContaining({ freshNote: true, navigateToUid: 'note-1' }),
      );
      expect(m.toast.show).toHaveBeenCalledWith('Created Note “Minutes”');
    });

    it('keeps a Note body the form filled in, and its own format', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(of(folder('Minutes')));
      component.startCreateFromType({ type: 'Note', label: 'Note' });
      component.noteFormat = 'text/html';
      stubForm(fixture).properties = {
        'dc:title': 'Minutes',
        'note:note': '# Agenda',
        'note:mime_type': 'text/x-web-markdown',
      };

      component.createDocument();
      await flushAsync();

      const [, , , properties] = m.createChildDocument.mock.calls[0];
      expect(properties['note:note']).toBe('# Agenda');
      expect(properties['note:mime_type']).toBe('text/x-web-markdown');
    });

    it('gives a Note body the form filled in the chosen format when the form names none', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(of(folder('Minutes')));
      component.startCreateFromType({ type: 'Note', label: 'Note' });
      component.noteFormat = 'text/plain';
      stubForm(fixture).properties = { 'dc:title': 'Minutes', 'note:note': 'Agenda' };

      component.createDocument();
      await flushAsync();

      const [, , , properties] = m.createChildDocument.mock.calls[0];
      expect(properties['note:note']).toBe('Agenda');
      expect(properties['note:mime_type']).toBe('text/plain');
    });

    it('writes the empty body when the form left the Note body blank', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(of(folder('Minutes')));
      component.startCreateFromType({ type: 'Note', label: 'Note' });
      component.noteFormat = 'text/html';
      stubForm(fixture).properties = {
        'dc:title': 'Minutes',
        'note:note': '  ',
        'note:mime_type': 'text/plain',
      };

      component.createDocument();
      await flushAsync();

      const [, , , properties] = m.createChildDocument.mock.calls[0];
      expect(properties['note:note']).toBe('<p></p>');
      expect(properties['note:mime_type']).toBe('text/html');
    });

    it("sends what the form holds, the type's own fields included, through createChildDocument", async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(of(folder()));
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      const values = {
        'dc:title': '  Reports ',
        'dc:expired': '2027-12-31T00:00:00.000Z',
        'acme:region': 'EMEA',
      };
      stubForm(fixture).properties = values;

      component.createDocument();
      await flushAsync();

      expect(stubForm(fixture).validate).toHaveBeenCalledTimes(1);
      expect(m.createChildDocument).toHaveBeenCalledWith(WS_PATH, 'Reports', 'Folder', values);
      expect(m.close).toHaveBeenCalledWith(expect.objectContaining({ refreshed: true }));
    });

    it('refuses to create a blob type with no file attached', async () => {
      await createDialog();
      component.startCreateFromType(pictureType());
      stubForm(fixture).properties = { 'dc:title': 'Photo' };

      component.createDocument();

      expect(component.contentError()).toBe('A file is required for this document type.');
      expect(m.createBlobHoldingDocumentReliable).not.toHaveBeenCalled();
      expect(component.busy()).toBe(false);
    });

    it('refuses to create while the attached file is still uploading', async () => {
      await createDialog();
      const stall = new Subject<{ batchId: string; fileIndex: number }>();
      m.stageFileInBatch.mockReturnValue(stall.asObservable());

      component.startCreateFromType(pictureType());
      stubForm(fixture).properties = { 'dc:title': 'Photo' };
      const input = inputWith('c:/photo.jpg', [jpegFile()]);
      component.onMainFileInputChange(changeEvent(input));
      expect(input.value).toBe('');

      component.createDocument();

      expect(component.contentError()).toBe('Please wait for the file upload to finish.');
      expect(m.createBlobHoldingDocumentReliable).not.toHaveBeenCalled();
      stall.complete();
    });

    describe('a type that extends File', () => {
      const rentalContract = { type: 'RentalContract', label: 'Rental Contract' };

      it('refuses to create it with no file attached', async () => {
        useDoctypes(RENTAL_CONTRACT_DOCTYPES);
        await createDialog();
        component.startCreateFromType(rentalContract);
        stubForm(fixture).properties = { 'dc:title': 'Lease' };

        component.createDocument();

        expect(component.contentError()).toBe('A file is required for this document type.');
        expect(m.createBlobHoldingDocumentReliable).not.toHaveBeenCalled();
        expect(m.createChildDocument).not.toHaveBeenCalled();
      });

      it('refuses to create it while its file is still uploading', async () => {
        useDoctypes(RENTAL_CONTRACT_DOCTYPES);
        await createDialog();
        const stall = new Subject<{ batchId: string; fileIndex: number }>();
        m.stageFileInBatch.mockReturnValue(stall.asObservable());
        component.startCreateFromType(rentalContract);
        stubForm(fixture).properties = { 'dc:title': 'Lease' };
        component.onMainFileInputChange(
          changeEvent(inputWith('c:/lease.jpg', [jpegFile('lease.jpg')])),
        );

        component.createDocument();

        expect(component.contentError()).toBe('Please wait for the file upload to finish.');
        expect(m.createBlobHoldingDocumentReliable).not.toHaveBeenCalled();
        expect(m.createChildDocument).not.toHaveBeenCalled();
        stall.complete();
      });

      it('creates it with the chosen file and its staged batch once the upload is done', async () => {
        useDoctypes(RENTAL_CONTRACT_DOCTYPES);
        await createDialog();
        m.createBlobHoldingDocumentReliable.mockReturnValue(
          of({ ...folder('Lease'), type: 'RentalContract' }),
        );
        component.startCreateFromType(rentalContract);
        stubForm(fixture).properties = { 'dc:title': 'Lease' };
        const lease = jpegFile('lease.jpg');
        component.onMainFileInputChange(changeEvent(inputWith('c:/lease.jpg', [lease])));
        await flushAsync();
        expect(component.mainFileUploadComplete()).toBe(true);

        component.createDocument();
        await flushAsync();

        expect(m.createBlobHoldingDocumentReliable).toHaveBeenCalledWith(
          WS_PATH,
          'Lease',
          'RentalContract',
          expect.objectContaining({ 'dc:title': 'Lease' }),
          lease,
          { batchId: 'batch-1', fileIndex: 0 },
          expect.any(Object),
        );
        expect(m.createChildDocument).not.toHaveBeenCalled();
      });
    });

    it('does nothing without a selected type', async () => {
      await createDialog();

      component.createDocument();

      expect(stubForm(fixture).validate).not.toHaveBeenCalled();
      expect(m.createChildDocument).not.toHaveBeenCalled();
    });

    it('sends nothing while the form is still being prepared', async () => {
      await createDialog();
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).ready.set(false);

      component.createDocument();

      expect(stubForm(fixture).validate).not.toHaveBeenCalled();
      expect(m.createChildDocument).not.toHaveBeenCalled();
    });

    it('sends nothing when the form refuses its values, and clears the last error', async () => {
      await createDialog();
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      component.error.set('Name already used');
      stubForm(fixture).valid = false;

      component.createDocument();

      expect(stubForm(fixture).validate).toHaveBeenCalledTimes(1);
      expect(stubForm(fixture).changedProperties).not.toHaveBeenCalled();
      expect(m.createChildDocument).not.toHaveBeenCalled();
      expect(component.error()).toBeNull();
    });

    it('names the document after the type when a contributed form sends no title', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(of(folder('Folder')));
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).properties = { 'acme:region': 'EMEA' };

      component.createDocument();
      await flushAsync();

      expect(m.createChildDocument).toHaveBeenCalledWith(WS_PATH, 'untitled', 'Folder', {
        'acme:region': 'EMEA',
      });
      expect(m.toast.show).toHaveBeenCalledWith('Created Folder “Folder”');
    });

    it("puts Nuxeo's constraint message on the field it names, and keeps the dialog open", async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: {
                'entity-type': 'exception',
                message:
                  "Constraint violation thrown on property acme:region: 'Pick a listed region.'",
              },
            }),
        ),
      );
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).properties = { 'dc:title': 'Reports', 'acme:region': 'Mars' };

      component.createDocument();
      await flushAsync();

      expect(stubForm(fixture).showServerErrors).toHaveBeenCalledWith({
        'acme:region': 'Pick a listed region.',
      });
      expect(component.error()).toBeNull();
      expect(component.busy()).toBe(false);
      expect(m.close).not.toHaveBeenCalled();
    });

    it('reports above the form a constraint message the form has no field for', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(
        throwError(() => ({
          error: {
            'entity-type': 'validation_report',
            violations: [{ message: 'Too many documents here.', path: [] }],
          },
        })),
      );
      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).properties = { 'dc:title': 'Reports' };
      stubForm(fixture).showServerErrors.mockReturnValue(['Too many documents here.']);

      component.createDocument();
      await flushAsync();

      expect(stubForm(fixture).showServerErrors).toHaveBeenCalledWith({
        '': 'Too many documents here.',
      });
      expect(component.error()).toBe('Too many documents here.');
    });

    it('keeps the raw text when the datepicker could not parse what was typed', async () => {
      await createDialog();
      component.onExpiresInput(changeEvent(inputWith('12/')));

      component.onExpiresChange(new Date(Number.NaN));

      expect(component.expiresRawText).toBe('12/');
      expect(component.expires && Number.isNaN(component.expires.getTime())).toBe(true);
    });

    it('routes a non-blob create failure to the dialog error, not the content error', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(throwError(() => ({ message: 'Name already used' })));

      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).properties = { 'dc:title': 'Reports' };
      component.createDocument();
      await flushAsync();

      expect(stubForm(fixture).showServerErrors).not.toHaveBeenCalled();
      expect(component.error()).toBe('Name already used');
      expect(component.contentError()).toBeNull();
      expect(component.busy()).toBe(false);
    });

    it('falls back to a generic message when the create failure carries none', async () => {
      await createDialog();
      m.createChildDocument.mockReturnValue(throwError(() => ({})));

      component.startCreateFromType({ type: 'Folder', label: 'Folder' });
      stubForm(fixture).properties = { 'dc:title': 'Reports' };
      component.createDocument();
      await flushAsync();

      expect(component.error()).toBe('Create failed');
    });
  });

  describe('main file staging', () => {
    it('stages a file dropped onto the content area', async () => {
      await createDialog();
      component.startCreateFromType(pictureType());

      component.onContentDrop(dragEvent([jpegFile('dropped.jpg')]));
      await flushAsync();

      expect(component.mainFile()?.name).toBe('dropped.jpg');
      expect(component.mainFileUploadComplete()).toBe(true);
      expect(component.mainFileUploadPercent()).toBe(100);
      expect(component.dragOverContent()).toBe(false);
    });

    it('ignores a drop that carries no file', async () => {
      await createDialog();
      component.onContentDrop(dragEvent([]));

      expect(component.mainFile()).toBeNull();
      expect(m.stageFileInBatch).not.toHaveBeenCalled();
    });

    it('tracks drag-over state on the content area', async () => {
      await createDialog();

      component.onContentDragOver(dragEvent());
      expect(component.dragOverContent()).toBe(true);

      component.onContentDragLeave(dragEvent());
      expect(component.dragOverContent()).toBe(false);
    });

    it('ignores a file input change with no selection', async () => {
      await createDialog();
      component.onMainFileInputChange(changeEvent(inputWith('x', [])));

      expect(component.mainFile()).toBeNull();
      expect(m.stageFileInBatch).not.toHaveBeenCalled();
    });

    it('clearMainFile discards the staged batch and resets the native input', async () => {
      await createDialog();
      component.startCreateFromType(pictureType());
      component.onContentDrop(dragEvent([jpegFile()]));
      await flushAsync();
      const input = document.createElement('input');
      input.value = 'c:/photo.jpg';
      component.mainFileInput = new ElementRef(input);

      component.clearMainFile();

      expect(component.mainFile()).toBeNull();
      expect(component.mainFileUploading()).toBe(false);
      expect(component.mainFileUploadComplete()).toBe(false);
      expect(component.mainFileUploadPercent()).toBe(0);
      expect(component.contentError()).toBeNull();
      expect(input.value).toBe('');
    });

    it('ignores a stale upload result for a file the user already replaced', async () => {
      await createDialog();
      const first = new Subject<{ batchId: string; fileIndex: number }>();
      m.stageFileInBatch.mockReturnValueOnce(first.asObservable());

      component.startCreateFromType(pictureType());
      component.onContentDrop(dragEvent([jpegFile('first.jpg')]));
      component.onContentDrop(dragEvent([jpegFile('second.jpg')]));
      await flushAsync();

      first.next({ batchId: 'stale-batch', fileIndex: 0 });
      first.complete();

      expect(component.mainFile()?.name).toBe('second.jpg');
      expect(component.mainFileUploadComplete()).toBe(true);
    });

    it('ignores a stale upload failure for a file the user already replaced', async () => {
      await createDialog();
      const first = new Subject<{ batchId: string; fileIndex: number }>();
      m.stageFileInBatch.mockReturnValueOnce(first.asObservable());

      component.startCreateFromType(pictureType());
      component.onContentDrop(dragEvent([jpegFile('first.jpg')]));
      component.onContentDrop(dragEvent([jpegFile('second.jpg')]));
      await flushAsync();

      first.error({ message: 'stale failure' });

      expect(component.contentError()).toBeNull();
      expect(component.mainFile()?.name).toBe('second.jpg');
    });
  });

  describe('multi-file upload tab', () => {
    it('stages files from the dropzone, after any already chosen, and clears the last error', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg')]);
      component.importError.set('previous failure');

      component.stageImportFiles([jpegFile('b.jpg'), jpegFile('c.jpg')]);

      expect(component.uploads.pending().map((f) => f.name)).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
      expect(component.importError()).toBeNull();
    });

    it('ignores an empty selection', async () => {
      await createDialog();
      component.importError.set('previous failure');
      component.stageImportFiles([]);

      expect(component.uploads.pending()).toEqual([]);
      expect(component.importError()).toBe('previous failure');
    });

    it('follows each file in the queue while the batch uploads, and closes when all are created', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      let states: string[] = [];
      m.importFilesWithProperties.mockImplementation((_path, _entries, options) => {
        options?.onProgress?.({ phase: 'uploading', percent: 75, fileIndex: 1, fileCount: 2 });
        states = component.uploads.items().map((item) => `${item.state}:${item.percent}`);
        return of([
          { uid: 'd-a', title: 'a' } as NuxeoDocument,
          { uid: 'd-b', title: 'b' } as NuxeoDocument,
        ]);
      });

      component.runUpload();

      expect(states).toEqual(['uploading:100', 'uploading:50']);
      expect(component.uploads.done()).toHaveLength(2);
      expect(m.close).toHaveBeenCalledWith({
        refreshed: true,
        path: WS_PATH,
        navigateToUid: undefined,
      });
    });

    it('keeps the files created before a failure, and uploads only the rest on retry', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      m.importFilesWithProperties.mockImplementationOnce((_path, _entries, options) => {
        options?.onProgress?.({ phase: 'creating', percent: 50, fileIndex: 0, fileCount: 2 });
        options?.onProgress?.({ phase: 'uploading', percent: 60, fileIndex: 1, fileCount: 2 });
        return throwError(() => ({ status: 403, message: 'Forbidden' }));
      });

      component.runUpload();

      expect(component.uploads.items().map((item) => item.state)).toEqual(['done', 'failed']);
      expect(component.importError()).toBe('Forbidden');
      expect(m.close).not.toHaveBeenCalled();

      m.importFilesWithProperties.mockReturnValueOnce(
        of([{ uid: 'd-b', title: 'b' } as NuxeoDocument]),
      );
      component.runUpload();
      expect(m.importFilesWithProperties).toHaveBeenLastCalledWith(
        WS_PATH,
        [expect.objectContaining({ file: expect.objectContaining({ name: 'b.jpg' }) })],
        expect.anything(),
      );
    });

    it('refreshes the folder when closed after a partly failed upload', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);
      m.importFilesWithProperties.mockImplementationOnce((_path, _entries, options) => {
        options?.onProgress?.({ phase: 'creating', percent: 50, fileIndex: 0, fileCount: 2 });
        return throwError(() => ({ message: 'down' }));
      });
      component.runUpload();

      component.close();

      expect(m.close).toHaveBeenCalledWith({
        refreshed: true,
        path: WS_PATH,
      });
    });

    it('removes one staged file by index', async () => {
      await createDialog();
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg'), jpegFile('c.jpg')]);

      component.removeUploadAt(1);

      expect(component.uploads.pending().map((f) => f.name)).toEqual(['a.jpg', 'c.jpg']);
    });

    it('runUpload closes with the created document id for a single file', async () => {
      await createDialog();
      m.importFilesWithProperties.mockReturnValue(
        of([
          {
            uid: 'file-1',
            title: 'a',
            type: 'File',
            path: `${WS_PATH}/a`,
            lastModified: '',
            properties: {},
          },
        ]),
      );
      component.uploads.stage([jpegFile('a.jpg')]);

      component.runUpload();
      await flushAsync();

      // The folder allows File and Picture, so the image starts as Picture, as Add properties
      // would start it.
      expect(m.importFilesWithProperties).toHaveBeenCalledWith(
        WS_PATH,
        [
          {
            file: expect.objectContaining({ name: 'a.jpg' }),
            docType: 'Picture',
            properties: { 'dc:title': 'a' },
          },
        ],
        expect.objectContaining({ onProgress: expect.any(Function) }),
      );
      expect(m.importFiles).not.toHaveBeenCalled();
      expect(m.toast.show).toHaveBeenCalledWith('Created 1 file.');
      expect(m.close).toHaveBeenCalledWith({
        refreshed: true,
        path: WS_PATH,
        navigateToUid: 'file-1',
      });
      expect(component.busy()).toBe(false);
    });

    it('runUpload leaves the target undecided when several documents were created', async () => {
      await createDialog();
      const doc = (uid: string): NuxeoDocument => ({
        uid,
        title: uid,
        type: 'File',
        path: `${WS_PATH}/${uid}`,
        lastModified: '',
        properties: {},
      });
      m.importFilesWithProperties.mockReturnValue(of([doc('f1'), doc('f2')]));
      component.uploads.stage([jpegFile('a.jpg'), jpegFile('b.jpg')]);

      component.runUpload();
      await flushAsync();

      expect(m.close).toHaveBeenCalledWith({
        refreshed: true,
        path: WS_PATH,
        navigateToUid: undefined,
      });
    });

    it('runUpload does nothing at a restricted location or with no files', async () => {
      await createDialog({ parentPath: '/default-domain' });
      component.uploads.stage([jpegFile('a.jpg')]);
      component.runUpload();
      expect(m.importFilesWithProperties).not.toHaveBeenCalled();

      await createDialog();
      component.runUpload();
      expect(m.importFilesWithProperties).not.toHaveBeenCalled();
    });
  });

  describe('CSV tab helpers', () => {
    it('tracks drag-over state on the CSV area', async () => {
      await createDialog();

      component.onCsvDragOver(dragEvent());
      expect(component.dragOverCsv()).toBe(true);

      component.onCsvDragLeave(dragEvent());
      expect(component.dragOverCsv()).toBe(false);
    });

    it('clearCsvFile discards the staged CSV', async () => {
      await createDialog();
      component.csvFile.set(new File(['a,b'], 'x.csv'));

      component.clearCsvFile();

      expect(component.csvFile()).toBeNull();
    });

    it('ignores a CSV input change and a CSV drop with no file', async () => {
      await createDialog();

      component.onCsvInputChange(changeEvent(inputWith('x', [])));
      component.onCsvDrop(dragEvent([]));

      expect(component.csvFile()).toBeNull();
      expect(component.error()).toBeNull();
    });

    it('doneNavigateBrowse closes asking the opener to refresh the current folder', async () => {
      await createDialog();

      component.doneNavigateBrowse();

      expect(m.close).toHaveBeenCalledWith({ refreshed: true, path: WS_PATH });
    });
  });
});

/**
 * Plain Create on the Import tab used to send every file as `File`, whatever the folder allows.
 * Nuxeo does not refuse that: on the local server a `File` posted into a Section, or into
 * WorkspaceRoot, is created. So each file now starts as Add properties would start it, and where
 * the folder allows no type that keeps a main file, Create is disabled and the Import tab says why.
 *
 * The real template, and mocks of its own for each test, so that no folder leaks into another.
 */
describe('CreateImportDialogComponent Import tab in a folder that does not allow File', () => {
  const SECTION_PATH = '/default-domain/sections/press';

  let fixture: ComponentFixture<CreateImportDialogComponent>;
  let component: CreateImportDialogComponent;
  let getFolderContext: ReturnType<typeof vi.fn<BrowseService['getFolderContext']>>;
  let importFiles: ReturnType<typeof vi.fn<DocumentImportService['importFiles']>>;
  let importFilesWithProperties: ReturnType<
    typeof vi.fn<DocumentImportService['importFilesWithProperties']>
  >;

  const folderAllowing = (type: string, subtypes: string[], path = WS_PATH): NuxeoDocument => ({
    uid: `${type}-1`,
    title: type,
    type,
    path,
    lastModified: '',
    properties: {},
    contextParameters: { subtypes },
  });

  const pdfFile = (name = 'lease.pdf') => new File(['%PDF'], name, { type: 'application/pdf' });

  const footerCreate = (): HTMLButtonElement | undefined =>
    [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'mat-dialog-actions button',
      ),
    ].find((button) => button.textContent?.trim() === 'Create');

  const addProperties = (): HTMLButtonElement | null =>
    (fixture.nativeElement as HTMLElement).querySelector('.btn-add-properties');

  const reason = (): HTMLElement | null =>
    (fixture.nativeElement as HTMLElement).querySelector('.import-no-file-types');

  const sentTypes = (): string[] =>
    (importFilesWithProperties.mock.lastCall?.[1] ?? []).map((entry) => entry.docType);

  /** Opens the dialog on `WS_PATH`, whose folder context answers `folders` in turn. */
  async function openImportTab(
    files: File[],
    ...folders: Array<NuxeoDocument | Observable<NuxeoDocument>>
  ): Promise<void> {
    TestBed.resetTestingModule();
    getFolderContext = vi.fn<BrowseService['getFolderContext']>();
    for (const folder of folders) {
      getFolderContext.mockReturnValueOnce(folder instanceof Observable ? folder : of(folder));
    }
    importFiles = vi.fn<DocumentImportService['importFiles']>(() => of([]));
    importFilesWithProperties = vi.fn<DocumentImportService['importFilesWithProperties']>(() =>
      of([]),
    );
    TestBed.overrideProvider(NxsToastService, { useValue: { show: vi.fn(), error: vi.fn() } });
    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule(), NoopAnimationsModule],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: { parentPath: WS_PATH } },
        { provide: MatDialogRef, useValue: { close: vi.fn(), updateSize: vi.fn() } },
        {
          provide: DocumentImportService,
          useValue: {
            getDefaultImportParentPath: vi.fn(() => of(WS_PATH)),
            importFiles,
            importFilesWithProperties,
          },
        },
        {
          provide: BrowseService,
          useValue: {
            getFolderContext,
            getChildren: vi.fn(() =>
              of({
                entries: [],
                totalSize: 0,
                currentPageSize: 0,
                currentPageIndex: 0,
                numberOfPages: 0,
              }),
            ),
          },
        },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CreateImportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flushAsync();
    component.setActiveTab('import');
    component.uploads.stage(files);
    fixture.detectChanges();
  }

  it('starts each file as the File subtype the folder allows', async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    await openImportTab(
      [pdfFile('lease.pdf'), jpegFile('scan.jpg')],
      folderAllowing('Folder', ['RentalContract', 'Folder']),
    );

    expect(component.importBlobTypeNames()).toEqual(['RentalContract']);
    expect(reason()).toBeNull();
    expect(footerCreate()?.disabled).toBe(false);
    component.runUpload();

    expect(importFilesWithProperties).toHaveBeenCalledWith(
      WS_PATH,
      [
        {
          file: expect.objectContaining({ name: 'lease.pdf' }),
          docType: 'RentalContract',
          properties: { 'dc:title': 'lease' },
        },
        {
          file: expect.objectContaining({ name: 'scan.jpg' }),
          docType: 'RentalContract',
          properties: { 'dc:title': 'scan' },
        },
      ],
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );
    expect(importFiles).not.toHaveBeenCalled();
  });

  it('keeps Create disabled, and says why, where the folder allows no type that keeps a main file', async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    await openImportTab([pdfFile()], folderAllowing('Section', ['Section'], SECTION_PATH));

    expect(component.noImportBlobTypes()).toBe(true);
    expect(reason()?.textContent).toContain(
      'this location allows no document type that holds a file',
    );
    expect(footerCreate()?.disabled).toBe(true);
    expect(addProperties()?.disabled).toBe(true);

    // runUpload refuses too, not only the button: the upload queue's retry calls it directly.
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();
    expect(importFiles).not.toHaveBeenCalled();
    expect(component.uploads.items().map((item) => item.state)).toEqual(['staged']);
  });

  it('waits for the content model, without saying the folder takes no file, before naming a File subtype', async () => {
    const answer = useUnansweredContentModel();
    await openImportTab([pdfFile()], folderAllowing('Folder', ['RentalContract', 'Folder']));

    expect(component.importTypesUnsettled()).toBe(true);
    expect(reason()).toBeNull();
    expect(footerCreate()?.disabled).toBe(true);
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();

    answer(CONTAINER_DOCTYPES);
    fixture.detectChanges();
    expect(footerCreate()?.disabled).toBe(false);
    component.runUpload();
    expect(sentTypes()).toEqual(['RentalContract']);
  });

  it("waits for the folder's types on opening, without saying it takes no file", async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    const folder = new Subject<NuxeoDocument>();
    await openImportTab([pdfFile()], folder.asObservable());

    // Nothing has answered, so the folder allows no type yet, which is not the same as none.
    expect(component.loadingContext()).toBe(true);
    expect(component.noImportBlobTypes()).toBe(true);
    expect(reason()).toBeNull();
    expect(footerCreate()?.disabled).toBe(true);
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();

    folder.next(folderAllowing('Workspace', ['File', 'Folder']));
    fixture.detectChanges();
    expect(footerCreate()?.disabled).toBe(false);
    component.runUpload();
    expect(sentTypes()).toEqual(['File']);
  });

  it('does not start files as the previous folder allows, after a location change', async () => {
    useDoctypes(CONTAINER_DOCTYPES);
    const section = new Subject<NuxeoDocument>();
    await openImportTab(
      [pdfFile()],
      folderAllowing('Workspace', ['File', 'Folder']),
      section.asObservable(),
    );

    // A location typed and not yet committed: Create commits it, and stops there.
    component.locationInput = SECTION_PATH;
    component.runUpload();
    expect(component.parentPath()).toBe(SECTION_PATH);
    expect(importFilesWithProperties).not.toHaveBeenCalled();

    // While the Section's types load, the Workspace's are still held, and Create waits.
    fixture.detectChanges();
    await flushAsync();
    expect(getFolderContext).toHaveBeenLastCalledWith(SECTION_PATH);
    expect(component.importBlobTypeNames()).toEqual(['File']);
    expect(footerCreate()?.disabled).toBe(true);
    expect(reason()).toBeNull();
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();

    section.next(folderAllowing('Section', ['Section'], SECTION_PATH));
    fixture.detectChanges();
    expect(reason()).not.toBeNull();
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();
  });

  it("says the folder's types could not be read, rather than that it takes no file", async () => {
    await openImportTab(
      [pdfFile()],
      throwError(() => new Error('boom')),
    );
    const error = (fixture.nativeElement as HTMLElement).querySelector(
      '.import-tab-panel .types-error',
    );

    expect(component.typesLoadError()).toBeTruthy();
    expect(error?.textContent?.trim()).toBe(component.typesLoadError());
    expect(reason()).toBeNull();
    expect(footerCreate()?.disabled).toBe(true);
  });

  it("reads the folder's types again when its location is committed again after a failed read", async () => {
    await openImportTab(
      [pdfFile()],
      throwError(() => new Error('boom')),
      folderAllowing('Workspace', ['File', 'Folder']),
    );
    expect(footerCreate()?.disabled).toBe(true);

    // Enter or blur on the location field, unchanged.
    component.commitLocationInput();
    fixture.detectChanges();

    expect(getFolderContext).toHaveBeenCalledTimes(2);
    expect(component.typesLoadError()).toBeNull();
    expect(footerCreate()?.disabled).toBe(false);
    component.runUpload();
    expect(sentTypes()).toEqual(['File']);
  });

  it('says the types could not be read, not that the folder takes no file, when the content model is refused', async () => {
    mockContentModelService.getContentModel.mockReturnValue(throwError(() => new Error('500')));
    await openImportTab([pdfFile()], folderAllowing('Folder', ['RentalContract', 'Folder']));
    const unreadable = (fixture.nativeElement as HTMLElement).querySelector(
      '.import-types-unreadable',
    );

    // Only the stock four count now, so RentalContract cannot be recognised as keeping a file.
    expect(component.noImportBlobTypes()).toBe(true);
    expect(reason()).toBeNull();
    expect(unreadable?.textContent).toContain('Could not load the document types');
    expect(footerCreate()?.disabled).toBe(true);
    component.runUpload();
    expect(importFilesWithProperties).not.toHaveBeenCalled();
  });

  describe('Add properties, and the properties step after its Location moves the files', () => {
    const LEASES_PATH = '/default-domain/workspaces/leases';
    const workspace = () => folderAllowing('Workspace', ['File', 'Picture', 'Folder']);
    const leases = () => folderAllowing('Folder', ['RentalContract', 'Folder'], LEASES_PATH);
    const section = () => folderAllowing('Section', ['Section'], SECTION_PATH);

    const stepReason = (): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '.import-properties-form .import-no-file-types',
      );
    const stepTypes = (): string[] => component.importEntries().map((entry) => entry.docType);

    /** Opens the properties step on `WS_PATH`, on its last file so Create is offered at once. */
    async function openStep(
      files: File[],
      ...folders: Array<NuxeoDocument | Observable<NuxeoDocument>>
    ): Promise<void> {
      await openImportTab(files, ...folders);
      component.startImportProperties();
      fixture.detectChanges();
      component.selectImportFile(files.length - 1);
      fixture.detectChanges();
    }

    /** Types `path` into the Location field on screen, as a keystroke does, without committing it. */
    function typeLocation(path: string): void {
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '.location-input',
      );
      if (!input) throw new Error('no Location field');
      input.value = path;
      input.dispatchEvent(new Event('input'));
    }

    /** The step's Location, typed and committed by Enter or blur. */
    async function moveStepTo(path: string): Promise<void> {
      component.locationInput = path;
      component.commitLocationInput();
      fixture.detectChanges();
      await flushAsync();
      fixture.detectChanges();
    }

    it('keeps Create disabled, and says why, once the Location moves the files to a Section', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openStep([pdfFile(), jpegFile('scan.jpg')], workspace(), section());
      expect(component.view()).toBe('importProperties');
      expect(stepTypes()).toEqual(['File', 'Picture']);
      expect(footerCreate()?.disabled).toBe(false);

      await moveStepTo(SECTION_PATH);

      expect(getFolderContext).toHaveBeenLastCalledWith(SECTION_PATH);
      expect(component.noImportBlobTypes()).toBe(true);
      expect(stepReason()?.textContent).toContain(
        'this location allows no document type that holds a file',
      );
      expect(footerCreate()?.disabled).toBe(true);
      // The method refuses too, not only the button.
      component.runImportWithProperties();
      expect(importFilesWithProperties).not.toHaveBeenCalled();
    });

    it('starts each file again as the File subtype a folder allows, once the Location moves it there', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openStep([pdfFile(), jpegFile('scan.jpg')], workspace(), leases());

      await moveStepTo(LEASES_PATH);

      expect(stepTypes()).toEqual(['RentalContract', 'RentalContract']);
      expect(component.importDocType()).toBe('RentalContract');
      expect(stepReason()).toBeNull();
      expect(footerCreate()?.disabled).toBe(false);
      component.runImportWithProperties();
      expect(importFilesWithProperties).toHaveBeenCalledWith(
        LEASES_PATH,
        [
          expect.objectContaining({ docType: 'RentalContract' }),
          expect.objectContaining({ docType: 'RentalContract' }),
        ],
        expect.anything(),
      );
    });

    it('keeps a type the new folder allows, and starts again only the files it does not', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openStep(
        [pdfFile(), jpegFile('scan.jpg')],
        folderAllowing('Workspace', ['File', 'Picture', 'RentalContract']),
        folderAllowing('Folder', ['File', 'RentalContract'], LEASES_PATH),
      );
      // The user makes the lease a RentalContract, where it would otherwise start as File.
      component.selectImportFile(0);
      component.importDocType.set('RentalContract');
      component.selectImportFile(1);
      fixture.detectChanges();

      await moveStepTo(LEASES_PATH);

      // Picture is not allowed there, so the scan starts again as File; the lease keeps its type.
      expect(stepTypes()).toEqual(['RentalContract', 'File']);
      component.runImportWithProperties();
      expect(sentTypes()).toEqual(['RentalContract', 'File']);
    });

    it("commits a Location typed on the step, and waits for its folder's types, before creating", async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      const folder = new Subject<NuxeoDocument>();
      await openStep([pdfFile()], workspace(), folder.asObservable());

      // Typed and not yet committed: the blur commits it only after a delay.
      typeLocation(LEASES_PATH);
      expect(component.parentPath()).toBe(WS_PATH);
      component.runImportWithProperties();
      expect(component.parentPath()).toBe(LEASES_PATH);
      expect(importFilesWithProperties).not.toHaveBeenCalled();

      // While the folder's types load, the Workspace's are still held, and Create waits.
      fixture.detectChanges();
      await flushAsync();
      expect(component.loadingContext()).toBe(true);
      expect(footerCreate()?.disabled).toBe(true);
      component.runImportWithProperties();
      expect(importFilesWithProperties).not.toHaveBeenCalled();

      folder.next(leases());
      fixture.detectChanges();
      expect(footerCreate()?.disabled).toBe(false);
      component.runImportWithProperties();
      expect(importFilesWithProperties).toHaveBeenLastCalledWith(
        LEASES_PATH,
        [expect.objectContaining({ docType: 'RentalContract' })],
        expect.anything(),
      );
    });

    it('waits for the content model before starting the files as a File subtype the new folder allows', async () => {
      const answer = useUnansweredContentModel();
      // The Workspace allows File, so the step opens without waiting for the content model.
      await openStep([pdfFile()], folderAllowing('Workspace', ['File', 'Folder']), leases());
      expect(component.view()).toBe('importProperties');

      await moveStepTo(LEASES_PATH);
      expect(component.importTypesUnsettled()).toBe(true);
      expect(stepReason()).toBeNull();
      expect(footerCreate()?.disabled).toBe(true);
      component.runImportWithProperties();
      expect(importFilesWithProperties).not.toHaveBeenCalled();

      answer(CONTAINER_DOCTYPES);
      fixture.detectChanges();
      expect(stepTypes()).toEqual(['RentalContract']);
      expect(footerCreate()?.disabled).toBe(false);
      component.runImportWithProperties();
      expect(sentTypes()).toEqual(['RentalContract']);
    });

    it('refuses a file whose type the folder does not allow, before it is started again', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openStep([pdfFile()], workspace());
      // The folder's types change under the step, and change detection has not run since.
      component.creatableTypes.set([{ type: 'RentalContract', label: 'RentalContract' }]);

      expect(component.importEntryTypeDisallowed()).toBe(true);
      component.runImportWithProperties();
      expect(importFilesWithProperties).not.toHaveBeenCalled();

      fixture.detectChanges();
      expect(stepTypes()).toEqual(['RentalContract']);
      component.runImportWithProperties();
      expect(sentTypes()).toEqual(['RentalContract']);
    });

    it('keeps Create disabled, and says why, once the Location moves the files to a restricted one', async () => {
      await openStep([pdfFile()], workspace());

      await moveStepTo('/default-domain');

      expect(component.importRestricted()).toBe(true);
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '.import-properties-form .import-location-restricted',
        ),
      ).not.toBeNull();
      expect(footerCreate()?.disabled).toBe(true);
    });

    it('Add properties commits a typed Location first, and opens the step once its types load', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openImportTab([pdfFile()], workspace(), leases());

      // Typed, and Add properties clicked before the blur's delayed commit.
      typeLocation(LEASES_PATH);
      expect(component.parentPath()).toBe(WS_PATH);
      component.startImportProperties();
      expect(component.parentPath()).toBe(LEASES_PATH);
      expect(component.view()).toBe('main');

      fixture.detectChanges();
      await flushAsync();
      fixture.detectChanges();
      component.startImportProperties();
      expect(component.view()).toBe('importProperties');
      expect(stepTypes()).toEqual(['RentalContract']);
    });

    it('Add properties does not open the step for a typed Location that is a Section', async () => {
      useDoctypes(CONTAINER_DOCTYPES);
      await openImportTab([pdfFile()], workspace(), section());

      typeLocation(SECTION_PATH);
      component.startImportProperties();
      expect(component.parentPath()).toBe(SECTION_PATH);
      expect(component.view()).toBe('main');

      fixture.detectChanges();
      await flushAsync();
      fixture.detectChanges();
      expect(reason()).not.toBeNull();
      expect(addProperties()?.disabled).toBe(true);
      component.startImportProperties();
      expect(component.view()).toBe('main');
    });
  });
});

/** Types `text` one keystroke at a time with change detection after each, as a browser does. */
async function typeKeystrokes(
  fixture: ComponentFixture<unknown>,
  input: HTMLInputElement,
  text: string,
): Promise<string[]> {
  const shown: string[] = [];
  for (let end = 1; end <= text.length; end++) {
    input.value = text.slice(0, end);
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    shown.push(input.value);
  }
  return shown;
}

const TYPED_EXPIRY = '12/31/2027';
const TYPED_PREFIXES = [...TYPED_EXPIRY].map((_, index) => TYPED_EXPIRY.slice(0, index + 1));
const dayOf = (date: Date | null) => date && [date.getFullYear(), date.getMonth(), date.getDate()];

// Material keeps null for a partial date; a handler that stored anything else made [ngModel]
// write back and erase the text mid-entry. Only a real template exercises that write-back.
describe('CreateImportDialogComponent with the real create form and Expires field', () => {
  async function render(): Promise<ComponentFixture<CreateImportDialogComponent>> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [CreateImportDialogComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { parentPath: PARENT_PATH } },
        { provide: DocumentImportService, useValue: mockImportService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: ContentModelService, useValue: mockContentModelService },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    vi.clearAllMocks();
    const fixture = TestBed.createComponent(CreateImportDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  /** `/config/types/Folder` with a customer schema added, one field of it required. */
  const FOLDER_TYPE = {
    name: 'Folder',
    schemas: [
      {
        name: 'dublincore',
        '@prefix': 'dc',
        fields: {
          title: 'string',
          description: 'string',
          expired: 'date',
          nature: {
            type: 'string',
            constraints: [{ name: 'directoryResolver', parameters: { directory: 'nature' } }],
          },
        },
      },
      {
        name: 'acme',
        '@prefix': 'acme',
        fields: {
          region: { type: 'string', constraints: [{ name: 'NotNullConstraint', parameters: {} }] },
        },
      },
    ],
  };

  /**
   * Opens Folder's create form and answers the reads its layout needs: generated, or the
   * contributed `Folder/create` file `content` when one is given.
   */
  async function openFolderForm(
    fixture: ComponentFixture<CreateImportDialogComponent>,
    content?: object,
  ) {
    const http = TestBed.inject(HttpTestingController);
    fixture.componentInstance.startCreateFromType({ type: 'Folder', label: 'Folder' });
    fixture.detectChanges();
    await fixture.whenStable();
    const format = 'nuxeo-agentic-ui-config/1';
    http.expectOne((request) => request.url.endsWith('/config/types/Folder')).flush(FOLDER_TYPE);
    http
      .expectOne((request) => request.url.endsWith('/layouts.json'))
      .flush({
        format,
        layer: 'layouts',
        layouts: content ? [{ type: 'Folder', mode: 'create', component: 'org.acme.config' }] : [],
        diagnostics: [],
      });
    if (content) {
      await fixture.whenStable();
      http
        .expectOne((request) => request.url.endsWith('/layouts/Folder/create.layout.json'))
        .flush({ format, layer: 'layout', type: 'Folder', mode: 'create', content });
    }
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return http;
  }

  const field = (fixture: ComponentFixture<unknown>, xpath: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      `lib-document-layout-form [data-xpath="${xpath}"]`,
    );

  async function typeInto(fixture: ComponentFixture<unknown>, xpath: string, text: string) {
    const input = field(fixture, xpath);
    if (!input) throw new Error(`no field ${xpath}`);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("creates through the type's generated create form, its own fields and Expires included", async () => {
    const fixture = await render();
    const http = await openFolderForm(fixture);
    expect(fixture.componentInstance.createFormReady()).toBe(true);

    await typeInto(fixture, 'dc:title', 'Reports');
    await typeInto(fixture, 'acme:region', 'EMEA');
    const expires = fixture.nativeElement.querySelector(
      'nxs-date-input[data-xpath="dc:expired"] input',
    ) as HTMLInputElement;
    expect(await typeKeystrokes(fixture, expires, TYPED_EXPIRY)).toEqual(TYPED_PREFIXES);

    mockImportService.createChildDocument.mockReturnValue(
      of({ ...folderDoc, uid: 'f-1', type: 'Folder', title: 'Reports' }),
    );
    fixture.componentInstance.createDocument();
    await fixture.whenStable();

    expect(mockImportService.createChildDocument).toHaveBeenCalledWith(
      PARENT_PATH,
      'Reports',
      'Folder',
      expect.objectContaining({
        'dc:title': 'Reports',
        'acme:region': 'EMEA',
        'dc:expired': '2027-12-31T00:00:00.000Z',
      }),
    );
    http.verify();
  });

  it('sends nothing while a Dublin Core field the create file makes required is blank', async () => {
    const fixture = await render();
    await openFolderForm(fixture, {
      version: 1,
      sections: [{ id: 'classify', fields: [{ field: 'dc:nature', required: true }] }],
    });
    expect(
      fixture.nativeElement
        .querySelector('nxs-metadata-editor')
        ?.getAttribute('data-layout-source'),
    ).toBe('contributed');
    await typeInto(fixture, 'dc:title', 'Reports');

    fixture.componentInstance.createDocument();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(mockImportService.createChildDocument).not.toHaveBeenCalled();
    expect(
      fixture.nativeElement.querySelector('[data-xpath="dc:nature"] mat-error')?.textContent,
    ).toContain('Required');
  });

  it('sends nothing while a required field of the type is blank, and says so on that field', async () => {
    const fixture = await render();
    await openFolderForm(fixture);
    await typeInto(fixture, 'dc:title', 'Reports');

    fixture.componentInstance.createDocument();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(mockImportService.createChildDocument).not.toHaveBeenCalled();
    expect(
      fixture.nativeElement.querySelector('lib-document-layout-form mat-error')?.textContent,
    ).toContain('Region is required.');
  });

  it('keeps every partial entry on the import form', async () => {
    const fixture = await render();
    // A folder that takes File. Without this the folder context is whatever an earlier test left
    // the mock returning, and one that allows no type with a main file opens no properties step.
    fixture.componentInstance.creatableTypes.set([{ type: 'File', label: 'File' }]);
    fixture.componentInstance.uploads.stage([jpegFile('photo.png')]);
    fixture.componentInstance.startImportProperties();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector(
      'nxs-date-input[name="importExpires"] input',
    ) as HTMLInputElement;

    expect(await typeKeystrokes(fixture, input, TYPED_EXPIRY)).toEqual(TYPED_PREFIXES);
    expect(dayOf(fixture.componentInstance.expires)).toEqual([2027, 11, 31]);
  });
});
