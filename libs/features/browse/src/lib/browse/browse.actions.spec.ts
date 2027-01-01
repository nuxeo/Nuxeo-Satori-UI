import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';
import {
  ADMIN_ACCESS_CHECKS,
  BrowseContextService,
  BrowseService,
  CURRENT_USERNAME,
  DirectoryService,
  DocumentDetailService,
  DocumentImportService,
  PERMISSION_DENIED_KEY,
  SelectionService,
  type AuditEntry,
  type DirectoryEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { DocumentOpener, type ExportDialogData } from '@nuxeo/satori-platform/ui';

import { BrowseComponent } from './browse';
import {
  NxsToastService,
  NxsViewerLauncher,
  provideNxsViewerLauncher,
} from '@nuxeo/satori-platform/components';

/** A complete `NuxeoDocument`, so a fixture states only the fields its test is about. */
function doc(overrides: Partial<NuxeoDocument> & Pick<NuxeoDocument, 'uid'>): NuxeoDocument {
  return {
    title: 'Document',
    type: 'File',
    path: '/default-domain/workspaces/ws-1/document',
    lastModified: '2026-01-01T00:00:00.000Z',
    properties: {},
    ...overrides,
  };
}

/** A complete `AuditEntry`. */
function auditEntry(overrides: Partial<AuditEntry> & Pick<AuditEntry, 'id'>): AuditEntry {
  return {
    category: 'eventDocumentCategory',
    principalName: 'jdoe',
    comment: '',
    docLifeCycle: 'project',
    docPath: '/default-domain/workspaces/ws-1/document',
    docType: 'File',
    docUUID: 'doc-1',
    eventId: 'documentModified',
    repositoryId: 'default',
    eventDate: '2026-01-01T00:00:00.000Z',
    logDate: '2026-01-01T00:00:00.000Z',
    extended: {},
    ...overrides,
  };
}

function directoryEntry(id: string, label: string): DirectoryEntry {
  return {
    id,
    label,
    displayLabel: label,
    ordering: 0,
    obsolete: 0,
    directoryName: 'eventTypes',
  };
}

const folder = doc({
  uid: 'ws-1',
  title: 'Workspace',
  type: 'Workspace',
  path: '/default-domain/workspaces/ws-1',
  facets: ['Folderish'],
  contextParameters: { permissions: ['Read', 'Write', 'AddChildren', 'Remove'] },
});

const emptyAuditLog = {
  entries: [],
  totalSize: 0,
  currentPageSize: 0,
  currentPageIndex: 0,
  numberOfPages: 0,
};

type BrowseReturn<K extends keyof BrowseService> = ReturnType<BrowseService[K]>;
type DetailReturn<K extends keyof DocumentDetailService> = ReturnType<DocumentDetailService[K]>;
type DirectoryReturn<K extends keyof DirectoryService> = ReturnType<DirectoryService[K]>;

const browse = {
  // The page's folder tree reads the repository; it stays loading, which no spec here looks at.
  getNavTreeBootstrap: vi.fn(() => EMPTY),
  getByPath: vi.fn((): BrowseReturn<'getByPath'> => EMPTY),
  getBrowseFolderContents: vi.fn((): BrowseReturn<'getBrowseFolderContents'> => EMPTY),
  // Default EMPTY: the folder scan never resolves, so the toolbar filters fall back to the
  // loaded page exactly as they did before cross-folder filtering existed. A spec that wants the
  // whole-folder behaviour overrides this with its own `of({ entries, truncated })`.
  getBrowseFolderTypes: vi.fn((): BrowseReturn<'getBrowseFolderTypes'> => EMPTY),
  getFolderContext: vi.fn((): BrowseReturn<'getFolderContext'> => EMPTY),
  getChildren: vi.fn((): BrowseReturn<'getChildren'> => EMPTY),
  hasChildCollections: vi.fn((): BrowseReturn<'hasChildCollections'> => of(false)),
  getTrashedChildren: vi.fn((): BrowseReturn<'getTrashedChildren'> => EMPTY),
  restoreDocument: vi.fn((): BrowseReturn<'restoreDocument'> => EMPTY),
  startCsvExport: vi.fn((): BrowseReturn<'startCsvExport'> => EMPTY),
  pollAndDownloadCsv: vi.fn((): BrowseReturn<'pollAndDownloadCsv'> => EMPTY),
};

const detail = {
  getFullDocument: vi.fn((): DetailReturn<'getFullDocument'> => EMPTY),
  getDocumentPermissions: vi.fn((): DetailReturn<'getDocumentPermissions'> => EMPTY),
  fetchThumbnail: vi.fn((): DetailReturn<'fetchThumbnail'> => EMPTY),
  getAuditLog: vi.fn((): DetailReturn<'getAuditLog'> => of(emptyAuditLog)),
  trashDocument: vi.fn((): DetailReturn<'trashDocument'> => EMPTY),
  exportZip: vi.fn((): DetailReturn<'exportZip'> => EMPTY),
  exportXml: vi.fn((): DetailReturn<'exportXml'> => EMPTY),
  fetchPdfRendition: vi.fn((): DetailReturn<'fetchPdfRendition'> => EMPTY),
  subscribe: vi.fn((): DetailReturn<'subscribe'> => EMPTY),
  unsubscribe: vi.fn((): DetailReturn<'unsubscribe'> => EMPTY),
};

const directory = {
  getEventTypes: vi.fn((): DirectoryReturn<'getEventTypes'> => of([])),
  getEventCategories: vi.fn((): DirectoryReturn<'getEventCategories'> => of([])),
};

const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });

/**
 * Every action the browse toolbar, side panel and tabs can start, in both its
 * success and its failure branch.
 *
 * Shallow-rendered like `browse.spec.ts` — the template is stubbed — because what
 * is under test here is the orchestration and the resulting signal state, not the
 * markup. `browse.listing.spec.ts` covers the rendered surface.
 */
