import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  BrowseContextService,
  BrowseService,
  DirectoryService,
  DocumentDetailService,
  TagService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';
import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { BrowseComponent } from './browse';

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class {
  observe(): void {
    /* no-op */
  }
  unobserve(): void {
    /* no-op */
  }
  disconnect(): void {
    /* no-op */
  }
};

const ROOT = {
  uid: 'root',
  title: 'Root',
  type: 'Root',
  path: '/',
  lastModified: '',
  properties: {},
} as NuxeoDocument;
const DOMAIN = {
  uid: 'domain',
  title: 'Domain',
  type: 'Domain',
  path: '/default-domain',
  lastModified: '',
  properties: {},
  facets: ['Folderish'],
} as NuxeoDocument;
const folder = {
  uid: 'ws-1',
  title: 'Workspace',
  type: 'Workspace',
  path: '/default-domain/workspaces/ws-1',
  facets: ['Folderish'],
  lastModified: '',
  properties: {},
  contextParameters: { permissions: ['Read'] },
} as NuxeoDocument;

/** The page's folder tree: the design's expandable tree, beside the folder's contents (NXSAT-913). */
describe('BrowseComponent — folder tree', () => {
  let fixture: ComponentFixture<BrowseComponent>;
  let getNavTreeBootstrap: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tree = (): HTMLElement => el().querySelector('nxs-document-tree') as HTMLElement;
  const rowOf = (label: string): HTMLElement =>
    [...tree().querySelectorAll<HTMLElement>('.nxs-document-tree__row')].find(
      (row) => row.querySelector('.nxs-document-tree__label')?.textContent?.trim() === label,
    ) as HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    getNavTreeBootstrap = vi.fn(() => of({ root: ROOT, entries: [DOMAIN] }));
    await TestBed.configureTestingModule({
      imports: [BrowseComponent, testTranslateModule()],
      providers: [
        provideNxsViewerLauncher(),
        provideZonelessChangeDetection(),
        provideRouter([], withDisabledInitialNavigation()),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: BrowseService,
          useValue: {
            getNavTreeBootstrap,
            getNavTreeChildren: vi.fn(() => of({ entries: [] })),
            getFolderIdsWithSubfolders: vi.fn(() => of(new Set<string>())),
            getByPath: vi.fn(() => of(folder)),
            getBrowseFolderTypes: vi.fn(() => EMPTY),
            getBrowseFolderContents: vi.fn(() => of({ folder, entries: [], totalSize: 0 })),
            getFolderContext: vi.fn(() => of(folder)),
            getChildren: vi.fn(() => of({ entries: [], totalSize: 0 })),
            getTrashedChildren: vi.fn(() => EMPTY),
          },
        },
        {
          provide: DocumentDetailService,
          useValue: {
            getFullDocument: vi.fn(() => EMPTY),
            getDocumentPermissions: vi.fn(() => EMPTY),
            fetchThumbnail: vi.fn(() => EMPTY),
            getAuditLog: vi.fn(() => of({ entries: [], totalSize: 0 })),
          },
        },
        {
          provide: DirectoryService,
          useValue: {
            getEventTypes: vi.fn(() => of([])),
            getEventCategories: vi.fn(() => of([])),
            getEntries: vi.fn(() => of([])),
            getAllL10nEntries: vi.fn(() => of([])),
          },
        },
        { provide: TagService, useValue: { searchTags: vi.fn(() => of([])) } },
        {
          provide: MatDialog,
          useValue: { open: vi.fn(() => ({ afterClosed: () => of(false) })) },
        },
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
      ],
    }).compileComponents();
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(BrowseComponent);
    await settle();
  });

  afterEach(() => fixture.destroy());

  it('shows the tree left of the contents, expanding, with the root named Repository and icons', () => {
    expect(
      el().querySelector('.browse-layout > .browse-tree-pane nxs-document-tree'),
    ).not.toBeNull();
    expect(el().querySelector('.browse-layout > .browse-container')).not.toBeNull();
    expect(tree().classList).toContain('nxs-document-tree--expand');
    expect(tree().querySelector('[role="tree"]')?.getAttribute('aria-label')).toBe('Folders');
    expect(rowOf('Repository')).toBeTruthy();
    expect(tree().querySelectorAll('.nxs-document-tree__folder').length).toBeGreaterThan(0);
    // The design indents each level by 24px.
    expect(rowOf('Domain').style.paddingInlineStart).toBe('32px');
  });

  it('opens a folder chosen in the tree in this page, and the root as plain /browse', async () => {
    rowOf('Domain').click();
    expect(navigateByUrl).toHaveBeenCalledTimes(1);
    expect(String(navigateByUrl.mock.calls[0][0])).toContain('/browse/default-domain');
    expect(TestBed.inject(BrowseContextService).contextPath()).toContain('default-domain');

    // With a folder on screen the root is a way back to it; on the root itself a click only folds it.
    fixture.componentInstance.browsePath.set('/default-domain');
    await settle();
    rowOf('Repository').click();
    expect(navigateByUrl).toHaveBeenLastCalledWith('/browse');
  });

  it('reads the tree again when something asks for it, and not before', async () => {
    expect(getNavTreeBootstrap).toHaveBeenCalledTimes(1);
    await settle();
    expect(getNavTreeBootstrap).toHaveBeenCalledTimes(1);

    TestBed.inject(BrowseContextService).requestTreeRefresh();
    await settle();
    expect(getNavTreeBootstrap).toHaveBeenCalledTimes(2);
  });
});
