import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { fromEvent, map } from 'rxjs';

import {
  DocumentService,
  readClipboardDocs,
  writeClipboardDocs,
  type ClipboardDoc,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { ListPageComponent } from '../list-page/list-page.component';
import type { ListPageConfig, ListPageOutcome } from '../list-page/list-page.types';

/** What the app tells itself when the clipboard changes, so the drawer and this page follow it. */
const CLIPBOARD_CHANGED = 'clipboard-changed';

/**
 * The Clipboard: the documents queued to copy or move together, on the shared list page. The
 * clipboard holds ids and names in the browser, so each page of it is read back from the repository,
 * which gives Modified and Size.
 */
@Component({
  selector: 'lib-clipboard',
  standalone: true,
  imports: [ListPageComponent],
  templateUrl: './clipboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClipboardComponent {
  private readonly documentService = inject(DocumentService);
  private readonly translate = inject(TranslateService);
  private readonly page = viewChild.required(ListPageComponent);

  /** What makes this list its own: handed to the shared list page. */
  readonly config: ListPageConfig = {
    subtitleKey: 'list-pages.clipboard.subtitle',
    labelKey: 'list-pages.clipboard.label',
    emptyKey: 'list-pages.clipboard.empty',
    // Already on the clipboard: Add to Clipboard has nothing to do here.
    hiddenActionIds: ['app.headerActions.addToClipboard'],
    // In the Clipboard the first contextual action is Remove from clipboard, in place of Copy link.
    leadingAction: {
      id: 'list-pages.removeFromClipboard',
      labelKey: 'list-pages.clipboard.remove',
      icon: 'content_paste_off',
      run: (documents) => this.remove(documents),
    },
    source: {
      load: (pageSize, pageIndex) => {
        const all = readClipboardDocs();
        const ids = all
          .slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)
          .map((doc) => doc.uid);
        return this.documentService.getByIds(ids).pipe(
          map((entries) => ({
            entries,
            totalSize: all.length,
            hasNextPage: (pageIndex + 1) * pageSize < all.length,
          })),
        );
      },
      allDocuments: () => this.documentService.getByIds(readClipboardDocs().map((doc) => doc.uid)),
    },
  };

  constructor() {
    // Added to or emptied from the drawer, or from another page: what is no longer on the clipboard
    // is no longer selected, and the list reads it again.
    fromEvent(window, CLIPBOARD_CHANGED)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const page = this.page();
        page.keepOnly(new Set(readClipboardDocs().map((doc) => doc.uid)));
        page.reload();
      });
  }

  /**
   * Takes the ticked documents off the clipboard. Only the clipboard entry goes; the document is
   * untouched. Undo puts each back where it was, skipping any that were added again since.
   */
  private remove(documents: readonly NuxeoDocument[]): ListPageOutcome {
    const before = readClipboardDocs();
    const gone = new Set(documents.map((doc) => doc.uid));
    const removed = before.flatMap((doc, index) => (gone.has(doc.uid) ? [{ doc, index }] : []));
    writeClipboardDocs(before.filter((doc) => !gone.has(doc.uid)));
    window.dispatchEvent(new Event(CLIPBOARD_CHANGED));
    return {
      message:
        removed.length === 1
          ? this.translate.instant('list-pages.clipboard.removed-one', {
              name: removed[0].doc.title,
            })
          : this.translate.instant('list-pages.clipboard.removed-many', {
              count: removed.length,
            }),
      undo: () => this.restore(removed),
    };
  }

  private restore(removed: readonly { doc: ClipboardDoc; index: number }[]): void {
    const next = readClipboardDocs();
    const have = new Set(next.map((doc) => doc.uid));
    for (const entry of removed) {
      if (!have.has(entry.doc.uid)) next.splice(Math.min(entry.index, next.length), 0, entry.doc);
    }
    writeClipboardDocs(next);
    window.dispatchEvent(new Event(CLIPBOARD_CHANGED));
  }
}
