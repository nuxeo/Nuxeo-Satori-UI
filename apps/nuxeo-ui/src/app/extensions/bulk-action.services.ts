import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { TranslateService } from '@ngx-translate/core';
import { MatSnackBar } from '@angular/material/snack-bar';

import {
  BrowseContextService,
  DocumentDetailService,
  SelectionService,
  addClipboardDocs,
  clipboardAddedMessageKey,
  removeClipboardDoc,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  ConfirmDialogComponent,
  openDocumentCompareDialog,
  trashSelectedDocumentsConfirmData,
} from '@nuxeo/satori-platform/ui';
import { nxsOpenPublishDialog } from '@nuxeo/satori-platform/components';
import {
  ExtensionComponentRegistry,
  type ExtensionActionHandler,
} from '@nuxeo/satori-platform/extensions';

/**
 * The packaged bulk actions, one service per action.
 *
 * The shape is adf-hx's — `ContentDeleteActionService`, `ContentShareActionService`,
 * `SingleItemDownloadActionService` and friends in the published package's `/ui`
 * entry point are each an injectable service performing one action. It was
 * matched so the upstream services could replace these under the same
 * descriptor id without touching the topbar; adf-hx was removed instead.
 *
 * Before this, each of these was a method on `AppShellComponent` reached through
 * a named `@Output()` on `SelectionTopbarComponent`. The shell no longer knows
 * these actions exist.
 *
 * Each acts on `SelectionService.targets()`: the checked documents, or the list's active row when
 * none is checked, so the Browse header's actions that reuse these handlers reach a row the user has
 * only clicked (NXSAT-882). Browse and the Trash (NXSAT-883) set an active row, so there a handler
 * can be given a row that is only clicked, in the Trash a trashed one; elsewhere this is the
 * selection.
 *
 * **None of this is a permission check.** Nuxeo evaluates the real ACL
 * server-side on every one of these operations.
 */

/** Trash every selected document, after confirmation. */
@Injectable({ providedIn: 'root' })
export class BulkDeleteActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly browseContext = inject(BrowseContextService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly translate = inject(TranslateService);

  execute(): void {
    const count = this.selection.selectedCount();
    if (count === 0) return;

    this.dialog
      .open(ConfirmDialogComponent, {
        data: trashSelectedDocumentsConfirmData(count, (key, params) =>
          this.translate.instant(key, params),
        ),
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) {
          this.selection.clear();
          return;
        }

        this.selection
          .deleteSelected()
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => this.browseContext.requestTreeRefresh(),
            error: (err) => {
              console.error('Failed to delete selected documents', err);
              this.snackBar.open(
                deleteErrorMessage(
                  err,
                  this.translate.instant('app.message.failed-to-delete-selected-documents'),
                ),
                this.translate.instant('common.dismiss'),
                { duration: 5000 },
              );
              this.selection.clear();
            },
          });
      });
  }
}

/**
 * Open the publish dialog for the first selected document — whatever `NXS_PUBLISH_DIALOG_ID`
 * resolves to, as the document page's Publish does.
 */
@Injectable({ providedIn: 'root' })
export class BulkPublishActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly translate = inject(TranslateService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly components = inject(ExtensionComponentRegistry);

  execute(): void {
    const selected = this.selection.targets();
    if (selected.length === 0) return;

    const first = selected[0];
    if (selected.length > 1) {
      this.snackBar.open(
        this.translate.instant('app.message.opening-publish-dialog-for-the-first-selected'),
        this.translate.instant('common.dismiss'),
        {
          duration: 3000,
        },
      );
    }

    void nxsOpenPublishDialog(this.dialog, this.components, {
      documentUid: first.id,
      documentTitle: first.name,
      renditions: STANDARD_RENDITIONS.map(({ name, labelKey }) => ({
        name,
        label: this.translate.instant(labelKey),
      })),
    });
  }
}

/** A selection carries no document's rendition list, so the bulk Publish offers the standard four. */
const STANDARD_RENDITIONS = [
  { name: 'thumbnail', labelKey: 'rendition.thumbnail' },
  { name: 'pdf', labelKey: 'rendition.pdf' },
  { name: 'zipExport', labelKey: 'rendition.zip-export' },
  { name: 'xmlExport', labelKey: 'rendition.xml-export' },
] as const;

/**
 * Add the selection to the local clipboard, skipping items already there. One document added says
 * its name and offers Undo, as the design's snackbar does; several say how many.
 */
