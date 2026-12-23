import {
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  PACKAGED_COLLECTION_ACTIONS,
  PACKAGED_COLLECTION_CARD_ACTIONS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DocumentActionsService, DocumentOpener } from '@nuxeo/satori-platform/ui';
import { NO_ROUTER_PROVIDERS } from '../testing/no-router';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { Subject, firstValueFrom, of, throwError, type Observable } from 'rxjs';
import { type Mock, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';

import {
  CollectionService,
  CURRENT_USERNAME,
  DocumentDetailService,
  DirectoryService,
  SelectionService,
  BrowseContextService,
  CLIPBOARD_STORAGE_KEY,
  NuxeoDocument,
  addClipboardDocs,
} from '@nuxeo/satori-platform/nuxeo-client';

import { CollectionDetailComponent } from './collection-detail';
import { NxsToastService } from '@nuxeo/satori-platform/components';

const TEST_USERNAME = 'jdoe';

/**
 * Mocks declared with their FULL surface up front, and with explicit return types.
 *
 * Two reasons, both learned from `typecheck` after `nx test` was green:
 *
 * 1. `vi.fn(() => of(null))` infers `Observable<null>`, so a later
 *    `mockReturnValue(of(someDocument))` does not typecheck.
 * 2. TypeScript fixes an object literal's shape at declaration, so adding
 *    `mockDetailService.fetchPdfRendition = vi.fn(...)` inside a test is an error on a
 *    property that does not exist.
 *
 * Vitest strips types through esbuild, so neither shows up in a test run. Declaring the
 * whole surface here also makes the mock a readable statement of what this component
 * actually depends on.
 */
const obs =
  <T>(v: T) =>
  (): Observable<T> =>
    of(v);

const mockCollectionService = {
  getById: vi.fn((): Observable<NuxeoDocument | null> => of(null)),
  getCollectionMembers: vi.fn((): Observable<{ entries: NuxeoDocument[]; totalSize: number }> =>
    of({ entries: [], totalSize: 0 }),
  ),
  bulkDownload: vi.fn(obs(new Blob())),
  getSummaries: vi.fn((): Observable<unknown[]> => of([])),
  removeMembers: vi.fn((): Observable<void> => of(undefined)),
  updateProperties: vi.fn((): Observable<NuxeoDocument> => of({} as NuxeoDocument)),
  changes: () => new Map<string, number>(),
  recordRemoval: vi.fn(),
};

const mockDetailService = {
  getFullDocument: vi.fn((): Observable<NuxeoDocument | null> => of(null)),
  getDocumentPermissions: vi.fn((): Observable<NuxeoDocument> => of({} as NuxeoDocument)),
  fetchThumbnail: vi.fn((): Observable<Blob | null> => of(null)),
  fetchPdfRendition: vi.fn(obs(new Blob())),
  exportXml: vi.fn(obs(new Blob())),
  lockDocument: vi.fn((): Observable<NuxeoDocument | undefined> => of(undefined)),
  unlockDocument: vi.fn((): Observable<NuxeoDocument | undefined> => of(undefined)),
  subscribe: vi.fn(obs(undefined)),
  unsubscribe: vi.fn(obs(undefined)),
  trashDocument: vi.fn(obs(undefined)),
  sendNotificationEmailForPermission: vi.fn(obs(undefined)),
  blockPermissionInheritance: vi.fn(obs(undefined)),
  unblockPermissionInheritance: vi.fn(obs(undefined)),
  getAuditLog: vi.fn((): Observable<Record<string, unknown>> => of({ entries: [], totalSize: 0 })),
};

const mockDirectoryService = {
  getEventTypes: vi.fn((): Observable<{ id: string; displayLabel: string }[]> => of([])),
  getEventCategories: vi.fn((): Observable<{ id: string; displayLabel: string }[]> => of([])),
};

// `open` is deliberately typed loosely: several tests replace it with a two-argument
// implementation to capture the `data` a dialog was configured with.
const mockDialog = {
  open: vi.fn((..._args: unknown[]): { afterClosed: () => Observable<unknown> } => ({
    afterClosed: () => of(undefined),
  })),
};

const toast = { show: vi.fn(), error: vi.fn() };

const mockCollection: NuxeoDocument = {
  uid: 'collection-1',
  path: '/default-domain/workspaces/collections/test',
  type: 'Collection',
  state: 'project',
  title: 'Test Collection',
  lastModified: '2026-08-24T15:30:00.000Z',
  properties: {
    'dc:title': 'Test Collection',
    'dc:description': 'A test collection',
    'dc:creator': 'admin',
    'dc:created': '2026-08-20T10:00:00.000Z',
    'dc:modified': '2026-08-24T15:30:00.000Z',
    'dc:lastContributor': 'admin',
  },
  facets: [],
  contextParameters: {
    // The `permissions` enricher, not decoration: `canViewDocumentAuditLog()` reads it, so
    // without `Read` here every history assertion silently takes the "cannot audit" branch
    // and passes for the wrong reason.
    permissions: ['Read', 'Write', 'ReadWrite', 'Everything', 'WriteSecurity', 'Remove'],
    acls: [
      {
        name: 'local',
        aces: [
          {
            id: 'ace-admin',
            username: 'admin',
            permission: 'Everything',
            granted: true,
            creator: 'system',
            begin: null,
            end: null,
            status: 'effective',
            externalUser: false,
          },
        ],
      },
      {
        name: 'inherited',
        aces: [
          {
            id: 'ace-members',
            username: 'members',
            permission: 'Read',
            granted: true,
            creator: 'system',
            begin: null,
            end: null,
            status: 'effective',
            externalUser: false,
          },
        ],
      },
    ],
  },
};

/**
 * Build a document variant without casting.
 *
 * The alternative — `{ ...mockCollection, contextParameters: {...} } as any` — makes every
 * fixture immune to the very shape changes these tests exist to catch: if `NuxeoAce` gains a
 * required field, a cast fixture keeps compiling and the suite keeps passing while the
 * component is fed a shape the server never sends.
 */
function docWith(overrides: Partial<NuxeoDocument>): NuxeoDocument {
  return { ...mockCollection, ...overrides };
}

const documentActions = {
  preview: vi.fn(),
  copyText: vi.fn(() => true),
  documentLink: vi.fn(() => 'http://localhost/link'),
  download: vi.fn(),
};

describe('CollectionDetailComponent', () => {
  let component: CollectionDetailComponent;
  let fixture: ComponentFixture<CollectionDetailComponent>;
  /** What the page asked its host for. It navigates nowhere itself, so no Router is provided. */
  let emitted: {
    back: Mock;
    screen: Mock;
    location: Mock;
    deleted: Mock;
  };
  let opener: { open: Mock };

  /**
   * jsdom implements neither `URL.createObjectURL` nor `revokeObjectURL`, so the thumbnail path
   * threw `TypeError: URL.createObjectURL is not a function` as an *unhandled* error — which
   * Vitest reports with "this might cause false positive tests", and it was right: the tests
   * still passed while the code under them was blowing up.
   *
   * Stubbed with counters rather than bare no-ops, because create/revoke has to be checked as a
   * *pair*. This component keeps `thumbnailBlobUrls` and revokes on destroy precisely because an
   * earlier version dropped the previous batch's `SafeUrl`s without revoking the blobs behind
   * them, pinning a batch in memory per navigation.
   */
  const created: string[] = [];
  const revoked: string[] = [];
  let blobSeq = 0;

  // Installed once for the whole file, not per test with a restore in `afterEach`. Restoring
  // them put `undefined` back before TestBed's automatic fixture cleanup ran, so
  // `revokeThumbnails()` on destroy threw and the run failed with "1 component threw errors
  // during cleanup". jsdom never provided these at all, so a working stub is strictly better
  // than the absence it would be restored to.
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => {
    const url = `blob:mock/${(blobSeq += 1)}`;
    created.push(url);
    return url;
  });
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn((u: string) => {
    revoked.push(u);
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    created.length = 0;
    revoked.length = 0;

    mockCollectionService.getById.mockReturnValue(of(mockCollection));
    mockDetailService.getFullDocument.mockReturnValue(of(mockCollection));
    mockCollectionService.getCollectionMembers.mockReturnValue(of({ entries: [], totalSize: 0 }));
    // Reset explicitly: `vi.clearAllMocks()` clears call history but NOT an implementation
    // installed with `mockReturnValue`, so a Blob stubbed in one test leaked into every later
    // one and drove the unhandled error above.
    mockDetailService.fetchThumbnail.mockReturnValue(of(null));

    TestBed.overrideProvider(NxsToastService, { useValue: toast });
    opener = { open: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), testTranslateModule(), CollectionDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        // The packaged collection actions, as the app registers them.
        provideSatoriExtensions(() => ({
          slots: {
            [EXTENSION_SLOTS['collection-actions']]: PACKAGED_COLLECTION_ACTIONS,
            [EXTENSION_SLOTS['collection-card-menu']]: PACKAGED_COLLECTION_CARD_ACTIONS,
          },
        })),
        ...NO_ROUTER_PROVIDERS,
        { provide: DocumentOpener, useFactory: () => opener },
        // The shared service that previews and links reads the router itself; it is the host's.
        { provide: DocumentActionsService, useValue: documentActions },
        // The token defaults to `() => null`, so without this the lock-owner assertions
        // below would pass against null whether the component read the acting user or not.
        { provide: CURRENT_USERNAME, useValue: () => TEST_USERNAME },
        { provide: CollectionService, useValue: mockCollectionService },
        { provide: DocumentDetailService, useValue: mockDetailService },
        { provide: DirectoryService, useValue: mockDirectoryService },
        {
          provide: AppConfigService,
          useValue: {
            featureToggle: (_id: string, fallback: boolean) => fallback,
            manifest: () => ({ extensionLayers: [] }),
          },
        },
        { provide: MatDialog, useValue: mockDialog },
      ],
    })
      .overrideComponent(CollectionDetailComponent, {
        set: { imports: [], template: '<div></div>' },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    emitted = { back: vi.fn(), screen: vi.fn(), location: vi.fn(), deleted: vi.fn() };
    component.backToCollections.subscribe(emitted.back);
    component.screenRequested.subscribe(emitted.screen);
    component.locationRequested.subscribe(emitted.location);
    component.deleted.subscribe(emitted.deleted);
    // The host says which collection; the page reads no route.
    fixture.componentRef.setInput('collectionId', 'collection-1');
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should load collection on init', () => {
    expect(mockDetailService.getFullDocument).toHaveBeenCalledWith('collection-1');
  });

  it('should fallback to collectionService if detailService fails', () => {
    mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('Not found')));
    mockCollectionService.getById.mockReturnValue(of(mockCollection));

    component['loadCollection']();

    expect(mockCollectionService.getById).toHaveBeenCalledWith('collection-1');
  });

  describe('computed signals', () => {
    it('should compute breadcrumbItems from collection path', () => {
      component.collection.set(mockCollection);
      const items = component.breadcrumbItems();
      expect(items.length).toBeGreaterThan(0);
      expect(items[0].routerLink).toContain('/browse');
      expect(items.every((item) => item.href === undefined)).toBe(true);
    });

    it('should return empty array when collection has no path', () => {
      component.collection.set(docWith({ path: undefined }));
      expect(component.breadcrumbItems()).toEqual([]);
    });

    it('should use cached breadcrumbs for same collection path', () => {
      component.collection.set(mockCollection);
      const firstCall = component.breadcrumbItems();
      // Second call with same path should return cached result
      const secondCall = component.breadcrumbItems();
      expect(firstCall).toBe(secondCall); // Same reference = cache hit
    });

    it('should check if collection is in clipboard', () => {
      component['collectionUid'] = 'collection-1';
      component.clipboardDocs.set([{ uid: 'collection-1', title: 'Test' }]);
      expect(component.isInClipboard()).toBe(true);
    });
  });

  describe('breadcrumbs', () => {
    it('links each parent folder in the app, and does not throw on a literal percent sign', () => {
      component.collection.set(
        docWith({ path: '/default-domain/workspaces/100% done/Q3 collection' }),
      );
      expect(component.breadcrumbItems()).toEqual([
        { label: 'default-domain', routerLink: '/browse/default-domain' },
        { label: 'workspaces', routerLink: '/browse/default-domain/workspaces' },
        { label: '100% done', routerLink: '/browse/default-domain/workspaces/100% done' },
      ]);
      expect(component.breadcrumbsId).toBe('nxs.primitives.breadcrumbs');
    });
  });

  describe('goToCollections', () => {
    it('asks its host for the list of collections, and navigates nowhere itself', () => {
      component.goToCollections();

      expect(emitted.back).toHaveBeenCalledTimes(1);
    });
  });

  describe('with no router', () => {
    it('loads the collection it is given and stands on its own', () => {
      expect(mockDetailService.getFullDocument).toHaveBeenCalledWith('collection-1');
    });

    it('loads the other collection when the host gives it another id', () => {
      mockDetailService.getFullDocument.mockClear();
      fixture.componentRef.setInput('collectionId', 'collection-2');
      fixture.detectChanges();

      expect(mockDetailService.getFullDocument).toHaveBeenCalledWith('collection-2');
    });

    it('shows nothing of the last collection when the host clears the id', () => {
      component.collection.set(docWith({ uid: 'collection-1' }));
      component.loadState.set('loaded');
      component.members.set([docWith({ uid: 'doc-1' })]);
      component.totalSize.set(1);

      fixture.componentRef.setInput('collectionId', '');
      fixture.detectChanges();

      expect(component.collection()).toBeNull();
      expect(component.members()).toEqual([]);
      expect(component.totalSize()).toBe(0);
      expect(component.loadState()).not.toBe('loaded');
    });

    it('ignores a read that answers after the host cleared the id', () => {
      const late = new Subject<NuxeoDocument>();
      mockDetailService.getFullDocument.mockReturnValueOnce(late);
      fixture.componentRef.setInput('collectionId', 'collection-3');
      fixture.detectChanges();

      fixture.componentRef.setInput('collectionId', '');
      fixture.detectChanges();
      late.next(docWith({ uid: 'collection-3' }));

      expect(component.collection()).toBeNull();
      expect(component.loadState()).not.toBe('loaded');
    });
  });

  describe('onRowClick', () => {
    it("opens a member in the full-screen viewer among the page's members, not on its page", () => {
      const open = opener.open;
      const doc = docWith({ uid: 'doc-123', type: 'File' });
      const other = docWith({ uid: 'doc-456', type: 'File' });
      component.members.set([doc, other]);

      component.onRowClick(doc);

      expect(open).toHaveBeenCalledWith(doc, { among: [doc, other] });
    });
  });

  describe('selection', () => {
    it('keeps the ticked members in the shared selection, so the app bar offers their actions', () => {
      const selection = TestBed.inject(SelectionService);
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(
        of({
          entries: [
            docWith({ uid: 'doc1', title: 'Doc 1', type: 'File' }),
            docWith({ uid: 'doc2', title: 'Doc 2', type: 'Note' }),
          ],
          totalSize: 2,
        }),
      );
      component.loadMembers();

      component.onSelectionChange(['doc1', 'doc2']);

      expect([...selection.selectedIds()]).toEqual(['doc1', 'doc2']);
      expect(selection.selectedLabels().get('doc2')).toBe('Doc 2');
      expect(selection.selectedTypes().get('doc1')).toBe('File');
      expect(component.selectedIds()).toEqual(['doc1', 'doc2']);
      expect(component.selectedMembers().map((member) => member.uid)).toEqual(['doc1', 'doc2']);
    });
  });

  describe('members deleted from the app bar', () => {
    it('reads the members and the count again when the app asks for a refresh', () => {
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(of({ entries: [], totalSize: 0 }));
      fixture.detectChanges();
      mockCollectionService.getCollectionMembers.mockClear();

      TestBed.inject(BrowseContextService).requestTreeRefresh();
      fixture.detectChanges();

      expect(mockCollectionService.getCollectionMembers).toHaveBeenCalledTimes(1);
    });
  });

  describe('editCollection', () => {
    it('should open edit dialog', () => {
      component.collection.set(mockCollection);
      mockDialog.open.mockReturnValue({ afterClosed: () => of({ title: 'Updated' }) });

      component.editCollection();

      expect(mockDialog.open).toHaveBeenCalled();
    });

    it('should do nothing when no collection', () => {
      component.collection.set(null);
      component.editCollection();
      expect(mockDialog.open).not.toHaveBeenCalled();
    });
  });

  describe('toggleLock', () => {
    it('should lock document when not locked', () => {
      component.collection.set(mockCollection);
      component.isLocked.set(false);
      mockDetailService.lockDocument.mockReturnValue(of(undefined));

      component.toggleLock();

      expect(mockDetailService.lockDocument).toHaveBeenCalledWith('collection-1');
    });

    it('should unlock document when locked', () => {
      component.collection.set(mockCollection);
      component.isLocked.set(true);
      mockDetailService.unlockDocument.mockReturnValue(of(undefined));

      component.toggleLock();

      expect(mockDetailService.unlockDocument).toHaveBeenCalledWith('collection-1');
    });

    it('should do nothing when action in progress', () => {
      component.actionInProgress.set('locking');
      component.toggleLock();
      expect(mockDetailService.lockDocument).not.toHaveBeenCalled();
    });

    it('records the acting user as the lock owner, not a fixed account', () => {
      component.collection.set(mockCollection);
      component.isLocked.set(false);
      mockDetailService.lockDocument.mockReturnValue(of(undefined));

      component.toggleLock();

      expect(component.lockOwner()).toBe(TEST_USERNAME);
    });

    it('clears the lock owner on unlock', () => {
      component.collection.set(mockCollection);
      component.isLocked.set(true);
      mockDetailService.unlockDocument.mockReturnValue(of(undefined));

      component.toggleLock();

      expect(component.lockOwner()).toBeNull();
    });
  });

  describe('lock owner and who may unlock', () => {
    const LOCKED_AT = '2026-08-24T10:00:00.000Z';
    /** What Nuxeo's lock policy leaves a non-owner with ReadWrite: Write is gone, Read is not. */
    const readOnly = { permissions: ['Read', 'ReadWrite', 'Browse'] };

    function load(collection: NuxeoDocument): void {
      mockDetailService.getFullDocument.mockReturnValue(of(collection));
      component['loadCollection']();
    }

    it('opens a collection locked earlier as locked, with its owner and date', () => {
      load(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT }));

      expect(component.isLocked()).toBe(true);
      expect(component.lockOwner()).toBe('alice');
      expect(component.lockTooltip()).toBe('Locked by alice on August 24, 2026');
    });

    it('keeps the lock state when the full read fails and the fallback answers', () => {
      component.isLocked.set(false);
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('enricher')));
      mockCollectionService.getById.mockReturnValue(
        of(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT })),
      );

      component['loadCollection']();

      expect(component.isLocked()).toBe(true);
      expect(component.lockTooltip()).toBe('Locked by alice on August 24, 2026');
    });

    it.each([
      [
        'succeeds',
        (pending: Subject<NuxeoDocument>) =>
          pending.next(docWith({ lockOwner: TEST_USERNAME, lockCreated: LOCKED_AT })),
      ],
      [
        'is refused',
        (pending: Subject<NuxeoDocument>) => pending.error(new HttpErrorResponse({ status: 409 })),
      ],
    ])('ignores a Lock that %s after navigating to another collection', (_how, settle) => {
      load(docWith({ lockOwner: null, lockCreated: null }));
      const pending = new Subject<NuxeoDocument>();
      mockDetailService.lockDocument.mockReturnValue(pending);

      component.toggleLock();
      component['collectionUid'] = 'collection-2';
      toast.show.mockClear();
      toast.error.mockClear();
      settle(pending);

      expect(mockDetailService.lockDocument).toHaveBeenCalledWith('collection-1');
      expect(component.isLocked()).toBe(false);
      expect(component.lockOwner()).toBeNull();
      expect(component.actionInProgress()).toBeNull();
      expect(toast.show).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('offers no lock action while the next collection is still loading', () => {
      load(docWith({}));
      mockDetailService.getFullDocument.mockReturnValue(new Subject<NuxeoDocument | null>());
      component['collectionUid'] = 'collection-2';

      component['loadCollection']();
      component.toggleLock();

      expect(component.showsLockAction()).toBe(false);
      expect(mockDetailService.lockDocument).not.toHaveBeenCalled();
    });

    it('lets a lock request from the previous collection neither hold nor clear the busy flag', () => {
      load(docWith({ lockOwner: null, lockCreated: null }));
      const first = new Subject<NuxeoDocument>();
      mockDetailService.lockDocument.mockReturnValueOnce(first);
      component.toggleLock();

      // What the route subscription does before it switches `collectionUid`.
      component['releaseLockRequest']();
      component['collectionUid'] = 'collection-2';
      expect(component.actionInProgress()).toBeNull();

      load(docWith({ uid: 'collection-2', lockOwner: null, lockCreated: null }));
      mockDetailService.lockDocument.mockReturnValueOnce(new Subject<NuxeoDocument>());
      component.toggleLock();
      first.next(docWith({ lockOwner: TEST_USERNAME, lockCreated: LOCKED_AT }));

      expect(mockDetailService.lockDocument).toHaveBeenLastCalledWith('collection-2');
      expect(component.actionInProgress()).toBe('lock');
      expect(component.isLocked()).toBe(false);
    });

    it('ignores a read that lands after navigating to another collection', () => {
      const late = new Subject<NuxeoDocument | null>();
      mockDetailService.getFullDocument.mockReturnValue(late);
      component['loadCollection']();
      component['collectionUid'] = 'collection-2';
      load(docWith({ uid: 'collection-2', lockOwner: null, lockCreated: null }));

      late.next(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT }));

      expect(component.collection()?.uid).toBe('collection-2');
      expect(component.isLocked()).toBe(false);
    });

    it('ignores a fallback that lands after navigating to another collection', () => {
      const late = new Subject<NuxeoDocument | null>();
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('enricher')));
      mockCollectionService.getById.mockReturnValue(late);
      component['loadCollection']();
      component['collectionUid'] = 'collection-2';
      load(docWith({ uid: 'collection-2', lockOwner: null, lockCreated: null }));

      late.next(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT }));

      expect(component.collection()?.uid).toBe('collection-2');
      expect(component.isLocked()).toBe(false);
    });

    it('keeps a reader read-only when the fallback answers for a locked collection', () => {
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('enricher')));
      mockCollectionService.getById.mockReturnValue(
        of(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT, contextParameters: readOnly })),
      );

      component['loadCollection']();

      expect(component.showsLockAction()).toBe(true);
      expect(component.canEditCollection()).toBe(false);
    });

    it('does not carry a previous lock into a fallback read of an unlocked collection', () => {
      load(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT }));
      mockDetailService.getFullDocument.mockReturnValue(throwError(() => new Error('enricher')));
      mockCollectionService.getById.mockReturnValue(
        of(docWith({ lockOwner: null, lockCreated: null })),
      );

      component['loadCollection']();

      expect(component.isLocked()).toBe(false);
      expect(component.lockOwner()).toBeNull();
    });

    it('has no lock tooltip while unlocked', () => {
      load(docWith({ lockOwner: null, lockCreated: null }));

      expect(component.isLocked()).toBe(false);
      expect(component.lockTooltip()).toBeNull();
    });

    it('shows a locked collection to a user the lock policy left read-only, without letting them unlock', () => {
      load(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT, contextParameters: readOnly }));

      expect(component.showsLockAction()).toBe(true);
      expect(component.canEditCollection()).toBe(false);

      component.toggleLock();

      expect(mockDetailService.unlockDocument).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(
        "You can't unlock this document because it is locked by another user.",
      );
    });

    it('offers no lock action on a version, which carries the Immutable facet', () => {
      load(docWith({ lockOwner: 'alice', lockCreated: LOCKED_AT, facets: ['Immutable'] }));

      expect(component.showsLockAction()).toBe(false);
    });

    it('offers no lock action on the repository root', () => {
      load(docWith({ type: 'Root' }));

      expect(component.showsLockAction()).toBe(false);
    });

    it('does not offer Lock to a read-only user on an unlocked collection', () => {
      load(docWith({ contextParameters: readOnly }));

      expect(component.showsLockAction()).toBe(false);
    });

    it('records the owner and date the server returns from Lock', () => {
      load(docWith({}));
      mockDetailService.lockDocument.mockReturnValue(
        of(docWith({ lockOwner: TEST_USERNAME, lockCreated: '2026-09-01T08:00:00.000Z' })),
      );

      component.toggleLock();

      expect(component.lockTooltip()).toBe(`Locked by ${TEST_USERNAME} on September 1, 2026`);
    });

    it.each([
      [false, 409, 'Document already locked by another user, please refresh your page.'],
      [false, 403, "You don't have permission to lock this document."],
      [true, 409, "You can't unlock this document because it is locked by another user."],
      [true, 403, "You don't have permission to unlock this document."],
      [true, 500, 'Action failed'],
    ])('locked=%s: explains a %i refusal specifically', (locked, status, message) => {
      load(docWith(locked ? { lockOwner: TEST_USERNAME, lockCreated: LOCKED_AT } : {}));
      const refusal = throwError(() => new HttpErrorResponse({ status }));
      mockDetailService.lockDocument.mockReturnValue(refusal);
      mockDetailService.unlockDocument.mockReturnValue(refusal);

      component.toggleLock();

      expect(toast.error).toHaveBeenCalledWith(message);
      expect(component.isLocked()).toBe(locked);
      expect(component.actionInProgress()).toBeNull();
    });
  });

  describe('messages with Undo', () => {
    beforeEach(() => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
    });

    it('says the collection is locked, naming it, and Undo unlocks it without a second message', () => {
      component.isLocked.set(false);
      mockDetailService.lockDocument.mockReturnValue(of(undefined));
      mockDetailService.unlockDocument.mockReturnValue(of(undefined));

      component.toggleLock();
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('“Test Collection” is locked. Only you can change it.');
      expect(options.action.label).toBe('Undo');

      options.action.run();
      expect(mockDetailService.unlockDocument).toHaveBeenCalledWith('collection-1');
      expect(component.isLocked()).toBe(false);
      expect(toast.show).toHaveBeenCalledTimes(1);
    });

    it('says the collection is unlocked, and Undo locks it again', () => {
      component.isLocked.set(true);
      mockDetailService.unlockDocument.mockReturnValue(of(undefined));
      mockDetailService.lockDocument.mockReturnValue(of(undefined));

      component.toggleLock();
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('“Test Collection” is unlocked.');

      options.action.run();
      expect(mockDetailService.lockDocument).toHaveBeenCalledWith('collection-1');
    });

    it('says the person is following it, and Undo stops it', () => {
      component.isSubscribed.set(false);
      mockDetailService.subscribe.mockReturnValue(of(undefined));
      mockDetailService.unsubscribe.mockReturnValue(of(undefined));

      component.toggleSubscription();
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('You are now following “Test Collection”.');

      options.action.run();
      expect(mockDetailService.unsubscribe).toHaveBeenCalledWith('collection-1');
      expect(component.isSubscribed()).toBe(false);
      expect(toast.show).toHaveBeenCalledTimes(1);
    });

    it('says the person stopped following it, and Undo follows again', () => {
      component.isSubscribed.set(true);
      mockDetailService.unsubscribe.mockReturnValue(of(undefined));
      mockDetailService.subscribe.mockReturnValue(of(undefined));

      component.toggleSubscription();
      expect(toast.show.mock.calls[0][0]).toBe('You stopped following “Test Collection”.');

      toast.show.mock.calls[0][1].action.run();
      expect(mockDetailService.subscribe).toHaveBeenCalledWith('collection-1');
    });
  });

  describe('the collection as the rules and handlers see it', () => {
    it('publishes the collection in focus, and withdraws it with the page', () => {
      const context = TestBed.inject(ExtensionRuleContextService);
      component.collection.set(mockCollection);
      TestBed.tick();
      expect(context.document()?.uid).toBe(mockCollection.uid);

      fixture.destroy();
      expect(context.document()).toBeNull();
    });

    it('lets a handler a customer registered answer ahead of the page’s own', () => {
      const mine = vi.fn();
      TestBed.inject(ExtensionActionRegistry).register({
        'app.collectionActions.export': { execute: mine },
      });
      const exportSpy = vi.spyOn(component, 'exportCollection');
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';

      component.runToolbarEntry({ id: 'app.collectionActions.export', label: 'Export' });

      expect(mine).toHaveBeenCalled();
      expect(exportSpy).not.toHaveBeenCalled();
    });

    it('ignores a follow answer for a visit that has ended', () => {
      const late = new Subject<undefined>();
      mockDetailService.subscribe.mockReturnValueOnce(late);
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.isSubscribed.set(false);
      component.toggleSubscription();
      expect(component.actionInProgress()).toBe('subscribe');

      component['releaseLockRequest']();
      component['collectionUid'] = 'collection-2';
      late.next(undefined);

      expect(component.actionInProgress()).toBeNull();
      expect(component.isSubscribed()).toBe(false);
    });
  });

  describe('a read that was on its way when the details were saved', () => {
    const saved = {
      ...mockCollection,
      properties: { ...mockCollection.properties, 'dc:description': 'Saved' },
    };

    it('does not land over what was saved, and still ends loaded', () => {
      const late = new Subject<NuxeoDocument>();
      mockDetailService.getFullDocument.mockReturnValueOnce(late).mockReturnValueOnce(of(saved));
      component['collectionUid'] = mockCollection.uid;
      component['requestedUid'].set(mockCollection.uid);
      component.collection.set(mockCollection);
      component['loadCollection']();
      expect(component.loadState()).toBe('loading');

      component.saveDetails({ 'dc:description': 'Saved' });
      late.next({
        ...mockCollection,
        properties: { ...mockCollection.properties, 'dc:description': 'Old' },
      });

      expect(component.loadState()).toBe('loaded');
      expect(component.collection()?.properties['dc:description']).toBe('Saved');
    });
  });

  describe('saving details while another collection loads', () => {
    it('writes nothing until the collection on screen has loaded', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-2';
      component.loadState.set('loading');
      mockCollectionService.updateProperties.mockClear();

      component.saveDetails({ 'dc:description': 'x' });

      expect(mockCollectionService.updateProperties).not.toHaveBeenCalled();
    });

    it('keeps the panel and the save through a refresh of the same collection', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = mockCollection.uid;
      component['requestedUid'].set(mockCollection.uid);
      component.loadState.set('loading');
      mockCollectionService.updateProperties.mockClear();

      expect(component['detailsReady']()).toBe(true);
      component.saveDetails({ 'dc:description': 'x' });
      expect(mockCollectionService.updateProperties).toHaveBeenCalled();
    });

    it('hides the panel while another collection loads', () => {
      component.collection.set(mockCollection);
      component['requestedUid'].set('collection-2');

      expect(component['detailsReady']()).toBe(false);
    });
  });

  describe('Undo against newer requests of its own kind, and unrelated ones', () => {
    beforeEach(() => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
    });

    it('does not overwrite a newer lock request that has already completed', () => {
      component.isLocked.set(false);
      component.toggleLock();
      const late = new Subject<NuxeoDocument | undefined>();
      mockDetailService.unlockDocument.mockReturnValueOnce(late);
      toast.show.mock.calls[0][1].action.run();

      // A newer lock request (the page's own) completes first.
      mockDetailService.unlockDocument.mockReturnValueOnce(of(undefined));
      component.toggleLock();
      expect(component.isLocked()).toBe(false);
      component.isLocked.set(true);
      late.next(undefined);

      expect(component.isLocked()).toBe(true);
    });

    it('still applies a lock Undo while an unrelated follow request is pending', () => {
      component.isLocked.set(false);
      component.toggleLock();
      const lateUndo = new Subject<NuxeoDocument | undefined>();
      mockDetailService.unlockDocument.mockReturnValueOnce(lateUndo);
      toast.show.mock.calls[0][1].action.run();

      mockDetailService.subscribe.mockReturnValueOnce(new Subject<undefined>());
      component.isSubscribed.set(false);
      component.toggleSubscription();
      expect(component.actionInProgress()).toBe('subscribe');
      lateUndo.next(undefined);

      expect(component.isLocked()).toBe(false);
    });
  });

  describe('Undo while a request is in flight', () => {
    it('leaves the request’s busy flag to the request, which still clears it', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
      component.isLocked.set(false);
      component.toggleLock();
      const { run } = toast.show.mock.calls[0][1].action;

      const pending = new Subject<NuxeoDocument | undefined>();
      // The first request left the collection locked, so the next one unlocks.
      mockDetailService.unlockDocument.mockReturnValueOnce(pending);
      component.toggleLock();
      expect(component.actionInProgress()).toBe('lock');

      run();
      pending.next(undefined);

      expect(component.actionInProgress()).toBeNull();
    });
  });

  describe('a late Undo answer', () => {
    it('does not overwrite state set by a newer lock or follow request', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
      const lateLock = new Subject<NuxeoDocument | undefined>();
      const lateFollow = new Subject<undefined>();

      component.isLocked.set(false);
      component.toggleLock();
      mockDetailService.unlockDocument.mockReturnValueOnce(lateLock);
      toast.show.mock.calls[0][1].action.run();
      component.isSubscribed.set(false);
      component.toggleSubscription();
      mockDetailService.unsubscribe.mockReturnValueOnce(lateFollow);
      toast.show.mock.calls[1][1].action.run();

      // Newer requests (here, a move to another collection and back) replace both.
      component['releaseLockRequest']();
      component.isLocked.set(true);
      component.isSubscribed.set(true);
      lateLock.next(undefined);
      lateFollow.next(undefined);

      expect(component.isLocked()).toBe(true);
      expect(component.isSubscribed()).toBe(true);
    });
  });

  describe('Undo after moving to another collection', () => {
    beforeEach(() => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
    });

    it('puts back the lock of the collection it was done to, and leaves the one on screen alone', () => {
      component.isLocked.set(false);
      mockDetailService.lockDocument.mockClear();
      mockDetailService.unlockDocument.mockClear();
      component.toggleLock();
      const { run } = toast.show.mock.calls[0][1].action;

      // The page is reused for another collection, which is locked.
      component['collectionUid'] = 'collection-2';
      component.isLocked.set(true);
      run();

      expect(mockDetailService.unlockDocument).toHaveBeenCalledWith('collection-1');
      expect(mockDetailService.unlockDocument).not.toHaveBeenCalledWith('collection-2');
      expect(component.isLocked()).toBe(true);
    });

    it('puts back the following of the collection it was done to, and leaves the one on screen alone', () => {
      component.isSubscribed.set(false);
      mockDetailService.subscribe.mockClear();
      mockDetailService.unsubscribe.mockClear();
      component.toggleSubscription();
      const { run } = toast.show.mock.calls[0][1].action;

      component['collectionUid'] = 'collection-2';
      component.isSubscribed.set(true);
      run();

      expect(mockDetailService.unsubscribe).toHaveBeenCalledWith('collection-1');
      expect(component.isSubscribed()).toBe(true);
    });

    it('says so when Undo cannot put the lock back', () => {
      component.isLocked.set(false);
      component.toggleLock();
      const { run } = toast.show.mock.calls[0][1].action;
      mockDetailService.unlockDocument.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      run();

      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe('toggleSubscription', () => {
    it('should subscribe when not subscribed', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.isSubscribed.set(false);
      mockDetailService.subscribe.mockReturnValue(of(undefined));

      component.toggleSubscription();

      expect(mockDetailService.subscribe).toHaveBeenCalledWith('collection-1');
    });

    it('should unsubscribe when subscribed', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.isSubscribed.set(true);
      mockDetailService.unsubscribe.mockReturnValue(of(undefined));

      component.toggleSubscription();

      expect(mockDetailService.unsubscribe).toHaveBeenCalledWith('collection-1');
    });

    it('should do nothing when action in progress', () => {
      component.actionInProgress.set('subscribing');
      component.toggleSubscription();
      expect(mockDetailService.subscribe).not.toHaveBeenCalled();
    });
  });

  describe('deleteCollection', () => {
    it('should delete after confirmation', async () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      mockDialog.open.mockReturnValue({ afterClosed: () => of(true) });
      mockDetailService.trashDocument.mockReturnValue(of(undefined));
      component.deleteCollection();

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockDialog.open).toHaveBeenCalled();
      expect(mockDetailService.trashDocument).toHaveBeenCalledWith('collection-1');
      // Back to the grid, as the design has it. NXSAT-204 sent the person to the collection's
      // parent folder because `/collections` once 404ed for a personal collection; it is the grid
      // now, and lists every collection the person can see, personal ones included.
      expect(emitted.deleted).toHaveBeenCalledTimes(1);
    });

    it('asks in the design’s words, saying the files stay, then says it is deleting and when it is done', async () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.actionInProgress.set(null);
      toast.show.mockClear();
      let asked: { title?: string; message?: string; confirmLabel?: string } | undefined;
      mockDialog.open.mockImplementation((...args: unknown[]) => {
        asked = (args[1] as { data?: typeof asked })?.data;
        return { afterClosed: () => of(true) };
      });
      mockDetailService.trashDocument.mockReturnValue(of(undefined));

      component.deleteCollection();
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(asked?.title).toBe('Delete this collection?');
      expect(asked?.message).toMatch(
        /^“Test Collection” will be deleted\. Its \d+ items? stay where they are/,
      );
      expect(asked?.confirmLabel).toBe('Delete collection');
      expect(mockCollectionService.recordRemoval).toHaveBeenCalledWith('collection-1');
      expect(toast.show.mock.calls.map((c) => c[0])).toEqual([
        'Deleting “Test Collection” in the background…',
        '“Test Collection” was deleted. Its files were not touched.',
      ]);
      mockDialog.open.mockImplementation(() => ({ afterClosed: () => of(undefined) }));
    });

    it('should not delete when cancelled', () => {
      component.collection.set(mockCollection);
      mockDialog.open.mockReturnValue({ afterClosed: () => of(false) });

      component.deleteCollection();

      expect(mockDetailService.trashDocument).not.toHaveBeenCalled();
    });

    it('should do nothing when action in progress', () => {
      component.actionInProgress.set('deleting');
      component.deleteCollection();
      expect(mockDialog.open).not.toHaveBeenCalled();
    });
  });

  describe('toggleClipboard', () => {
    afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

    it('keeps a file the viewer added meanwhile, and shows it', () => {
      localStorage.removeItem(CLIPBOARD_STORAGE_KEY);
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.clipboardDocs.set([]);
      // The full-screen viewer over the page adds a member to the clipboard.
      addClipboardDocs([{ uid: 'member-1', title: 'a.pdf', type: 'File' }]);
      expect(component.clipboardDocs().map((doc) => doc.uid)).toEqual(['member-1']);

      component.toggleClipboard();

      // Load-bearing: the member is still on the clipboard, not overwritten by the page's copy.
      const stored = JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]') as {
        uid: string;
      }[];
      expect(stored.map((doc) => doc.uid)).toEqual(['member-1', 'collection-1']);
      expect(component.clipboardDocs().map((doc) => doc.uid)).toEqual(['member-1', 'collection-1']);
    });

    it('should add to clipboard when not present', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.clipboardDocs.set([]);

      component.toggleClipboard();

      expect(component.clipboardDocs().length).toBe(1);
      expect(component.clipboardDocs()[0]?.uid).toBe('collection-1');
    });

    it('should remove from clipboard when present', () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';
      component.clipboardDocs.set([{ uid: 'collection-1', title: 'Test' }]);

      component.toggleClipboard();

      expect(component.clipboardDocs().length).toBe(0);
    });

    describe('when storage refuses the write', () => {
      let setItem: { mockRestore(): void } | undefined;
      let changed: Mock<(event: Event) => void>;
      beforeEach(() => {
        component.collection.set(mockCollection);
        component['collectionUid'] = 'collection-1';
        toast.show.mockClear();
        toast.error.mockClear();
        changed = vi.fn<(event: Event) => void>();
        window.addEventListener('clipboard-changed', changed);
        setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        });
      });
      afterEach(() => {
        setItem?.mockRestore();
        window.removeEventListener('clipboard-changed', changed);
      });

      it('says the collection was not added, and tells no view of a change', () => {
        component.clipboardDocs.set([]);

        component.toggleClipboard();

        // Load-bearing: not "Added to clipboard" for a collection that was not kept.
        expect(toast.error).toHaveBeenCalledWith('Failed to add items to clipboard.');
        expect(toast.show).not.toHaveBeenCalled();
        expect(component.clipboardDocs()).toEqual([]);
        expect(changed).not.toHaveBeenCalled();
      });

      it('says the collection was not removed, and keeps it on the clipboard', () => {
        // Stored for real, as the toggle reads what is stored: written past the refusing spy.
        setItem?.mockRestore();
        localStorage.setItem(
          CLIPBOARD_STORAGE_KEY,
          JSON.stringify([{ uid: 'collection-1', title: 'Test' }]),
        );
        setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        });
        component.clipboardDocs.set([{ uid: 'collection-1', title: 'Test' }]);

        component.toggleClipboard();

        expect(toast.error).toHaveBeenCalledWith('Failed to remove items from clipboard.');
        expect(toast.show).not.toHaveBeenCalled();
        expect(component.clipboardDocs()).toEqual([{ uid: 'collection-1', title: 'Test' }]);
        expect(changed).not.toHaveBeenCalled();
      });
    });

    it('should do nothing when no collection', () => {
      component.collection.set(null);
      const initialDocs = component.clipboardDocs();
      component.toggleClipboard();
      expect(component.clipboardDocs()).toEqual(initialDocs);
    });
  });

  describe('exportCollection', () => {
    it('should open export dialog', () => {
      component.collection.set(mockCollection);
      mockDialog.open.mockReturnValue({ afterClosed: () => of(undefined) });

      component.exportCollection();

      expect(mockDialog.open).toHaveBeenCalled();
    });

    it('says what is being exported once the dialog closes with formats', () => {
      component.collection.set(mockCollection);
      mockDialog.open.mockReturnValue({ afterClosed: () => of({ formats: ['zip'] }) });

      component.exportCollection();

      expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('as ZIP'));
    });

    /**
     * The `exportFn` passed into the dialog is a closure the dialog calls later, so opening the
     * dialog does not execute any of its branches. Pulling it out of the dialog config and invoking
     * it is the only way to notice that a format routes to the wrong service call, which a "dialog
     * opened" assertion cannot see.
     */
    it('should give the dialog the collection, with no renditions, and route each format', async () => {
      component.collection.set(mockCollection);
      component['collectionUid'] = 'collection-1';

      type ExportCapture = {
        targets: { uid: string; title: string }[];
        renditions: boolean;
        exportFn: (type: 'thumbnail' | 'pdf' | 'zip' | 'xml') => Observable<{ filename: string }[]>;
      };
      let captured: ExportCapture | undefined;
      mockDialog.open.mockImplementation((...args: unknown[]) => {
        captured = (args[1] as { data?: ExportCapture })?.data;
        return { afterClosed: () => of(undefined) };
      });

      component.exportCollection();
      if (!captured) throw new Error('the dialog was given no data');
      const { exportFn, targets, renditions } = captured;

      expect(targets).toEqual([{ uid: 'collection-1', title: 'Test Collection' }]);
      // A collection has no thumbnail or PDF of its own.
      expect(renditions).toBe(false);

      mockCollectionService.bulkDownload.mockReturnValue(of(new Blob()));
      mockDetailService.exportXml.mockReturnValue(of(new Blob()));

      // Its ZIP holds the files it refers to, not the collection document's own export.
      const zip = await firstValueFrom(exportFn('zip'));
      expect(mockCollectionService.bulkDownload).toHaveBeenCalledWith(
        'collection-1',
        'Test Collection.zip',
      );
      expect(zip.map((file) => file.filename)).toEqual(['Test Collection.zip']);

      await firstValueFrom(exportFn('xml'));
      expect(mockDetailService.exportXml).toHaveBeenCalledWith('collection-1');

      mockDialog.open.mockImplementation(() => ({ afterClosed: () => of(undefined) }));
    });
  });

  describe('member thumbnails', () => {
    const members: NuxeoDocument[] = [
      docWith({ uid: 'doc1', title: 'Doc 1', type: 'File' }),
      docWith({ uid: 'doc2', title: 'Doc 2', type: 'File' }),
    ];

    beforeEach(() => {
      component['collectionUid'] = 'collection-1';
      mockDetailService.fetchThumbnail.mockReturnValue(of(new Blob(['x'])));
      mockCollectionService.getCollectionMembers.mockReturnValue(
        of({ entries: members, totalSize: 2 }),
      );
    });

    /**
     * Each member's `nxs-thumbnail` fetches, shows and revokes its own image, so the page must not
     * mint an object URL for one: the blob-URL rule is held in one place.
     */
    it('mints no object URL for a member thumbnail', () => {
      component.loadMembers();

      expect(component.members()).toHaveLength(2);
      expect(mockDetailService.fetchThumbnail).not.toHaveBeenCalled();
      expect(created).toEqual([]);
    });
  });

  describe('loadMembers', () => {
    it('should load collection members', () => {
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(
        of({
          entries: [
            docWith({ uid: 'doc1', title: 'Doc 1' }),
            docWith({ uid: 'doc2', title: 'Doc 2' }),
          ],
          totalSize: 2,
        }),
      );

      component.loadMembers();

      expect(mockCollectionService.getCollectionMembers).toHaveBeenCalledWith(
        'collection-1',
        50,
        { currentPageIndex: 0, sort: [] },
        { withLocation: true },
      );
      expect(component.members().length).toBe(2);
      expect(component.totalSize()).toBe(2);
    });

    it('pages on the server, keeping the order, and reports a next page', () => {
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(
        of({ entries: [docWith({ uid: 'doc51' })], totalSize: 60, isNextPageAvailable: true }),
      );
      component.onMemberSortChange({ key: 'modified', direction: 'desc' });
      // The pager sets the page it moved to, then asks the page to load it.
      component.memberPageIndex.set(1);
      component.onMemberPageChange();

      expect(mockCollectionService.getCollectionMembers).toHaveBeenLastCalledWith(
        'collection-1',
        50,
        { currentPageIndex: 1, sort: [{ sortBy: 'dc:modified', sortOrder: 'DESC' }] },
        { withLocation: true },
      );
      expect(component.membersHaveNextPage()).toBe(true);
      expect(component.totalSize()).toBe(60);
    });

    it('starts a new order from the first page, and ignores the page on screen', () => {
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(of({ entries: [], totalSize: 0 }));
      component.memberPageIndex.set(2);
      component.onMemberPageChange();
      component.onMemberSortChange({ key: 'title', direction: 'asc' });
      expect(component.memberPageIndex()).toBe(0);
      expect(mockCollectionService.getCollectionMembers).toHaveBeenLastCalledWith(
        'collection-1',
        50,
        { currentPageIndex: 0, sort: [{ sortBy: 'dc:title', sortOrder: 'ASC' }] },
        { withLocation: true },
      );
    });

    it('shows Name, Modified and Size, none of them sortable, as in the prototype', () => {
      expect(component.memberColumns().map((column) => [column.key, column.sortable])).toEqual([
        ['title', false],
        ['modified', false],
        ['size', false],
      ]);
    });

    it.each([
      [403, { status: 403 }],
      [404, { status: 404 }],
      [500, new Error('network down')],
    ] as const)('shows the %i error state when the members fail to load', (status, failure) => {
      component['collectionUid'] = 'collection-1';
      mockCollectionService.getCollectionMembers.mockReturnValue(throwError(() => failure));

      component.loadMembers();

      expect(component.loading()).toBe(false);
      expect(component.errorStatus()).toBe(status);
      expect(component.error()).toBe('Failed to load collection contents.');
    });
  });

  describe('shareCollection', () => {
    it('should open share dialog', () => {
      component.collection.set(mockCollection);
      component.shareCollection();
      expect(mockDialog.open).toHaveBeenCalled();
    });
  });

  describe('avatarColor', () => {
    it('should have avatarColor function available', () => {
      expect(component.avatarColor).toBeDefined();
      expect(typeof component.avatarColor).toBe('function');
    });
  });

  /**
   * A stale members response must not replace a newer collection's.
   *
   * Navigating A -> B starts two member requests; with B resolving first, A's late response overwrote
   * `members` and `totalSize`, so the older collection won outright.
   */
  describe('overlapping member requests', () => {
    function docs(...uids: string[]): NuxeoDocument[] {
      return uids.map((uid) => ({ uid, title: uid, type: 'File' }) as unknown as NuxeoDocument);
    }

    it('ignores a members response superseded by a newer load', () => {
      const first = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      const second = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      mockCollectionService.getCollectionMembers
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(second.asObservable());

      component.loadMembers();
      component.loadMembers();

      // The later request resolves first.
      second.next({ entries: docs('doc-B'), totalSize: 1 });
      second.complete();
      expect(component.members().map((d) => d.uid)).toEqual(['doc-B']);

      // The earlier one lands afterwards and must be discarded.
      first.next({ entries: docs('doc-A'), totalSize: 99 });
      first.complete();
      expect(component.members().map((d) => d.uid)).toEqual(['doc-B']);
      expect(component.totalSize()).toBe(1);
    });

    it('ignores a stale failure rather than showing an error over newer results', () => {
      const first = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      const second = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      mockCollectionService.getCollectionMembers
        .mockReturnValueOnce(first.asObservable())
        .mockReturnValueOnce(second.asObservable());

      component.loadMembers();
      component.loadMembers();

      second.next({ entries: docs('doc-B'), totalSize: 1 });
      second.complete();

      first.error(new Error('boom'));
      expect(component.error()).toBeNull();
      expect(component.loading()).toBe(false);
      expect(component.members().map((d) => d.uid)).toEqual(['doc-B']);
    });

    it('still applies a members response that nothing superseded', () => {
      // The positive control, so the guard is discriminating rather than dropping everything.
      const only = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      mockCollectionService.getCollectionMembers.mockReturnValueOnce(only.asObservable());

      component.loadMembers();
      only.next({ entries: docs('doc-A'), totalSize: 1 });
      only.complete();

      expect(component.members().map((d) => d.uid)).toEqual(['doc-A']);
      expect(component.loading()).toBe(false);
    });
  });

  describe('the header action bar', () => {
    const entry = (id: string) => ({ id, label: id });
    const entries = (): string[] => component.toolbarEntries().map((e) => e.id);

    beforeEach(() => {
      component['collectionUid'] = 'collection-1';
      component.collection.set(mockCollection);
      component.loadState.set('loaded');
      component.actionInProgress.set(null);
    });

    it('runs each entry it is given', () => {
      const spies = {
        notify: vi.spyOn(component, 'toggleSubscription').mockImplementation(() => undefined),
        lock: vi.spyOn(component, 'toggleLock').mockImplementation(() => undefined),
        exportIt: vi.spyOn(component, 'exportCollection').mockImplementation(() => undefined),
        remove: vi.spyOn(component, 'deleteCollection').mockImplementation(() => undefined),
        location: vi.spyOn(component, 'openSelectedLocation').mockImplementation(() => undefined),
      };

      component.runToolbarEntry(entry('app.collectionActions.edit'));
      expect(component.detailsOpen()).toBe(true);
      expect(component.editingDetails()).toBe(true);

      component.runToolbarEntry(entry('app.collectionActions.details'));
      expect(component.detailsOpen()).toBe(false);

      component.runToolbarEntry(entry('app.collectionActions.notify'));
      component.runToolbarEntry(entry('app.collectionActions.lock'));
      component.runToolbarEntry(entry('app.collectionActions.export'));
      component.runToolbarEntry(entry('app.collectionActions.delete'));
      component.runToolbarEntry(entry('app.collectionActions.openLocation'));
      component.runToolbarEntry(entry('collection.something-else'));
      expect(spies.notify).toHaveBeenCalledTimes(1);
      expect(spies.lock).toHaveBeenCalledTimes(1);
      expect(spies.exportIt).toHaveBeenCalledTimes(1);
      expect(spies.remove).toHaveBeenCalledTimes(1);
      expect(spies.location).toHaveBeenCalledTimes(1);

      component.runToolbarEntry(entry('app.collectionActions.permissions'));
      expect(emitted.screen).toHaveBeenLastCalledWith('permissions');
      component.runToolbarEntry(entry('app.collectionActions.history'));
      expect(emitted.screen).toHaveBeenLastCalledWith('history');
    });

    it('opens no screen when no collection is on show', () => {
      component['collectionUid'] = '';

      component.runToolbarEntry(entry('app.collectionActions.permissions'));

      expect(emitted.screen).not.toHaveBeenCalled();
    });

    it('offers nothing until the collection has loaded', () => {
      component.loadState.set('loading');

      expect(entries()).toEqual([]);
    });

    it('offers Edit and Delete only to a person who may', () => {
      component.collection.set(docWith({ contextParameters: { permissions: ['Read'] } }));

      expect(entries()).not.toContain('app.collectionActions.edit');
      expect(entries()).not.toContain('app.collectionActions.delete');
      expect(entries()).toContain('app.collectionActions.notify');
    });

    it('says Stop notifications while following, and Unlock while locked', () => {
      component.isSubscribed.set(true);
      component.isLocked.set(true);
      const byId = (id: string) => component.toolbarEntries().find((e) => e.id === id);

      expect(byId('app.collectionActions.notify')).toMatchObject({
        label: 'Stop notifications for this collection',
        pressed: true,
      });
      expect(byId('app.collectionActions.lock')).toMatchObject({
        label: 'Unlock',
        icon: 'unlocked',
      });
    });

    it('holds the entries that change things while one is running', () => {
      component.actionInProgress.set('lock');

      const byId = (id: string) => component.toolbarEntries().find((e) => e.id === id);
      expect(byId('app.collectionActions.notify')?.disabled).toBe(true);
      expect(byId('app.collectionActions.edit')?.disabled).toBe(true);
    });
  });

  describe('saving the details', () => {
    beforeEach(() => {
      component['collectionUid'] = 'collection-1';
      component.collection.set(mockCollection);
      component.savingDetails.set(false);
      mockCollectionService.updateProperties.mockClear();
      toast.error.mockClear();
    });

    it('does nothing with no collection, or while a save is on its way', () => {
      component.collection.set(null);
      component.saveDetails({ 'dc:description': 'x' });
      component.collection.set(mockCollection);
      component.savingDetails.set(true);
      component.saveDetails({ 'dc:description': 'x' });

      expect(mockCollectionService.updateProperties).not.toHaveBeenCalled();
    });

    it('writes the fields, keeps what came back, closes the fields and says it saved', () => {
      mockCollectionService.updateProperties.mockReturnValue(
        of({ properties: { 'dc:description': 'Server text' } } as unknown as NuxeoDocument),
      );
      component.editingDetails.set(true);

      component.saveDetails({ 'dc:description': 'Mine', 'dc:nature': 'note' });

      expect(mockCollectionService.updateProperties).toHaveBeenCalledWith('collection-1', {
        'dc:description': 'Mine',
        'dc:nature': 'note',
      });
      expect(component.collection()?.properties).toMatchObject({
        'dc:description': 'Server text',
        'dc:nature': 'note',
      });
      expect(component.editingDetails()).toBe(false);
      expect(component.detailsSaved()).toBe(true);
      expect(component.savingDetails()).toBe(false);
    });

    it('ignores the answer when the person has gone to another collection', () => {
      const answer = new Subject<NuxeoDocument>();
      mockCollectionService.updateProperties.mockReturnValue(answer);
      component.editingDetails.set(true);
      component.saveDetails({ 'dc:description': 'x' });

      component['collectionUid'] = 'another';
      answer.next({ properties: { 'dc:description': 'x' } } as unknown as NuxeoDocument);

      expect(component.editingDetails()).toBe(true);
      expect(component.detailsSaved()).toBe(false);
      expect(component.savingDetails()).toBe(false);
    });

    it('says the changes could not be saved, and keeps the fields open', () => {
      mockCollectionService.updateProperties.mockReturnValue(throwError(() => ({ status: 500 })));
      component.editingDetails.set(true);

      component.saveDetails({ 'dc:description': 'x' });

      expect(toast.error).toHaveBeenCalledWith(
        'The changes to “Test Collection” could not be saved.',
      );
      expect(component.editingDetails()).toBe(true);
      expect(component.savingDetails()).toBe(false);
    });

    it('says the person may not, when the server refuses', () => {
      mockCollectionService.updateProperties.mockReturnValue(throwError(() => ({ status: 403 })));

      component.saveDetails({ 'dc:description': 'x' });

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error.mock.calls[0][0]).not.toContain('could not be saved');
    });
  });

  it('says it is shared with nobody when there is no collection', () => {
    component.collection.set(null);

    expect(component.sharedWithText()).toBe('');
  });
});
