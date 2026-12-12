import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { catchError, of, switchMap, tap, timer } from 'rxjs';

import {
  CollectionService,
  documentFileIcon,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  SearchPickListComponent,
  type SearchPickItem,
  type SearchPickToggle,
} from '@nuxeo/satori-platform/ui';

import { itemsText } from '../collection-format';

/** What the dialog needs: the collection, and which files are already in it. */
export interface AddItemsDialogData {
  readonly collectionName: string;
  readonly memberIds: readonly string[];
}

/** How long typing pauses before the files are searched again, in ms. */
const SEARCH_DELAY = 250;

/**
 * Picks files from the repository to put in a collection, as a `MatDialog` (design prototype, the
 * "Add items" dialog): a search box, a checkbox list of the files not already in the collection, and
 * Cancel and Add. Add reads "Add 3 items" once files are ticked, and is off until then.
 *
 * What is ticked stays ticked while the search changes, so files from several searches go in
 * together. The dialog closes with the files ticked, or with nothing on Cancel; the page adds them,
 * so a failed request is reported where the user is.
 *
 * A search matches a file by its title, or by being inside a folder whose title matches
 * (`CollectionService.findFiles` finds those folders first, as Nuxeo cannot match part of a path),
 * which is what "Search files by name or folder" says.
 */
@Component({
  selector: 'lib-add-items-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, SearchPickListComponent, TranslatePipe],
  templateUrl: './add-items-dialog.html',
  styleUrl: './add-items-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddItemsDialogComponent {
  private readonly collections = inject(CollectionService);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef =
    inject<MatDialogRef<AddItemsDialogComponent, NuxeoDocument[]>>(MatDialogRef);
  protected readonly data = inject<AddItemsDialogData>(MAT_DIALOG_DATA);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly query = signal('');
  /** The files the last search found. */
  protected readonly found = signal<readonly NuxeoDocument[]>([]);
  /** The files ticked, across every search. */
  protected readonly picked = signal<ReadonlyMap<string, NuxeoDocument>>(new Map());
  /** Whether the search for what is typed has answered. Not while it waits, and not if it failed. */
  protected readonly searched = signal(false);
  /** Said below the list when the search failed, and spoken. */
  protected readonly status = signal('');
  /** Cancel closes with nothing, so a caller checking the result sees no files. */
  protected readonly cancelResult = undefined;

  private readonly inCollection = new Set(this.data.memberIds);

  protected readonly items = computed<readonly SearchPickItem[]>(() => {
    const picked = this.picked();
    return this.found()
      .filter((file) => !this.inCollection.has(file.uid))
      .map((file) => ({
        id: file.uid,
        label: file.title || file.uid,
        meta: this.folderOf(file),
        icon: documentFileIcon(file).icon,
        state: picked.has(file.uid) ? 'checked' : 'unchecked',
      }));
  });

  /** Only a search that answered can say nothing was found, so a wait or a failure claims nothing. */
  protected readonly emptyText = computed(() =>
    this.searched()
      ? this.translate.instant(
          this.query().trim()
            ? 'collections.add-items-dialog.no-match'
            : 'collections.add-items-dialog.all-in',
        )
      : '',
  );

  protected readonly addLabel = computed(() => {
    const count = this.picked().size;
    return count === 0
      ? this.translate.instant('collections.add-items-dialog.add')
      : this.translate.instant('collections.add-items-dialog.add-n', {
          items: itemsText(this.translate, count),
        });
  });

  constructor() {
    // The first search is at once, and so is a cleared box; typing waits for a pause.
    toObservable(this.query)
      .pipe(
        switchMap((query) => {
          // A new search starts clean: the last one's failure is not said beside this one's results.
          this.status.set('');
          this.searched.set(false);
          return (query.trim() ? timer(SEARCH_DELAY) : of(0)).pipe(
            switchMap(() =>
              this.collections
                .findFiles(query, this.inCollection)
                .pipe(tap(() => this.searched.set(true))),
            ),
            catchError(() => {
              this.status.set(this.translate.instant('collections.add-items-dialog.load-failed'));
              return of<NuxeoDocument[]>([]);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((files) => {
        this.found.set(files);
      });
  }

  protected onToggled(toggle: SearchPickToggle): void {
    const file = this.found().find((candidate) => candidate.uid === toggle.id);
    if (!file) return;
    this.status.set('');
    this.picked.update((current) => {
      const next = new Map(current);
      if (toggle.checked) next.set(file.uid, file);
      else next.delete(file.uid);
      return next;
    });
  }

  protected add(): void {
    if (this.picked().size > 0) this.dialogRef.close([...this.picked().values()]);
  }

  /** "Workspaces / Marketing": the folders a file is in, or "Repository" when it is at the top. */
  private folderOf(file: NuxeoDocument): string {
    const trail = (file.contextParameters?.breadcrumb?.entries ?? [])
      .slice(1, -1)
      .map((entry) => entry.title)
      .filter(Boolean)
      .join(' / ');
    return trail || this.translate.instant('collections.add-items-dialog.repository');
  }
}
