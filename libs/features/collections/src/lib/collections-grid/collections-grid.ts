import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  LOCALE_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  NxsErrorStateComponent,
  NxsSpinnerComponent,
  NxsToastService,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  provideNxsToast,
  type NxsMenuAction,
  type NxsErrorStatus,
} from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  CollectionService,
  canShowRemoveDocumentAction,
  DocumentDetailService,
  type CollectionSummary,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  AppExtensionsService,
  COLLECTION_CARD_ACTIONS,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  descriptorLabel,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';
import { PageIntroComponent, bindPageHeader } from '@nuxeo/satori-platform/ui';

import { CollectionCardComponent } from '../collection-card/collection-card';
import { confirmCollectionDelete } from '../collection-delete';
import { itemsText, updatedText } from '../collection-format';
import { isSharedCollection } from '../collection-shared';
import {
  NewCollectionDialogComponent,
  type NewCollectionDialogData,
} from '../new-collection-dialog/new-collection-dialog';

/** The orders the Sort by select offers. */
export type CollectionSort = 'recent' | 'name' | 'size';

/** The card menu's groups, which a divider separates: reading entries, then the destructive one. */
const CARD_MENU_GROUPS: Readonly<Record<string, string>> = {
  [COLLECTION_CARD_ACTIONS.delete]: 'danger',
};

const SORTS: readonly CollectionSort[] = ['recent', 'name', 'size'];

/** One card's worth of what the grid knows about a collection. */
interface CollectionRow {
  readonly summary: CollectionSummary;
  readonly meta: string;
  readonly deleting: boolean;
  /** The card's 3-dot menu: Open, Permissions, History, and Delete for a user who holds Remove. */
  readonly menu: readonly NxsMenuAction[];
}

/** How long a change made on a collection's own page still counts as "Just now" on the list. */
const RECENT_CHANGE_MS = 60_000;

/**
 * The Collections landing: a grid of cards that each show what is inside, a Sort by select, a New
 * collection button, and a card that does the same.
 *
 * One request reads every collection with its members and ACLs (`CollectionService.getSummaries`),
 * so a card's count, its "Shared" label and its picture need nothing more than the thumbnails.
 * A collection changed since the page loaded is called "Just now" and sorts first under "Recently
 * updated", whatever the server's own `dc:modified` says yet — `CollectionService.changes` carries
 * that from the pages that make the change.
 *
 * Deleting moves the collection to the trash, as the rest of the application deletes, and its files
 * are not touched. The card stays, greyed and named "Deleting…", until the server answers.
 */
