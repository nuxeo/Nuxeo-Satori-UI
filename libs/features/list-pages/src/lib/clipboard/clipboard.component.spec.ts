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
  CLIPBOARD_STORAGE_KEY,
  DocumentDetailService,
  DocumentService,
  SelectionService,
  readClipboardDocs,
  type ClipboardDoc,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { PageHeaderService } from '@nuxeo/satori-platform/ui';

import { ClipboardComponent } from './clipboard.component';

/**
 * The page as a host draws it: the page's own markup in the page, and what it hands the app header
 * (the ticked documents' actions) beside it, as the shell does.
 */
@Component({
  standalone: true,
  imports: [ClipboardComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="header-actions"><ng-container [ngTemplateOutlet]="header.actions()" /></div>
    <lib-clipboard />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
  @ViewChild(ClipboardComponent) page!: ClipboardComponent;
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

const entry = (uid: string, title: string): ClipboardDoc => ({ uid, title, type: 'File' });
const doc = (uid: string, title: string): NuxeoDocument =>
  ({
    uid,
    title,
    type: 'File',
    lastModified: new Date().toISOString(),
    properties: { 'file:content': { length: '2048', name: title } },
  }) as unknown as NuxeoDocument;

describe('ClipboardComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;
  let dialogOpen: (...args: unknown[]) => unknown;
  const getByIds = vi.fn();
  const bulkRun = vi.fn();
  const stored = (): string[] => readClipboardDocs().map((d) => d.uid);
  const store = (items: ClipboardDoc[]): void =>
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(items));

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
  const remove = (): void =>
    (one('[data-action-id="list-pages.removeFromClipboard"]') as HTMLButtonElement).click();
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

  async function render(items: ClipboardDoc[]): Promise<void> {
    store(items);
    getByIds.mockImplementation((ids: string[]) =>
      of(ids.map((id) => doc(id, items.find((i) => i.uid === id)?.title ?? id))),
    );
    fixture = TestBed.createComponent(HostComponent);
    await settle();
    await settle();
  }

  const page = (): ClipboardComponent => fixture.componentInstance.page;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    toast = { show: vi.fn(), error: vi.fn() };
    navigate = vi.fn().mockResolvedValue(true);
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    await TestBed.configureTestingModule({
      imports: [HostComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideSatoriExtensions(() => ({
          slots: { [EXTENSION_SLOTS.headerActions]: PACKAGED_HEADER_ACTIONS },
          actions: {
            'app.bulkActions.addToCollection': { execute: bulkRun },
            'app.bulkActions.downloadZip': { execute: bulkRun },
            'app.bulkActions.addToClipboard': { execute: bulkRun },
          },
        })),
        provideRouter([], withDisabledInitialNavigation()),
        { provide: DocumentService, useValue: { getByIds } },
        { provide: DocumentDetailService, useValue: { fetchThumbnail: () => of(null) } },
        { provide: MatDialog, useValue: { open: (...args: unknown[]) => dialogOpen(...args) } },
      ],
    })
      .overrideComponent(ClipboardComponent, {
        add: { providers: [{ provide: NxsToastService, useValue: toast }] },
      })
      .compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(navigate as never);
    TestBed.inject(SelectionService).clear();
  });

  describe('the list', () => {
    it('lists the documents on the clipboard, read back from the repository', async () => {
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf')]);

      expect(getByIds).toHaveBeenCalledWith(['a', 'b']);
      expect(rows().length).toBe(2);
      expect(one('nxs-pager')?.textContent).toContain('Showing 1–2 of 2');
      expect(one('lib-page-intro')?.textContent).toContain(
        'Documents queued to copy or move together.',
      );
    });

    it('says the clipboard is empty when it holds nothing', async () => {
      await render([]);

      expect(rows().length).toBe(0);
      expect(one('nxs-document-list')?.textContent).toContain('The Clipboard is empty.');
    });

    it('says so when the documents could not be read, and reads them again on Retry', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      getByIds.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      page().reload();
      await settle();
      expect(one('nxs-document-list')?.textContent).toContain('The list could not be loaded.');

      (one('nxs-document-list button.retry, nxs-error-state button') as HTMLButtonElement).click();
      await settle();

      expect(rows().length).toBe(1);
    });

    it('reads a page at a time, and every id for "Select all items"', async () => {
      await render([entry('a', 'A'), entry('b', 'B'), entry('c', 'C')]);
      const internals = page() as unknown as {
        read(
          size: number,
          index: number,
        ): Observable<{ totalSize: number; isNextPageAvailable: boolean }>;
        allIds(): Observable<readonly string[]>;
      };

      const first = await firstValueFrom(internals.read(2, 0));
      const second = await firstValueFrom(internals.read(2, 1));

      expect(getByIds).toHaveBeenCalledWith(['a', 'b']);
      expect(first).toMatchObject({ totalSize: 3, isNextPageAvailable: true });
      expect(getByIds).toHaveBeenCalledWith(['c']);
      expect(second).toMatchObject({ totalSize: 3, isNextPageAvailable: false });
      expect(await firstValueFrom(internals.allIds())).toEqual(['a', 'b', 'c']);
    });

    it('opens a document on its own page', async () => {
      await render([entry('a', 'Alpha.pdf')]);

      (page() as unknown as { onRowClick(d: NuxeoDocument): void }).onRowClick(
        doc('a', 'Alpha.pdf'),
      );

      expect(navigate).toHaveBeenCalledWith('/doc/a');
    });

    it('reads the list again when the clipboard changes elsewhere', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      expect(rows().length).toBe(1);

      store([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf')]);
      window.dispatchEvent(new Event('clipboard-changed'));
      await settle();

      expect(rows().length).toBe(2);
    });
  });

  describe('the ticked documents’ actions, in the app header', () => {
    it('offers Remove from clipboard in place of Copy link, and Add to collection and Preview', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      tick(0);
      await settle();

      expect(barIds()).toEqual([
        'list-pages.removeFromClipboard',
        'app.headerActions.addToCollection',
        'app.headerActions.preview',
      ]);
      expect(all('.header-actions .header-divider').length).toBe(1);
    });

    it('does not offer Add to Clipboard, since they are on it already', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      tick(0);
      await settle();

      const more = await moreEntries();
      expect(more).not.toContain('app.headerActions.addToClipboard');
      expect(more).not.toContain('app.headerActions.compare');
    });

    it('opens the first ticked document on Preview, with several ticked', async () => {
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf')]);
      tick(0);
      tick(1);
      await settle();

      (one('[data-action-id="app.headerActions.preview"]') as HTMLButtonElement).click();

      expect(navigate).toHaveBeenCalledWith('/doc/a');
    });

    it('opens the Export dialog on the ticked documents, and says what is being exported', async () => {
      dialogOpen = vi.fn(() => ({ afterClosed: () => of({ formats: ['zip'] }) }));
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf')]);
      tick(0);
      tick(1);
      await settle();

      expect(await moreEntries()).toContain('app.headerActions.export');
      (
        document.querySelector(
          '.mat-mdc-menu-panel [data-action-id="app.headerActions.export"]',
        ) as HTMLElement
      ).click();
      await settle();

      expect(dialogOpen).toHaveBeenCalled();
      expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Exporting 2 items as ZIP'));
    });

    it('downloads the one document ticked, and says so when it is refused', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      tick(0);
      await settle();
      const download = vi.fn(() => throwError(() => ({ status: 403 })));
      vi.spyOn(
        (
          page() as unknown as {
            documentActions: { download: (doc: NuxeoDocument) => Observable<void> };
          }
        ).documentActions,
        'download',
      ).mockImplementation(download as never);

      expect(await moreEntries()).toContain('app.headerActions.download');
      (
        document.querySelector(
          '.mat-mdc-menu-panel [data-action-id="app.headerActions.download"]',
        ) as HTMLElement
      ).click();
      await settle();

      expect(download).toHaveBeenCalledWith(expect.objectContaining({ uid: 'a' }));
      expect(toast.error).toHaveBeenCalled();
    });

    it('copies the links the page keeps when asked, one to a line', async () => {
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf')]);
      tick(0);
      tick(1);
      await settle();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);

      // Copy link is not on this page's bar: its handler is still the page's, for a customer's entry.
      (page() as unknown as { copyLinks(): void }).copyLinks();
      expect(copy.mock.calls[0][0].split('\n')).toHaveLength(2);

      copy.mockReturnValue(false);
      (page() as unknown as { copyLinks(): void }).copyLinks();
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe('Remove from clipboard', () => {
    it('takes one document off the clipboard, leaves the document alone and offers Undo', async () => {
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf'), entry('c', 'Gamma.pdf')]);
      tick(1);
      await settle();

      remove();
      await settle();

      expect(stored()).toEqual(['a', 'c']);
      expect(rows().length).toBe(2);
      expect(TestBed.inject(SelectionService).selectedCount()).toBe(0);
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('Removed “Beta.pdf” from the clipboard.');

      options.action.run();
      await settle();
      // Back where it was.
      expect(stored()).toEqual(['a', 'b', 'c']);
      expect(rows().length).toBe(3);
    });

    it('counts the documents when several come off, and Undo skips any added again since', async () => {
      await render([entry('a', 'Alpha.pdf'), entry('b', 'Beta.pdf'), entry('c', 'Gamma.pdf')]);
      tick(0);
      tick(1);
      await settle();

      remove();
      await settle();

      expect(stored()).toEqual(['c']);
      const [message, options] = toast.show.mock.calls[0];
      expect(message).toBe('2 items removed from the clipboard.');

      // "a" is added again somewhere else before Undo.
      store([entry('a', 'Alpha.pdf'), entry('c', 'Gamma.pdf')]);
      options.action.run();
      await settle();
      expect(stored()).toEqual(['a', 'b', 'c']);
    });

    it('does nothing when nothing is ticked', async () => {
      await render([entry('a', 'Alpha.pdf')]);

      (page() as unknown as { removeFromClipboard(): void }).removeFromClipboard();

      expect(stored()).toEqual(['a']);
      expect(toast.show).not.toHaveBeenCalled();
    });
  });

  describe('selection', () => {
    it('is cleared when the page goes', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      tick(0);
      await settle();
      expect(TestBed.inject(SelectionService).selectedCount()).toBe(1);

      fixture.destroy();

      expect(TestBed.inject(SelectionService).selectedCount()).toBe(0);
    });

    it('gives the shell its bar back when the page goes', async () => {
      await render([entry('a', 'Alpha.pdf')]);
      const header = TestBed.inject(PageHeaderService);
      expect(header.ownsSelection()).toBe(true);

      fixture.destroy();

      expect(header.ownsSelection()).toBe(false);
    });
  });
});
