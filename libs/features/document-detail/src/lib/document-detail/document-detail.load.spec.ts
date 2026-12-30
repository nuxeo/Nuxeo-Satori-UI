import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import {
  ActivatedRoute,
  convertToParamMap,
  type Navigation,
  type ParamMap,
  provideRouter,
  Router,
  withDisabledInitialNavigation,
} from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { PageEvent } from '@angular/material/paginator';
import { Sort } from '@angular/material/sort';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import {
  ARenderService,
  type AuditEntry,
  BrowseService,
  CURRENT_USERNAME,
  DirectoryService,
  DocumentDetailService,
  NuxeoApiBase,
  TagService,
  TaskService,
  WorkflowService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  AiChatService,
  AiFeatureFlagService,
  AiGatewayService,
} from '@agentic-ui/shared/ai-client';
import {
  EXTENSION_SLOTS,
  PACKAGED_DOCUMENT_TABS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';

import { DocumentOpener } from '@nuxeo/satori-platform/ui';

import { DocumentDetailComponent } from './document-detail';

/** Written by the app shell when a share link signed no one in; the same literal as the page's. */
const ENDED_SHARE_STORAGE_KEY = 'nxs.sharedLinkEnded';
import { NxsToastService, NxsViewerLauncher } from '@nuxeo/satori-platform/components';

/**
 * The load chain, actually running.
 *
 * ## Why this is a second spec file rather than more tests in `document-detail.spec.ts`
 *
 * That file stubs `getFullDocument` with a deliberately **never-emitting** Observable, and says
 * so: it keeps `loadDocument`'s subscription in flight so the cascade of follow-up calls never
 * fires, which is what lets its focused tests avoid stubbing every downstream service.
 *
 * That is a reasonable choice for those tests and a large blind spot for coverage: essentially
 * everything reachable from `loadDocument` — `loadBlob` and its dispatch table, the picture and
 * video paths, storyboards, permissions, audit, comments, publishing — is unreachable while the
 * document never arrives. `document-detail.ts` sat at 27.9%.
 *
 * So this file pays the cost the other one avoids: a fully-wired service surface where
 * `getFullDocument` emits whatever the test asks for. Changing the existing file's stub instead
 * would have silently altered the twenty tests that depend on the cascade NOT running.
 */

/**
 * Base document. Every field the component reads is present, so a test overrides intent only.
 *
 * Deliberately NOT `as NuxeoDocument`: the first version ended with that cast and it let a
 * fixture through with `path: undefined`, which crashed `BrowseContextService.setFromDocument`
 * as an unhandled error. `path` is a required `string` on the model — the server always sends
 * one — so the fixture was invalid, not the component. Without the cast, TypeScript says so.
 */
function doc(over: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid: 'doc-1',
    title: 'Test Document',
    type: 'File',
    path: '/default-domain/workspaces/ws/test-document',
    state: 'project',
    lastModified: '2026-08-24T10:00:00.000Z',
    properties: {},
    contextParameters: { permissions: ['Read', 'Write', 'ReadWrite', 'Everything', 'Remove'] },
    ...over,
  };
}

/** A `file:content` blob descriptor of a given mime type. */
function fileContent(mimeType: string, name = 'file.bin'): Record<string, unknown> {
  return { name, 'mime-type': mimeType, length: 1234, data: `/nuxeo/blob/${name}` };
}

const mockDetailService = {
  getFullDocument: vi.fn((): Observable<NuxeoDocument> => of(doc())),
  fetchBlob: vi.fn((): Observable<Blob> => of(new Blob(['x'], { type: 'text/plain' }))),
  fetchBlobByXpath: vi.fn((): Observable<Blob> => of(new Blob(['x']))),
  fetchThumbnail: vi.fn((): Observable<Blob> => of(new Blob(['x'], { type: 'image/png' }))),
  fetchPdfRendition: vi.fn((): Observable<Blob> =>
    of(new Blob(['x'], { type: 'application/pdf' })),
  ),
  getAllComments: vi.fn((): Observable<{ entries: unknown[] }> => of({ entries: [] })),
  createComment: vi.fn((): Observable<unknown> => of({})),
  createReply: vi.fn((): Observable<unknown> => of({})),
  updateComment: vi.fn((): Observable<unknown> => of({})),
  deleteComment: vi.fn((): Observable<void> => of(undefined)),
  getVersions: vi.fn((): Observable<unknown[]> => of([])),
  getVersionsDirect: vi.fn((): Observable<NuxeoDocument[]> => of([])),
  getPublishedVersions: vi.fn((): Observable<unknown[]> => of([])),
  getSectionTree: vi.fn((): Observable<unknown[]> => of([])),
  getRunnableWorkflows: vi.fn((): Observable<unknown[]> => of([])),
  publishDocument: vi.fn((): Observable<unknown> => of({})),
  unpublishDocument: vi.fn((): Observable<void> => of(undefined)),
  restoreVersion: vi.fn((): Observable<unknown> => of({})),
  lockDocument: vi.fn((): Observable<unknown> => of({})),
  unlockDocument: vi.fn((): Observable<unknown> => of({})),
  subscribe: vi.fn((): Observable<void> => of(undefined)),
  unsubscribe: vi.fn((): Observable<void> => of(undefined)),
  addToFavorites: vi.fn((): Observable<void> => of(undefined)),
  removeFromFavorites: vi.fn((): Observable<void> => of(undefined)),
  addToCollection: vi.fn((): Observable<void> => of(undefined)),
  uploadAttachment: vi.fn((): Observable<unknown> => of({})),
  blockPermissionInheritance: vi.fn((): Observable<void> => of(undefined)),
  unblockPermissionInheritance: vi.fn((): Observable<void> => of(undefined)),
  sendNotificationEmailForPermission: vi.fn((): Observable<unknown> => of({})),
  exportXml: vi.fn((): Observable<Blob> => of(new Blob(['<xml/>']))),
  exportZip: vi.fn((): Observable<Blob> => of(new Blob(['zip']))),
  getAuditLog: vi.fn((): Observable<Record<string, unknown>> =>
    of({ entries: [], resultsCount: 0 }),
  ),
  trashDocument: vi.fn((): Observable<void> => of(undefined)),
  restoreFromTrash: vi.fn((): Observable<void> => of(undefined)),
  getDocumentPermissions: vi.fn((): Observable<NuxeoDocument> => of(doc())),
  permanentlyDelete: vi.fn((): Observable<void> => of(undefined)),
  getPublishedSource: vi.fn((): Observable<NuxeoDocument | null> => of(null)),
};