@Component({
  selector: 'lib-collections-grid',
  standalone: true,
  imports: [
    CollectionCardComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    NxsErrorStateComponent,
    NxsSpinnerComponent,
    PageIntroComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  templateUrl: './collections-grid.html',
  styleUrl: './collections-grid.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionsGridComponent {
  private readonly extensions = inject(AppExtensionsService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  private readonly ruleContext = inject(ExtensionRuleContextService);
  private readonly collections = inject(CollectionService);
  private readonly documents = inject(DocumentDetailService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly toast = inject(NxsToastService);
  private readonly translate = inject(TranslateService);
  private readonly currentUser = inject(CURRENT_USERNAME);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroyRef = inject(DestroyRef);
  /** The page's actions, drawn in the app header while the page is on screen. */
  private readonly headerActions = viewChild<TemplateRef<unknown>>('headerActions');

  protected readonly sorts = SORTS;
  protected readonly sort = signal<CollectionSort>('recent');
  protected readonly loaded = signal<readonly CollectionSummary[] | null>(null);
  protected readonly error = signal<NxsErrorStatus | null>(null);
  /** Collections whose deletion is on its way. */
  protected readonly deleting = signal<ReadonlySet<string>>(new Set());
  /** Re-read when the language changes, so the meta lines follow it. */
  private readonly language = signal(0);

  /**
   * The time the rows were last judged by. A computed value does not notice time passing, so a timer
   * moves this on when a recent change is due to end, and the rows are worked out again.
   */
  private readonly clock = signal(Date.now());

  /**
   * Counts the reads of the summaries. The first read and the one that ends "Just now" can be on
   * their way together, and whichever was asked for last is the one to show: a slower, older answer
   * must not overwrite a newer one.
   */
  private readGeneration = 0;

  /** The newest change the service had recorded when the list was last asked for. */
  private changesBefore = 0;

  protected readonly retryHandler = (): void => this.load();

  /** The collections in the order asked for, as the cards read them. */
  protected readonly rows = computed<readonly CollectionRow[]>(() => {
    this.language();
    const removed = this.collections.removed();
    const loaded = this.loaded()?.filter((summary) => !removed.has(summary.uid)) ?? null;
    if (loaded === null) return [];
    // A change made after this list was asked for, or a recent one the person made on the
    // collection's own page and came back from. The recent one lasts RECENT_CHANGE_MS, about as long
    // as the search index takes to show it, and no longer: the time it was recorded is the browser's,
    // taken after the server answered, so it is always later than the server's `dc:modified` and
    // could never be told to have caught up. Older changes are covered by the server's timestamps.
    const changedAt = this.collections.changedAt();
    const now = this.clock();
    const changes = new Map(
      [...this.collections.changes()].filter(
        ([uid, counter]) =>
          counter > this.changesBefore || now - (changedAt.get(uid) ?? 0) < RECENT_CHANGE_MS,
      ),
    );
    const deleting = this.deleting();
    const recent = (a: CollectionSummary, b: CollectionSummary): number =>
      (changes.get(b.uid) ?? 0) - (changes.get(a.uid) ?? 0) ||
      (b.modified ?? '').localeCompare(a.modified ?? '');
    const ordered = [...loaded].sort((a, b) => {
      switch (this.sort()) {
        case 'name':
          return a.title.localeCompare(b.title, this.locale);
        case 'size':
          return b.itemCount - a.itemCount || recent(a, b);
        default:
          return recent(a, b);
      }
    });
    const user = this.currentUser();
    return ordered.map((summary) => ({
      summary,
      deleting: deleting.has(summary.uid),
      menu: this.menuFor(summary),
      meta: this.metaLine(summary, changes.has(summary.uid), isSharedCollection(summary.doc, user)),
    }));
  });

  constructor() {
    // Ends "Just now" for a change made on the collection's page when its time is up, even on a list
    // left alone: one timer, for the soonest one still running, cleared if the list goes first. The
    // summaries are read again first, because the list may have been read before the search index
    // showed the change, and its own date would otherwise come back stale.
    effect((onCleanup) => {
      // Judged against the time the rows were last judged by, not now: a change that ended between
      // that and this first run has not been let go of yet, and is due at once.
      const judged = this.clock();
      const now = Date.now();
      const due = [...this.collections.changedAt().values()]
        .map((at) => at + RECENT_CHANGE_MS)
        .filter((end) => end > judged);
      if (due.length === 0) return;
      const wait = Math.max(0, Math.min(...due) - now) + 50;
      const timer = setTimeout(() => this.refreshThenExpire(), wait);
      onCleanup(() => clearTimeout(timer));
    });
    bindPageHeader({ actions: this.headerActions });
    this.registerHandlers();
    this.load();
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.language.update((n) => n + 1));
  }

  protected load(): void {
    this.error.set(null);
    this.loaded.set(null);
    this.changesBefore = Math.max(0, ...this.collections.changes().values());
    const generation = ++this.readGeneration;
    this.collections
      .getSummaries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Without what was just deleted: the index may still list it, and the note about it will
        // lapse before this list is read again.
        next: (summaries) => {
          if (generation !== this.readGeneration) return;
          this.loaded.set(summaries.filter((item) => !this.collections.removed().has(item.uid)));
        },
        error: (error: unknown) => {
          if (generation !== this.readGeneration) return;
          this.error.set(nxsErrorStatus(error));
        },
      });
  }

  /** Reads the summaries again without clearing the list, then lets the expired changes go. */
  private refreshThenExpire(): void {
    const expire = (): void => this.clock.set(Date.now());
    const generation = ++this.readGeneration;
    this.collections
      .getSummaries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summaries) => {
          // A read asked for after this one has the say; the time is up either way.
          if (generation === this.readGeneration) {
            this.loaded.set(summaries.filter((item) => !this.collections.removed().has(item.uid)));
            // The first read may have failed: the list is here now, so the error panel goes.
            this.error.set(null);
          }
          expire();
        },
        error: (error: unknown) => {
          // A list already on screen stays as it was; only the label's time is up. With none (the
          // first read was still on its way and is now superseded), the failure is the answer, and
          // Retry is offered, rather than a spinner that never ends.
          if (generation === this.readGeneration && this.loaded() === null) {
            this.error.set(nxsErrorStatus(error));
          }
          expire();
        },
      });
  }

  protected setSort(sort: CollectionSort): void {
    this.sort.set(sort);
  }

  protected openCollection(uid: string): void {
    void this.router.navigate(['/collections', uid]);
  }

  /** What a card's menu offers, as the `collection-card-menu` slot resolves it for that collection. */
  private menuFor(summary: CollectionSummary): readonly NxsMenuAction[] {
    const context = { ...this.ruleContext.context(), document: summary.doc };
    return this.extensions
      .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS['collection-card-menu'], context)
      .filter(
        // Hiding Delete is not the control: the server decides, but a user without Remove is not offered it.
        (descriptor) =>
          (descriptor.action ?? descriptor.id) !== COLLECTION_CARD_ACTIONS.delete ||
          canShowRemoveDocumentAction(summary.doc),
      )
      .map((descriptor) => ({
        id: descriptor.id,
        label: descriptorLabel(descriptor, (key) => this.translate.instant(key)),
        icon: descriptor.icon,
        disabled: !this.extensions.evaluateRule(descriptor.enabledRule, context),
        group: CARD_MENU_GROUPS[descriptor.id] ?? 'view',
      }));
  }

  /** Runs a menu entry through the registry, so a customer's handler for its id answers first. */
  protected runCardAction(action: NxsMenuAction, summary: CollectionSummary): void {
    const context = { ...this.ruleContext.context(), document: summary.doc };
    const descriptor = this.extensions
      .resolve<ExtensionActionDescriptor>(EXTENSION_SLOTS['collection-card-menu'], context)
      .find((item) => item.id === action.id);
    if (descriptor) this.actionRegistry.execute(descriptor, context);
  }

  /** What the grid does for each card entry, for the collection the entry was chosen on. */
  private registerHandlers(): void {
    const onCard = (fn: (summary: CollectionSummary) => void) => ({
      execute: (context: { readonly document: { readonly uid: string } | null }): void => {
        const summary = this.loaded()?.find((item) => item.uid === context.document?.uid);
        if (summary) fn(summary);
      },
    });
    // `from=card` sends Back to this grid rather than to the collection.
    const screen = (summary: CollectionSummary, name: 'permissions' | 'history'): void => {
      void this.router.navigate(['/collections', summary.uid, name], {
        queryParams: { from: 'card' },
      });
    };
    const registration = this.actionRegistry.registerPackaged({
      [COLLECTION_CARD_ACTIONS.open]: onCard((summary) => this.openCollection(summary.uid)),
      [COLLECTION_CARD_ACTIONS.permissions]: onCard((summary) => screen(summary, 'permissions')),
      [COLLECTION_CARD_ACTIONS.history]: onCard((summary) => screen(summary, 'history')),
      [COLLECTION_CARD_ACTIONS.delete]: onCard((summary) => this.deleteCollection(summary)),
    });
    this.destroyRef.onDestroy(() => registration.unregister());
  }

  protected createCollection(): void {
    const data: NewCollectionDialogData = {
      existingNames: (this.loaded() ?? []).map((summary) => summary.title),
    };
    this.dialog
      .open<NewCollectionDialogComponent, NewCollectionDialogData, string>(
        NewCollectionDialogComponent,
        { data, width: '480px', autoFocus: 'input' },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((name) => {
        if (name) this.create(name);
      });
  }

  private create(name: string): void {
    this.documents
      .createCollection(name)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.toast.show(this.translate.instant('collections.collections-grid.created', { name }));
          this.openCollection(created.uid);
        },
        error: () =>
          this.toast.error(
            this.translate.instant('collections.collections-grid.create-failed', { name }),
            { retry: () => this.create(name) },
          ),
      });
  }

  protected deleteCollection(summary: CollectionSummary): void {
    // Hiding the button is not the control: the server decides, but a user without Remove is not asked.
    if (!canShowRemoveDocumentAction(summary.doc)) return;
    confirmCollectionDelete(this.dialog, this.translate, summary.title, summary.itemCount)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.trash(summary);
      });
  }

  private trash(summary: CollectionSummary): void {
    const name = summary.title;
    this.deleting.update((current) => new Set(current).add(summary.uid));
    this.toast.show(this.translate.instant('collections.collections-grid.deleting', { name }));
    this.documents
      .trashDocument(summary.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.collections.recordRemoval(summary.uid);
          this.loaded.update((list) => list?.filter((item) => item.uid !== summary.uid) ?? list);
          this.stopDeleting(summary.uid);
          this.toast.show(this.translate.instant('collections.collections-grid.deleted', { name }));
        },
        error: () => {
          this.stopDeleting(summary.uid);
          this.toast.error(
            this.translate.instant('collections.collections-grid.delete-failed', { name }),
          );
        },
      });
  }

  private stopDeleting(uid: string): void {
    this.deleting.update((current) => {
      const next = new Set(current);
      next.delete(uid);
      return next;
    });
  }

  private itemsText(count: number): string {
    return itemsText(this.translate, count);
  }

  /** "3 items · Shared · Updated Dec 3, 2026" — the Shared part only for a shared collection. */
  private metaLine(summary: CollectionSummary, justChanged: boolean, shared: boolean): string {
    return [
      this.itemsText(summary.itemCount),
      shared ? this.translate.instant('collections.collections-grid.shared') : '',
      updatedText(this.translate, this.locale, summary.modified, justChanged),
    ]
      .filter(Boolean)
      .join(' · ');
  }
}
