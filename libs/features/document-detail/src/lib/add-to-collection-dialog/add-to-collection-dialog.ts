import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable, concatMap, from, map, of, toArray } from 'rxjs';

import {
  CollectionService,
  DocumentDetailService,
  type CollectionSummary,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  SearchPickListComponent,
  validateCollectionName,
  type SearchPickItem,
  type SearchPickToggle,
} from '@nuxeo/satori-platform/ui';

/** The files the picker puts into collections. */
export interface AddToCollectionDialogData {
  readonly documents: readonly { readonly id: string; readonly title: string }[];
}

/**
 * Puts one or more files in collections, as a `MatDialog` (design prototype, "Add to collection"):
 * a search box over every collection, each with a checkbox that applies at once. A collection that
 * holds only some of the files shows a mixed checkbox and "2 of 3 already in". What was typed can be
 * made into a new collection that takes the files, and a line below the list says what just
 * happened. Done closes the dialog; the closing value says whether anything changed.
 *
 * Nothing is applied on Done: every tick is a change made when it is ticked, as in the prototype.
 */
@Component({
  selector: 'lib-add-to-collection-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, SearchPickListComponent, TranslatePipe],
  templateUrl: './add-to-collection-dialog.html',
  styleUrl: './add-to-collection-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddToCollectionDialogComponent {
  private readonly collectionService = inject(CollectionService);
  private readonly detailService = inject(DocumentDetailService);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef =
    inject<MatDialogRef<AddToCollectionDialogComponent, boolean>>(MatDialogRef);
  protected readonly data = inject<AddToCollectionDialogData>(MAT_DIALOG_DATA);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly query = signal('');
  protected readonly collections = signal<readonly CollectionSummary[]>([]);
  protected readonly loading = signal(true);
  /** True while a change is being made, so a second tick cannot overlap the first. */
  protected readonly busy = signal(false);
  protected readonly status = signal('');

  private changed = false;
  private readonly fileIds = [...new Set(this.data.documents.map((file) => file.id))];

  /** Opened with no file: there is nothing to put in a collection, and the list says so. */
  protected readonly noFiles = this.fileIds.length === 0;

  protected readonly subtitle = computed(() =>
    this.noFiles
      ? ''
      : this.data.documents.length === 1
        ? this.data.documents[0].title
        : this.translate.instant('document-detail.add-to-collection-dialog.files-selected', {
            count: this.data.documents.length,
          }),
  );

  protected readonly items = computed<readonly SearchPickItem[]>(() => {
    const wanted = this.query().trim().toLocaleLowerCase();
    return this.collections()
      .filter((collection) => collection.title.toLocaleLowerCase().includes(wanted))
      .map((collection) => {
        const have = this.countIn(collection);
        const partial = have > 0 && have < this.fileIds.length;
        const size = this.itemsText(collection.memberIds.length);
        return {
          id: collection.uid,
          label: collection.title,
          meta: partial
            ? this.translate.instant('document-detail.add-to-collection-dialog.meta-partial', {
                items: size,
                have,
                total: this.fileIds.length,
              })
            : size,
          state: have === this.fileIds.length ? 'checked' : partial ? 'mixed' : 'unchecked',
        };
      });
  });

  /** "Create “Launch”", offered when something is typed and no collection has that name. */
  protected readonly createLabel = computed(() => {
    const typed = this.query().trim();
    if (!typed || this.loading() || this.noFiles) return null;
    const taken = validateCollectionName(
      typed,
      this.collections().map((collection) => collection.title),
    );
    return taken === null
      ? this.translate.instant('document-detail.add-to-collection-dialog.create-named', {
          name: typed,
        })
      : null;
  });

  protected readonly emptyText = computed(() =>
    this.translate.instant(
      this.noFiles
        ? 'document-detail.add-to-collection-dialog.select-a-file-first'
        : this.loading()
          ? 'document-detail.add-to-collection-dialog.loading-collections'
          : 'document-detail.add-to-collection-dialog.empty',
    ),
  );

  constructor() {
    if (this.noFiles) this.loading.set(false);
    else this.load();
    // Closing destroys the dialog and stops the changes still on their way, which could leave a
    // bulk change half made and unreported. Escape and a click outside wait until it is done.
    effect(() => {
      this.dialogRef.disableClose = this.busy();
    });
  }

  protected onToggled(toggle: SearchPickToggle): void {
    const collection = this.collections().find((candidate) => candidate.uid === toggle.id);
    if (!collection || this.busy() || this.noFiles) return;
    this.busy.set(true);

    const [change, say]: [Observable<unknown>, () => string] = toggle.checked
      ? [
          this.putIn(collection.uid, this.missingFrom(collection)),
          () =>
            this.translate.instant('document-detail.add-to-collection-dialog.added', {
              items: this.itemsText(this.missingFrom(collection).length),
              name: collection.title,
            }),
        ]
      : [
          this.collectionService.removeMembers(collection.uid, this.presentIn(collection)),
          () =>
            this.translate.instant('document-detail.add-to-collection-dialog.removed', {
              items: this.itemsText(this.presentIn(collection).length),
              name: collection.title,
            }),
        ];

    // The sentence is worded before the membership changes, from what the change did.
    const sentence = say();
    change.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.changed = true;
        this.setMembers(
          collection.uid,
          toggle.checked
            ? [...new Set([...collection.memberIds, ...this.fileIds])]
            : collection.memberIds.filter((id) => !this.fileIds.includes(id)),
        );
        this.status.set(sentence);
        this.busy.set(false);
      },
      error: () => this.failed(),
    });
  }

  protected create(): void {
    const name = this.query().trim();
    if (!name || this.busy() || this.createLabel() === null) return;
    this.busy.set(true);

    this.detailService
      .createCollection(name)
      .pipe(
        concatMap((created) => this.putIn(created.uid, this.fileIds).pipe(map(() => created))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (created) => {
          this.changed = true;
          this.query.set('');
          this.collections.update((all) => [
            {
              uid: created.uid,
              title: created.title || name,
              itemCount: this.fileIds.length,
              memberIds: [...this.fileIds],
              modified: new Date().toISOString(),
              creator: '',
              doc: created,
            },
            ...all,
          ]);
          this.status.set(
            this.translate.instant('document-detail.add-to-collection-dialog.created-and-added', {
              name,
              items: this.itemsText(this.fileIds.length),
            }),
          );
          this.busy.set(false);
        },
        error: () => this.failed(),
      });
  }

  protected done(): void {
    if (this.busy()) return;
    this.dialogRef.close(this.changed);
  }

  private load(): void {
    this.collectionService
      .getSummaries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summaries) => {
          this.collections.set(summaries);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.status.set(
            this.translate.instant('document-detail.add-to-collection-dialog.load-failed'),
          );
        },
      });
  }

  /** A change failed part way: say so and read the collections again, so the boxes tell the truth. */
  private failed(): void {
    this.changed = true;
    this.status.set(
      this.translate.instant('document-detail.add-to-collection-dialog.change-failed'),
    );
    this.busy.set(false);
    this.load();
  }

  /** One file at a time: two changes to one collection at once can conflict on the server. */
  private putIn(collectionUid: string, ids: readonly string[]): Observable<unknown> {
    if (ids.length === 0) return of(undefined);
    return from(ids).pipe(
      concatMap((id) => this.detailService.addToCollection(id, collectionUid)),
      toArray(),
    );
  }

  private setMembers(uid: string, memberIds: readonly string[]): void {
    this.collections.update((all) =>
      all.map((collection) =>
        collection.uid === uid
          ? { ...collection, memberIds, itemCount: memberIds.length }
          : collection,
      ),
    );
  }

  private countIn(collection: CollectionSummary): number {
    return this.presentIn(collection).length;
  }

  private presentIn(collection: CollectionSummary): string[] {
    return this.fileIds.filter((id) => collection.memberIds.includes(id));
  }

  private missingFrom(collection: CollectionSummary): string[] {
    return this.fileIds.filter((id) => !collection.memberIds.includes(id));
  }

  private itemsText(count: number): string {
    return this.translate.instant(
      count === 1
        ? 'document-detail.add-to-collection-dialog.item-one'
        : 'document-detail.add-to-collection-dialog.item-other',
      { count },
    );
  }
}
