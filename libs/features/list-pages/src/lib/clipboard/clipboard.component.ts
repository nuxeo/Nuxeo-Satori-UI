import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { fromEvent, map, type Observable } from 'rxjs';

import {
  NXS_PRIMITIVE_IDS,
  NxsDocumentListComponent,
  NxsDocumentToolbarComponent,
  NxsToastService,
  nxsErrorStatus,
  nxsHeaderActionEntries,
  provideNxsThumbnailCache,
  provideNxsToast,
  type NxsDocumentListColumn,
  type NxsErrorStatus,
  type NxsToolbarAction,
} from '@nuxeo/satori-platform/components';
import {
  AppExtensionsService,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionOutletComponent,
  ExtensionRuleContextService,
  descriptorLabel,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  DocumentService,
  readClipboardDocs,
  writeClipboardDocs,
  type ClipboardDoc,
  PERMISSION_DENIED_KEY,
  PageSizeService,
  SelectionService,
  documentNavigationUrl,
  isFolderishDocument,
  isPermissionDeniedError,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  DocumentActionsService,
  ExportService,
  PageIntroComponent,
  SelectionClearComponent,
  bindPageHeader,
} from '@nuxeo/satori-platform/ui';

const COPY_LINK = 'app.headerActions.copyLink';
const PREVIEW = 'app.headerActions.preview';
/** Compare is not in the design's file menu for a list of files. */
const COMPARE = 'app.headerActions.compare';
/** The file actions kept when several files are ticked, as the Collections page keeps them. */
const SEVERAL_FILES_ACTIONS: ReadonlySet<string> = new Set([COPY_LINK, PREVIEW]);
/** What the app tells itself when the clipboard changes, so the drawer and this page follow it. */
const CLIPBOARD_CHANGED = 'clipboard-changed';
const REMOVE_FROM_CLIPBOARD = 'list-pages.removeFromClipboard';
const ADD_TO_CLIPBOARD = 'app.headerActions.addToClipboard';

/**
 * The Clipboard: the documents queued to copy or move together. The clipboard holds ids and names in
 * the browser, so each page of it is read back from the repository, which gives Modified and Size.
 * One list and one pager on the shared `nxs-document-list`; the ticked files' actions are in the app
 * header, with Remove from clipboard first in place of Copy link.
 */