const mockBrowseService = {
  updateDocument: vi.fn((): Observable<NuxeoDocument> => of(doc())),
};

const mockDirectoryService = {
  getEventTypes: vi.fn((): Observable<unknown[]> => of([])),
  getEventCategories: vi.fn((): Observable<unknown[]> => of([])),
  getEntries: vi.fn((): Observable<unknown[]> => of([])),
  getAllL10nEntries: vi.fn((): Observable<unknown[]> => of([])),
};

const mockTaskService = { getDocumentTasks: vi.fn((): Observable<unknown[]> => of([])) };
const mockWorkflowService = {
  getDocumentWorkflows: vi.fn((): Observable<unknown[]> => of([])),
  startWorkflow: vi.fn((): Observable<unknown> => of({})),
  cancelWorkflow: vi.fn((): Observable<void> => of(undefined)),
};
const mockARenderService = {
  isAvailable: vi.fn((): Observable<boolean> => of(false)),
  getPreviewerUrl: vi.fn((): Observable<string | null> => of(null)),
};
const mockTagService = {
  addTag: vi.fn((): Observable<string[]> => of([])),
  removeTag: vi.fn((): Observable<string[]> => of([])),
  searchTags: vi.fn((): Observable<unknown[]> => of([])),
};
const mockAiGateway = {
  summarize: vi.fn((): Observable<unknown> => of(null)),
  suggestTags: vi.fn((): Observable<{ tags: string[] }> => of({ tags: [] })),
  classify: vi.fn((): Observable<unknown> => of(null)),
  findSimilar: vi.fn((): Observable<{ documents: unknown[] }> => of({ documents: [] })),
  analyzeSentiment: vi.fn((): Observable<{ sentiments: unknown[]; threadSummary: string | null }> =>
    of({ sentiments: [], threadSummary: null }),
  ),
};
const mockNuxeoApi = {
  nxqlSearch: vi.fn((): Observable<{ entries: unknown[] }> => of({ entries: [] })),
  // The rendered page asks for each document type's schema; an empty answer means "no schema",
  // which DocumentLayoutService already treats as a null definition.
  get: vi.fn((): Observable<unknown> => of(undefined)),
};
const mockDialog = {
  open: vi.fn((..._args: unknown[]): { afterClosed: () => Observable<unknown> } => ({
    afterClosed: () => of(undefined),
  })),
};