describe('BrowseComponent — actions', () => {
  let component: BrowseComponent;
  let fixture: ComponentFixture<BrowseComponent>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let dialogOpen: ReturnType<typeof vi.fn>;
  let anchorClicks: { href: string; download: string }[];
  let originalAnchorClick: () => void;
  let originalCreate: typeof URL.createObjectURL;
  let originalRevoke: typeof URL.revokeObjectURL;
  let revoked: string[];

  beforeEach(async () => {
    vi.clearAllMocks();
    toast = { show: vi.fn(), error: vi.fn() };
    TestBed.overrideProvider(NxsToastService, { useValue: toast });
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    // `vi.clearAllMocks()` clears recorded calls but keeps implementations, and the
    // component issues its first folder request from the constructor — so without
    // this reset each test inherits the previous test's listing.
    browse.getBrowseFolderContents.mockReturnValue(EMPTY);
    browse.getFolderContext.mockReturnValue(EMPTY);
    browse.getByPath.mockReturnValue(EMPTY);
    browse.startCsvExport.mockReturnValue(EMPTY);
    browse.pollAndDownloadCsv.mockReturnValue(EMPTY);
    browse.getTrashedChildren.mockReturnValue(EMPTY);
    browse.restoreDocument.mockReturnValue(EMPTY);
    browse.hasChildCollections.mockReturnValue(of(false));
    detail.exportZip.mockReturnValue(EMPTY);
    detail.exportXml.mockReturnValue(EMPTY);
    detail.fetchThumbnail.mockReturnValue(EMPTY);
    detail.subscribe.mockReturnValue(EMPTY);
    detail.unsubscribe.mockReturnValue(EMPTY);
    detail.getAuditLog.mockReturnValue(of(emptyAuditLog));
    directory.getEventTypes.mockReturnValue(of([]));
    directory.getEventCategories.mockReturnValue(of([]));

    anchorClicks = [];
    originalAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      anchorClicks.push({ href: this.href, download: this.download });
    };
    revoked = [];
    originalCreate = URL.createObjectURL;
    originalRevoke = URL.revokeObjectURL;
    let counter = 0;
    URL.createObjectURL = vi.fn(() => `blob:mock/${counter++}`);
    URL.revokeObjectURL = vi.fn((url: string) => revoked.push(url));

    manifest.set({ extensionLayers: [] });
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), testTranslateModule(), BrowseComponent],
      providers: [
        provideNxsViewerLauncher(),
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        { provide: BrowseService, useValue: browse },
        { provide: DocumentImportService, useValue: { importFiles: () => EMPTY } },
        { provide: DocumentDetailService, useValue: detail },
        { provide: DirectoryService, useValue: directory },
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
        {
          provide: ADMIN_ACCESS_CHECKS,
          useValue: {
            isAdministrator: () => false,
            isPowerUser: () => false,
            hasAdministrationAccess: () => false,
          },
        },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: AppConfigService, useValue: { manifest } },
      ],
    })
      .overrideComponent(BrowseComponent, { set: { imports: [], template: '<div></div>' } })
      .compileComponents();

    fixture = TestBed.createComponent(BrowseComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    HTMLAnchorElement.prototype.click = originalAnchorClick;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  /** The data object the component handed to `MatDialog.open` for a given call. */
  function dialogData<T>(call = 0): T {
    return (dialogOpen.mock.calls[call][1] as { data: T }).data;
  }

  // ── CSV export ──

  it('exportCsv downloads the polled blob and clears the exporting flag', () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Q3 Workspace' }));
    browse.startCsvExport.mockReturnValue(of('cmd-1'));
    browse.pollAndDownloadCsv.mockReturnValue(of(new Blob(['a,b'], { type: 'text/csv' })));

    component.exportCsv();

    expect(browse.startCsvExport).toHaveBeenCalledWith('ws-1');
    expect(browse.pollAndDownloadCsv).toHaveBeenCalledWith('cmd-1');
    expect(anchorClicks).toEqual([{ href: 'blob:mock/0', download: 'Q3 Workspace.csv' }]);
    expect(revoked).toEqual(['blob:mock/0']);
    expect(component.csvExporting()).toBe(false);
    expect(toast.show).toHaveBeenCalledWith('CSV exported successfully');
  });

  it('exportCsv clears the exporting flag when the bulk action fails, so the user can retry', () => {
    component.currentDoc.set(doc({ uid: 'ws-1' }));
    browse.startCsvExport.mockReturnValue(throwError(() => ({ status: 500 })));

    component.exportCsv();

    expect(component.csvExporting()).toBe(false);
    expect(anchorClicks).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('CSV export failed.');
  });

  it('exportCsv clears the exporting flag when polling for the result fails', () => {
    component.currentDoc.set(doc({ uid: 'ws-1' }));
    browse.startCsvExport.mockReturnValue(of('cmd-1'));
    browse.pollAndDownloadCsv.mockReturnValue(throwError(() => ({ status: 504 })));

    component.exportCsv();

    expect(component.csvExporting()).toBe(false);
    expect(toast.error).toHaveBeenCalledWith('CSV export failed.');
  });

  it('exportCsv does nothing without a browsed document', () => {
    component.exportCsv();

    expect(browse.startCsvExport).not.toHaveBeenCalled();
    expect(component.csvExporting()).toBe(false);
  });

  it('exportCsv ignores a second press while an export is already running', () => {
    component.currentDoc.set(doc({ uid: 'ws-1' }));
    browse.startCsvExport.mockReturnValue(new Subject<never>());

    component.exportCsv();
    component.exportCsv();

    expect(component.csvExporting()).toBe(true);
    expect(browse.startCsvExport).toHaveBeenCalledTimes(1);
  });

  // ── ZIP download ──

  it('downloadAll saves the export under the document title', () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Contracts' }));
    detail.exportZip.mockReturnValue(of(new Blob(['zip'])));

    component.downloadAll();

    expect(detail.exportZip).toHaveBeenCalledWith('ws-1', 'Contracts.zip');
    expect(anchorClicks).toEqual([{ href: 'blob:mock/0', download: 'Contracts.zip' }]);
    expect(revoked).toEqual(['blob:mock/0']);
  });

  it('downloadAll reports a failed export instead of saving an empty file', () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Contracts' }));
    detail.exportZip.mockReturnValue(throwError(() => ({ status: 500 })));

    component.downloadAll();

    expect(anchorClicks).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('Download failed.');
  });

  it('downloadAll does nothing without a browsed document', () => {
    component.downloadAll();

    expect(detail.exportZip).not.toHaveBeenCalled();
  });

  // ── Share / export dialogs ──

  it('openShareDialog passes the document title and the current location', () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Contracts' }));

    component.openShareDialog();

    expect(dialogData<{ title: string; url: string }>().title).toBe('Contracts');
    expect(dialogData<{ title: string; url: string }>().url).toBe(window.location.href);
  });

  it('openShareDialog does nothing without a browsed document', () => {
    component.openShareDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('openExportDialog gives the dialog the document, and each format reads from its own service call', async () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Contracts' }));
    detail.exportZip.mockReturnValue(of(new Blob(['zip'])));
    detail.exportXml.mockReturnValue(of(new Blob(['<xml/>'])));
    detail.fetchThumbnail.mockReturnValue(of(new Blob(['png'])));
    detail.fetchPdfRendition.mockReturnValue(of(new Blob(['pdf'])));

    component.openExportDialog();
    const data = dialogData<ExportDialogData>();

    expect(data.targets).toEqual([{ uid: 'ws-1', title: 'Contracts' }]);
    expect(data.renditions).toBe(true);
    const names = async (type: 'zip' | 'xml' | 'thumbnail' | 'pdf'): Promise<string[]> =>
      (await firstValueFrom(data.exportFn(type))).map((file) => file.filename);
    expect(await names('zip')).toEqual(['Contracts.zip']);
    expect(await names('xml')).toEqual(['Contracts.xml']);
    expect(await names('thumbnail')).toEqual(['Contracts.png']);
    expect(await names('pdf')).toEqual(['Contracts.pdf']);
    expect(detail.exportZip).toHaveBeenCalledWith('ws-1', 'Contracts.zip');
    expect(detail.fetchPdfRendition).toHaveBeenCalledWith('ws-1');
  });

  it('openExportDialog offers no renditions for a folder', () => {
    component.currentDoc.set(doc({ uid: 'ws-1', title: 'Contracts', type: 'Folder' }));

    component.openExportDialog();

    expect(dialogData<ExportDialogData>().renditions).toBe(false);
  });

  it('exports several selected rows as a set, and says what is being exported', () => {
    const selection = TestBed.inject(SelectionService);
    selection.selectAll(['a', 'b'], { a: 'A', b: 'B' });
    dialogOpen.mockReturnValue({ afterClosed: () => of({ formats: ['zip'] }) });

    (component as unknown as { exportTargets(): void }).exportTargets();

    const data = dialogData<ExportDialogData>();
    expect(data.targets.map((t) => t.uid)).toEqual(['a', 'b']);
    expect(data.renditions).toBe(false);
    expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Exporting 2 items as ZIP'));
  });

  it('exports nothing when no row is selected and nothing is browsed', () => {
    (component as unknown as { exportTargets(): void }).exportTargets();

    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('openExportDialog does nothing without a browsed document', () => {
    component.openExportDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('openDriveDialog falls back to the repository root when nothing is browsed', () => {
    component.openDriveDialog();

    expect(dialogData<{ folderPath: string }>()).toEqual({ folderPath: '/' });
  });

  it('openDriveDialog opens Drive on the browsed folder', () => {
    component.currentDoc.set(folder);

    component.openDriveDialog();

    expect(dialogData<{ folderPath: string }>()).toEqual({
      folderPath: '/default-domain/workspaces/ws-1',
    });
  });

  // ── Notifications ──

  it('toggleNotify subscribes and announces the subscription', () => {
    component.currentDoc.set(folder);
    detail.subscribe.mockReturnValue(of(folder));
    const refreshed = doc({ ...folder, contextParameters: { subscribedNotifications: ['Any'] } });
    browse.getByPath.mockReturnValue(of(refreshed));

    component.toggleNotify();

    expect(detail.subscribe).toHaveBeenCalledWith('ws-1');
    expect(detail.unsubscribe).not.toHaveBeenCalled();
    expect(component.isSubscribed()).toBe(true);
    expect(toast.show).toHaveBeenCalledWith('Subscribed to notifications');
  });

  it('toggleNotify unsubscribes an already-subscribed folder and announces that', () => {
    component.currentDoc.set(
      doc({ ...folder, contextParameters: { subscribedNotifications: ['Modification'] } }),
    );
    detail.unsubscribe.mockReturnValue(of(folder));
    browse.getByPath.mockReturnValue(of(folder));

    component.toggleNotify();

    expect(detail.unsubscribe).toHaveBeenCalledWith('ws-1');
    expect(detail.subscribe).not.toHaveBeenCalled();
    expect(component.isSubscribed()).toBeFalsy();
    expect(toast.show).toHaveBeenCalledWith('Unsubscribed');
  });

  it('toggleNotify leaves the subscription state untouched when the call fails', () => {
    component.currentDoc.set(folder);
    detail.subscribe.mockReturnValue(throwError(() => ({ status: 500 })));

    component.toggleNotify();

    expect(browse.getByPath).not.toHaveBeenCalled();
    expect(component.isSubscribed()).toBeFalsy();
    expect(toast.error).toHaveBeenCalledWith('Failed to update notifications');
  });

  it('toggleNotify does nothing without a browsed document', () => {
    component.toggleNotify();

    expect(detail.subscribe).not.toHaveBeenCalled();
    expect(detail.unsubscribe).not.toHaveBeenCalled();
  });

  // ── Create / import ──

  it('openCreateImportDialog refuses a non-folderish document with guidance', () => {
    component.currentDoc.set(doc({ uid: 'file-1', type: 'File', facets: [] }));

    component.openCreateImportDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('Open a folder to create or import content.');
  });

  it('openCreateImportDialog refuses a folder the user cannot add children to', () => {
    component.currentDoc.set(
      doc({ ...folder, contextParameters: { permissions: ['Read'] }, facets: ['Folderish'] }),
    );

    component.openCreateImportDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('openCreateImportDialog redirects the user out of a Domain container', () => {
    component.currentDoc.set(
      doc({
        uid: 'dom-1',
        type: 'Domain',
        path: '/default-domain',
        facets: ['Folderish'],
        contextParameters: { permissions: ['AddChildren'] },
      }),
    );

    component.openCreateImportDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith(
      'Open Sections, Templates, or Workspaces, then create content inside those folders.',
      { duration: 6000 },
    );
  });

  it('openCreateImportDialog navigates to a freshly created document', () => {
    component.currentDoc.set(folder);
    dialogOpen.mockReturnValue({
      afterClosed: () => of({ navigateToUrl: '/doc/new-1', freshNote: true }),
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    const treeRefresh = vi.spyOn(TestBed.inject(BrowseContextService), 'requestTreeRefresh');

    component.openCreateImportDialog();

    expect(treeRefresh).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/doc', 'new-1'], {
      queryParams: { fresh: '1' },
      state: { freshBlobDocument: true, freshNote: true },
    });
  });

  it('openCreateImportDialog follows a non-document url the dialog returns', () => {
    component.currentDoc.set(folder);
    dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUrl: '/collections/col-1' }) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    component.openCreateImportDialog();

    expect(navigate).toHaveBeenCalledWith('/collections/col-1');
  });

  it('openCreateImportDialog browses to a newly created folder path', () => {
    component.currentDoc.set(folder);
    dialogOpen.mockReturnValue({
      afterClosed: () => of({ navigateToPath: '/default-domain/workspaces/new-folder/' }),
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    component.openCreateImportDialog();

    expect(navigate).toHaveBeenCalledWith('/browse/default-domain/workspaces/new-folder');
  });

  describe('after an upload', () => {
    const uploaded = doc({
      uid: 'new-2',
      title: 'report.pdf',
      type: 'File',
      path: `${folder.path}/report.pdf`,
      properties: { 'file:content': { name: 'report.pdf', 'mime-type': 'application/pdf' } },
    });
    const sibling = doc({
      uid: 'old-1',
      title: 'notes.pdf',
      type: 'File',
      path: `${folder.path}/notes.pdf`,
      properties: { 'file:content': { name: 'notes.pdf', 'mime-type': 'application/pdf' } },
    });

    /** The folder as it reads once the upload is in it. */
    function listed(...entries: NuxeoDocument[]): void {
      component.currentDoc.set(folder);
      browse.getFolderContext.mockReturnValue(of(folder));
      browse.getBrowseFolderContents.mockReturnValue(
        of({ folder, entries, totalSize: entries.length }),
      );
    }

    it('opens an imported file in the full-screen viewer, among the folder it went into', () => {
      listed(sibling, uploaded);
      dialogOpen.mockReturnValue({
        afterClosed: () => of({ refreshed: true, navigateToUid: 'new-2' }),
      });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      component.openCreateImportDialog();

      const session = TestBed.inject(NxsViewerLauncher).session();
      expect(session?.files.map((f) => (f as NuxeoDocument).uid)).toEqual(['old-1', 'new-2']);
      expect(session?.index).toBe(1);
      expect(navigate).not.toHaveBeenCalled();
      expect(navigateByUrl).not.toHaveBeenCalled();
    });

    it('opens a file created with New in the viewer too', () => {
      listed(uploaded);
      dialogOpen.mockReturnValue({
        afterClosed: () =>
          of({ refreshed: true, navigateToUrl: '/doc/new-2', navigateToUid: 'new-2' }),
      });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      component.openCreateImportDialog();

      expect(TestBed.inject(NxsViewerLauncher).session()?.files).toHaveLength(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('opens a created document with nothing to view on its page, as a fresh one', () => {
      const empty = doc({
        uid: 'new-3',
        title: 'Empty',
        type: 'File',
        path: `${folder.path}/empty`,
        properties: { 'file:content': null },
      });
      listed(empty);
      dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUid: 'new-3' }) });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      component.openCreateImportDialog();

      expect(TestBed.inject(NxsViewerLauncher).session()).toBeNull();
      expect(navigate).toHaveBeenCalledWith(['/doc', 'new-3'], {
        queryParams: { fresh: '1' },
        state: { freshBlobDocument: true, freshNote: false },
      });
    });

    it('goes to the document page when the folder could not be read again', () => {
      component.currentDoc.set(folder);
      browse.getFolderContext.mockReturnValue(of(folder));
      browse.getBrowseFolderContents.mockReturnValue(throwError(() => ({ status: 500 })));
      dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUid: 'new-2' }) });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      component.openCreateImportDialog();

      expect(navigate).toHaveBeenCalledWith(['/doc', 'new-2'], {
        queryParams: { fresh: '1' },
        state: { freshBlobDocument: true, freshNote: false },
      });
    });

    it('drops the open when another file was opened while the folder was read again', () => {
      component.currentDoc.set(folder);
      browse.getFolderContext.mockReturnValue(of(folder));
      const reload = new Subject<{
        folder: NuxeoDocument;
        entries: NuxeoDocument[];
        totalSize: number;
      }>();
      browse.getBrowseFolderContents.mockReturnValue(reload);
      dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUid: 'new-2' }) });
      const launcher = TestBed.inject(NxsViewerLauncher);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      component.openCreateImportDialog();
      // A clipboard file opened, and closed again, before the listing answered.
      launcher.open({ visibleFiles: [sibling], file: sibling });
      launcher.close();
      reload.next({ folder, entries: [sibling, uploaded], totalSize: 2 });

      expect(launcher.session()).toBeNull();
      expect(launcher.openings).toBe(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('drops the page fallback too when another file was opened before the folder failed', () => {
      component.currentDoc.set(folder);
      browse.getFolderContext.mockReturnValue(of(folder));
      const reload = new Subject<never>();
      browse.getBrowseFolderContents.mockReturnValue(reload);
      dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUid: 'new-2' }) });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      component.openCreateImportDialog();
      TestBed.inject(NxsViewerLauncher).open({ visibleFiles: [sibling], file: sibling });
      reload.error({ status: 500 });

      expect(navigate).not.toHaveBeenCalled();
    });

    it('opens a file imported into another folder on its own, not among this folder', () => {
      listed(sibling);
      const open = vi.spyOn(TestBed.inject(DocumentOpener), 'open');
      dialogOpen.mockReturnValue({
        afterClosed: () =>
          of({ refreshed: true, path: '/default-domain/workspaces/other', navigateToUid: 'new-2' }),
      });

      component.openCreateImportDialog();

      expect(open).toHaveBeenCalledWith({ uid: 'new-2' });
      expect(TestBed.inject(NxsViewerLauncher).session()).toBeNull();
    });

    it('opens a file the listing does not show (another page, a filter) through the opener', () => {
      listed(sibling);
      const open = vi.spyOn(TestBed.inject(DocumentOpener), 'open');
      dialogOpen.mockReturnValue({ afterClosed: () => of({ navigateToUid: 'new-2' }) });

      component.openCreateImportDialog();

      expect(open).toHaveBeenCalledWith({ uid: 'new-2' }, expect.objectContaining({}));
    });
  });

  it('openCreateImportDialog only reloads the listing when the dialog just refreshed', () => {
    component.currentDoc.set(folder);
    dialogOpen.mockReturnValue({ afterClosed: () => of({ refreshed: true }) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const load = vi.spyOn(component, 'loadContent');

    component.openCreateImportDialog();

    expect(load).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('openCreateImportDialog does nothing when the dialog is dismissed', () => {
    component.currentDoc.set(folder);
    dialogOpen.mockReturnValue({ afterClosed: () => of(undefined) });
    const load = vi.spyOn(component, 'loadContent');
    const treeRefresh = vi.spyOn(TestBed.inject(BrowseContextService), 'requestTreeRefresh');

    component.openCreateImportDialog();

    expect(load).not.toHaveBeenCalled();
    expect(treeRefresh).not.toHaveBeenCalled();
  });

  it('openCreateImportDialog does nothing without a browsed document', () => {
    component.openCreateImportDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('Open a folder to create or import content.');
  });

  // ── Metadata edit ──

  it('editEntry on the folder open follows the document to its new path after a rename', () => {
    component.currentDoc.set(folder);
    const renamed = doc({
      ...folder,
      title: 'Renamed',
      path: '/default-domain/workspaces/renamed',
    });
    dialogOpen.mockReturnValue({ afterClosed: () => of(renamed) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const load = vi.spyOn(component, 'loadContent');

    component.editEntry(component.currentDoc()!);

    expect(navigate).toHaveBeenCalledWith('/browse/default-domain/workspaces/renamed');
    expect(TestBed.inject(BrowseContextService).contextPath()).toBe(
      '/default-domain/workspaces/renamed',
    );
    expect(load).not.toHaveBeenCalled();
  });

  it('editEntry on the folder open reloads in place when only the metadata changed', () => {
    component.currentDoc.set(folder);
    const updated = doc({ ...folder, properties: { 'dc:description': 'Updated' } });
    dialogOpen.mockReturnValue({ afterClosed: () => of(updated) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const load = vi.spyOn(component, 'loadContent');

    component.editEntry(component.currentDoc()!);

    expect(navigate).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalled();
    expect(component.currentDoc()?.properties['dc:description']).toBe('Updated');
  });

  it('editEntry on the folder open seeds the dialog from the current Dublin Core values', () => {
    component.currentDoc.set(
      doc({
        ...folder,
        properties: {
          'dc:description': 'A workspace',
          'dc:nature': 'contract',
          'dc:subjects': ['legal'],
          'dc:coverage': 'europe',
          'dc:expired': '2027-01-01T00:00:00.000Z',
        },
      }),
    );

    component.editEntry(component.currentDoc()!);

    expect(dialogData()).toEqual({
      uid: 'ws-1',
      title: 'Workspace',
      description: 'A workspace',
      nature: 'contract',
      subjects: ['legal'],
      coverage: 'europe',
      expires: '2027-01-01T00:00:00.000Z',
    });
  });

  it('editEntry on the folder open refuses a document the user cannot write', () => {
    component.currentDoc.set(doc({ ...folder, contextParameters: { permissions: ['Read'] } }));

    component.editEntry(component.currentDoc()!);

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('editEntry on a row other than the folder open reloads the listing, not the address', () => {
    component.currentDoc.set(folder);
    const row = doc({
      uid: 'c-1',
      title: 'Row',
      path: '/default-domain/workspaces/ws/row',
      contextParameters: { permissions: ['Read', 'Write'] },
    });
    dialogOpen.mockReturnValue({ afterClosed: () => of({ ...row, title: 'Row renamed' }) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const tree = vi.spyOn(TestBed.inject(BrowseContextService), 'requestTreeRefresh');

    component.editEntry(row);

    expect(dialogData()).toEqual(expect.objectContaining({ uid: 'c-1', title: 'Row' }));
    expect(navigate).not.toHaveBeenCalled();
    expect(tree).toHaveBeenCalled();
    expect(component.currentDoc()?.uid).toBe(folder.uid);
  });

  // ── Trash tab and restore ──

  it('loads trashed children when the Trash tab is opened, and only once', () => {
    component.currentDoc.set(folder);
    const trashed = doc({ uid: 'del-1', title: 'Deleted.txt' });
    browse.getTrashedChildren.mockReturnValue(
      of({ ...emptyAuditLog, entries: [trashed], totalSize: 1 }),
    );

    component.onTabChange(3);
    component.onTabChange(0);
    component.onTabChange(3);

    expect(browse.getTrashedChildren).toHaveBeenCalledTimes(1);
    expect(browse.getTrashedChildren).toHaveBeenCalledWith('ws-1', 50);
    expect(component.trashedDocs().map((d) => d.uid)).toEqual(['del-1']);
    expect(component.trashLoading()).toBe(false);
  });

  it('clears the trash loading flag when the trash query fails', () => {
    component.currentDoc.set(folder);
    browse.getTrashedChildren.mockReturnValue(throwError(() => ({ status: 500 })));

    component.onTabChange(3);

    expect(component.trashLoading()).toBe(false);
    expect(component.trashedDocs()).toEqual([]);
  });

  it('does not query the trash without a browsed document', () => {
    component.onTabChange(3);

    expect(browse.getTrashedChildren).not.toHaveBeenCalled();
    expect(component.trashLoading()).toBe(false);
  });

  it('restoreDocument reloads both the trash list and the folder listing', () => {
    component.currentDoc.set(folder);
    browse.restoreDocument.mockReturnValue(of(folder));
    browse.getTrashedChildren.mockReturnValue(of({ ...emptyAuditLog, entries: [] }));
    const load = vi.spyOn(component, 'loadContent');

    component.restoreDocument(doc({ uid: 'del-1', title: 'Deleted.txt' }));

    expect(browse.restoreDocument).toHaveBeenCalledWith('del-1');
    expect(browse.getTrashedChildren).toHaveBeenCalled();
    expect(load).toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('"Deleted.txt" restored');
  });

  it('restoreDocument leaves the listing alone when the untrash operation fails', () => {
    component.currentDoc.set(folder);
    browse.restoreDocument.mockReturnValue(throwError(() => ({ status: 403 })));
    const load = vi.spyOn(component, 'loadContent');

    component.restoreDocument(doc({ uid: 'del-1', title: 'Deleted.txt' }));

    expect(load).not.toHaveBeenCalled();
    expect(browse.getTrashedChildren).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to restore document.');
  });

  // ── Tags ──

  it('applies the tag editor response without reloading the document', () => {
    component.currentDoc.set(folder);
    component.onTagsChange(folder.uid, ['legal', 'urgent']);
    expect(component.tags()).toEqual(['legal', 'urgent']);
    expect(component.currentDoc()?.title).toBe(folder.title);
    expect(browse.getByPath).not.toHaveBeenCalled();
  });

  it('ignores a tag editor response after navigating to another document', () => {
    component.currentDoc.set(folder);
    component.onTagsChange('previous-folder', ['stale']);
    expect(component.currentDoc()).toBe(folder);
    expect(component.tags()).toEqual([]);
  });

  it('does not recreate a document when tags arrive after it was cleared', () => {
    component.onTagsChange(folder.uid, ['stale']);
    expect(component.currentDoc()).toBeNull();
  });

  it('allows tag editing only for writable documents that are not versions or proxies', () => {
    component.currentDoc.set(folder);
    expect(component.canTag()).toBe(true);
    component.currentDoc.set({ ...folder, isVersion: true });
    expect(component.canTag()).toBe(false);
    component.currentDoc.set({ ...folder, isProxy: true });
    expect(component.canTag()).toBe(false);
    component.currentDoc.set({ ...folder, contextParameters: { permissions: ['Read'] } });
    expect(component.canTag()).toBe(false);
  });

  // ── Details side panel ──

  it('togglePanel opens and closes the details panel', () => {
    expect(component.panelOpen()).toBe(false);

    component.togglePanel();
    expect(component.panelOpen()).toBe(true);

    component.togglePanel();
    expect(component.panelOpen()).toBe(false);

    component.togglePanel();
    component.closePanel();
    expect(component.panelOpen()).toBe(false);
  });

  it('switchPanelSubTab records the chosen sub-tab', () => {
    component.switchPanelSubTab('tags');
    expect(component.panelSubTab()).toBe('tags');

    component.switchPanelSubTab('activity');
    expect(component.panelSubTab()).toBe('activity');
  });

  it('setViewMode switches between the list and card layouts', () => {
    expect(component.viewMode()).toBe('list');

    component.setViewMode('card');
    expect(component.viewMode()).toBe('card');

    component.setViewMode('list');
    expect(component.viewMode()).toBe('list');
  });

  // ── History tab ──

  it('loads audit entries and the event vocabularies when the History tab is opened', () => {
    component.currentDoc.set(folder);
    directory.getEventTypes.mockReturnValue(of([directoryEntry('documentModified', 'Modified')]));
    directory.getEventCategories.mockReturnValue(
      of([directoryEntry('eventDocumentCategory', 'Document')]),
    );
    detail.getAuditLog.mockReturnValue(
      of({ ...emptyAuditLog, entries: [auditEntry({ id: 1 })], resultsCount: 42 }),
    );

    component.onTabChange(2);

    expect(detail.getAuditLog).toHaveBeenCalledWith('ws-1', 10, 0);
    expect(component.auditEntries()).toHaveLength(1);
    expect(component.auditTotalSize()).toBe(42);
    expect(component.auditLoading()).toBe(false);
    expect(component.availableActions().map((a) => a.id)).toEqual(['documentModified']);
    expect(component.eventLabel('documentModified')).toBe('Modified');
    expect(component.categoryLabel('eventDocumentCategory')).toBe('Document');
  });

  it('falls back to the raw id when the vocabulary has no label for it', () => {
    expect(component.eventLabel('somethingUnmapped')).toBe('somethingUnmapped');
    expect(component.categoryLabel('unknownCategory')).toBe('unknownCategory');
  });

  it('activityLabel prefers the client reason recorded on the audit entry', () => {
    expect(
      component.activityLabel(auditEntry({ id: 1, extended: { clientReason: 'bulk-edit' } })),
    ).toBeTruthy();
  });

  it('reports an empty history for a document the user cannot read', () => {
    component.currentDoc.set(doc({ ...folder, contextParameters: { permissions: [] } }));

    component.onTabChange(2);

    expect(detail.getAuditLog).not.toHaveBeenCalled();
    expect(component.auditEntries()).toEqual([]);
    expect(component.auditTotalSize()).toBe(0);
    expect(component.auditLoading()).toBe(false);
  });

  it('clears the audit loading flag when the audit query fails', () => {
    component.currentDoc.set(folder);
    detail.getAuditLog.mockReturnValue(throwError(() => ({ status: 500 })));

    component.onTabChange(2);

    expect(component.auditLoading()).toBe(false);
    expect(component.auditEntries()).toEqual([]);
  });

  it('retries the audit query when the History tab is reopened after a failure', () => {
    component.currentDoc.set(folder);
    detail.getAuditLog
      .mockReturnValueOnce(throwError(() => ({ status: 500 })))
      .mockReturnValueOnce(of({ ...emptyAuditLog, entries: [auditEntry({ id: 1 })] }));

    component.onTabChange(2);
    component.onTabChange(0);
    component.onTabChange(2);

    expect(detail.getAuditLog).toHaveBeenCalledTimes(2);
    expect(component.auditEntries()).toHaveLength(1);
  });

  it('does not query the audit log without a browsed document', () => {
    component.loadAuditLog();

    expect(detail.getAuditLog).not.toHaveBeenCalled();
  });

  it('onAuditPageChange requests the chosen page from the server', () => {
    component.currentDoc.set(folder);
    detail.getAuditLog.mockReturnValue(of({ ...emptyAuditLog, entries: [auditEntry({ id: 2 })] }));

    component.onAuditPageSize(25);
    component.onAuditPageChange(2);

    expect(component.auditPageIndex()).toBe(2);
    expect(component.auditPageSize()).toBe(25);
    expect(detail.getAuditLog).toHaveBeenCalledWith('ws-1', 25, 2);
  });

  /**
   * Seen red on purpose by putting `sortActive` / `sortDirection` back as plain
   * fields: the first read memoised the ascending order and the descending
   * assertion received it unchanged. `filteredAuditEntries` is a `computed()`, so
   * anything it filters or sorts on has to be a signal.
   */
  it('onAuditSort reorders the audit rows in both directions without another server call', () => {
    component.auditEntries.set([
      auditEntry({ id: 1, principalName: 'zoe' }),
      auditEntry({ id: 2, principalName: 'adam' }),
    ]);

    component.onAuditSort({ active: 'principalName', direction: 'asc' });
    expect(component.filteredAuditEntries().map((e) => e.principalName)).toEqual(['adam', 'zoe']);

    component.onAuditSort({ active: 'principalName', direction: 'desc' });
    expect(component.filteredAuditEntries().map((e) => e.principalName)).toEqual(['zoe', 'adam']);

    component.onAuditSort({ active: 'principalName', direction: '' });
    expect(component.filteredAuditEntries().map((e) => e.principalName)).toEqual(['zoe', 'adam']);
    expect(detail.getAuditLog).not.toHaveBeenCalled();
  });

  it('filters the audit rows by username as the user types, without refetching', () => {
    component.auditEntries.set([
      auditEntry({ id: 1, principalName: 'zoe' }),
      auditEntry({ id: 2, principalName: 'adam' }),
    ]);
    component.sortDirection.set('');

    component.filterUsername.set('ZO');
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([1]);

    component.filterUsername.set('a');
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([2]);

    component.filterUsername.set('');
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([1, 2]);
    expect(detail.getAuditLog).not.toHaveBeenCalled();
  });

  it('filters the audit rows by action, category and date range', () => {
    component.sortDirection.set('');
    component.auditEntries.set([
      auditEntry({
        id: 1,
        eventId: 'documentCreated',
        category: 'eventDocumentCategory',
        eventDate: '2026-01-10T00:00:00.000Z',
      }),
      auditEntry({
        id: 2,
        eventId: 'documentModified',
        category: 'eventLifeCycleCategory',
        eventDate: '2026-03-10T00:00:00.000Z',
      }),
    ]);

    component.filterAction.set('documentModified');
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([2]);
    component.filterAction.set('');

    component.filterCategory.set('eventLifeCycleCategory');
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([2]);
    component.filterCategory.set('');

    component.filterDateFrom.set(new Date('2026-02-01T00:00:00.000Z'));
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([2]);

    component.filterDateFrom.set(null);
    component.filterDateTo.set(new Date('2026-01-10T00:00:00.000Z'));
    expect(component.filteredAuditEntries().map((e) => e.id)).toEqual([1]);
  });

  // ── Side-panel activity ──

  it('reports no recent activity for a folder the user cannot read', () => {
    component.currentDoc.set(doc({ ...folder, contextParameters: { permissions: [] } }));
    component.activityEntries.set([auditEntry({ id: 9 })]);

    browse.getBrowseFolderContents.mockReturnValue(
      of({
        folder: doc({ ...folder, contextParameters: { permissions: [] } }),
        entries: [],
        totalSize: 0,
      }),
    );
    browse.getFolderContext.mockReturnValue(of(folder));
    component.loadContent();

    expect(detail.getAuditLog).not.toHaveBeenCalled();
    expect(component.activityEntries()).toEqual([]);
    expect(component.activityLoading()).toBe(false);
  });

  it('clears the activity loading flag when the activity query fails', () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    detail.getAuditLog.mockReturnValue(throwError(() => ({ status: 500 })));

    component.loadContent();

    expect(component.activityLoading()).toBe(false);
    expect(component.activityEntries()).toEqual([]);
  });

  it('populates the activity panel from the audit log of the browsed folder', () => {
    browse.getBrowseFolderContents.mockReturnValue(of({ folder, entries: [], totalSize: 0 }));
    browse.getFolderContext.mockReturnValue(of(folder));
    detail.getAuditLog.mockReturnValue(of({ ...emptyAuditLog, entries: [auditEntry({ id: 7 })] }));

    component.loadContent();

    expect(detail.getAuditLog).toHaveBeenCalledWith('ws-1', 5, 0);
    expect(component.activityEntries().map((e) => e.id)).toEqual([7]);
    expect(component.activityLoading()).toBe(false);
  });

  // ── Breadcrumbs ──

  it('breadcrumbs link every ancestor and leave the current folder unlinked', () => {
    component.currentDoc.set(
      doc({
        uid: 'ws-1',
        title: 'My Workspace',
        path: '/default-domain/workspaces/ws-1',
        contextParameters: {
          breadcrumb: {
            entries: [
              doc({ uid: 'dom', title: 'Domain', type: 'Domain', path: '/default-domain' }),
              doc({
                uid: 'wsr',
                title: 'Workspaces',
                type: 'WorkspaceRoot',
                path: '/default-domain/workspaces',
              }),
              doc({ uid: 'ws-1', title: 'My Workspace', path: '/default-domain/workspaces/ws-1' }),
            ],
          },
        },
      }),
    );

    // Router links: a crumb navigates in the app, and the router's NavigationEnd moves the tree.
    expect(component.breadcrumbs()).toEqual([
      { label: 'Repository', routerLink: '/browse' },
      { label: 'Domain', routerLink: '/browse/default-domain' },
      { label: 'Workspaces', routerLink: '/browse/default-domain/workspaces' },
      { label: 'My Workspace' },
    ]);
    expect(component.breadcrumbsId).toBe('nxs.primitives.breadcrumbs');
  });

  it('falls back to path segments for a folder fetched without the breadcrumb enricher', () => {
    component.currentDoc.set(
      doc({ uid: 'ws-1', title: 'My Workspace', path: '/default-domain/workspaces/ws-1' }),
    );

    // Not the defect this replaced, which showed segments even when titles were available: with no
    // enricher the segment is all there is, and a blank crumb would be worse.
    expect(component.breadcrumbs()).toEqual([
      { label: 'Repository', routerLink: '/browse' },
      { label: 'default-domain', routerLink: '/browse/default-domain' },
      { label: 'workspaces', routerLink: '/browse/default-domain/workspaces' },
      { label: 'My Workspace' },
    ]);
  });

  it('falls back per crumb when an enricher entry carries no title', () => {
    component.currentDoc.set(
      doc({
        uid: 'ws-1',
        title: 'My Workspace',
        path: '/default-domain/workspaces/ws-1',
        contextParameters: {
          breadcrumb: {
            entries: [
              doc({ uid: 'dom', title: '', type: 'Domain', path: '/default-domain' }),
              doc({
                uid: 'wsr',
                title: 'Workspaces',
                type: 'WorkspaceRoot',
                path: '/default-domain/workspaces',
              }),
            ],
          },
        },
      }),
    );

    expect(component.breadcrumbs().map((c) => c.label)).toEqual([
      'Repository',
      'default-domain',
      'Workspaces',
      'My Workspace',
    ]);
  });

  it('keeps the repository root as a single first crumb, labelled from browse.tree.root', () => {
    component.currentDoc.set(
      doc({
        uid: 'dom',
        title: 'Domain',
        type: 'Domain',
        path: '/default-domain',
        // Web UI's `_title()` labels a Root entry `browse.root`; the trail's own first crumb is
        // that label, so a root the enricher happens to send must not become a crumb of its own.
        contextParameters: {
          breadcrumb: {
            entries: [
              doc({ uid: 'repo-root', title: 'Repository', type: 'Root', path: '/' }),
              doc({ uid: 'dom', title: 'Domain', type: 'Domain', path: '/default-domain' }),
            ],
          },
        },
      }),
    );

    expect(component.breadcrumbs()).toEqual([
      { label: 'Repository', routerLink: '/browse' },
      { label: 'Domain' },
    ]);
  });

  // ── Context menu handlers ──

  it('runs the registered handler behind each packaged context-menu id', () => {
    component.currentDoc.set(folder);
    detail.subscribe.mockReturnValue(of(folder));
    browse.getByPath.mockReturnValue(of(folder));
    const registry = TestBed.inject(ExtensionActionRegistry);
    const context = TestBed.inject(ExtensionRuleContextService).context();
    const descriptor = (id: string): ExtensionActionDescriptor => ({ id, label: id });

    expect(registry.execute(descriptor('app.contextMenu.share'), context)).toBe(true);
    expect(dialogOpen).toHaveBeenCalledTimes(1);

    expect(registry.execute(descriptor('app.contextMenu.export'), context)).toBe(true);
    expect(dialogOpen).toHaveBeenCalledTimes(2);

    expect(registry.execute(descriptor('app.contextMenu.subscribe'), context)).toBe(true);
    expect(detail.subscribe).toHaveBeenCalledWith('ws-1');

    expect(registry.execute(descriptor('app.contextMenu.unsubscribe'), context)).toBe(true);
    expect(detail.subscribe).toHaveBeenCalledTimes(2);
  });

  it('withdraws its context-menu handlers when destroyed, so nothing runs against dead state', () => {
    const registry = TestBed.inject(ExtensionActionRegistry);
    expect(registry.has('app.contextMenu.share')).toBe(true);

    fixture.destroy();

    expect(registry.has('app.contextMenu.share')).toBe(false);
    expect(registry.has('app.contextMenu.export')).toBe(false);
    expect(TestBed.inject(ExtensionRuleContextService).flags()).toEqual({});
  });

  it('keeps a customer handler for a packaged context-menu id when destroyed', () => {
    const registry = TestBed.inject(ExtensionActionRegistry);
    const context = TestBed.inject(ExtensionRuleContextService).context();
    const customerRuns: string[] = [];
    registry.register({ 'app.contextMenu.share': { execute: () => customerRuns.push('acme') } });

    fixture.destroy();

    // Ours goes; theirs stays. Withdrawing by id alone deletes both.
    expect(registry.execute({ id: 'app.contextMenu.share', label: 'Share' }, context)).toBe(true);
    expect(customerRuns).toEqual(['acme']);
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('publishes the folder subscription state so the Notify Me rule can read it', () => {
    const ruleContext = TestBed.inject(ExtensionRuleContextService);
    component.currentDoc.set(
      doc({ ...folder, contextParameters: { subscribedNotifications: ['Modification'] } }),
    );
    fixture.detectChanges();

    expect(ruleContext.flags()).toEqual({ subscribed: true });

    component.currentDoc.set(folder);
    fixture.detectChanges();

    expect(ruleContext.flags()).toEqual({ subscribed: false });
  });

  it('runContextMenuAction is inert for an id with no registered handler', () => {
    const unknown: ExtensionActionDescriptor = { id: 'acme.contextMenu.escalate', label: 'X' };

    expect(() => component.runContextMenuAction(unknown)).not.toThrow();
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('isContextMenuActionEnabled offers an unruled action and follows the flag for a ruled one', () => {
    const ruled: ExtensionActionDescriptor = {
      id: 'app.contextMenu.unsubscribe',
      label: 'Unsubscribe',
      enabledRule: 'app.rules.isSubscribed',
    };

    component.currentDoc.set(folder);
    fixture.detectChanges();
    expect(component.isContextMenuActionEnabled({ id: 'x', label: 'x' })).toBe(true);
    expect(component.isContextMenuActionEnabled(ruled)).toBe(false);

    component.currentDoc.set(
      doc({ ...folder, contextParameters: { subscribedNotifications: ['Modification'] } }),
    );
    fixture.detectChanges();
    expect(component.isContextMenuActionEnabled(ruled)).toBe(true);
  });

  // ── Metadata edit: the open folder's Edit, with nothing targeted ──

  it('openEditDialog follows the document to its new path after a rename', () => {
    component.currentDoc.set(folder);
    const renamed = doc({
      ...folder,
      title: 'Renamed',
      path: '/default-domain/workspaces/renamed',
    });
    dialogOpen.mockReturnValue({ afterClosed: () => of(renamed) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const load = vi.spyOn(component, 'loadContent');

    component.openEditDialog();

    expect(navigate).toHaveBeenCalledWith('/browse/default-domain/workspaces/renamed');
    expect(TestBed.inject(BrowseContextService).contextPath()).toBe(
      '/default-domain/workspaces/renamed',
    );
    expect(load).not.toHaveBeenCalled();
  });

  it('openEditDialog reloads in place when only the metadata changed', () => {
    component.currentDoc.set(folder);
    const updated = doc({ ...folder, properties: { 'dc:description': 'Updated' } });
    dialogOpen.mockReturnValue({ afterClosed: () => of(updated) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const load = vi.spyOn(component, 'loadContent');

    component.openEditDialog();

    expect(navigate).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalled();
    expect(component.currentDoc()?.properties['dc:description']).toBe('Updated');
  });

  it('openEditDialog seeds the dialog from the current Dublin Core values', () => {
    component.currentDoc.set(
      doc({
        ...folder,
        properties: {
          'dc:description': 'A workspace',
          'dc:nature': 'contract',
          'dc:subjects': ['legal'],
          'dc:coverage': 'europe',
          'dc:expired': '2027-01-01T00:00:00.000Z',
        },
      }),
    );

    component.openEditDialog();

    expect(dialogData()).toEqual({
      uid: 'ws-1',
      title: 'Workspace',
      description: 'A workspace',
      nature: 'contract',
      subjects: ['legal'],
      coverage: 'europe',
      expires: '2027-01-01T00:00:00.000Z',
    });
  });

  it('openEditDialog refuses a document the user cannot write', () => {
    component.currentDoc.set(doc({ ...folder, contextParameters: { permissions: ['Read'] } }));

    component.openEditDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      TestBed.inject(TranslateService).instant(PERMISSION_DENIED_KEY),
    );
  });

  it('openEditDialog does nothing without a browsed document', () => {
    component.openEditDialog();

    expect(dialogOpen).not.toHaveBeenCalled();
  });
});