@Component({
  selector: 'lib-clipboard',
  standalone: true,
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  imports: [
    ExtensionOutletComponent,
    NxsDocumentListComponent,
    NxsDocumentToolbarComponent,
    PageIntroComponent,
    SelectionClearComponent,
    TranslatePipe,
  ],
  templateUrl: './clipboard.component.html',
  styleUrl: './clipboard.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClipboardComponent {
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private readonly toast = inject(NxsToastService);
  private readonly exports = inject(ExportService);
  private readonly documentActions = inject(DocumentActionsService);
  private readonly selection = inject(SelectionService);
  private readonly pageSizes = inject(PageSizeService);
  private readonly extensions = inject(AppExtensionsService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  private readonly ruleContext = inject(ExtensionRuleContextService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly documentService = inject(DocumentService);

  /** The page's actions, drawn in the app header while the page is on screen. */
  private readonly headerActions = viewChild<TemplateRef<unknown>>('headerActions');

  /** Rendered by ID, so the product shows Satori's action bar and a host without it the built-in one. */
  protected readonly actionBarId = NXS_PRIMITIVE_IDS.actionBar;
  /** What the action bar rendered by ID calls in place of `(selected)`. */
  protected readonly toolbarActionHandler = (entry: NxsToolbarAction): void =>
    this.runToolbarEntry(entry);

  protected readonly documents = signal<readonly NuxeoDocument[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly errorStatus = signal<NxsErrorStatus>(500);
  protected readonly totalSize = signal(0);
  protected readonly hasNextPage = signal(false);
  protected readonly pageIndex = signal(0);
  /** The page size every list shares: a size chosen on another list is the size here. */
  protected readonly pageSize = this.pageSizes.size;
  protected readonly pageSizeOptions = this.pageSizes.options;
  /** Request token: a page read for a list that has since been left or reloaded is dropped. */
  private generation = 0;

  /** Every document seen so far, by id: the selection reaches across pages. */
  private readonly cache = signal<ReadonlyMap<string, NuxeoDocument>>(new Map());

  /** The active language as a signal, so names follow a language change. */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );

  protected readonly subtitle = computed(() => {
    this.currentLang();
    return this.translate.instant('list-pages.clipboard.subtitle');
  });
  protected readonly listLabel = computed(() => {
    this.currentLang();
    return this.translate.instant('list-pages.clipboard.label');
  });
  protected readonly emptyText = computed(() => {
    this.currentLang();
    return this.translate.instant('list-pages.clipboard.empty');
  });
  protected readonly errorText = computed(() => {
    this.currentLang();
    return this.failed() ? this.translate.instant('list-pages.failed-to-load') : '';
  });
  protected readonly columns = computed<readonly NxsDocumentListColumn[]>(() => {
    this.currentLang();
    return [
      { key: 'title', label: this.translate.instant('list-pages.column-name') },
      { key: 'modified', label: this.translate.instant('list-pages.column-modified') },
      { key: 'size', label: this.translate.instant('list-pages.column-size') },
    ].map((column) => ({ ...column, sortable: false }));
  });

  protected readonly selectedIds = computed(() => [...this.selection.selectedIds()]);
  protected readonly selectedDocuments = computed(() => {
    const cache = this.cache();
    return this.selectedIds()
      .map((id) => cache.get(id))
      .filter((doc): doc is NuxeoDocument => doc !== undefined);
  });

  /**
   * The rule context the ticked files' actions are resolved and run against: the file as the focused
   * document when there is one, and `selectionCount` counting the ticked files, as Browse does.
   */
  private readonly headerContext = computed<ExtensionRuleContext>(() => {
    const docs = this.selectedDocuments();
    return {
      ...this.ruleContext.context(),
      document: docs.length === 1 ? docs[0] : null,
      selection: docs,
      selectionCount: this.selection.selectedCount(),
    };
  });

  /**
   * The `headerActions` slot resolved for the ticked files, the same actions Browse and Collections
   * offer, kept to what this page can run so no entry is a button that does nothing.
   */
  private readonly fileActions = computed<readonly ExtensionActionDescriptor[]>(() => {
    const docs = this.selectedDocuments();
    if (docs.length === 0) return [];
    // Already on the clipboard: Add to Clipboard has nothing to do here, and Remove from clipboard
    // takes the place of Copy link.
    const hidden = new Set<string>([ADD_TO_CLIPBOARD, COPY_LINK]);
    const offered = (descriptor: ExtensionActionDescriptor): boolean =>
      this.actionRegistry.has(descriptor.action ?? descriptor.id) &&
      !hidden.has(descriptor.id) &&
      descriptor.id !== COMPARE;
    const resolved = this.extensions
      .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS.headerActions, this.headerContext())
      .filter(offered);
    if (docs.length < 2) return resolved;
    // Copy link and Preview stay for several files, as on the Collections page. The shared rules
    // offer them for one target only, so they are resolved as for the first file.
    const first = {
      ...this.headerContext(),
      document: docs[0],
      selection: [docs[0]],
      selectionCount: 1,
    };
    const have = new Set(resolved.map((descriptor) => descriptor.id));
    const several = this.extensions
      .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS.headerActions, first)
      .filter(
        (descriptor) =>
          SEVERAL_FILES_ACTIONS.has(descriptor.id) &&
          !have.has(descriptor.id) &&
          offered(descriptor),
      );
    return [...resolved, ...several].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  });

  /** The bar with files ticked: Remove from clipboard first, in place of Copy link, then the rest behind More. */
  protected readonly barEntries = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    if (this.selectedDocuments().length === 0) return [];
    const context = this.headerContext();
    const files = nxsHeaderActionEntries(this.fileActions(), (action) => ({
      label: descriptorLabel(action, (key) => this.translate.instant(key)),
      disabled: !this.extensions.evaluateRule(action.enabledRule, context),
      pressed:
        action.pressedRule === undefined
          ? undefined
          : this.extensions.evaluatePressed(action, context, false),
    }));
    const remove: NxsToolbarAction = {
      id: REMOVE_FROM_CLIPBOARD,
      label: this.translate.instant('list-pages.clipboard.remove'),
      icon: 'content_paste_off',
      overflow: false,
      group: 'target',
    };
    return [remove, ...files];
  });

  /** Every id across every page, for the list's "Select all items". */
  protected readonly allIds = (): Observable<readonly string[]> =>
    this.documentService.getByIds(readClipboardDocs().map((doc) => doc.uid)).pipe(
      map((documents) => {
        this.remember(documents);
        return documents.map((doc) => doc.uid);
      }),
    );

  constructor() {
    // The ticked files' actions go in the app header while this page is on screen, and the shell's
    // own selection bar stays out: Clear selection is in the intro row.
    bindPageHeader({ actions: this.headerActions, ownsSelection: true });
    this.registerHandlers();
    // Added to or emptied from the drawer, or from another page: the list reads it again.
    fromEvent(window, CLIPBOARD_CHANGED)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.reload());
    // Starts on the first page with nothing ticked.
    effect(() => {
      untracked(() => {
        this.selection.clear();
        this.pageIndex.set(0);
        this.reload();
      });
    });
    // Selection is cleared when the user leaves for another section.
    this.destroyRef.onDestroy(() => this.selection.clear());
  }

  /** Reads the current page again. */
  reload(): void {
    const generation = ++this.generation;
    this.loading.set(true);
    this.failed.set(false);
    this.read(this.pageSize(), this.pageIndex())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (generation !== this.generation) return;
          this.documents.set(page.entries);
          this.remember(page.entries);
          this.totalSize.set(page.totalSize);
          this.hasNextPage.set(page.isNextPageAvailable === true);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          if (generation !== this.generation) return;
          this.errorStatus.set(nxsErrorStatus(err));
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  /**
   * One page of the clipboard. The browser holds only ids and names, so the documents of the page are
   * read back from the repository.
   */
  private read(pageSize: number, pageIndex: number): Observable<NuxeoDocumentList> {
    const all = readClipboardDocs();
    const ids = all.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize).map((doc) => doc.uid);
    return this.documentService.getByIds(ids).pipe(
      map((entries) => ({
        entries,
        totalSize: all.length,
        currentPageSize: entries.length,
        currentPageIndex: pageIndex,
        numberOfPages: Math.max(1, Math.ceil(all.length / pageSize)),
        isNextPageAvailable: (pageIndex + 1) * pageSize < all.length,
      })),
    );
  }

  /** Keeps the documents read, so the ticked ones are known on whichever page they were read. */
  private remember(documents: readonly NuxeoDocument[]): void {
    this.cache.update((cache) => {
      const next = new Map(cache);
      for (const doc of documents) next.set(doc.uid, doc);
      return next;
    });
  }

  /** The list's selection, written to the shared service with each file's title and type. */
  protected onSelectionChange(ids: readonly string[]): void {
    const cache = this.cache();
    const labels: Record<string, string> = {};
    const types: Record<string, string> = {};
    for (const id of ids) {
      const doc = cache.get(id);
      if (doc?.title) labels[id] = doc.title;
      if (doc?.type) types[id] = doc.type;
    }
    this.selection.selectAll([...ids], labels, undefined, types);
  }

  protected onRowClick(doc: NuxeoDocument): void {
    void this.router.navigateByUrl(documentNavigationUrl(doc));
  }

  /**
   * Runs the entry the action bar reports (Remove from clipboard is the page's own, the rest are shared), through the registry, so a handler a customer
   * registered for the action's id answers ahead of this page's.
   */
  protected runToolbarEntry(entry: NxsToolbarAction): void {
    if (entry.id === REMOVE_FROM_CLIPBOARD) {
      this.removeFromClipboard();
      return;
    }
    const file = this.fileActions().find((item) => item.id === entry.id);
    if (file) this.actionRegistry.execute(file, this.headerContext());
  }

  /**
   * Takes the ticked documents off the clipboard. Only the clipboard entry goes; the document is
   * untouched. Undo puts each back where it was, skipping any that were added again since.
   */
  private removeFromClipboard(): void {
    const docs = this.selectedDocuments();
    if (docs.length === 0) return;
    const before = readClipboardDocs();
    const gone = new Set(docs.map((doc) => doc.uid));
    const removed = before.flatMap((doc, index) => (gone.has(doc.uid) ? [{ doc, index }] : []));
    writeClipboardDocs(before.filter((doc) => !gone.has(doc.uid)));
    this.selection.clear();
    // The list reads itself again on the change event.
    window.dispatchEvent(new Event(CLIPBOARD_CHANGED));
    this.toast.show(
      removed.length === 1
        ? this.translate.instant('list-pages.clipboard.removed-one', { name: removed[0].doc.title })
        : this.translate.instant('list-pages.clipboard.removed-many', { count: removed.length }),
      {
        action: {
          label: this.translate.instant('list-pages.undo'),
          run: () => this.restore(removed),
        },
      },
    );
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

  /** What this page does for the shared actions; a customer's handler for an id outranks it. */
  private registerHandlers(): void {
    const registration = this.actionRegistry.registerPackaged({
      // With several files ticked Copy link copies every file's address, one to a line, and
      // Preview opens the first.
      [COPY_LINK]: { execute: () => this.copyLinks() },
      [PREVIEW]: {
        execute: () => {
          const [first] = this.selectedDocuments();
          if (first) this.documentActions.preview(first);
        },
      },
      'app.headerActions.download': { execute: () => this.downloadOne() },
      'app.headerActions.export': { execute: () => this.exportSelected() },
    });
    this.destroyRef.onDestroy(() => registration.unregister());
  }

  private copyLinks(): void {
    const links = this.selectedDocuments().map((doc) => this.documentActions.documentLink(doc));
    if (links.length > 0 && this.documentActions.copyText(links.join('\n'))) {
      this.toast.show(this.translate.instant('browse.header-actions.link-copied'));
    } else {
      this.toast.error(this.translate.instant('browse.header-actions.link-copy-failed'));
    }
  }

  private downloadOne(): void {
    const docs = this.selectedDocuments();
    const [only] = docs;
    if (docs.length !== 1 || !only) return;
    this.documentActions
      .download(only)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (err: unknown) =>
          this.toast.error(
            this.translate.instant(
              isPermissionDeniedError(err)
                ? PERMISSION_DENIED_KEY
                : 'browse.message.download-failed',
            ),
          ),
      });
  }

  /** Export on the ticked files: the one file's own dialog, or the several as a set. */
  private exportSelected(): void {
    const targets = this.selection
      .targets()
      .map((target) => ({ uid: target.id, title: target.name }));
    if (targets.length === 0) return;
    const [only] = this.selectedDocuments();
    this.exports.open(
      {
        targets,
        // Thumbnail and PDF are renditions of one file, not of a folder or of several.
        renditions: targets.length === 1 && !!only && !isFolderishDocument(only),
      },
      (message) => this.toast.show(message),
    );
  }
}
