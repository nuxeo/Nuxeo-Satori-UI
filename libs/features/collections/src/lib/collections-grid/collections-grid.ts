import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  LOCALE_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  NxsConfirmDialogComponent,
  NxsErrorStateComponent,
  NxsSpinnerComponent,
  NxsToastService,
  nxsErrorStatus,
  provideNxsThumbnailCache,
  provideNxsToast,
  type NxsConfirmDialogData,
  type NxsErrorStatus,
} from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  CollectionService,
  DocumentDetailService,
  type CollectionSummary,
} from '@nuxeo/satori-platform/nuxeo-client';

import { CollectionCardComponent } from '../collection-card/collection-card';
import { isSharedCollection } from '../collection-shared';
import {
  NewCollectionDialogComponent,
  type NewCollectionDialogData,
} from '../new-collection-dialog/new-collection-dialog';

/** The orders the Sort by select offers. */
export type CollectionSort = 'recent' | 'name' | 'size';

const SORTS: readonly CollectionSort[] = ['recent', 'name', 'size'];

/** One card's worth of what the grid knows about a collection. */
interface CollectionRow {
  readonly summary: CollectionSummary;
  readonly meta: string;
  readonly deleting: boolean;
}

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
    MatIconModule,
    MatSelectModule,
    NxsErrorStateComponent,
    NxsSpinnerComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast(), provideNxsThumbnailCache()],
  templateUrl: './collections-grid.html',
  styleUrl: './collections-grid.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionsGridComponent {
  private readonly collections = inject(CollectionService);
  private readonly documents = inject(DocumentDetailService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly toast = inject(NxsToastService);
  private readonly translate = inject(TranslateService);
  private readonly currentUser = inject(CURRENT_USERNAME);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sorts = SORTS;
  protected readonly sort = signal<CollectionSort>('recent');
  protected readonly loaded = signal<readonly CollectionSummary[] | null>(null);
  protected readonly error = signal<NxsErrorStatus | null>(null);
  /** Collections whose deletion is on its way. */
  protected readonly deleting = signal<ReadonlySet<string>>(new Set());
  /** Re-read when the language changes, so the meta lines follow it. */
  private readonly language = signal(0);

  protected readonly retryHandler = (): void => this.load();

  /** The collections in the order asked for, as the cards read them. */
  protected readonly rows = computed<readonly CollectionRow[]>(() => {
    this.language();
    const loaded = this.loaded();
    if (loaded === null) return [];
    const changes = this.collections.changes();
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
      meta: this.metaLine(summary, changes.has(summary.uid), isSharedCollection(summary.doc, user)),
    }));
  });

  constructor() {
    this.load();
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.language.update((n) => n + 1));
  }

  protected load(): void {
    this.error.set(null);
    this.loaded.set(null);
    this.collections
      .getSummaries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summaries) => this.loaded.set(summaries),
        error: (error: unknown) => this.error.set(nxsErrorStatus(error)),
      });
  }

  protected setSort(sort: CollectionSort): void {
    this.sort.set(sort);
  }

  protected openCollection(uid: string): void {
    void this.router.navigate(['/collections', uid]);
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
    const items = this.itemsText(summary.itemCount);
    const data: NxsConfirmDialogData = {
      title: this.translate.instant('collections.collections-grid.delete-title'),
      message: this.translate.instant('collections.collections-grid.delete-message', {
        name: summary.title,
        items,
      }),
      confirmLabel: this.translate.instant('collections.collections-grid.delete-confirm'),
    };
    this.dialog
      .open<NxsConfirmDialogComponent, NxsConfirmDialogData, true>(NxsConfirmDialogComponent, {
        data,
      })
      .afterClosed()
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
    return this.translate.instant(
      count === 1
        ? 'collections.collections-grid.item-one'
        : 'collections.collections-grid.item-other',
      { count },
    );
  }

  /** "3 items · Shared · Updated Dec 3, 2026" — the Shared part only for a shared collection. */
  private metaLine(summary: CollectionSummary, justChanged: boolean, shared: boolean): string {
    const when = justChanged
      ? this.translate.instant('collections.collections-grid.just-now')
      : this.formatDate(summary.modified);
    return [
      this.itemsText(summary.itemCount),
      shared ? this.translate.instant('collections.collections-grid.shared') : '',
      when ? this.translate.instant('collections.collections-grid.updated', { when }) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** "Today", "Yesterday", or the date, as the prototype words a collection's last change. */
  private formatDate(iso: string | undefined): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const startOfDay = (d: Date): number =>
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
    if (days === 0) return this.translate.instant('collections.collections-grid.today');
    if (days === 1) return this.translate.instant('collections.collections-grid.yesterday');
    return new Intl.DateTimeFormat(this.locale, { dateStyle: 'medium' }).format(date);
  }
}
