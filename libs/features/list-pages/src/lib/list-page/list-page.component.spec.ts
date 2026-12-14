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
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  EXTENSION_SLOTS,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';
import { NxsToastService } from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  SelectionService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { PageHeaderService } from '@nuxeo/satori-platform/ui';

import { ListPageComponent } from './list-page.component';
import type { ListPageConfig, ListPageResult } from './list-page.types';

/**
 * The shared list page as a host draws it: the page's own markup in the page, and what it hands the
 * app header (the ticked files' actions) beside it, as the shell does.
 */
@Component({
  standalone: true,
  imports: [ListPageComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="header-actions"><ng-container [ngTemplateOutlet]="header.actions()" /></div>
    <lib-list-page [config]="config" />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
  config!: ListPageConfig;
  @ViewChild(ListPageComponent) page!: ListPageComponent;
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

describe('ListPageComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let load: Mock<(pageSize: number, pageIndex: number) => Observable<ListPageResult>>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;
  let dialogOpen: (...args: unknown[]) => unknown;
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

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(config: Partial<ListPageConfig> = {}): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.config = {
      subtitleKey: 'list-pages.favorites.subtitle',
      labelKey: 'list-pages.favorites.label',
      emptyKey: 'list-pages.empty',
      source: { load },
      ...config,
    };
    await settle();
    await settle();
  }

  const page = (): ListPageComponent => fixture.componentInstance.page;

  beforeEach(async () => {
    vi.clearAllMocks();
    toast = { show: vi.fn(), error: vi.fn() };
    navigate = vi.fn().mockResolvedValue(true);
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    load = vi.fn((): Observable<ListPageResult> =>
      of({ entries: [ONE, TWO], totalSize: 2, hasNextPage: false }),
    );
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
        { provide: DocumentDetailService, useValue: details },
        { provide: MatDialog, useValue: { open: (...args: unknown[]) => dialogOpen(...args) } },
      ],
    })
      .overrideComponent(ListPageComponent, {
        add: { providers: [{ provide: NxsToastService, useValue: toast }] },
      })
      .compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(navigate as never);
    TestBed.inject(SelectionService).clear();
  });

  describe('the list', () => {
    it('reads the first page at the shared page size and shows its rows and the pager', async () => {
      await render();

      expect(load).toHaveBeenCalledWith(50, 0);
      expect(rows()).toHaveLength(2);
      expect(one('nxs-pager')?.textContent).toContain('Showing 1–2 of 2');
      expect(one('lib-page-intro')?.textContent).toContain('Content you have starred.');
      expect(all('nxs-document-list th').map((h) => h.textContent?.trim())).toEqual(
        expect.arrayContaining(['Name', 'Modified', 'Size']),
      );
    });

    it('says so when the page could not be read, and reads it again on Retry', async () => {
      load.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      await render();
      expect(rows()).toHaveLength(0);
      expect(one('nxs-document-list')?.textContent).toContain('The list could not be loaded.');

      (one('nxs-document-list button.retry, nxs-error-state button') as HTMLButtonElement).click();
      await settle();

      expect(load).toHaveBeenCalledTimes(2);
      expect(rows()).toHaveLength(2);
    });

    it('opens a file on its own page', async () => {
      await render();

      (page() as unknown as { onRowClick(doc: NuxeoDocument): void }).onRowClick(ONE);

      expect(navigate).toHaveBeenCalledWith('/doc/d-1');
    });

    it('reads every document for "Select all items", and acts on all of them, not only the ones on screen', async () => {
      load.mockReturnValue(of({ entries: [ONE], totalSize: 2, hasNextPage: false }));
      const allDocuments = vi.fn(() => of([ONE, TWO]));
      await render({ source: { load, allDocuments } });
      const read = (
        page() as unknown as { allIds(): (() => Observable<readonly string[]>) | null }
      ).allIds();
      expect(read).not.toBeNull();

      const ids = await firstValueFrom(read?.() ?? of([]));
      expect(ids).toEqual(['d-1', 'd-2']);
      // Only the first file is on screen, but both are selected.
      TestBed.inject(SelectionService).selectAll([...ids]);
      await settle();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
      (one('[data-action-id="app.headerActions.copyLink"]') as HTMLButtonElement).click();

      expect(copy.mock.calls[0][0].split('\n')).toHaveLength(2);
    });

    it('offers no way to select every item when the source cannot read them', async () => {
      await render();

      expect((page() as unknown as { allIds(): unknown }).allIds()).toBeNull();
    });

    it('goes to the last page there is when the list has shrunk under the page', async () => {
      load.mockImplementation((_size: number, index: number) =>
        of(
          index === 0
            ? { entries: [ONE, TWO], totalSize: 2, hasNextPage: false }
            : { entries: [], totalSize: 2, hasNextPage: false },
        ),
      );
      await render();
      (page() as unknown as { pageIndex: { set(n: number): void } }).pageIndex.set(1);

      page().reload();
      await settle();

      expect(load).toHaveBeenLastCalledWith(50, 0);
      expect(rows()).toHaveLength(2);
    });

    it('drops from the selection what is no longer in the list, and keeps the rest', async () => {
      await render();
      tick(0);
      tick(1);
      await settle();

      page().keepOnly(new Set(['d-2']));
      await settle();

      expect(TestBed.inject(SelectionService).selectedIds()).toEqual(new Set(['d-2']));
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
      expect(all('.header-actions .header-divider')).toHaveLength(1);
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
      details.fetchBlob.mockReturnValue(of(new Blob(['x'])));
      vi.spyOn(
        (
          page() as unknown as {
            documentActions: { download: (doc: NuxeoDocument) => Observable<void> };
          }
        ).documentActions,
        'download',
      ).mockImplementation(download as never);

      const run = async (): Promise<void> => {
        const entries = await moreEntries();
        expect(entries).toContain('app.headerActions.download');
        (
          document.querySelector(
            '.mat-mdc-menu-panel [data-action-id="app.headerActions.download"]',
          ) as HTMLElement
        ).click();
        await settle();
      };
      await run();
      expect(download).toHaveBeenCalledWith(expect.objectContaining({ uid: 'd-1' }));

      download.mockReturnValue(throwError(() => ({ status: 403 })));
      await run();
      download.mockReturnValue(throwError(() => ({ status: 500 })));
      await run();
      expect(toast.error).toHaveBeenCalledTimes(2);
    });

    it('opens the Export dialog on the ticked files, and says what is being exported', async () => {
      dialogOpen = vi.fn(() => ({ afterClosed: () => of({ formats: ['zip'] }) }));
      await render();
      tick(0);
      tick(1);
      await settle();

      const entries = await moreEntries();
      expect(entries).toContain('app.headerActions.export');
      (
        document.querySelector(
          '.mat-mdc-menu-panel [data-action-id="app.headerActions.export"]',
        ) as HTMLElement
      ).click();
      await settle();

      expect(dialogOpen).toHaveBeenCalled();
      expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Exporting 2 items as ZIP'));
    });

    it('leaves out the shared actions the page hides', async () => {
      await render({ hiddenActionIds: ['app.headerActions.addToClipboard'] });
      tick(0);
      await settle();

      expect(await moreEntries()).not.toContain('app.headerActions.addToClipboard');
    });
  });

  describe('an action of the page’s own', () => {
    const lead = (run = vi.fn()) => ({
      id: 'app.listActions.removeFromClipboard',
      labelKey: 'list-pages.clipboard.remove',
      icon: 'content_paste_off',
      run,
    });

    it('takes the place of Copy link, first in the row', async () => {
      await render({ leadingAction: lead() });
      tick(0);
      await settle();

      expect(barIds()).toEqual([
        'app.listActions.removeFromClipboard',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
      ]);
    });

    it('runs on the ticked files, clears the selection, reads the list again and offers Undo', async () => {
      const undo = vi.fn();
      const run = vi.fn(() => ({ message: 'Removed “Guidelines.pdf”.', undo }));
      await render({ leadingAction: lead(run) });
      tick(0);
      await settle();

      (one('[data-action-id="app.listActions.removeFromClipboard"]') as HTMLButtonElement).click();
      await settle();

      expect(run).toHaveBeenCalledWith([expect.objectContaining({ uid: 'd-1' })]);
      expect(TestBed.inject(SelectionService).selectedCount()).toBe(0);
      expect(load).toHaveBeenCalledTimes(2);
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('Removed “Guidelines.pdf”.');

      options.action.run();
      expect(undo).toHaveBeenCalled();
      expect(load).toHaveBeenCalledTimes(3);
    });

    it('says nothing when the action has nothing to say', async () => {
      await render({ leadingAction: lead(vi.fn()) });
      tick(0);
      await settle();

      (one('[data-action-id="app.listActions.removeFromClipboard"]') as HTMLButtonElement).click();
      await settle();

      expect(toast.show).not.toHaveBeenCalled();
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