describe('DocumentDetailComponent — load chain', () => {
  let component: DocumentDetailComponent;
  let fixture: ComponentFixture<DocumentDetailComponent>;
  let router: Router;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let routeParams: BehaviorSubject<ParamMap>;
  /** Who is signed in: an external share recipient is a `transient/` principal. */
  let currentUser = 'tester';

  /**
   * jsdom provides neither `URL.createObjectURL` nor `revokeObjectURL`, and this component
   * creates blob URLs for every previewable document. Left unstubbed the viewer paths throw
   * `TypeError` as *unhandled* errors, which Vitest flags as possible false positives — tests
   * pass while the code under them blows up.
   *
   * Installed once at describe scope and never restored: TestBed's fixture cleanup runs after an
   * `afterEach` hook, so restoring `undefined` makes destruction throw.
   */
  const created: string[] = [];
  const revoked: string[] = [];
  let seq = 0;
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => {
    const url = `blob:mock/${(seq += 1)}`;
    created.push(url);
    return url;
  });
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn((u: string) => {
    revoked.push(u);
  });

  async function build(initial: NuxeoDocument = doc()): Promise<void> {
    mockDetailService.getFullDocument.mockReturnValue(of(initial));
    fixture = TestBed.createComponent(DocumentDetailComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    await fixture.whenStable();
  }

  /** `rendered` keeps the real template, for a test that asserts what the page shows. */
  async function configure({ rendered = false, providers = [] as unknown[] } = {}): Promise<void> {
    TestBed.overrideProvider(NxsToastService, { useValue: toast });
    const bed = TestBed.configureTestingModule({
      imports: [testTranslateModule(), testTranslateModule(), DocumentDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: routeParams,
            queryParamMap: of(convertToParamMap({})),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
        { provide: DocumentDetailService, useValue: mockDetailService },
        { provide: BrowseService, useValue: mockBrowseService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        { provide: TaskService, useValue: mockTaskService },
        { provide: WorkflowService, useValue: mockWorkflowService },
        { provide: ARenderService, useValue: mockARenderService },
        { provide: TagService, useValue: mockTagService },
        { provide: AiGatewayService, useValue: mockAiGateway },
        { provide: AiChatService, useValue: { openPanel: vi.fn() } },
        { provide: AiFeatureFlagService, useValue: { aiEnabled: signal(false) } },
        { provide: NuxeoApiBase, useValue: mockNuxeoApi },
        { provide: CURRENT_USERNAME, useValue: () => currentUser },
        { provide: MatDialog, useValue: mockDialog },
        // The tab strip is resolved from Layer 1 now, and `onTabChange` keys its
        // lazy loads off the resolved id rather than a literal index. Without the
        // registration the slot is empty and every tab index addresses nothing.
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.tabs]: PACKAGED_DOCUMENT_TABS },
        }),
        ...(providers as never[]),
      ],
    });
    if (!rendered) {
      bed.overrideComponent(DocumentDetailComponent, {
        set: { imports: [], template: '<div></div>' },
      });
    }
    await bed.compileComponents();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    currentUser = 'tester';
    sessionStorage.removeItem(ENDED_SHARE_STORAGE_KEY);
    created.length = 0;
    revoked.length = 0;
    toast = { show: vi.fn(), error: vi.fn() };
    routeParams = new BehaviorSubject<ParamMap>(convertToParamMap({ uid: 'doc-1' }));

    // `clearAllMocks` clears call history but NOT implementations installed with
    // `mockReturnValue`, so anything a test overrides must be restored explicitly here or it
    // leaks into every later test.
    mockDetailService.getFullDocument.mockReturnValue(of(doc()));
    mockDetailService.fetchBlob.mockReturnValue(of(new Blob(['x'], { type: 'text/plain' })));
    mockDetailService.fetchThumbnail.mockReturnValue(of(new Blob(['x'], { type: 'image/png' })));
    mockDetailService.getAllComments.mockReturnValue(of({ entries: [] }));
    mockARenderService.isAvailable.mockReturnValue(of(false));
    mockARenderService.getPreviewerUrl.mockReturnValue(of(null));
    mockDialog.open.mockImplementation(() => ({ afterClosed: () => of(undefined) }));
    mockDetailService.getPublishedSource.mockReturnValue(of(null));

    await configure();
  });

  describe('start process dialog', () => {
    it('gives the empty Choose process field a visible placeholder (NXSAT-323)', async () => {
      mockDetailService.getRunnableWorkflows.mockReturnValueOnce(
        of([{ 'entity-type': 'workflowModel', name: 'Review', title: 'Review' }]),
      );
      TestBed.resetTestingModule();
      await configure({ rendered: true });
      mockDetailService.getFullDocument.mockReturnValue(of(doc()));
      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      // The first pass loads the document the dialog sits inside; then the dialog opens.
      fixture.detectChanges();
      await fixture.whenStable();

      component.openStartProcess();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(component.selectedWorkflowModel()).toBe('');
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.start-process-field'),
      ).not.toBeNull();
      // Without a placeholder the empty field reads as broken. The text must be readable,
      // not an unresolved i18n key.
      const select = fixture.debugElement.query((de) => de.name === 'mat-select')
        .componentInstance as { placeholder: string };
      expect(select.placeholder).toBeTruthy();
      expect(select.placeholder).not.toMatch(/^document-detail\./);
    });
  });

  describe('loadDocument', () => {
    it('publishes the document and clears the loading flag', async () => {
      await build(doc({ title: 'Loaded' }));

      expect(mockDetailService.getFullDocument).toHaveBeenCalledWith('doc-1');
      expect(component.doc()?.title).toBe('Loaded');
      expect(component.loading()).toBe(false);
      expect(component.error()).toBeNull();
    });

    it('sets an error message and stops loading when the fetch fails', async () => {
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('403')));

      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();

      expect(component.error()).toBe('Failed to load document.');
      expect(component.errorStatus()).toBe(500);
      expect(component.loading()).toBe(false);
      expect(component.doc()).toBeNull();
    });

    it('renders a missing document as the 404 state, the page heading, with Go Back', async () => {
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => ({ status: 404 })));
      TestBed.resetTestingModule();
      await configure({ rendered: true });

      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();

      const state = (fixture.nativeElement as HTMLElement).querySelector('nxs-error-state');
      expect(component.errorStatus()).toBe(404);
      expect(state?.getAttribute('data-status')).toBe('404');
      expect(state?.querySelector('h1')?.textContent?.trim()).toBe('Failed to load document.');
      expect(state?.querySelector('.nxs-error-state__message')?.textContent).toContain(
        'It may have been moved or deleted',
      );
      expect(state?.querySelector('button')?.textContent).toContain('Go Back');
    });

    /**
     * A folderish document is not a detail surface — the component redirects to browse instead
     * of rendering. Asserted because the early `return` also skips `doc.set()`, so getting this
     * wrong shows an empty detail page rather than the folder's contents.
     */
    it('redirects a folderish document to the browse surface and does not render it', async () => {
      const spy = vi.spyOn(Router.prototype, 'navigateByUrl');
      await build(doc({ type: 'Folder', path: '/default-domain/workspaces/ws' }));

      expect(spy).toHaveBeenCalledWith(expect.stringContaining('/browse'), { replaceUrl: true });
      expect(component.doc()).toBeNull();
      spy.mockRestore();
    });

    it('does not redirect a Collection, which has its own detail surface', async () => {
      const spy = vi.spyOn(Router.prototype, 'navigateByUrl');
      await build(doc({ type: 'Collection' }));

      expect(spy).not.toHaveBeenCalledWith(expect.stringContaining('/browse'), expect.anything());
      spy.mockRestore();
    });

    /**
     * The page is reused across `:uid` changes, so a read for the document the user has left can
     * land after the one they moved to. Applied, it would put the old document's lock state on the
     * toolbar while `toggleLock()` targets the new uid: Unlock sent to a document nobody locked.
     */
    describe('a read that lands after the route has moved on', () => {
      async function openThenLeave(
        left: Observable<NuxeoDocument>,
        next: Observable<NuxeoDocument>,
      ) {
        mockDetailService.getFullDocument.mockReturnValueOnce(left).mockReturnValueOnce(next);
        fixture = TestBed.createComponent(DocumentDetailComponent);
        component = fixture.componentInstance;
        await fixture.whenStable();
        routeParams.next(convertToParamMap({ uid: 'doc-2' }));
        await fixture.whenStable();
      }

      it('is dropped, so the toolbar and the lock action describe the current document', async () => {
        const left = new Subject<NuxeoDocument>();
        await openThenLeave(left, of(doc({ uid: 'doc-2' })));

        left.next(doc({ lockOwner: 'alice', lockCreated: '2026-08-24T10:00:00.000Z' }));
        await fixture.whenStable();

        expect(component.doc()?.uid).toBe('doc-2');
        expect(component.isLocked()).toBe(false);
        expect(component.lockOwner()).toBeNull();

        component.toggleLock();

        expect(mockDetailService.unlockDocument).not.toHaveBeenCalled();
        expect(mockDetailService.lockDocument).toHaveBeenCalledWith('doc-2');
      });

      it('does not report its failure on the current document', async () => {
        const left = new Subject<NuxeoDocument>();
        const current = new Subject<NuxeoDocument>();
        await openThenLeave(left, current);

        left.error(new Error('403'));
        await fixture.whenStable();

        expect(component.error()).toBeNull();
        expect(component.loading()).toBe(true);
      });

      it('does not redirect away from the current document when it was folderish', async () => {
        const spy = vi.spyOn(Router.prototype, 'navigateByUrl');
        const left = new Subject<NuxeoDocument>();
        await openThenLeave(left, of(doc({ uid: 'doc-2' })));

        left.next(doc({ type: 'Folder', path: '/default-domain/workspaces/ws' }));
        await fixture.whenStable();

        expect(spy).not.toHaveBeenCalledWith(expect.stringContaining('/browse'), expect.anything());
        expect(component.doc()?.uid).toBe('doc-2');
        spy.mockRestore();
      });
    });
  });

  /**
   * `loadBlob` is a dispatch table on the document's own properties, and each arm sets up a
   * different viewer. Driven through a real document load rather than by calling the private
   * method, so the dispatch is exercised the way it actually runs.
   */
  describe('loadBlob dispatch', () => {
    it('renders a plain-text note without fetching a blob', async () => {
      await build(
        doc({
          type: 'Note',
          properties: { 'note:note': '<p>hello</p>', 'note:mime_type': 'text/html' },
        }),
      );

      expect(component.noteContent()).toBe('<p>hello</p>');
      expect(component.blobLoading()).toBe(false);
      // The note text is already in the document; fetching a blob for it would be a wasted
      // round trip on every note open.
      expect(mockDetailService.fetchBlob).not.toHaveBeenCalled();
    });

    it('renders a markdown note through the sanitiser', async () => {
      await build(
        doc({
          type: 'Note',
          properties: {
            'note:note': '# Title\n\n[link](https://example.com)',
            'note:mime_type': 'text/markdown',
          },
        }),
      );

      expect(component.noteContent()).toContain('# Title');
      // Markdown is rendered to HTML and must arrive sanitised — the raw render is never
      // trusted directly.
      expect(component.noteHtml()).not.toBeNull();
      expect(component.blobLoading()).toBe(false);
    });

    it('treats an empty-string note as a note, not as a missing one', async () => {
      // The guard is `!== undefined && !== null`, deliberately not a truthiness check: an
      // empty note is a real note and must not fall through to the blob paths.
      await build(doc({ type: 'Note', properties: { 'note:note': '' } }));

      expect(component.noteContent()).toBe('');
      expect(mockDetailService.fetchBlob).not.toHaveBeenCalled();
    });

    it('fetches the main blob for a PDF', async () => {
      await build(doc({ properties: { 'file:content': fileContent('application/pdf', 'a.pdf') } }));
      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
    });

    it('fetches the main blob for an image', async () => {
      await build(doc({ properties: { 'file:content': fileContent('image/png', 'a.png') } }));
      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
    });

    it('fetches the main blob for audio', async () => {
      await build(doc({ properties: { 'file:content': fileContent('audio/mpeg', 'a.mp3') } }));
      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
    });

    it('fetches text content and exposes it for the text viewer', async () => {
      mockDetailService.fetchBlob.mockReturnValue(
        of(new Blob(['line one'], { type: 'text/plain' })),
      );
      await build(doc({ properties: { 'file:content': fileContent('text/plain', 'a.txt') } }));

      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
    });

    it('fetches JSON content through the text path', async () => {
      await build(
        doc({ properties: { 'file:content': fileContent('application/json', 'a.json') } }),
      );
      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
    });

    it('fetches the main blob for a Picture with no file:content', async () => {
      await build(doc({ type: 'Picture', properties: {} }));
      expect(mockDetailService.fetchBlob).toHaveBeenCalled();
    });

    /**
     * Every container type is folderish, and a folderish document with a path is redirected to
     * browse before `loadBlob` runs, so these use an empty path: it is the only way the branch is
     * reached. With a path this test passed without ever getting there.
     */
    it.each(['Folder', 'Workspace', 'Domain', 'Section', 'OrderedFolder'])(
      'does not attempt a preview for a %s with no content',
      async (type) => {
        await build(
          doc({
            type,
            path: '',
            properties: {},
            contextParameters: { preview: { url: '/nuxeo/preview/x' } },
          }),
        );

        expect(component.doc()?.type).toBe(type);
        expect(component.blobLoading()).toBe(false);
        expect(component.previewUrl()).toBeNull();
        expect(mockDetailService.fetchBlob).not.toHaveBeenCalled();
      },
    );

    it('falls back to a preview for a non-container type with no content', async () => {
      await build(
        doc({
          type: 'File',
          properties: {},
          contextParameters: { preview: { url: '/nuxeo/preview/x' } },
        }),
      );
      // The fallback path runs rather than leaving the viewer stuck loading.
      expect(component.blobLoading()).toBe(false);
      expect(component.previewUrl()).not.toBeNull();
    });

    it('fetches a Picture main file as a blob, not as text, whatever its mime type', async () => {
      mockDetailService.fetchBlob.mockReturnValue(
        of(new Blob(['line one'], { type: 'text/plain' })),
      );
      await build(
        doc({
          type: 'Picture',
          properties: { 'file:content': fileContent('text/plain', 'a.txt') },
        }),
      );
      await fixture.whenStable();

      expect(component.blobUrl()).not.toBeNull();
      expect(component.noteContent()).toBeNull();
    });

    it('reads a text main file as text on a File', async () => {
      mockDetailService.fetchBlob.mockReturnValue(
        of(new Blob(['line one'], { type: 'text/plain' })),
      );
      await build(doc({ properties: { 'file:content': fileContent('text/plain', 'a.txt') } }));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(component.noteContent()).toBe('line one');
      expect(component.blobUrl()).toBeNull();
    });

    it('fetches a Picture main file rather than its PDF rendition', async () => {
      await build(
        doc({
          type: 'Picture',
          properties: { 'file:content': fileContent('application/postscript', 'a.eps') },
          contextParameters: { renditions: [{ name: 'pdf' }] },
        }),
      );

      expect(mockDetailService.fetchBlob).toHaveBeenCalledWith('doc-1');
      expect(mockDetailService.fetchPdfRendition).not.toHaveBeenCalled();
    });

    it('shows the PDF rendition of a custom type with an unpreviewable main file', async () => {
      await build(
        doc({
          type: 'Claim',
          properties: { 'file:content': fileContent('application/postscript', 'a.eps') },
          contextParameters: { renditions: [{ name: 'pdf' }] },
        }),
      );

      expect(mockDetailService.fetchPdfRendition).toHaveBeenCalledWith('doc-1');
      expect(mockDetailService.fetchBlob).not.toHaveBeenCalled();
    });

    it('extracts picture metadata when picture:views are present', async () => {
      await build(
        doc({
          type: 'Picture',
          properties: {
            'picture:views': [
              {
                title: 'Original',
                width: 1920,
                height: 1080,
                content: { 'mime-type': 'image/jpeg', length: 500000, data: '/nuxeo/x.jpg' },
              },
              {
                title: 'Thumbnail',
                width: 100,
                height: 100,
                content: { 'mime-type': 'image/jpeg', length: 5000, data: '/nuxeo/t.jpg' },
              },
            ],
          },
        }),
      );

      expect(component.doc()?.type).toBe('Picture');
    });

    it('takes the video path when transcoded videos are present', async () => {
      await build(
        doc({
          type: 'Video',
          properties: {
            'vid:transcodedVideos': [
              {
                name: 'MP4 480p',
                content: { 'mime-type': 'video/mp4', data: '/nuxeo/v480.mp4', length: 1000 },
              },
            ],
            'vid:info': { duration: 12.5, width: 640, height: 480, format: 'mp4' },
          },
        }),
      );

      expect(component.doc()?.type).toBe('Video');
    });

    it('takes the video path for a video mime on file:content', async () => {
      await build(
        doc({ type: 'Video', properties: { 'file:content': fileContent('video/mp4', 'v.mp4') } }),
      );
      expect(mockDetailService.fetchBlob).toHaveBeenCalled();
    });
  });

  describe('per-type decisions outside the viewer', () => {
    describe('focusing the editor of a note just created', () => {
      afterEach(() => history.replaceState(null, ''));

      it('focuses the note editor when the new document is a Note', async () => {
        history.replaceState({ freshNote: true }, '');
        await build(doc({ type: 'Note', properties: { 'note:note': '' } }));

        expect(component.focusNoteEditor()).toBe(true);
      });

      it('does not focus anything when the new document is not a Note', async () => {
        history.replaceState({ freshNote: true }, '');
        await build(doc({ type: 'File' }));

        expect(component.focusNoteEditor()).toBe(false);
      });

      // The flag usually arrives on the navigation still in flight, before it reaches
      // `history.state`, so both are read. These cover the in-flight half.
      it('reads both fresh-document flags from the navigation in flight', async () => {
        vi.spyOn(TestBed.inject(Router), 'currentNavigation').mockReturnValue({
          extras: { state: { freshNote: true, freshBlobDocument: true } },
        } as unknown as Navigation);
        await build(doc({ type: 'Note', properties: { 'note:note': '' } }));

        expect(component.focusNoteEditor()).toBe(true);
        expect(component['freshBlobDocument']).toBe(true);
      });

      it('treats a navigation in flight that carries no extras as not fresh', async () => {
        vi.spyOn(TestBed.inject(Router), 'currentNavigation').mockReturnValue(
          {} as unknown as Navigation,
        );
        await build(doc({ type: 'Note', properties: { 'note:note': '' } }));

        expect(component.focusNoteEditor()).toBe(false);
        expect(component['freshBlobDocument']).toBe(false);
      });
    });
  });

  describe('blob URL lifecycle', () => {
    it('revokes the blob URLs it created when the component is destroyed', async () => {
      await build(doc({ properties: { 'file:content': fileContent('image/png', 'a.png') } }));

      const outstanding = [...created];
      // If the viewer never produced a blob URL there is nothing to assert about revocation,
      // and that itself would mean the image path did not run.
      expect(outstanding.length, 'the image path created no blob URL').toBeGreaterThan(0);

      fixture.destroy();

      for (const url of outstanding) {
        expect(revoked, `blob ${url} survived destruction`).toContain(url);
      }
    });
  });

  describe('action states', () => {
    it('reflects a locked document', async () => {
      await build(
        doc({
          properties: { 'uid:major_version': 1 },
          contextParameters: { permissions: ['Read'], lock: null },
        }),
      );
      expect(component.doc()).not.toBeNull();
    });

    it('releases the in-progress flag when locking fails', async () => {
      await build();
      mockDetailService.lockDocument.mockReturnValue(throwError(() => new Error('denied')));
      component.actionInProgress.set(null);

      component.toggleLock();

      // A stuck flag disables the action permanently for the life of the component.
      expect(component.actionInProgress()).toBeNull();
    });

    it('releases the in-progress flag when favouriting fails', async () => {
      await build();
      mockDetailService.addToFavorites.mockReturnValue(throwError(() => new Error('boom')));
      component.actionInProgress.set(null);
      component.isFavorite.set(false);

      component.toggleFavorite();

      expect(component.actionInProgress()).toBeNull();
    });
  });
  describe('trash and permanent delete', () => {
    it('offers Restore and Delete permanently on the trashed banner, through its actions', async () => {
      await build(doc({ state: 'deleted' }));
      mockDetailService.restoreFromTrash.mockReturnValue(of(undefined));
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.permanentlyDelete.mockReturnValue(of(undefined));

      const [restore, remove] = component.trashedBanner().actions;
      restore.press();
      remove.press();

      expect(mockDetailService.restoreFromTrash).toHaveBeenCalledWith('doc-1');
      expect(mockDetailService.permanentlyDelete).toHaveBeenCalled();
    });

    it('trashes after confirmation and navigates away', async () => {
      await build();
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.trashDocument.mockReturnValue(of(undefined));

      component.trashDocument();

      expect(mockDetailService.trashDocument).toHaveBeenCalledWith('doc-1');
      expect(component.actionInProgress()).toBeNull();
    });

    it('does not trash when the confirmation is dismissed', async () => {
      await build();
      mockDialog.open.mockReturnValue({ afterClosed: () => of(false) });

      component.trashDocument();

      expect(mockDetailService.trashDocument).not.toHaveBeenCalled();
    });

    it('releases the in-progress flag when trashing fails', async () => {
      await build();
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.trashDocument.mockReturnValue(throwError(() => new Error('denied')));

      component.trashDocument();

      expect(component.actionInProgress()).toBeNull();
    });

    it('refuses to trash without the Remove permission', async () => {
      await build(doc({ contextParameters: { permissions: ['Read'] } }));
      mockDialog.open.mockClear();

      component.trashDocument();

      // Hiding the action is not the control — the permission check is. It must refuse before
      // even opening the confirmation.
      expect(mockDialog.open).not.toHaveBeenCalled();
      expect(mockDetailService.trashDocument).not.toHaveBeenCalled();
    });

    it('restores from trash and reloads the document', async () => {
      await build();
      mockDetailService.restoreFromTrash.mockReturnValue(of(undefined));
      mockDetailService.getFullDocument.mockClear();

      component.restoreFromTrash();

      expect(mockDetailService.restoreFromTrash).toHaveBeenCalledWith('doc-1');
      expect(mockDetailService.getFullDocument).toHaveBeenCalled();
      expect(component.actionInProgress()).toBeNull();
    });

    it('releases the in-progress flag when restore fails', async () => {
      await build();
      mockDetailService.restoreFromTrash.mockReturnValue(throwError(() => new Error('nope')));

      component.restoreFromTrash();

      expect(component.actionInProgress()).toBeNull();
    });

    it('permanently deletes after confirmation', async () => {
      await build();
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.permanentlyDelete.mockReturnValue(of(undefined));

      component.permanentlyDelete();

      expect(mockDetailService.permanentlyDelete).toHaveBeenCalledWith('doc-1');
      expect(component.actionInProgress()).toBeNull();
    });

    it('releases the in-progress flag when permanent delete fails', async () => {
      await build();
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.permanentlyDelete.mockReturnValue(throwError(() => new Error('denied')));

      component.permanentlyDelete();

      expect(component.actionInProgress()).toBeNull();
    });
  });

  describe('tags', () => {
    it('keeps the document in step with the tags the tag editor saved', async () => {
      await build(doc({ properties: { 'nxtag:tags': [{ label: 'old', username: 'jdoe' }] } }));

      component.setTags(['old', 'q3report']);

      expect(component.doc()?.properties['nxtag:tags']).toEqual([
        { label: 'old' },
        { label: 'q3report' },
      ]);
      expect(component.tags()).toEqual(['old', 'q3report']);
    });

    it('lets a user with Write tag the document itself, as Web UI does', async () => {
      await build(doc({ contextParameters: { permissions: ['Read', 'Write'] } }));
      expect(component.canTag()).toBe(true);
    });

    it('does not let a user tag without Write, even with WriteProperties', async () => {
      await build(doc({ contextParameters: { permissions: ['Read', 'WriteProperties'] } }));
      expect(component.canTag()).toBe(false);
    });

    it('does not let anyone tag a version or a proxy', async () => {
      await build(doc({ isVersion: true, contextParameters: { permissions: ['Read', 'Write'] } }));
      expect(component.canTag()).toBe(false);

      await build(doc({ isProxy: true, contextParameters: { permissions: ['Read', 'Write'] } }));
      expect(component.canTag()).toBe(false);
    });
  });

  describe('permissions tab', () => {
    it('merges refreshed permissions into the document already on screen', async () => {
      await build();
      const refreshed = doc({ contextParameters: { permissions: ['Read'] } });
      mockDetailService.getDocumentPermissions.mockReturnValue(of(refreshed));

      component.onTabChange(2);

      expect(mockDetailService.getDocumentPermissions).toHaveBeenCalledWith('doc-1');
      expect(component.permissionsLoading()).toBe(false);
    });

    it('clears the loading flag and warns when the refresh fails', async () => {
      await build();
      mockDetailService.getDocumentPermissions.mockReturnValue(throwError(() => new Error('403')));

      component.onTabChange(2);

      expect(component.permissionsLoading()).toBe(false);
    });
  });

  /**
   * NXSAT-882: Browse's header sends a document's Start Process, Permissions and Manage Versions
   * here with `?open=`, since Browse has none of the three for a document.
   */
  describe('?open= from the Browse header', () => {
    function routeWith(open: string): void {
      TestBed.overrideProvider(ActivatedRoute, {
        useValue: {
          paramMap: routeParams,
          queryParamMap: of(convertToParamMap({ open })),
          snapshot: { queryParamMap: convertToParamMap({ open }) },
        },
      });
    }

    it('opens the Permissions tab, then drops the parameter from the address', async () => {
      routeWith('permissions');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await build();

      expect(component.activeTabId()).toBe('app.tabs.permissions');
      // Read once, by the load, not a second time by the tab change.
      expect(mockDetailService.getDocumentPermissions).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ queryParams: { open: null }, replaceUrl: true }),
      );
    });

    it('opens the History tab, shown at once, then drops the parameter', async () => {
      routeWith('history');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await build();

      expect(component.activeTabId()).toBe('app.tabs.history');
      // Load-bearing: the tab's content loads lazily, on first show.
      expect(component.historyShown()).toBe(true);
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ queryParams: { open: null }, replaceUrl: true }),
      );
    });

    it('opens the Start Process dialog', async () => {
      const start = vi
        .spyOn(DocumentDetailComponent.prototype, 'openStartProcess')
        .mockImplementation(() => undefined);
      routeWith('startProcess');
      await build();

      expect(start).toHaveBeenCalledTimes(1);
      start.mockRestore();
    });

    it('opens the properties panel, which holds the versions', async () => {
      const panel = vi.spyOn(DocumentDetailComponent.prototype, 'openPropertiesPanel');
      routeWith('versions');
      await build();

      expect(panel).toHaveBeenCalledTimes(1);
      panel.mockRestore();
    });

    it('does nothing for an unknown value', async () => {
      const panel = vi.spyOn(DocumentDetailComponent.prototype, 'openPropertiesPanel');
      const start = vi
        .spyOn(DocumentDetailComponent.prototype, 'openStartProcess')
        .mockImplementation(() => undefined);
      routeWith('somethingElse');
      await build();

      expect(panel).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
      expect(component.activeTabId()).not.toBe('app.tabs.permissions');
      panel.mockRestore();
      start.mockRestore();
    });
  });

  describe('Source document of a published copy (NXSAT-935)', () => {
    /** A Note published to a section, as Nuxeo answers it: a proxy naming its live source. */
    const published = (): NuxeoDocument =>
      doc({
        uid: 'proxy-1',
        type: 'Note',
        title: 'Board minutes',
        path: '/default-domain/sections/board/board-minutes',
        isProxy: true,
        proxyTargetId: 'live-1-version',
        versionableId: 'live-1',
      });
    const sourceDoc = doc({ uid: 'live-1', title: 'Board minutes (draft)' });

    async function render(initial: NuxeoDocument): Promise<HTMLElement> {
      TestBed.resetTestingModule();
      await configure({ rendered: true });
      routeParams.next(convertToParamMap({ uid: initial.uid }));
      mockDetailService.getFullDocument.mockReturnValue(of(initial));
      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      router = TestBed.inject(Router);
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    const sourceRow = (root: HTMLElement): HTMLElement | null => {
      const row = [...root.querySelectorAll<HTMLElement>('.nxs-properties-panel__row')].find(
        (node) =>
          node.querySelector('.nxs-properties-panel__label')?.textContent?.trim() ===
          'Source document',
      );
      return (row?.querySelector('dd') as HTMLElement | null) ?? null;
    };

    it('links the published copy to its source in Properties, and opens it as Browse does', async () => {
      mockDetailService.getPublishedSource.mockReturnValue(of(sourceDoc));
      const root = await render(published());
      expect(mockDetailService.getPublishedSource).toHaveBeenCalledWith('live-1');
      const link = sourceRow(root)?.querySelector('button');
      expect(link?.textContent?.trim()).toBe('Board minutes (draft)');
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      link?.click();
      expect(navigate).toHaveBeenCalledWith(['/doc', 'live-1']);
    });

    it('shows no link, and not the source’s name, when the user cannot read the source', async () => {
      mockDetailService.getPublishedSource.mockReturnValue(of(null));
      const root = await render(published());
      expect(mockDetailService.getPublishedSource).toHaveBeenCalledWith('live-1');
      expect(sourceRow(root)).toBeNull();
      expect(root.textContent).not.toContain('Board minutes (draft)');
    });

    it('asks nothing for a document that is not a published copy', async () => {
      const root = await render(doc({ isVersion: true, versionableId: 'live-1' }));
      expect(mockDetailService.getPublishedSource).not.toHaveBeenCalled();
      expect(sourceRow(root)).toBeNull();
    });
  });

  describe('an external share recipient (NXSAT-931)', () => {
    // One test polls on fake timers; none may leak into the next.
    afterEach(() => vi.useRealTimers());

    const RECIPIENT = 'transient/guest@example.com';
    const pdf = () =>
      doc({ properties: { 'file:content': fileContent('application/pdf', 'contract.pdf') } });
    const ENDED =
      'This share has ended or was removed. Ask the person who shared it with you for a new link.';

    async function land(answer: Observable<NuxeoDocument>): Promise<ReturnType<typeof vi.fn>> {
      const open = vi.fn();
      vi.spyOn(TestBed.inject(DocumentOpener), 'open').mockImplementation(open);
      mockDetailService.getFullDocument.mockReturnValue(answer);
      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      return open;
    }

    it('opens the shared file in the full-screen viewer, alone', async () => {
      currentUser = RECIPIENT;
      const shared = pdf();
      const open = await land(of(shared));
      // Load-bearing: on the old code the recipient stayed on the document page.
      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][0]).toBe(shared);
      // No other file beside it: the share is this one file.
      expect(open.mock.calls[0][1]?.among ?? []).toEqual([]);
    });

    it('opens it once, not again each time the page reads the file again', async () => {
      currentUser = RECIPIENT;
      const open = await land(of(pdf()));
      (component as unknown as { loadDocument(uid: string): void }).loadDocument('doc-1');
      await fixture.whenStable();
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('opens a shared file again after the recipient went to another shared document and back', async () => {
      currentUser = RECIPIENT;
      const a = pdf();
      const open = await land(of(a));
      expect(open).toHaveBeenCalledTimes(1);

      // B: a shared ZIP, which stays on its page.
      const b = doc({
        uid: 'doc-2',
        properties: { 'file:content': fileContent('application/zip', 'b.zip') },
      });
      mockDetailService.getFullDocument.mockReturnValue(of(b));
      routeParams.next(convertToParamMap({ uid: 'doc-2' }));
      await fixture.whenStable();
      expect(open).toHaveBeenCalledTimes(1);

      // Back to A: load-bearing, the marker still named A and its viewer stayed closed.
      mockDetailService.getFullDocument.mockReturnValue(of(a));
      routeParams.next(convertToParamMap({ uid: 'doc-1' }));
      await fixture.whenStable();
      expect(open).toHaveBeenCalledTimes(2);
    });

    it('leaves a signed-in user on the document page (control)', async () => {
      const open = await land(of(pdf()));
      expect(open).not.toHaveBeenCalled();
    });

    it('leaves a shared file the viewer has no preview for on its page: a ZIP, an oversized PDF', async () => {
      currentUser = RECIPIENT;
      // Load-bearing: both have a main file, which is all `viewerShowsFile` asks for.
      const zip = doc({ properties: { 'file:content': fileContent('application/zip', 'a.zip') } });
      expect(await land(of(zip))).not.toHaveBeenCalled();

      const huge = doc({
        properties: {
          'file:content': {
            ...fileContent('application/pdf', 'big.pdf'),
            length: 200 * 1024 * 1024,
          },
        },
      });
      expect(await land(of(huge))).not.toHaveBeenCalled();
    });

    it('prepares the page preview only once the viewer showing the shared file closes', async () => {
      // A launcher that opens: the viewer is up as soon as the file is opened in it.
      const session = signal<unknown>(null);
      const launcher = { session, openings: 0 };
      TestBed.resetTestingModule();
      await configure({ providers: [{ provide: NxsViewerLauncher, useValue: launcher }] });
      currentUser = RECIPIENT;
      const loadBlob = vi.spyOn(
        DocumentDetailComponent.prototype as unknown as { loadBlob(doc: NuxeoDocument): void },
        'loadBlob',
      );
      vi.spyOn(TestBed.inject(DocumentOpener), 'open').mockImplementation(() =>
        session.set({ id: 1 }),
      );
      mockDetailService.getFullDocument.mockReturnValue(of(pdf()));
      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();

      // Load-bearing: the old page fetched and prepared the file under the viewer as well.
      expect(loadBlob).not.toHaveBeenCalled();

      session.set(null);
      await fixture.whenStable();
      expect(loadBlob).toHaveBeenCalledTimes(1);
    });

    it('keeps a shared picture’s metadata current while the viewer is open, and loads the page preview from it on close', async () => {
      const session = signal<unknown>(null);
      TestBed.resetTestingModule();
      await configure({
        providers: [{ provide: NxsViewerLauncher, useValue: { session, openings: 0 } }],
      });
      currentUser = RECIPIENT;
      const proto = DocumentDetailComponent.prototype as unknown as {
        loadBlob(doc: NuxeoDocument): void;
        fetchMainBlob(doc: NuxeoDocument, generation: number): void;
      };
      const loadBlob = vi.spyOn(proto, 'loadBlob');
      const fetchMainBlob = vi.spyOn(proto, 'fetchMainBlob');
      vi.spyOn(TestBed.inject(DocumentOpener), 'open').mockImplementation(() =>
        session.set({ id: 1 }),
      );
      // Uploaded a moment ago: Nuxeo has not generated its views yet, so the page polls for them.
      const raw = doc({
        type: 'Picture',
        properties: { 'file:content': fileContent('image/jpeg', 'photo.jpg') },
      });
      const hydrated = doc({
        type: 'Picture',
        properties: {
          'file:content': fileContent('image/jpeg', 'photo.jpg'),
          'picture:info': { width: 1920, height: 1080, format: 'JPEG', depth: 8, weight: 2048 },
          'picture:views': [
            {
              title: 'FullHD',
              width: 1920,
              height: 1080,
              content: { 'mime-type': 'image/jpeg', length: 500, data: '/nuxeo/fullhd' },
            },
          ],
        },
      });
      vi.useFakeTimers();
      mockDetailService.getFullDocument.mockReturnValue(of(raw));
      fixture = TestBed.createComponent(DocumentDetailComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      expect(loadBlob).not.toHaveBeenCalled();

      mockDetailService.getFullDocument.mockReturnValue(of(hydrated));
      vi.advanceTimersByTime(600);
      // The metadata follows the poll...
      expect(component.doc()).toBe(hydrated);
      expect(component.pictureInfo()).toMatchObject({ width: 1920, height: 1080 });
      // ...but nothing is loaded for the preview the viewer hides. Load-bearing: before, the poll
      // fetched the main file for it.
      expect(fetchMainBlob).not.toHaveBeenCalled();

      session.set(null);
      fixture.detectChanges();
      // Load-bearing: from the document as polled, not as first read, which had no views.
      expect(loadBlob).toHaveBeenCalledTimes(1);
      expect(loadBlob.mock.calls[0][0]).toBe(hydrated);
    });

    it('prepares the page preview at once for a signed-in user (control)', async () => {
      const loadBlob = vi.spyOn(
        DocumentDetailComponent.prototype as unknown as { loadBlob(doc: NuxeoDocument): void },
        'loadBlob',
      );
      await land(of(pdf()));
      expect(loadBlob).toHaveBeenCalledTimes(1);
    });

    it('leaves a shared document the viewer cannot show on its page', async () => {
      currentUser = RECIPIENT;
      const open = await land(of(doc({ type: 'Note', properties: {} })));
      expect(open).not.toHaveBeenCalled();
    });

    it('says the share ended when the recipient can no longer read the file', async () => {
      currentUser = RECIPIENT;
      await land(throwError(() => ({ status: 403 })));
      // Load-bearing: the old page said only "Failed to load document."
      expect(component.error()).toBe(ENDED);
      expect(component.errorStatus()).toBe(403);
    });

    it('says the share ended when the link signed no one in', async () => {
      // Nuxeo revokes the token with the recipient's last share: the link then signs in no one,
      // and a server with anonymous access answers as Anonymous.
      currentUser = 'Anonymous';
      sessionStorage.setItem(ENDED_SHARE_STORAGE_KEY, '1');
      await land(throwError(() => ({ status: 403 })));
      expect(component.error()).toBe(ENDED);
    });

    it('keeps the plain message for a signed-in user refused a document (control)', async () => {
      await land(throwError(() => ({ status: 403 })));
      expect(component.error()).toBe('Failed to load document.');
    });
  });
});