@Injectable({ providedIn: 'root' })
export class BulkAddToClipboardActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly translate = inject(TranslateService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  execute(): void {
    const selected = this.selection.targets();
    if (selected.length === 0) return;

    const added = addClipboardDocs(
      selected.map((item) => ({
        uid: item.id,
        title: item.name,
        ...(item.type ? { type: item.type } : {}),
      })),
    );

    const [only] = selected;
    if (selected.length === 1 && added === 1 && only) {
      // The name goes through a translation parameter, so the snackbar shows it as text.
      this.snackBar
        .open(
          this.translate.instant('shared-ui.viewer-host.added-to-clipboard', { name: only.name }),
          this.translate.instant('shared-ui.viewer-host.undo'),
          { duration: 5000 },
        )
        .onAction()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => removeClipboardDoc(only.id));
      return;
    }

    this.snackBar.open(
      this.translate.instant(clipboardAddedMessageKey(added), { count: added }),
      this.translate.instant('common.dismiss'),
      { duration: 3000 },
    );
  }
}

/**
 * Put the selected documents in collections, chosen in the Add-to-collection picker. The picker
 * makes each change as it is ticked and says what happened, so nothing is left to do afterwards.
 */
@Injectable({ providedIn: 'root' })
export class BulkAddToCollectionActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly dialog = inject(MatDialog);
  private readonly translate = inject(TranslateService);
  private readonly snackBar = inject(MatSnackBar);

  execute(): void {
    const targets = this.selection.targets();
    // Nuxeo refuses a document with the `NotCollectionMember` facet (a Domain, a root, a
    // collection), so those are left out; folders and workspaces are collectable and stay.
    const selected = targets.filter((item) => !item.notCollectable);
    if (selected.length === 0) {
      // As in the design: nothing to put in a collection, so say so instead of opening the picker.
      this.snackBar.open(
        this.translate.instant(
          targets.length === 0 ? 'app.message.select-a-file-first' : 'app.message.not-collectable',
        ),
        this.translate.instant('common.dismiss'),
        { duration: 3000 },
      );
      return;
    }

    void import('@agentic-ui/feature-document-detail').then(
      ({ AddToCollectionDialogComponent }) => {
        this.dialog.open(AddToCollectionDialogComponent, {
          width: '480px',
          data: {
            documents: selected.map((item) => ({ id: item.id, title: item.name })),
          },
        });
      },
    );
  }
}

/** Download the selection as a single ZIP. */
@Injectable({ providedIn: 'root' })
export class BulkDownloadZipActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly translate = inject(TranslateService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly detail = inject(DocumentDetailService);
  private readonly destroyRef = inject(DestroyRef);

  execute(): void {
    const selected = this.selection.targets();
    if (selected.length === 0) return;

    const zipFileName = `selected-documents-${Date.now()}.zip`;
    this.detail
      .bulkDownload(
        selected.map((item) => item.id),
        zipFileName,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = zipFileName;
          anchor.click();
          URL.revokeObjectURL(url);
        },
        error: () =>
          this.snackBar.open(
            this.translate.instant('app.message.failed-to-download-selected-documents-as-zip'),
            this.translate.instant('common.dismiss'),
            {
              duration: 4000,
            },
          ),
      });
  }
}

/** Open the side-by-side comparison dialog. */
@Injectable({ providedIn: 'root' })
export class BulkCompareActionService implements ExtensionActionHandler {
  private readonly selection = inject(SelectionService);
  private readonly translate = inject(TranslateService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  execute(): void {
    const selected = this.selection.targets();
    if (selected.length < 2) {
      this.snackBar.open(
        this.translate.instant('app.message.select-at-least-two-documents-to-compare'),
        this.translate.instant('common.dismiss'),
        {
          duration: 3000,
        },
      );
      return;
    }
    openDocumentCompareDialog(this.dialog, selected);
  }
}

/** The API's message when it has one, so the user sees why the delete failed. */
function deleteErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) return err;

  const maybeObj = err as { error?: { message?: string }; message?: string } | null;
  const apiMessage = maybeObj?.error?.message;
  if (typeof apiMessage === 'string' && apiMessage.trim().length > 0) return apiMessage;

  const defaultMessage = maybeObj?.message;
  if (typeof defaultMessage === 'string' && defaultMessage.trim().length > 0) return defaultMessage;

  return fallback;
}
