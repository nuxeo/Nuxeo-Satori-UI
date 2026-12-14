import { Clipboard } from '@angular/cdk/clipboard';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  inject,
  provideZonelessChangeDetection,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { firstValueFrom, of, throwError, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  EXTENSION_SLOTS,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';
import { NxsToastService } from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  DocumentDetailService,
  DocumentService,
  SelectionService,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';
import { PageHeaderService } from '@nuxeo/satori-platform/ui';

import { RecentlyViewedComponent } from './recently-viewed.component';

/**
 * The page as a host draws it: the page's own markup in the page, and what it hands the app header
 * (the ticked files' actions) beside it, as the shell does.
 */
@Component({
  standalone: true,
  imports: [RecentlyViewedComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="header-actions"><ng-container [ngTemplateOutlet]="header.actions()" /></div>
    <lib-recently-viewed />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
  @ViewChild(RecentlyViewedComponent) page!: RecentlyViewedComponent;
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

function file(uid: string, title: string): NuxeoDocument {
  return {
    uid,
    title,
    type: 'File',
    path: `/default-domain/workspaces/${title}`,
    lastModified: new Date().toISOString(),
    properties: { 'file:content': { length: '2048', name: title } },
  } as unknown as NuxeoDocument;
}

const ONE = file('d-1', 'Guidelines.pdf');
const TWO = file('d-2', 'Logo.png');

const list = (
  entries: NuxeoDocument[],
  extra: Partial<NuxeoDocumentList> = {},
): NuxeoDocumentList =>
  ({
    entries,
    totalSize: entries.length,
    currentPageSize: entries.length,
    currentPageIndex: 0,
    numberOfPages: 1,
    ...extra,
  }) as NuxeoDocumentList;

describe('RecentlyViewedComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;
  let dialogOpen: (...args: unknown[]) => unknown;
  const getRecentlyViewed = vi.fn();
  const bulkRun = vi.fn();
  const details = { fetchBlob: vi.fn(), fetchThumbnail: vi.fn(() => of(null)) };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const one = (selector: string): HTMLElement | null => el().querySelector<HTMLElement>(selector);
  const all = (selector: string): HTMLElement[] => [
    ...el().querySelectorAll<HTMLElement>(selector),
  ];
  const rows = (): HTMLElement[] => all('nxs-document-list tbody tr');
  const tick = (row: number): void => {
    (rows()[row].querySelector('input[type=checkbox]') as HTMLInputElement).click();
  };
  const barIds = (): (string | null)[] =>
    all('.header-actions [data-action-id]').map((b) => b.getAttribute('data-action-id'));
  const moreEntries = async (): Promise<(string | null)[]> => {
    (one('.nxs-document-toolbar__more') as HTMLButtonElement).click();
    await settle();
    return [...document.querySelectorAll<HTMLElement>('.mat-mdc-menu-panel [data-action-id]')].map(
      (e) => e.getAttribute('data-action-id'),
    );
  };
  const clickMore = async (id: string): Promise<void> => {
    expect(await moreEntries()).toContain(id);
    (document.querySelector(`.mat-mdc-menu-panel [data-action-id="${id}"]`) as HTMLElement).click();
    await settle();
  };

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    await settle();
    await settle();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    toast = { show: vi.fn(), error: vi.fn() };
    navigate = vi.fn().mockResolvedValue(true);
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    getRecentlyViewed.mockReturnValue(of(list([ONE, TWO])));
    await TestBed.configureTestingModule({
      imports: [HostComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideSatoriExtensions(() => ({
          slots: { [EXTENSION_SLOTS.headerActions]: PACKAGED_HEADER_ACTIONS },
          // The bulk handlers the shell registers, which several of those actions run.
          actions: {
            'app.bulkActions.addToCollection': { execute: bulkRun },
            'app.bulkActions.downloadZip': { execute: bulkRun },
            'app.bulkActions.addToClipboard': { execute: bulkRun },
            'app.bulkActions.compare': { execute: bulkRun },
          },
        })),
        provideRouter([], withDisabledInitialNavigation()),
        { provide: CURRENT_USERNAME, useValue: () => 'jdoe' },
        { provide: DocumentService, useValue: { getRecentlyViewed } },
        { provide: DocumentDetailService, useValue: details },
        { provide: MatDialog, useValue: { open: (...args: unknown[]) => dialogOpen(...args) } },
      ],
    })
      .overrideComponent(RecentlyViewedComponent, {
        add: { providers: [{ provide: NxsToastService, useValue: toast }] },
      })
      .compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(navigate as never);
    TestBed.inject(SelectionService).clear();
  });

  describe('the list', () => {
    it('reads the first page for the user at the shared page size, with each file’s size', async () => {
      await render();

      expect(getRecentlyViewed).toHaveBeenCalledWith('jdoe', 50, { pageIndex: 0, withFile: true });
      expect(rows().length).toBe(2);
      expect(one('nxs-pager')?.textContent).toContain('Showing 1–2 of 2');
      expect(all('nxs-document-list th').map((h) => h.textContent?.trim())).toEqual(
        expect.arrayContaining(['Name', 'Modified', 'Size']),
      );
    });

    it('says what the page is, as the design words it', async () => {
      await render();

      expect(one('lib-page-intro')?.textContent).toContain('Content you opened most recently.');
    });

    it('says so when the page could not be read, and reads it again on Retry', async () => {
      getRecentlyViewed.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      await render();
      expect(rows().length).toBe(0);
      expect(one('nxs-document-list')?.textContent).toContain('The list could not be loaded.');

      (one('nxs-document-list button.retry, nxs-error-state button') as HTMLButtonElement).click();
      await settle();

      expect(getRecentlyViewed).toHaveBeenCalledTimes(2);
      expect(rows().length).toBe(2);
    });

    it('says there is nothing here when the list is empty', async () => {
      getRecentlyViewed.mockReturnValue(of(list([])));
      await render();

      expect(one('nxs-document-list')?.textContent).toContain('There is nothing here yet.');
    });

    it('opens a file on its own page', async () => {
      await render();

      (
        fixture.componentInstance.page as unknown as { onRowClick(d: NuxeoDocument): void }
      ).onRowClick(ONE);

      expect(navigate).toHaveBeenCalledWith('/doc/d-1');
    });

    it('reads every id for "Select all items", page after page', async () => {
      await render();
      getRecentlyViewed.mockReset();
      getRecentlyViewed
        .mockReturnValueOnce(of(list([ONE], { isNextPageAvailable: true })))
        .mockReturnValueOnce(of(list([TWO], { isNextPageAvailable: false })));

      const ids = await firstValueFrom(
        (
          fixture.componentInstance.page as unknown as {
            allIds(): Observable<readonly string[]>;
          }
        ).allIds(),
      );

      expect(ids).toEqual(['d-1', 'd-2']);
      expect(getRecentlyViewed).toHaveBeenNthCalledWith(1, 'jdoe', 1000, { pageIndex: 0 });
      expect(getRecentlyViewed).toHaveBeenNthCalledWith(2, 'jdoe', 1000, { pageIndex: 1 });
    });

    it('knows every document "Select all items" read, so an action acts on all of them', async () => {
      getRecentlyViewed.mockReturnValue(of(list([ONE])));
      await render();
      getRecentlyViewed.mockReturnValue(of(list([ONE, TWO])));
      const ids = await firstValueFrom(
        (
          fixture.componentInstance.page as unknown as {
            allIds(): Observable<readonly string[]>;
          }
        ).allIds(),
      );
      // Only the first file is on screen, but both are selected.
      TestBed.inject(SelectionService).selectAll([...ids]);
      await settle();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);

      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      expect(copy.mock.calls[0][0].split('\n')).toHaveLength(2);
    });
  });

  describe('the ticked files’ actions, in the app header', () => {
    it('offers nothing of the page’s while nothing is ticked', async () => {
      await render();

      expect(barIds()).toEqual([]);
      expect(one('.header-divider')).toBeNull();
    });

    it('offers Copy link, Add to collection and Preview for one file, behind a divider', async () => {
      await render();
      tick(0);
      await settle();

      expect(barIds()).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
      ]);
      expect(all('.header-actions .header-divider').length).toBe(1);
    });

    it('keeps Copy link and Preview for several files, and Download zip behind More', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();

      expect(barIds()).toEqual([
        'app.headerActions.copyLink',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
      ]);
      const more = await moreEntries();
      expect(more).toContain('app.headerActions.downloadZip');
      // Compare is not in the design's file menu.
      expect(more).not.toContain('app.headerActions.compare');
      // The file is not on the clipboard yet, so this list does offer Add to Clipboard.
      expect(more).toContain('app.headerActions.addToClipboard');
    });

    it('copies every ticked file’s link, one to a line, with several ticked', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);

      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      const text = copy.mock.calls[0][0];
      expect(text.split('\n')).toHaveLength(2);
      expect(text).toContain('/doc/d-1');
      expect(text).toContain('/doc/d-2');
      expect(toast.show).toHaveBeenCalled();
    });

    it('says so when the clipboard refuses the link', async () => {
      await render();
      tick(0);
      await settle();
      vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(false);

      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      expect(toast.error).toHaveBeenCalled();
    });

    it('opens the first ticked file on Preview', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();

      (one('[data-action-id="app.headerActions.preview"]') as HTMLButtonElement).click();

      expect(navigate).toHaveBeenCalledWith('/doc/d-1');
    });

    it('downloads the one file ticked, and says so when it is refused', async () => {
      await render();
      tick(0);
      await settle();
      const download = vi.fn(() => of(undefined));
      vi.spyOn(
        (
          fixture.componentInstance.page as unknown as {
            documentActions: { download: (doc: NuxeoDocument) => Observable<void> };
          }
        ).documentActions,
        'download',
      ).mockImplementation(download as never);

      await clickMore('app.headerActions.download');
      expect(download).toHaveBeenCalledWith(expect.objectContaining({ uid: 'd-1' }));

      download.mockReturnValue(throwError(() => ({ status: 403 })));
      await clickMore('app.headerActions.download');
      download.mockReturnValue(throwError(() => ({ status: 500 })));
      await clickMore('app.headerActions.download');
      expect(toast.error).toHaveBeenCalledTimes(2);
    });

    it('opens the Export dialog on the ticked files, and says what is being exported', async () => {
      dialogOpen = vi.fn(() => ({ afterClosed: () => of({ formats: ['zip'] }) }));
      await render();
      tick(0);
      tick(1);
      await settle();

      await clickMore('app.headerActions.export');

      expect(dialogOpen).toHaveBeenCalled();
      expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Exporting 2 items as ZIP'));
    });
  });

  describe('selection', () => {
    it('is cleared when the page goes', async () => {
      await render();
      tick(0);
      await settle();
      expect(TestBed.inject(SelectionService).selectedCount()).toBe(1);

      fixture.destroy();

      expect(TestBed.inject(SelectionService).selectedCount()).toBe(0);
    });

    it('gives the shell its bar back when the page goes', async () => {
      await render();
      const header = TestBed.inject(PageHeaderService);
      expect(header.ownsSelection()).toBe(true);

      fixture.destroy();

      expect(header.ownsSelection()).toBe(false);
    });
  });
});
