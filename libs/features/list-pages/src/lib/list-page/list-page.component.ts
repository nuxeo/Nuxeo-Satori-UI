import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map, tap } from 'rxjs';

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
  PERMISSION_DENIED_KEY,
  PageSizeService,
  SelectionService,
  documentNavigationUrl,
  isFolderishDocument,
  isPermissionDeniedError,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  DocumentActionsService,
  ExportService,
  PageIntroComponent,
  SelectionClearComponent,
  bindPageHeader,
} from '@nuxeo/satori-platform/ui';

import type { ListPageConfig, ListPageOutcome } from './list-page.types';

const COPY_LINK = 'app.headerActions.copyLink';
const PREVIEW = 'app.headerActions.preview';
/** Compare is not in the design's file menu for a list of files. */
const COMPARE = 'app.headerActions.compare';
/** The file actions kept when several files are ticked, as the Collections page keeps them. */
const SEVERAL_FILES_ACTIONS: ReadonlySet<string> = new Set([COPY_LINK, PREVIEW]);

/**
 * A page that is a list of documents the user did not choose the place of: Recently Viewed, Favorites
 * and the Clipboard. One list and one pager on the shared list, the ticked files' actions in the app
 * header from the `headerActions` slot, and what makes the page its own in `config`. The page does not
 * know which list it is, so a fourth such list is a source and three strings.
 */
@Component({
  selector: 'lib-list-page',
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
  templateUrl: './list-page.component.html',
  styleUrl: './list-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListPageComponent {
  /** What this list is: its rows, its words and the actions that are its own. */
  readonly config = input.required<ListPageConfig>();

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
    return this.translate.instant(this.config().subtitleKey);
  });
  protected readonly listLabel = computed(() => {
    this.currentLang();
    return this.translate.instant(this.config().labelKey);
  });
  protected readonly emptyText = computed(() => {
    this.currentLang();
    return this.translate.instant(this.config().emptyKey);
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

  /** Every id across every page, for the list's "Select all items", when the source can say. */
  /**
   * Every id across every page, for the list's "Select all items", when the source can say. The
   * documents it read are remembered, so an action acts on every one selected.
   */
  protected readonly allIds = computed(() => {
    const read = this.config().source.allDocuments;
    return read
      ? () =>
          read().pipe(
            tap((documents) => this.remember(documents)),
            map((documents) => documents.map((doc) => doc.uid)),
          )
      : null;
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
    const config = this.config();
    const hidden = new Set(config.hiddenActionIds ?? []);
    // The page's own action takes the place of Copy link.
    if (config.leadingAction) hidden.add(COPY_LINK);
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

  /** The bar with files ticked: the page's own action or Copy link first, then the rest, then More. */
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
    const lead = this.config().leadingAction;
    const own: NxsToolbarAction[] = lead
      ? [
          {
            id: lead.id,
            label: this.translate.instant(lead.labelKey),
            icon: lead.icon,
            overflow: false,
            group: 'target',
          },
        ]
      : [];
    return [...own, ...files];
  });

  constructor() {
    // The ticked files' actions go in the app header while this page is on screen, and the shell's
    // own selection bar stays out: Clear selection is in the intro row.
    bindPageHeader({ actions: this.headerActions, ownsSelection: true });
    this.registerHandlers();
    // A new list starts on its first page with nothing ticked.
    effect(() => {
      this.config();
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
    this.config()
      .source.load(this.pageSize(), this.pageIndex())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (generation !== this.generation) return;
          // The list shrank under this page (items removed elsewhere): go to the last page there is.
          const lastPage = Math.max(0, Math.ceil(page.totalSize / this.pageSize()) - 1);
          if (page.entries.length === 0 && page.totalSize > 0 && this.pageIndex() > lastPage) {
            this.pageIndex.set(lastPage);
            this.reload();
            return;
          }
          this.documents.set(page.entries);
          this.remember(page.entries);
          this.totalSize.set(page.totalSize);
          this.hasNextPage.set(page.hasNextPage);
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

  /** Keeps the documents read, so the ticked ones are known on whichever page they were read. */
  private remember(documents: readonly NuxeoDocument[]): void {
    this.cache.update((cache) => {
      const next = new Map(cache);
      for (const doc of documents) next.set(doc.uid, doc);
      return next;
    });
  }

  /**
   * Drops from the selection, and from what is remembered, every document that is not in `ids`: for
   * a list that can change under the page, such as the Clipboard emptied from its drawer. Documents
   * on other pages that are still in the list stay selected.
   */
  keepOnly(ids: ReadonlySet<string>): void {
    const selected = this.selectedIds();
    const kept = selected.filter((id) => ids.has(id));
    this.cache.update((cache) => new Map([...cache].filter(([uid]) => ids.has(uid))));
    if (kept.length !== selected.length) this.onSelectionChange(kept);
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
   * Runs the entry the action bar reports: the page's own action, or a shared one through the
   * registry, so a handler a customer registered for the action's id answers ahead of this page's.
   */
  protected runToolbarEntry(entry: NxsToolbarAction): void {
    const lead = this.config().leadingAction;
    if (lead && entry.id === lead.id) {
      this.runLeadingAction();
      return;
    }
    const file = this.fileActions().find((item) => item.id === entry.id);
    if (file) this.actionRegistry.execute(file, this.headerContext());
  }

  /** The page's own action changes the list: it says what it did, offers Undo, and reads the list again. */
  private runLeadingAction(): void {
    const lead = this.config().leadingAction;
    const docs = this.selectedDocuments();
    if (!lead || docs.length === 0) return;
    const outcome = lead.run(docs);
    this.selection.clear();
    this.reload();
    this.announce(outcome);
  }

  private announce(outcome: ListPageOutcome | void): void {
    if (!outcome) return;
    const undo = outcome.undo;
    this.toast.show(
      outcome.message,
      undo
        ? {
            action: {
              label: this.translate.instant('list-pages.undo'),
              run: () => {
                undo();
                this.reload();
              },
            },
          }
        : undefined,
    );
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
