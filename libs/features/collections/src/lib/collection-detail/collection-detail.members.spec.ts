import { Clipboard } from '@angular/cdk/clipboard';
import {
  EXTENSION_SLOTS,
  PACKAGED_COLLECTION_ACTIONS,
  PACKAGED_COLLECTION_CARD_ACTIONS,
  PACKAGED_HEADER_ACTIONS,
  ExtensionActionRegistry,
  provideSatoriExtensions,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  inject,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import {
  ActivatedRoute,
  Router,
  convertToParamMap,
  provideRouter,
  withDisabledInitialNavigation,
} from '@angular/router';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import { NxsToastService } from '@nuxeo/satori-platform/components';
import {
  BrowseService,
  CURRENT_USERNAME,
  CollectionService,
  DirectoryService,
  DocumentChanges,
  DocumentDetailService,
  UserService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  BulkActionsService,
  DocumentActionsService,
  ExportService,
  PageHeaderService,
} from '@nuxeo/satori-platform/ui';
import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { CollectionDetailComponent } from './collection-detail';

/**
 * The collection page as the design prototype draws it, rendered with the real template: the title
 * in the app header, the line under it, the members with the folder each is in, and what can be done
 * to the ones ticked.
 *
 * The title and the actions are not in the page's own markup: the page hands the app header a
 * template for each, so the host here draws them beside the page, as the shell does.
 */
@Component({
  standalone: true,
  imports: [CollectionDetailComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="header"><ng-container [ngTemplateOutlet]="header.template()" /></div>
    <div class="header-actions"><ng-container [ngTemplateOutlet]="header.actions()" /></div>
    <lib-collection-detail />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
  @ViewChild(CollectionDetailComponent) page!: CollectionDetailComponent;
}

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

const TODAY = new Date().toISOString();

function member(
  uid: string,
  title: string,
  folders: string[],
  bytes: number | null,
): NuxeoDocument {
  return {
    uid,
    title,
    type: 'File',
    path: `/default-domain/workspaces/${folders.join('/')}/${title}`,
    lastModified: TODAY,
    properties: {
      'dc:modified': TODAY,
      ...(bytes === null ? {} : { 'file:content': { length: String(bytes), name: title } }),
    },
    contextParameters: {
      breadcrumb: {
        entries: [
          { uid: 'd', title: 'Domain' },
          { uid: 'w', title: 'Workspaces' },
          ...folders.map((name) => ({ uid: name, title: name })),
          { uid, title },
        ],
      },
    },
  } as unknown as NuxeoDocument;
}

const GUIDELINES = member('m-1', 'Guidelines.pdf', ['Marketing'], 8_493_466);
const LOGO = member('m-2', 'Logo.png', ['Marketing', 'Campaigns'], 1_887_437);
const BANNER = member('m-9', 'Banner.png', ['Marketing'], 2_000_000);

function collectionDoc(
  members: readonly string[],
  extra: Record<string, unknown> = {},
): NuxeoDocument {
  return {
    uid: 'collection-1',
    title: 'Brand assets',
    type: 'Collection',
    path: '/default-domain/UserWorkspaces/jdoe/Brand assets',
    state: 'project',
    lastModified: TODAY,
    properties: { 'dc:modified': TODAY, 'collection:documentIds': members },
    contextParameters: {
      acls: [{ name: 'local', aces: [{ username: 'members', permission: 'Read', granted: true }] }],
    },
    ...extra,
  } as unknown as NuxeoDocument;
}

describe('CollectionDetailComponent — the page as the prototype draws it', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: CollectionDetailComponent;
  let navigate: ReturnType<typeof vi.fn>;
  const bulkRun = vi.fn();
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let dialogResult: unknown;
  let dialogCalls: { component: unknown; config: { data?: unknown } }[];

  const collections = {
    getById: vi.fn((): Observable<NuxeoDocument | null> => of(null)),
    getCollectionMembers: vi.fn(),
    getMemberWithLocation: vi.fn(),
    getSummaries: vi.fn(),
    removeMembers: vi.fn(),
    updateProperties: vi.fn(),
    findFiles: vi.fn(),
    changes: () => new Map<string, number>(),
    recordRemoval: vi.fn(),
    bulkDownload: vi.fn(),
  };
  // The column filters read the members with a query, and offer people, types and vocabularies.
  const browse = {
    getFilteredCollectionMembers: vi.fn(),
    getBrowseFolderTypes: vi.fn(() => of(['File', 'Picture'])),
    getBrowseFolderContributors: vi.fn(() => of(['jdoe'])),
  };
  const users = {
    searchUsersPaged: vi.fn(() =>
      of({ entries: [{ id: 'jdoe', properties: { firstName: 'Jo', lastName: 'Doe' } }] }),
    ),
  };
  const details = {
    getFullDocument: vi.fn(),
    addToCollection: vi.fn(),
    getDocumentPermissions: vi.fn((): Observable<NuxeoDocument> => of({} as NuxeoDocument)),
    fetchThumbnail: vi.fn((): Observable<Blob | null> => of(null)),
  };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const all = (selector: string): HTMLElement[] => [
    ...el().querySelectorAll<HTMLElement>(selector),
  ];
  const one = (selector: string): HTMLElement | null => el().querySelector<HTMLElement>(selector);
  const rows = (): HTMLElement[] => all('nxs-document-list tbody tr');
  const tick = (row: number): void => {
    (rows()[row].querySelector('input[type=checkbox]') as HTMLInputElement).click();
  };
  // The header's text buttons, in the order the header draws them: Remove, then Add items.
  const toolTexts = (): string[] =>
    all('.header-actions .tool, .header-actions .add').map((b) => b.textContent?.trim() ?? '');
  const tool = (text: string): HTMLButtonElement =>
    all('.header-actions .tool, .header-actions .add, nxs-empty-state .tool').find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
  /** The entries behind the action bar's More button, opened. */
  const moreEntries = async (): Promise<HTMLElement[]> => {
    (one('.nxs-document-toolbar__more') as HTMLButtonElement).click();
    await settle();
    return [...document.querySelectorAll<HTMLElement>('.mat-mdc-menu-panel [data-action-id]')];
  };

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(
    doc: NuxeoDocument = collectionDoc(['m-1', 'm-2']),
    entries: readonly NuxeoDocument[] = [GUIDELINES, LOGO],
    totalSize = entries.length,
  ): Promise<void> {
    details.getFullDocument.mockReturnValue(of(doc));
    collections.getCollectionMembers.mockReturnValue(of({ entries: [...entries], totalSize }));
    fixture = TestBed.createComponent(HostComponent);
    await settle();
    // The tab-less page draws on the first pass; the header template follows it.
    await settle();
    component = fixture.componentInstance.page;
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    toast = { show: vi.fn(), error: vi.fn() };
    navigate = vi.fn().mockResolvedValue(true);
    dialogResult = undefined;
    dialogCalls = [];
    collections.getSummaries.mockReturnValue(
      of([
        { uid: 'collection-1', title: 'Brand assets' },
        { uid: 'collection-2', title: 'Contract review' },
      ]),
    );
    collections.removeMembers.mockReturnValue(of(undefined));
    collections.getMemberWithLocation.mockImplementation(() => of(GUIDELINES));
    collections.updateProperties.mockReturnValue(of({}));
    details.addToCollection.mockReturnValue(of({}));
    details.fetchThumbnail.mockReturnValue(of(null));

    await TestBed.configureTestingModule({
      imports: [HostComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        // The packaged collection actions, as the app registers them.
        provideSatoriExtensions(() => ({
          slots: {
            [EXTENSION_SLOTS['collection-actions']]: PACKAGED_COLLECTION_ACTIONS,
            [EXTENSION_SLOTS['collection-card-menu']]: PACKAGED_COLLECTION_CARD_ACTIONS,
            // The actions Browse offers its rows, which the page offers for the files ticked.
            [EXTENSION_SLOTS.headerActions]: PACKAGED_HEADER_ACTIONS,
          },
          // The bulk handlers the shell registers, which four of those actions run.
          actions: {
            'app.bulkActions.addToCollection': { execute: bulkRun },
            'app.bulkActions.downloadZip': { execute: bulkRun },
            'app.bulkActions.addToClipboard': { execute: bulkRun },
            'app.bulkActions.compare': { execute: bulkRun },
          },
        })),
        provideRouter([], withDisabledInitialNavigation()),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ uid: 'collection-1' })) },
        },
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
        { provide: CollectionService, useValue: collections },
        { provide: BrowseService, useValue: browse },
        { provide: UserService, useValue: users },
        { provide: DocumentDetailService, useValue: details },
        {
          provide: DirectoryService,
          useValue: {
            getDirectoryEntries: vi.fn(() => of([])),
            getEntries: vi.fn(() => of([])),
            getAllL10nEntries: vi.fn(() => of([])),
          },
        },
        {
          // No registered bulk actions here: the registry has its own specs. The page's own entries
          // are what this spec is about.
          provide: BulkActionsService,
          useValue: { actions: signal([]), isEnabled: () => true, run: vi.fn() },
        },
        {
          provide: AppConfigService,
          useValue: {
            featureToggle: (_id: string, fallback: boolean) => fallback,
            manifest: () => ({ extensionLayers: [] }),
          },
        },
        {
          provide: MatDialog,
          useValue: {
            open: (component: unknown, config: { data?: unknown }) => {
              dialogCalls.push({ component, config });
              return { afterClosed: () => of(dialogResult) };
            },
          },
        },
      ],
    })
      .overrideComponent(CollectionDetailComponent, {
        add: { providers: [{ provide: NxsToastService, useValue: toast }] },
      })
      .compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(navigate as never);
  });

  describe('only what the prototype has', () => {
    it('has no tabs and none of the old header actions', async () => {
      await render();

      expect(one('mat-tab-group')).toBeNull();
      expect(one('[role=tab]')).toBeNull();
      expect(one('button[aria-label="Delete"]')).toBeNull();
      expect(one('button[aria-label="Export"]')).toBeNull();
      expect(one('button[aria-label="Refresh"]')).toBeNull();
      expect(one('nxs-breadcrumbs')).toBeNull();
    });

    it('does not sort the list from its headers', async () => {
      await render();

      expect(
        all('nxs-document-list thead th [role=button], nxs-document-list .mat-sort-header').length,
      ).toBe(0);
    });
  });

  describe('the title, in the app header', () => {
    it('shows the name between a back arrow and a pencil', async () => {
      await render();

      expect(one('.header [role=heading]')?.textContent?.trim()).toBe('Brand assets');
      expect(one('.header [aria-label="Back to all collections"]')).not.toBeNull();
      expect(one('.header [aria-label="Rename collection"]')).not.toBeNull();
    });

    it('is the page’s own markup that the header shows, and goes when the page does', async () => {
      await render();
      const header = TestBed.inject(PageHeaderService);
      expect(header.template()).not.toBeNull();

      fixture.destroy();
      expect(header.template()).toBeNull();
    });

    it('goes back to the grid from the arrow', async () => {
      await render();
      (one('.header [aria-label="Back to all collections"]') as HTMLElement).click();

      expect(navigate).toHaveBeenCalledWith('/collections');
    });
  });

  describe('the line under the title', () => {
    it('tells the size, the last change and who it is shared with', async () => {
      await render();

      expect(one('.page-intro__subtitle')?.textContent?.trim()).toBe(
        '2 items · Updated Today · Shared with members',
      );
    });

    it('says "Only you" for a collection nobody else has access to', async () => {
      await render(collectionDoc(['m-1', 'm-2'], { contextParameters: { acls: [] } }));

      expect(one('.page-intro__subtitle')?.textContent?.trim()).toBe(
        '2 items · Updated Today · Only you',
      );
    });

    it('offers an "About this collection" explanation from the info button', async () => {
      await render();
      const button = one('lib-page-intro button') as HTMLButtonElement;
      expect(button.getAttribute('aria-label')).toBe('About this collection');

      expect(component.aboutText()).toBe(
        'A collection holds references to files. They stay where they are, and removing one here never deletes the file.\nOnly items you have access to are shown.',
      );
    });

    it('says how many items are hidden from the user, in the explanation', async () => {
      // The collection holds three members; the page provider returned the two that can be seen.
      await render(collectionDoc(['m-1', 'm-2', 'm-3']), [GUIDELINES, LOGO], 2);

      expect(component.hiddenCount()).toBe(1);
      expect(component.aboutText()).toContain(
        '1 item in this collection is hidden because you do not have access to it. Only items you have access to are shown.',
      );
    });
  });

  describe('the members', () => {
    it('lists Name, Modified and Size, with the folder under each name', async () => {
      await render();

      // The name's header also holds the Type filter button, which reads as part of its text.
      expect(
        all('nxs-document-list thead th').map((th) => th.textContent?.replace(/\s+/g, ' ').trim()),
      ).toEqual(expect.arrayContaining(['NameType', 'Modified', 'Size']));
      expect(rows().length).toBe(2);
      expect(rows()[0].textContent).toContain('Guidelines.pdf');
      expect(rows()[0].querySelector('.location')?.textContent?.trim()).toBe(
        'Workspaces / Marketing',
      );
      expect(rows()[1].querySelector('.location')?.textContent?.trim()).toBe(
        'Workspaces / Marketing / Campaigns',
      );
      expect(rows()[0].querySelector('td.mat-column-modified')?.textContent?.trim()).toBe('Today');
      expect(rows()[0].querySelector('td.mat-column-size')?.textContent?.trim()).toBe('8.1 MB');
      expect(rows()[1].querySelector('td.mat-column-size')?.textContent?.trim()).toBe('1.8 MB');
    });

    it('asks for the sizes and folders when it reads the members', async () => {
      await render();

      expect(collections.getCollectionMembers).toHaveBeenCalledWith(
        'collection-1',
        50,
        { currentPageIndex: 0, sort: [] },
        { withLocation: true },
      );
    });

    it('opens the folder a file is in from its link, without opening the file', async () => {
      await render();
      (rows()[1].querySelector('.location') as HTMLElement).click();

      expect(navigate).toHaveBeenCalledWith(
        '/browse/default-domain/workspaces/Marketing/Campaigns',
      );
      expect(navigate).not.toHaveBeenCalledWith(expect.stringContaining('/doc/'));
    });

    it('leaves the size blank for a document with no file', async () => {
      await render(collectionDoc(['m-3']), [member('m-3', 'Note', ['Notes'], null)]);

      expect(rows()[0].querySelector('td.mat-column-size')?.textContent?.trim()).toBe('');
    });

    it('offers the pager’s page sizes, and reads the first page of another size', async () => {
      await render();
      expect(component.memberPageSizes).toEqual([25, 50, 100]);

      // The pager sets the size and goes back to page 0, then asks the page to load.
      component.memberPageSize.set(25);
      component.memberPageIndex.set(0);
      component.onMemberPageChange();

      expect(collections.getCollectionMembers).toHaveBeenLastCalledWith(
        'collection-1',
        25,
        { currentPageIndex: 0, sort: [] },
        { withLocation: true },
      );
    });

    it('has one "Skip to pagination" link, the list\'s, that moves focus to the pager', async () => {
      await render();
      expect(document.querySelectorAll('.skip-link')).toHaveLength(0);
      const link = one('.nxs-document-list__skip') as HTMLButtonElement;
      expect(link.textContent?.trim()).toBe('Skip to pagination');

      link.click();
      expect(document.activeElement?.closest('nxs-pager')).not.toBeNull();
    });
  });

  describe('an empty collection', () => {
    it('says so with the design’s icon, a heading and how to add files, and draws no list and no button', async () => {
      await render(collectionDoc([]), [], 0);

      const empty = one('nxs-empty-state') as HTMLElement;
      expect(one('nxs-empty-state h2')?.textContent?.trim()).toBe('This collection is empty');
      // The design's empty collection: the icon, a heading and a line on how files get in.
      expect(empty.querySelector('p')?.textContent).toContain(
        'Add files from the repository, or select files in any list',
      );
      expect(empty.querySelector('button')).toBeNull();
      expect(one('nxs-document-list')).toBeNull();
      expect(one('.page-intro__subtitle')?.textContent?.trim()).toBe(
        '0 items · Updated Today · Shared with members',
      );
    });

    it('asks for the icon and the line, with no illustration', async () => {
      await render(collectionDoc([]), [], 0);

      const empty = fixture.debugElement.query((el) => el.name === 'nxs-empty-state');
      expect(empty.componentInstance.illustration()).toBe('');
      expect(empty.componentInstance.icon()).toBe('bookmark');
    });

    it('opens the add-items dialog from the header’s Add items', async () => {
      await render(collectionDoc([]), [], 0);
      (
        all('.header-actions button').find(
          (b) => b.textContent?.trim() === 'Add items',
        ) as HTMLButtonElement
      ).click();

      expect(dialogCalls.length).toBe(1);
    });
  });

  describe('the collection’s own actions in the header', () => {
    const row = (): HTMLElement[] => all('.header-actions [data-action-id]');

    it('offers Notify me in the row, then Lock, Export and Delete collection behind More', async () => {
      await render();

      expect(row().map((b) => b.getAttribute('data-action-id'))).toEqual([
        'app.collectionActions.edit',
        'app.collectionActions.notify',
        'app.collectionActions.details',
      ]);
      expect(
        one('[data-action-id="app.collectionActions.notify"]')?.getAttribute('aria-pressed'),
      ).toBe('false');
      const entries = await moreEntries();
      expect(entries.map((e) => e.textContent?.trim())).toEqual([
        'Permissions',
        'History',
        'Lock',
        'Export',
        'Delete collection',
      ]);
    });

    it('opens Permissions and History as screens of this collection', async () => {
      await render();
      (await moreEntries())[0].click();
      expect(navigate).toHaveBeenLastCalledWith('/collections/collection-1/permissions');

      (await moreEntries())[1].click();
      expect(navigate).toHaveBeenLastCalledWith('/collections/collection-1/history');
    });

    it('shows and hides the collection’s details beside the list, from a toggle', async () => {
      await render();
      const toggle = (): HTMLElement =>
        one('[data-action-id="app.collectionActions.details"]') as HTMLElement;
      expect(one('lib-collection-details')).toBeNull();
      expect(toggle().getAttribute('aria-pressed')).toBe('false');

      toggle().click();
      await settle();
      expect(one('lib-collection-details')).not.toBeNull();
      expect(toggle().getAttribute('aria-pressed')).toBe('true');
      expect(one('lib-collection-details .details__title')?.textContent?.trim()).toBe(
        'Brand assets',
      );

      (one('lib-collection-details .details__close') as HTMLButtonElement).click();
      await settle();
      expect(one('lib-collection-details')).toBeNull();
    });

    it('opens the details with the fields ready on Edit, and writes them on Save', async () => {
      await render();
      collections.updateProperties.mockReturnValue(
        of({ properties: { 'dc:description': 'Launch photos' } }),
      );
      (one('[data-action-id="app.collectionActions.edit"]') as HTMLElement).click();
      await settle();

      expect(one('lib-collection-details textarea')).not.toBeNull();
      const area = one('lib-collection-details textarea') as HTMLTextAreaElement;
      area.value = 'Launch photos';
      area.dispatchEvent(new Event('input'));
      await settle();
      (
        all('lib-collection-details button').find(
          (b) => b.textContent?.trim() === 'Save',
        ) as HTMLButtonElement
      ).click();
      await settle();

      expect(collections.updateProperties).toHaveBeenCalledWith(
        'collection-1',
        expect.objectContaining({ 'dc:description': 'Launch photos' }),
      );
      expect(one('lib-collection-details textarea')).toBeNull();
      expect(one('lib-collection-details [role="status"]')?.textContent?.trim()).toBe(
        'Changes saved',
      );
    });

    it('says so and keeps the fields open when the save fails', async () => {
      await render();
      collections.updateProperties.mockReturnValue(throwError(() => ({ status: 500 })));
      (one('[data-action-id="app.collectionActions.edit"]') as HTMLElement).click();
      await settle();
      (
        all('lib-collection-details button').find(
          (b) => b.textContent?.trim() === 'Save',
        ) as HTMLButtonElement
      ).click();
      await settle();

      expect(toast.error).toHaveBeenCalledWith('The changes to “Brand assets” could not be saved.');
      expect(one('lib-collection-details textarea')).not.toBeNull();
    });

    it('takes the selection over from the shell’s bar, and says Clear selection in the intro row', async () => {
      await render();
      expect(TestBed.inject(PageHeaderService).ownsSelection()).toBe(true);
      expect(one('lib-selection-clear button')).toBeNull();

      tick(0);
      await settle();
      const clear = one('lib-page-intro lib-selection-clear button') as HTMLButtonElement;
      expect(clear.textContent?.trim()).toBe('Clear selection');
      clear.click();
      await settle();

      expect(
        rows().every(
          (row) => !(row.querySelector('input[type=checkbox]') as HTMLInputElement).checked,
        ),
      ).toBe(true);
    });

    it('gives the shell its bar back when the page goes', async () => {
      await render();
      fixture.destroy();
      expect(TestBed.inject(PageHeaderService).ownsSelection()).toBe(false);
    });

    it('swaps them for the files’ own while rows are ticked, keeping Show details', async () => {
      await render();
      tick(0);
      await settle();

      expect(row().map((b) => b.getAttribute('data-action-id'))).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
        'app.collectionActions.details',
      ]);
      // The file menu is behind More: Download, Add to Clipboard and Export.
      expect(one('.nxs-document-toolbar__more')).not.toBeNull();
    });

    it('is a plain Add items in an empty collection, with no files to act on', async () => {
      await render(collectionDoc([]), [], 0);

      expect(toolTexts()).toEqual(['Add items']);
    });
  });

  describe('the details panel follows the selection', () => {
    const toggle = (): HTMLElement =>
      one('[data-action-id="app.collectionActions.details"]') as HTMLElement;
    const filePanelTitle = (): string | undefined =>
      one('nxs-details-panel .nxs-details-panel__title')?.textContent?.trim();

    /** The member read in full, as the panel asks for it: the page's own read answers for the collection. */
    function readInFull(
      byUid: Record<string, NuxeoDocument | 'fails'> = {},
      collection: NuxeoDocument = collectionDoc(['m-1', 'm-2']),
    ): void {
      details.getFullDocument.mockImplementation((uid: string) => {
        const wanted = byUid[uid];
        if (wanted === 'fails') return throwError(() => new Error('read failed'));
        return of(wanted ?? (uid === 'collection-1' ? collection : member(uid, uid, ['X'], 1)));
      });
    }

    async function open(): Promise<void> {
      await render();
      readInFull();
      toggle().click();
      await settle();
    }

    it('shows the collection’s own details with no file ticked', async () => {
      await open();

      expect(one('lib-collection-details')).not.toBeNull();
      expect(one('nxs-details-panel')).toBeNull();
    });

    it('shows the ticked file’s properties instead, and the collection’s again when none is ticked', async () => {
      await open();
      details.getFullDocument.mockClear();

      tick(0);
      await settle();
      expect(one('lib-collection-details')).toBeNull();
      expect(filePanelTitle()).toBe('Guidelines.pdf');
      expect(one('nxs-properties-panel')).not.toBeNull();
      expect(details.getFullDocument).toHaveBeenCalledWith('m-1');

      tick(0);
      await settle();
      expect(one('nxs-details-panel')).toBeNull();
      expect(one('lib-collection-details')).not.toBeNull();
    });

    it('moves to each file as it is ticked, and to the last one still ticked when that one is unticked', async () => {
      await open();

      tick(0);
      await settle();
      expect(filePanelTitle()).toBe('Guidelines.pdf');

      tick(1);
      await settle();
      expect(filePanelTitle()).toBe('Logo.png');

      // The one ticked last goes: what is left ticked is described, not a file that is not ticked.
      tick(1);
      await settle();
      expect(filePanelTitle()).toBe('Guidelines.pdf');
    });

    it('does not read a file while the panel is closed, and reads the one ticked when it opens', async () => {
      await render();
      readInFull();
      details.getFullDocument.mockClear();

      tick(0);
      await settle();
      expect(details.getFullDocument).not.toHaveBeenCalled();

      toggle().click();
      await settle();
      expect(details.getFullDocument).toHaveBeenCalledWith('m-1');
      expect(filePanelTitle()).toBe('Guidelines.pdf');
    });

    it('shows the ticked file’s version in the properties panel', async () => {
      await open();
      const guidelines = member('m-1', 'Guidelines.pdf', ['X'], 1);
      readInFull({
        'm-1': {
          ...guidelines,
          properties: {
            ...guidelines.properties,
            'uid:major_version': 3,
            'uid:minor_version': 2,
          },
        },
      });
      tick(0);
      await settle();
      const text = one('nxs-properties-panel')?.textContent ?? '';
      expect(text).toContain('3.2');
      expect(text).not.toContain('Version —');
    });

    it('reads the shown file again when it is changed elsewhere, and keeps its panel up meanwhile', async () => {
      await open();
      tick(0);
      await settle();
      details.getFullDocument.mockClear();

      TestBed.inject(DocumentChanges).updated('m-1');
      await settle();
      expect(details.getFullDocument).toHaveBeenCalledWith('m-1');
      expect(filePanelTitle()).toBe('Guidelines.pdf');

      details.getFullDocument.mockClear();
      TestBed.inject(DocumentChanges).updated('m-2');
      await settle();
      expect(details.getFullDocument).not.toHaveBeenCalled();
    });

    it('stays on the collection while its fields are being edited', async () => {
      await open();
      component.editingDetails.set(true);
      await settle();

      tick(0);
      await settle();

      expect(one('lib-collection-details')).not.toBeNull();
      expect(one('nxs-details-panel')).toBeNull();
    });

    it('closes from its own close button, and the toggle follows', async () => {
      await open();
      tick(0);
      await settle();

      (one('nxs-details-panel .nxs-details-panel__close') as HTMLButtonElement).click();
      await settle();

      expect(one('nxs-details-panel')).toBeNull();
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
    });

    it('offers Comments only on a Commentable file, and falls back to Properties otherwise', async () => {
      await open();
      readInFull({
        'm-1': { ...GUIDELINES, facets: ['Commentable'] } as NuxeoDocument,
        'm-2': { ...LOGO, facets: [] } as NuxeoDocument,
      });

      tick(0);
      await settle();
      expect(component.detailsViews().map((view) => view.id)).toEqual(['properties', 'comments']);
      component.setFileView('comments');
      expect(component.activeFileView()).toBe('comments');

      tick(0);
      tick(1);
      await settle();
      expect(component.detailsViews().map((view) => view.id)).toEqual(['properties']);
      expect(component.activeFileView()).toBe('properties');
    });

    it('shows no properties, and no other file’s, when the file cannot be read', async () => {
      await open();
      readInFull({ 'm-1': 'fails' });

      tick(0);
      await settle();

      expect(filePanelTitle()).toBe('Guidelines.pdf');
      expect(component.detailsFile()).toBeNull();
    });
  });

  describe('the files’ own actions, the ones Browse offers its rows', () => {
    const barIds = (): (string | null)[] =>
      all('.header-actions [data-action-id]').map((b) => b.getAttribute('data-action-id'));

    it('offers Copy link, Add to collection and Preview, then Show details, for one file ticked', async () => {
      await render();
      tick(0);
      await settle();

      expect(barIds()).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
        'app.collectionActions.details',
      ]);
    });

    it('draws the guide’s divider between Add items and the icons, and before Show details', async () => {
      await render();
      tick(0);
      await settle();

      expect(all('.header-actions .header-divider').length).toBe(1);
      expect(all('.header-actions .nxs-document-toolbar__divider').length).toBeGreaterThan(0);
    });

    it('puts the file menu behind More, with Export between Copy and Delete, and Open original location among the clipboard group', async () => {
      await render();
      tick(0);
      await settle();

      const ids = (await moreEntries()).map((e) => e.getAttribute('data-action-id'));
      expect(ids).toEqual([
        'app.headerActions.download',
        'app.collectionActions.openLocation',
        'app.headerActions.addToClipboard',
        'app.headerActions.export',
      ]);
    });

    it('keeps three actions in the row for several files: Copy link and Preview move into the menu, disabled', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();

      // Add to collection applies to several; Download zip and Add to Clipboard, the menu's first
      // entries, take the two slots Copy link and the eye leave.
      expect(barIds()).toEqual([
        'app.headerActions.addToCollection',
        'app.headerActions.downloadZip',
        'app.headerActions.addToClipboard',
        'app.collectionActions.details',
      ]);
      const entries = await moreEntries();
      const ids = entries.map((e) => e.getAttribute('data-action-id'));
      // Compare is not in the design's file menu, and what moved up is not in the menu any more.
      expect(ids).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.preview',
        'app.headerActions.export',
      ]);
      expect(
        entries
          .slice(0, 2)
          .every((e) => e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true'),
      ).toBe(true);
    });

    it('puts Copy link and Preview back in the row when one file is left ticked', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();
      tick(1);
      await settle();

      expect(barIds()).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
        'app.collectionActions.details',
      ]);
    });

    it('runs the bulk handler for Add to collection, on the files ticked', async () => {
      await render();
      tick(0);
      await settle();
      bulkRun.mockClear();

      (one('[data-action-id="app.headerActions.addToCollection"]') as HTMLButtonElement).click();

      expect(bulkRun).toHaveBeenCalledTimes(1);
    });

    it('copies the ticked file’s link on Copy link', async () => {
      await render();
      tick(0);
      await settle();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);

      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      expect(copy).toHaveBeenCalledTimes(1);
      // The member's own link: a PDF opens in the viewer over its folder, not on `/doc/m-1`.
      const url = new URL(copy.mock.calls[0][0]);
      expect(url.pathname).toMatch(/\/browse\/default-domain\/workspaces\/Marketing$/);
      expect(url.searchParams.get('preview')).toBe('m-1');
    });

    it('previews the ticked file on Preview', async () => {
      await render();
      tick(0);
      await settle();
      navigate.mockClear();

      (one('[data-action-id="app.headerActions.preview"]') as HTMLButtonElement).click();

      expect(navigate).toHaveBeenCalledWith('/doc/m-1');
    });

    it('says the copy failed when the clipboard refuses', async () => {
      await render();
      tick(0);
      await settle();
      vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(false);

      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      expect(toast.error).toHaveBeenCalled();
    });

    it('downloads the one file ticked, and says so when it is refused', async () => {
      await render();
      tick(0);
      await settle();
      const actions = TestBed.inject(DocumentActionsService);
      const download = vi.spyOn(actions, 'download').mockReturnValue(of(undefined));
      const run = async (): Promise<void> => {
        (await moreEntries())
          .find((e) => e.getAttribute('data-action-id') === 'app.headerActions.download')
          ?.click();
        await settle();
      };

      await run();
      expect(download).toHaveBeenCalledWith(expect.objectContaining({ uid: 'm-1' }));
      expect(toast.error).not.toHaveBeenCalled();

      download.mockReturnValue(throwError(() => ({ status: 403 })));
      await run();
      expect(toast.error).toHaveBeenCalled();
      download.mockReturnValue(throwError(() => ({ status: 500 })));
      await run();
      expect(toast.error).toHaveBeenCalledTimes(2);
    });

    it('says what is being exported once the dialog closes with formats', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();
      dialogResult = { formats: ['zip'] };

      (await moreEntries())
        .find((e) => e.getAttribute('data-action-id') === 'app.headerActions.export')
        ?.click();
      await settle();

      expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Exporting 2 items as ZIP'));
    });

    it('opens the Export dialog for the one file, with its renditions, on Export', async () => {
      await render();
      tick(0);
      await settle();
      dialogCalls.length = 0;

      (await moreEntries())
        .find((e) => e.getAttribute('data-action-id') === 'app.headerActions.export')
        ?.click();
      await settle();

      expect(dialogCalls.length).toBe(1);
      const data = dialogCalls[0].config.data as {
        targets: { uid: string }[];
        renditions: boolean;
      };
      expect(data.targets.map((t) => t.uid)).toEqual(['m-1']);
      expect(data.renditions).toBe(true);
    });

    it('opens the Export dialog for several as a set, without renditions', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();
      dialogCalls.length = 0;

      (await moreEntries())
        .find((e) => e.getAttribute('data-action-id') === 'app.headerActions.export')
        ?.click();
      await settle();

      const data = dialogCalls[0].config.data as {
        targets: { uid: string }[];
        renditions: boolean;
      };
      expect(data.targets.map((t) => t.uid).sort()).toEqual(['m-1', 'm-2']);
      expect(data.renditions).toBe(false);
    });
  });

  describe('what can be done to the files', () => {
    it('always offers Add items, and nothing else until a file is ticked', async () => {
      await render();
      expect(toolTexts()).toEqual(['Add items']);
    });

    it('offers Remove before Add items for one file, and Open original location behind More', async () => {
      await render();
      tick(0);
      await settle();

      expect(toolTexts()).toEqual(['Remove 1 from collection', 'Add items']);
      const entries = await moreEntries();
      expect(entries.map((e) => e.textContent?.trim())).toEqual([
        'Download',
        'Open original location',
        'Add to Clipboard',
        'Export',
      ]);
    });

    it('offers only Remove, with the count, for several', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();

      expect(toolTexts()).toEqual(['Remove 2 from collection', 'Add items']);
    });

    it('opens the folder of the one file ticked', async () => {
      await render();
      tick(1);
      await settle();
      (await moreEntries())
        .find((e) => e.textContent?.trim() === 'Open original location')
        ?.click();

      expect(navigate).toHaveBeenCalledWith(
        '/browse/default-domain/workspaces/Marketing/Campaigns',
      );
    });

    it('removes the ticked files, says the files are not deleted, and offers Undo', async () => {
      await render();
      tick(0);
      await settle();
      collections.getCollectionMembers.mockReturnValue(of({ entries: [LOGO], totalSize: 1 }));
      tool('Remove 1 from collection').click();
      await settle();

      expect(collections.removeMembers).toHaveBeenCalledWith('collection-1', ['m-1']);
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('Removed 1 item from “Brand assets”. The files are not deleted.');
      expect(options.action.label).toBe('Undo');
      expect(rows().length).toBe(1);
      expect(toolTexts()).toEqual(['Add items']);
    });

    it('puts the files back on Undo, and reads the collection again', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();
      tool('Remove 2 from collection').click();
      await settle();

      collections.getCollectionMembers.mockClear();
      toast.show.mock.calls[0][1].action.run();
      await settle();

      expect(details.addToCollection).toHaveBeenCalledWith('m-1', 'collection-1');
      expect(details.addToCollection).toHaveBeenCalledWith('m-2', 'collection-1');
      expect(collections.getCollectionMembers).toHaveBeenCalled();
    });

    it('says so, and reads the collection again, when the removal fails', async () => {
      await render();
      tick(0);
      await settle();
      collections.removeMembers.mockReturnValue(throwError(() => new Error('refused')));
      collections.getCollectionMembers.mockClear();
      tool('Remove 1 from collection').click();
      await settle();

      expect(toast.error).toHaveBeenCalledWith(
        'The items could not be removed from “Brand assets”.',
      );
      expect(toast.show).not.toHaveBeenCalled();
      expect(collections.getCollectionMembers).toHaveBeenCalled();
    });

    it('says so when the Undo fails', async () => {
      await render();
      tick(0);
      await settle();
      tool('Remove 1 from collection').click();
      await settle();

      details.addToCollection.mockReturnValue(throwError(() => new Error('refused')));
      toast.show.mock.calls[0][1].action.run();
      await settle();

      expect(toast.error).toHaveBeenCalledWith(
        'The items could not be put back in “Brand assets”.',
      );
    });

    it('does not remove twice while a removal is on its way', async () => {
      await render();
      tick(0);
      await settle();
      collections.removeMembers.mockReturnValue(new Subject<void>());
      component.removeSelected();
      component.removeSelected();

      expect(collections.removeMembers).toHaveBeenCalledTimes(1);
    });
  });

  describe('Add items', () => {
    it('opens the dialog for this collection, saying which files are already in it', async () => {
      await render();
      tool('Add items').click();

      expect(dialogCalls.length).toBe(1);
      expect(dialogCalls[0].config.data).toEqual({
        collectionName: 'Brand assets',
        memberIds: ['m-1', 'm-2'],
      });
    });

    it('adds the files picked, says so, and offers Undo', async () => {
      await render();
      dialogResult = [BANNER];
      collections.getCollectionMembers.mockReturnValue(
        of({ entries: [GUIDELINES, LOGO, BANNER], totalSize: 3 }),
      );
      tool('Add items').click();
      await settle();

      expect(details.addToCollection).toHaveBeenCalledWith('m-9', 'collection-1');
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('Added 1 item to “Brand assets”.');
      expect(options.action.label).toBe('Undo');
      expect(rows().length).toBe(3);
    });

    it('puts the files in one after another, so two changes never meet on the server', async () => {
      await render();
      const first = new Subject<unknown>();
      details.addToCollection.mockReturnValueOnce(first).mockReturnValue(of({}));
      dialogResult = [BANNER, LOGO];
      tool('Add items').click();
      await settle();

      expect(details.addToCollection).toHaveBeenCalledTimes(1);
      expect(details.addToCollection).toHaveBeenCalledWith('m-9', 'collection-1');

      first.next({});
      first.complete();
      await settle();
      expect(details.addToCollection).toHaveBeenCalledTimes(2);
      expect(details.addToCollection).toHaveBeenLastCalledWith('m-2', 'collection-1');
    });

    it('takes the same files out again on Undo', async () => {
      await render();
      dialogResult = [BANNER, LOGO];
      tool('Add items').click();
      await settle();

      toast.show.mock.calls[0][1].action.run();
      await settle();

      expect(collections.removeMembers).toHaveBeenCalledWith('collection-1', ['m-9', 'm-2']);
    });

    it('adds nothing when the dialog is cancelled', async () => {
      await render();
      dialogResult = undefined;
      tool('Add items').click();
      await settle();

      expect(details.addToCollection).not.toHaveBeenCalled();
      expect(toast.show).not.toHaveBeenCalled();
    });

    it('says so, and reads the collection again, when adding fails', async () => {
      await render();
      dialogResult = [BANNER];
      details.addToCollection.mockReturnValue(throwError(() => new Error('refused')));
      collections.getCollectionMembers.mockClear();
      tool('Add items').click();
      await settle();

      expect(toast.error).toHaveBeenCalledWith('The items could not be added to “Brand assets”.');
      expect(collections.getCollectionMembers).toHaveBeenCalled();
    });
  });

  describe('renaming from the title', () => {
    const rename = async (name: string): Promise<void> => {
      (one('.header [aria-label="Rename collection"]') as HTMLElement).click();
      await settle();
      const field = one('.header input') as HTMLInputElement;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      one('.header form')?.dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
    };

    it('renames the collection, updates the title, and offers Undo', async () => {
      await render();
      await rename('Brand assets 2026');

      expect(collections.updateProperties).toHaveBeenCalledWith('collection-1', {
        'dc:title': 'Brand assets 2026',
      });
      expect(one('.header [role=heading]')?.textContent?.trim()).toBe('Brand assets 2026');
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('Renamed “Brand assets” to “Brand assets 2026”.');
      expect(options.action.label).toBe('Undo');
    });

    it('renames back on Undo', async () => {
      await render();
      await rename('Brand assets 2026');
      toast.show.mock.calls[0][1].action.run();
      await settle();

      expect(collections.updateProperties).toHaveBeenLastCalledWith('collection-1', {
        'dc:title': 'Brand assets',
      });
      expect(one('.header [role=heading]')?.textContent?.trim()).toBe('Brand assets');
    });

    it('refuses a name another collection has, and renames nothing', async () => {
      await render();
      await rename('contract REVIEW');

      expect(collections.updateProperties).not.toHaveBeenCalled();
      expect(one('.header .error')?.textContent?.trim()).toBe(
        'A collection with this name already exists.',
      );
    });

    it('says so, and keeps the old name, when the rename fails', async () => {
      await render();
      collections.updateProperties.mockReturnValue(throwError(() => new Error('refused')));
      await rename('Brand assets 2026');

      expect(toast.error).toHaveBeenCalledWith('“Brand assets” could not be renamed.');
      expect(component.collection()?.title).toBe('Brand assets');
    });
  });

  // NXSAT-867: a file of this collection opened in the full-screen viewer, changed from its menu.
  describe('the full-screen viewer over the page', () => {
    it('reads the members again after a change to one of them, and not for another document', async () => {
      await render();
      collections.getCollectionMembers.mockClear();
      const changes = TestBed.inject(DocumentChanges);

      changes.updated('not-a-member');
      await settle();
      expect(collections.getCollectionMembers).not.toHaveBeenCalled();

      collections.getCollectionMembers.mockReturnValue(of({ entries: [LOGO], totalSize: 1 }));
      changes.removed('m-1');
      await settle();
      expect(collections.getCollectionMembers).toHaveBeenCalledTimes(1);
      expect(rows()).toHaveLength(1);
      expect(rows()[0].textContent).toContain('Logo.png');
    });

    it('reads again for a member seen on another page, and forgets one gone to the trash', async () => {
      await render();
      // Another page: the members first read are no longer on screen, but are still known (the
      // selection reaches across pages).
      collections.getCollectionMembers.mockReturnValue(of({ entries: [BANNER], totalSize: 3 }));
      component.onMemberPageChange();
      await settle();
      expect(component.members().map((m) => m.uid)).toEqual(['m-9']);
      const known = component['memberCache']();
      expect(known.has('m-1')).toBe(true);
      collections.getCollectionMembers.mockClear();
      const changes = TestBed.inject(DocumentChanges);

      changes.updated('m-1');
      await settle();
      expect(collections.getCollectionMembers).toHaveBeenCalledTimes(1);

      changes.removed('m-1');
      await settle();
      expect(collections.getCollectionMembers).toHaveBeenCalledTimes(2);
      // Load-bearing: Remove and Undo no longer act on a copy of a member that is in the trash.
      expect(component['memberCache']().has('m-1')).toBe(false);
    });

    it('follows a ticked member renamed off the page and then moved, for Open original location', async () => {
      await render();
      component.onSelectionChange(['m-1']);
      collections.getCollectionMembers.mockReturnValue(of({ entries: [BANNER], totalSize: 3 }));
      component.onMemberPageChange();
      await settle();
      const moved = member('m-1', 'Guidelines 2026.pdf', ['Archive'], 8_493_466);
      collections.getMemberWithLocation.mockReturnValue(of(moved));

      TestBed.inject(DocumentChanges).updated('m-1');
      await settle();

      expect(collections.getMemberWithLocation).toHaveBeenCalledWith('m-1');
      component.openSelectedLocation();
      // Load-bearing: the folder it is in now, not the one it was read in.
      expect(navigate).toHaveBeenCalledWith('/browse/default-domain/workspaces/Archive');
    });

    it('follows a ticked member on the page renamed onto another page, for Export', async () => {
      await render();
      component.onSelectionChange(['m-1']);
      const renamed = member('m-1', 'Zz Guidelines.pdf', ['Marketing'], 8_493_466);
      collections.getMemberWithLocation.mockReturnValue(of(renamed));
      // Sorted by name, it is on another page now: the page read no longer returns it.
      collections.getCollectionMembers.mockReturnValue(of({ entries: [LOGO], totalSize: 2 }));

      TestBed.inject(DocumentChanges).updated('m-1');
      await settle();

      expect(component.members().map((m) => m.uid)).toEqual(['m-2']);
      // Load-bearing: the copy held for the ticked member has the new name.
      expect(component.selectedMembers().map((m) => m.title)).toEqual(['Zz Guidelines.pdf']);
    });

    it('drops a member read that answers after the member went to the trash', async () => {
      await render();
      collections.getCollectionMembers.mockReturnValue(of({ entries: [BANNER], totalSize: 3 }));
      component.onMemberPageChange();
      await settle();
      const late = new Subject<NuxeoDocument>();
      collections.getMemberWithLocation.mockReturnValue(late);
      const changes = TestBed.inject(DocumentChanges);

      changes.updated('m-1');
      changes.removed('m-1');
      expect(late.observed).toBe(false);
      late.next(GUIDELINES);
      await settle();
      expect(component['memberCache']().has('m-1')).toBe(false);
    });

    it('exports the file the viewer has on screen, not the files ticked', async () => {
      await render();
      const open = vi
        .spyOn(TestBed.inject(ExportService), 'open')
        .mockImplementation(() => undefined);
      tick(0);
      await settle();
      const run = (document: NuxeoDocument | null) =>
        TestBed.inject(ExtensionActionRegistry).execute(
          { id: 'app.headerActions.export', label: 'Export' },
          {
            document,
            selection: [],
            selectionCount: 1,
            flags: {},
          } as unknown as ExtensionRuleContext,
        );

      run(LOGO);
      expect(open).toHaveBeenLastCalledWith(
        { targets: [{ uid: 'm-2', title: 'Logo.png' }], renditions: true },
        expect.any(Function),
      );
      // With no document in focus, the page's own header: the files ticked.
      run(null);
      expect(open).toHaveBeenLastCalledWith(
        { targets: [{ uid: 'm-1', title: 'Guidelines.pdf' }], renditions: true },
        expect.any(Function),
      );
    });
  });

  describe('column filters and visible columns', () => {
    const headerOf = (label: string): HTMLElement | undefined =>
      all('nxs-document-list thead th').find((th) => th.textContent?.includes(label));
    const funnels = (th: HTMLElement | undefined): string[] =>
      [...(th?.querySelectorAll<HTMLElement>('button.nxs-document-list__filter') ?? [])].map(
        (b) => b.getAttribute('aria-label') ?? '',
      );
    const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const FILTER_WAIT = 400;

    beforeEach(() => {
      browse.getFilteredCollectionMembers.mockReturnValue(
        of({ entries: [LOGO], totalSize: 1, hasNextPage: false }),
      );
    });

    it('puts a funnel on the name, the date and the size headers, and a Type button beside the name', async () => {
      await render();

      expect(funnels(headerOf('Name')).length).toBe(2);
      expect(
        headerOf('Name')?.querySelector('.nxs-document-list__filter--text')?.textContent,
      ).toContain('Type');
      expect(funnels(headerOf('Modified')).length).toBe(1);
      expect(funnels(headerOf('Size')).length).toBe(1);
    });

    it('offers the column picker, with Name locked on and every shared column', async () => {
      await render();

      expect(one('button.nxs-document-list__columns')).not.toBeNull();
      expect(component.memberPickerColumns().map((c) => c.key)).toEqual([
        'title',
        'type',
        'modified',
        'size',
        'lastContributor',
        'state',
        'version',
        'created',
        'author',
        'nature',
        'coverage',
        'subjects',
        'flags',
      ]);
      expect(component.requiredMemberColumns).toEqual(['title']);
      expect(component.visibleMemberColumns()).toEqual(['title', 'modified', 'size']);
    });

    it('shows the columns the user applies, never without the name', async () => {
      await render();

      component.onColumnsApplied(['size', 'state', 'flags']);
      await settle();

      expect(component.visibleMemberColumns()).toEqual(['title', 'size', 'state', 'flags']);
      expect(all('nxs-document-list thead th').map((th) => th.textContent?.trim())).toEqual(
        expect.arrayContaining(['Size', 'State', 'Flags']),
      );
    });

    it('offers the Type filter on the Type column too, and the list draws one of the two', async () => {
      await render();
      expect(funnels(headerOf('Name')).length).toBe(2);

      component.onColumnsApplied(['title', 'type', 'size']);
      await settle();

      // Both are drawn into the header; the list shows the column's own and hides the name's.
      expect(funnels(headerOf('Name')).length).toBe(2);
      const nameType = headerOf('Name')?.querySelector('.nxs-document-list__filter--text');
      expect(nameType?.classList).toContain('nxs-document-list__filter--fallback');
      const typeHeader = all('nxs-document-list thead th').find((th) =>
        th.classList.contains('mat-column-type'),
      );
      expect(funnels(typeHeader).length).toBe(1);
    });

    it('reads the members with a query from their first page when a filter is applied, keeping the rows meanwhile', async () => {
      await render();
      const pending = new Subject<{
        entries: NuxeoDocument[];
        totalSize: number;
        hasNextPage: boolean;
      }>();
      browse.getFilteredCollectionMembers.mockReturnValue(pending);
      collections.getCollectionMembers.mockClear();

      component.columnFilters.set({ title: 'logo' });
      await pause(FILTER_WAIT);
      await settle();

      expect(browse.getFilteredCollectionMembers).toHaveBeenCalledWith(
        'collection-1',
        expect.objectContaining({ text: 'logo' }),
        50,
        { currentPageIndex: 0, sort: [] },
      );
      expect(collections.getCollectionMembers).not.toHaveBeenCalled();
      // Not swapped for the loader: the old rows stay, marked busy, until the new ones arrive.
      expect(component.loading()).toBe(false);
      expect(component.refreshing()).toBe(true);
      expect(rows().length).toBe(2);
      expect(one('nxs-document-list table')?.getAttribute('aria-busy')).toBe('true');

      pending.next({ entries: [LOGO], totalSize: 1, hasNextPage: false });
      await settle();

      expect(component.refreshing()).toBe(false);
      expect(rows().length).toBe(1);
      expect(rows()[0].textContent).toContain('Logo.png');
    });

    it('goes back to the page provider when the filters are cleared', async () => {
      await render();
      component.columnFilters.set({ title: 'logo' });
      await pause(FILTER_WAIT);
      await settle();
      collections.getCollectionMembers.mockClear();

      component.columnFilters.set({});
      await pause(FILTER_WAIT);
      await settle();

      expect(collections.getCollectionMembers).toHaveBeenCalledTimes(1);
      expect(rows().length).toBe(2);
    });

    it('keeps the list, with its header, when the filters leave nothing, instead of the empty collection', async () => {
      await render();
      browse.getFilteredCollectionMembers.mockReturnValue(
        of({ entries: [], totalSize: 0, hasNextPage: false }),
      );

      component.columnFilters.set({ title: 'nothing like this' });
      await pause(FILTER_WAIT);
      await settle();

      expect(component.isEmpty()).toBe(false);
      expect(one('nxs-document-list thead')).not.toBeNull();
      expect(one('nxs-document-list .nxs-document-list__no-match')).not.toBeNull();
    });

    it('does not show the empty collection while the members come back after a zero-match filter is cleared', async () => {
      await render();
      browse.getFilteredCollectionMembers.mockReturnValue(
        of({ entries: [], totalSize: 0, hasNextPage: false }),
      );
      component.columnFilters.set({ title: 'nothing like this' });
      await pause(FILTER_WAIT);
      await settle();
      expect(one('nxs-document-list .nxs-document-list__no-match')).not.toBeNull();

      // Clearing it reads the unfiltered members, which have not arrived yet.
      const pending = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      collections.getCollectionMembers.mockReturnValue(pending);
      component.columnFilters.set({});
      await settle();

      // Not even for the quarter second before the read starts.
      expect(component.refreshing()).toBe(true);
      expect(component.isEmpty()).toBe(false);
      expect(one('nxs-document-list')).not.toBeNull();

      await pause(FILTER_WAIT);
      await settle();
      expect(component.isEmpty()).toBe(false);
      expect(one('nxs-document-list')).not.toBeNull();
      expect(one('nxs-empty-state')).toBeNull();

      pending.next({ entries: [GUIDELINES, LOGO], totalSize: 2 });
      await settle();
      expect(rows().length).toBe(2);
    });

    it('ignores a zero-match answer that arrives after its filter was cleared', async () => {
      await render();
      const late = new Subject<{
        entries: NuxeoDocument[];
        totalSize: number;
        hasNextPage: boolean;
      }>();
      browse.getFilteredCollectionMembers.mockReturnValue(late);
      component.columnFilters.set({ title: 'nothing like this' });
      await pause(FILTER_WAIT);
      await settle();
      expect(component.refreshing()).toBe(true);

      // The filter is cleared while that request is still out; the read that answers it has not
      // started either (it waits out the debounce).
      const unfiltered = new Subject<{ entries: NuxeoDocument[]; totalSize: number }>();
      collections.getCollectionMembers.mockReturnValue(unfiltered);
      component.columnFilters.set({});
      await settle();

      late.next({ entries: [], totalSize: 0, hasNextPage: false });
      await settle();

      // Its empty page is not written, and it does not end the refresh: no empty collection.
      expect(component.totalSize()).toBe(2);
      expect(component.refreshing()).toBe(true);
      expect(component.isEmpty()).toBe(false);
      expect(rows().length).toBe(2);

      await pause(FILTER_WAIT);
      unfiltered.next({ entries: [GUIDELINES, LOGO], totalSize: 2 });
      await settle();
      expect(component.refreshing()).toBe(false);
      expect(rows().length).toBe(2);
    });

    it('selects only the members the filters leave, for Select all items', async () => {
      await render();
      component.columnFilters.set({ state: ['approved'] });
      await pause(FILTER_WAIT);
      await settle();
      browse.getFilteredCollectionMembers.mockClear();
      browse.getFilteredCollectionMembers.mockReturnValue(
        of({ entries: [LOGO], totalSize: 1, hasNextPage: false }),
      );

      const ids = await new Promise<readonly string[]>((resolve) =>
        component.selectEveryMember().subscribe(resolve),
      );

      expect(ids).toEqual(['m-2']);
      expect(browse.getFilteredCollectionMembers).toHaveBeenCalledWith(
        'collection-1',
        expect.objectContaining({ states: ['approved'] }),
        expect.any(Number),
        { currentPageIndex: 0 },
      );
    });

    it('offers people, types and states when a filter box opens', async () => {
      await render();
      const options = (key: string): Promise<readonly { value: string; label: string }[]> =>
        new Promise((resolve) => component.loadFilterOptions(key).subscribe(resolve));

      expect(await options('type')).toEqual([
        { value: 'File', label: 'File' },
        { value: 'Picture', label: 'Picture' },
      ]);
      expect(await options('author')).toEqual([{ value: 'jdoe', label: 'Jo Doe' }]);
      expect((await options('state')).map((o) => o.value)).toEqual([
        'project',
        'approved',
        'obsolete',
        'deleted',
      ]);
      expect((await options('size')).map((o) => o.label)).toEqual([
        'Small (under 1 MB)',
        'Medium (1 to 10 MB)',
        'Large (10 to 100 MB)',
        'Huge (over 100 MB)',
      ]);
      expect(browse.getBrowseFolderTypes).toHaveBeenCalledWith(
        '/default-domain/UserWorkspaces/jdoe/Brand assets',
      );
    });
  });
});
