import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { EMPTY, type Observable, filter, finalize, map, of, switchMap } from 'rxjs';

import {
  NxsFolderPickerDialogComponent,
  NxsRenameDialogComponent,
  NxsToastService,
  nxsDocumentName,
  nxsOpenPublishDialog,
  nxsToggleFavorite,
  nxsVersionLabel,
  type NxsFolderPickerDialogData,
  type NxsFolderPickerDialogResult,
  type NxsRenameDialogData,
} from '@nuxeo/satori-platform/components';
import {
  ExtensionComponentRegistry,
  type ExtensionActionHandler,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  BrowseService,
  DocumentChanges,
  DocumentDetailService,
  PERMISSION_DENIED_KEY,
  SelectionService,
  canRemoveDocument,
  canWriteDocument,
  isCollectionDocument,
  isFolderishDocument,
  isPermissionDeniedError,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  ConfirmDialogComponent,
  type ConfirmDialogData,
} from '../confirm-dialog/confirm-dialog.component';
import { trashDocumentConfirmData } from '../confirm-dialog/trash-confirm.utils';
import { DocumentActionsService } from '../document-actions/document-actions.service';
import {
  EditCollectionDialogComponent,
  type EditCollectionDialogData,
} from '../edit-collection-dialog/edit-collection-dialog';
import {
  EditMetadataDialogComponent,
  type EditMetadataDialogData,
} from '../edit-metadata-dialog/edit-metadata-dialog';
import { ExportService } from '../export-dialog/export.service';
import { ShareDialogComponent, type ShareDialogData } from '../share-dialog/share-dialog.component';
import {
  VIEWER_PERMISSIONS_SCREEN_CONFIG,
  ViewerPermissionsScreenComponent,
  type ViewerPermissionsScreenData,
  type ViewerScreenKind,
} from './viewer-permissions-screen.component';

/** The folder a document at `path` is in; `undefined` without a path or a parent. */
function parentPathOf(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const trimmed = path.replace(/\/+$/, '');
  const at = trimmed.lastIndexOf('/');
  return at > 0 ? trimmed.slice(0, at) : undefined;
}

/**
 * The component ID the full-screen viewer opens to put the file on screen in collections: the
 * application's Add to collection picker, registered in `ExtensionComponentRegistry` (it lives in a
 * feature library this one cannot import). It is given `MAT_DIALOG_DATA` of
 * {@link ViewerAddToCollectionData} and closes with `true` when it changed anything. With nothing
 * registered for it, the viewer does not offer Add to collection.
 */
export const VIEWER_ADD_TO_COLLECTION_DIALOG_ID = 'app.components.addToCollectionDialog';

/** What the Add to collection picker is given: the files it puts in collections. */
export interface ViewerAddToCollectionData {
  readonly documents: readonly { readonly id: string; readonly title: string }[];
}

/**
 * The header's document actions as the full-screen viewer runs them on the file on screen, from any
 * page that opens it — the dashboard, Search, Favorites, Recently viewed, the Clipboard, Collections.
 *
 * The viewer lives at the shell and runs each More actions entry through `ExtensionActionRegistry`
 * when a handler is registered for it: a customer's, or the page's own (Browse registers the
 * packaged header handlers while it is mounted). These are what it runs when none is: the same
 * operations Browse's handlers do with one document in focus, written against the context's
 * document only, since no page state is behind the viewer. They are deliberately **not** registered
 * in the registry, where every page that offers whatever has a handler — the Collections page's
 * ticked-file header — would start offering them too.
 *
 * Each keeps the header's rules (the viewer resolves the slot as Browse's header does) and holds the
 * restrictions the rule may have been cleared of by a manifest, as Browse does: Rename and Edit
 * refuse an immutable document, and a collection's Edit and Delete read the collection for its
 * rights first. Hiding an entry is not a security control: Nuxeo decides every operation, and a
 * refusal is said as Browse says it.
 *
 * Each reports what it changed through `DocumentChanges` once the server has accepted it, so the
 * viewer reads the file again (a new name, lock or favourite shows at once) or steps past it after
 * Delete, and the lists that listen re-read theirs. The favourite, lock and subscription toggles
 * also mark the document in flight meanwhile, which disables them in the viewer's menu.
 *
 * Provided by the viewer host, not at the root: the toasts it says the results in are
 * component-scoped (`provideNxsToast()`), and its requests end with the host.
 */
@Injectable()
export class ViewerDocumentActions {
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly toast = inject(NxsToastService);
  private readonly browse = inject(BrowseService);
  private readonly detail = inject(DocumentDetailService);
  private readonly changes = inject(DocumentChanges);
  private readonly selection = inject(SelectionService);
  private readonly fileActions = inject(DocumentActionsService);
  private readonly exports = inject(ExportService);
  private readonly components = inject(ExtensionComponentRegistry);
  private readonly destroyRef = inject(DestroyRef);

  /** The handlers, by the header action ID each answers; each acts on the context's document. */
  private readonly handlers: Readonly<
    Record<
      string,
      (doc: NuxeoDocument, context: ExtensionRuleContext, onScreen: () => boolean) => void
    >
  > = {
    'app.headerActions.startProcess': (doc) => this.openOnDocumentPage(doc, 'startProcess'),
    'app.headerActions.favorite': (doc, context) =>
      this.toggleFavorite(doc, context.flags['favorite'] === true),
    'app.headerActions.edit': (doc) => this.edit(doc),
    'app.headerActions.rename': (doc) => this.rename(doc),
    'app.headerActions.lock': (doc, context) =>
      this.toggleLock(doc, context.flags['locked'] === true),
    'app.headerActions.unlock': (doc, context) =>
      this.toggleLock(doc, context.flags['locked'] === true),
    'app.headerActions.move': (doc) => this.copyOrMove('move', doc),
    'app.headerActions.copy': (doc) => this.copyOrMove('copy', doc),
    'app.headerActions.export': (doc) => this.export(doc),
    'app.headerActions.delete': (doc) => this.trash(doc),
    'app.headerActions.manageVersions': (doc) => this.openOnDocumentPage(doc, 'versions'),
    'app.headerActions.permissions': (doc, _context, onScreen) =>
      this.openScreen(doc, 'permissions', onScreen),
    'app.headerActions.history': (doc, _context, onScreen) =>
      this.openScreen(doc, 'history', onScreen),
    'app.headerActions.share': (doc) => this.share(doc),
    'app.headerActions.publish': (doc, _context, onScreen) => this.publish(doc, onScreen),
    'app.headerActions.subscribe': (doc, context) =>
      this.toggleSubscription(doc, context.flags['subscribed'] === true),
  };

  /** Whether there is a handler here for a header action ID. */
  handles(id: string): boolean {
    return Object.hasOwn(this.handlers, id);
  }

  /**
   * The handler for `id`, as `ExtensionActionRegistry` would run it; `undefined` without one.
   *
   * `onScreen` says whether the document the action was asked for is still the one the viewer
   * shows. The viewer host stays mounted in the shell when the viewer closes or the page changes,
   * so its lifetime cannot say that: an action that opens something later (Publish, whose dialog
   * may still be loading) asks this first.
   */
  handler(id: string, onScreen: () => boolean = () => true): ExtensionActionHandler | undefined {
    const run = this.handles(id) ? this.handlers[id] : undefined;
    return run
      ? {
          execute: (context) => {
            if (context.document) run(context.document, context, onScreen);
          },
        }
      : undefined;
  }

  /**
   * Permissions and History: the file's screen, over the viewer (design repo, behaviours.md: "From
   * the preview screen, Back returns to the preview"). The viewer stays as it was underneath, on
   * the same file, page and zoom; a permission or share changed there makes it read the file again.
   */
  private openScreen(doc: NuxeoDocument, kind: ViewerScreenKind, onScreen: () => boolean): void {
    if (!onScreen()) return;
    const title =
      kind === 'history' ? 'shared-ui.viewer-history.title' : 'shared-ui.viewer-permissions.title';
    this.dialog
      .open<ViewerPermissionsScreenComponent, ViewerPermissionsScreenData, boolean>(
        ViewerPermissionsScreenComponent,
        {
          ...VIEWER_PERMISSIONS_SCREEN_CONFIG,
          // The dialog's accessible name: the screen's heading is not a mat-dialog-title, so it
          // does not name the dialog by itself.
          ariaLabel: this.translate.instant(title) as string,
          data: { uid: doc.uid, title: doc.title, kind },
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((changed) => {
        if (changed) this.changes.updated(doc.uid);
      });
  }

  /**
   * Start Process and Manage Versions: the document page, open at what the action needs, as
   * Browse's do. The viewer closes when the page changes.
   */
  private openOnDocumentPage(doc: NuxeoDocument, open: 'startProcess' | 'versions'): void {
    void this.router.navigate(['/doc', doc.uid], { queryParams: { open } });
  }

  /** Rename: the title changes; the path name stays, so links to it keep working. */
  private rename(doc: NuxeoDocument): void {
    // The packaged rule's Immutable restriction, held here because a manifest may clear the rule.
    if (doc.facets?.includes('Immutable')) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    this.dialog
      .open<NxsRenameDialogComponent, NxsRenameDialogData, NuxeoDocument>(
        NxsRenameDialogComponent,
        {
          data: { documentId: doc.uid, title: doc.title },
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated) => {
        if (!updated) return;
        this.toast.show(
          this.translate.instant('browse.message.renamed', { name: updated.title ?? doc.title }),
        );
        this.selection.relabel(doc.uid, updated.title);
        this.changes.updated(doc.uid);
      });
  }

  /** Edit: a collection's own dialog, else the metadata dialog Browse opens. */
  private edit(doc: NuxeoDocument): void {
    if (isCollectionDocument(doc)) {
      this.editCollection(doc);
      return;
    }
    if (!canWriteDocument(doc) || doc.facets?.includes('Immutable')) {
      this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
      return;
    }
    const data: EditMetadataDialogData = {
      uid: doc.uid,
      title: doc.title,
      description: (doc.properties?.['dc:description'] as string) ?? '',
      nature: (doc.properties?.['dc:nature'] as string) ?? '',
      subjects: (doc.properties?.['dc:subjects'] as string[]) ?? [],
      coverage: (doc.properties?.['dc:coverage'] as string) ?? '',
      expires: (doc.properties?.['dc:expired'] as string) ?? null,
    };
    // The dialog says "Document updated" itself.
    this.dialog
      .open(EditMetadataDialogComponent, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result: NuxeoDocument | undefined) => {
        if (!result) return;
        this.selection.relabel(doc.uid, result.title);
        this.changes.updated(doc.uid);
      });
  }

  /** A collection's Edit, after reading it for its rights, as Browse does. */
  private editCollection(doc: NuxeoDocument): void {
    this.detail
      .getFullDocument(doc.uid)
      .pipe(
        switchMap((fullDoc) => {
          if (!canWriteDocument(fullDoc)) {
            this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
            return EMPTY;
          }
          return this.dialog
            .open(EditCollectionDialogComponent, {
              data: { document: fullDoc } satisfies EditCollectionDialogData,
              width: '560px',
            })
            .afterClosed();
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (updated: NuxeoDocument | undefined) => {
          if (!updated) return;
          this.selection.relabel(doc.uid, updated.title);
          this.changes.updated(doc.uid);
          this.toast.show(this.translate.instant('browse.message.collection-updated'));
        },
        error: (err: unknown) => this.failed(err, 'browse.message.failed-to-load-collection'),
      });
  }

  /** Move or Copy: a folder chosen in the picker, starting at the folder the document is in. */
  private copyOrMove(operation: 'copy' | 'move', doc: NuxeoDocument): void {
    const here = parentPathOf(doc.path);
    const data: NxsFolderPickerDialogData = {
      heading: this.translate.instant(
        operation === 'copy'
          ? 'browse.row-actions.copy-heading'
          : 'browse.row-actions.move-heading',
        { name: doc.title },
      ),
      confirmLabel: this.translate.instant(
        operation === 'copy' ? 'browse.row-actions.copy-here' : 'browse.row-actions.move-here',
      ),
      initialPath: here,
      excludePath: isFolderishDocument(doc) ? doc.path : undefined,
      currentParentPath: operation === 'move' ? here : undefined,
    };
    this.dialog
      .open<NxsFolderPickerDialogComponent, NxsFolderPickerDialogData, NxsFolderPickerDialogResult>(
        NxsFolderPickerDialogComponent,
        { data },
      )
      .afterClosed()
      .pipe(
        filter((target): target is NxsFolderPickerDialogResult => !!target),
        switchMap((target) =>
          (operation === 'copy'
            ? this.browse.copyDocuments([doc.uid], target.uid)
            : this.browse.moveDocuments([doc.uid], target.uid)
          ).pipe(map((documents) => ({ target, documents }))),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ target, documents }) => {
          this.toast.show(
            this.translate.instant(
              operation === 'copy' ? 'browse.message.copied-to' : 'browse.message.moved-to',
              { name: doc.title, folder: target.title },
            ),
          );
          // Moved, it is the same document in another folder, and no longer in the list the viewer
          // steps through. A copy is another document: the one on screen has not changed, and the
          // lists that may now hold the copy read again.
          if (operation === 'move') this.changes.moved(doc.uid);
          else for (const copy of documents) this.changes.created(copy.uid);
        },
        error: (err: unknown) =>
          this.failed(
            err,
            operation === 'copy'
              ? 'browse.message.failed-to-copy'
              : 'browse.message.failed-to-move',
          ),
      });
  }

  /** Delete: to the trash, after the header's confirmation; a collection as Browse deletes one. */
  private trash(doc: NuxeoDocument): void {
    if (isCollectionDocument(doc)) {
      this.trashCollection(doc);
      return;
    }
    const guard$: Observable<boolean> =
      doc.type === 'Collections' ? this.browse.hasChildCollections(doc.uid) : of(false);
    guard$
      .pipe(
        switchMap((blocked) => {
          if (blocked) {
            this.toast.error(
              this.translate.instant(
                'browse.message.remove-all-collections-from-this-folder-before',
              ),
              { duration: 5000 },
            );
            return EMPTY;
          }
          return this.dialog
            .open(ConfirmDialogComponent, {
              data: trashDocumentConfirmData(doc.title, (key, params) =>
                this.translate.instant(key, params),
              ),
            })
            .afterClosed();
        }),
        filter((confirmed) => confirmed === true),
        switchMap(() => this.detail.trashDocument(doc.uid)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.trashed(doc.uid);
          this.toast.show(this.translate.instant('browse.message.moved-to-trash'));
        },
        error: (err: unknown) => this.failed(err, 'browse.message.failed-to-delete'),
      });
  }

  /**
   * A document went to the trash: it leaves the selection, as Browse's Delete takes it out (only
   * it, the rest stays ticked), before the removal is reported to the viewer and the lists.
   */
  private trashed(uid: string): void {
    if (this.selection.isSelected(uid)) this.selection.toggle(uid);
    this.changes.removed(uid);
  }

  /** A collection's Delete, after reading it for its rights, as Browse does. */
  private trashCollection(doc: NuxeoDocument): void {
    this.detail
      .getFullDocument(doc.uid)
      .pipe(
        switchMap((fullDoc) => {
          if (!canRemoveDocument(fullDoc)) {
            this.toast.error(this.translate.instant(PERMISSION_DENIED_KEY));
            return EMPTY;
          }
          return this.dialog
            .open(ConfirmDialogComponent, {
              data: {
                title: this.translate.instant('confirm.delete-collection'),
                message: this.translate.instant('confirm.delete-document-named', {
                  name: fullDoc.title,
                }),
                confirmLabel: this.translate.instant('confirm.delete'),
              } as ConfirmDialogData,
            })
            .afterClosed();
        }),
        filter((confirmed) => confirmed === true),
        switchMap(() => this.detail.trashDocument(doc.uid)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.trashed(doc.uid);
          this.toast.show(this.translate.instant('browse.message.collection-moved-to-trash'));
        },
        error: (err: unknown) => this.failed(err, 'browse.message.failed-to-delete-collection'),
      });
  }

  /** Export: the document's own dialog; Thumbnail and PDF are renditions of a file only. */
  private export(doc: NuxeoDocument): void {
    this.exports.open(
      {
        targets: [{ uid: doc.uid, title: doc.title }],
        renditions: !isFolderishDocument(doc) && doc.type !== 'Collection',
      },
      (message) => this.toast.show(message),
    );
  }

  /** Whether Add to collection can be offered: the application registered its picker. */
  canAddToCollection(): boolean {
    return this.components.has(VIEWER_ADD_TO_COLLECTION_DIALOG_ID);
  }

  /**
   * Add to collection for the file on screen, not the page's selection: the application's picker,
   * given that file. The picker makes each change as it is ticked; when it closes having changed
   * something, the viewer reads the file again, so its Collections section shows the new ones. A
   * document Nuxeo refuses as a member (`NotCollectionMember`) is said so, as the selection bar
   * says it, and no picker opens. `onScreen` refuses a picker that resolves after the user left.
   */
  addToCollection(doc: NuxeoDocument, onScreen: () => boolean = () => true): void {
    if (doc.facets?.includes('NotCollectionMember')) {
      this.toast.show(this.translate.instant('app.message.not-collectable'));
      return;
    }
    void this.components.resolve(VIEWER_ADD_TO_COLLECTION_DIALOG_ID).then((component) => {
      if (!component || this.destroyRef.destroyed || !onScreen()) return;
      this.dialog
        .open<unknown, ViewerAddToCollectionData, boolean>(component, {
          width: '480px',
          data: { documents: [{ id: doc.uid, title: doc.title }] },
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((changed) => {
          // `false` is the picker's "nothing changed"; Done says so. Escape or a click outside
          // closes it with nothing at all, after changes it has already made (it lets them
          // only once its writes are done), so anything but `false` reads the file again.
          if (changed !== false) this.changes.updated(doc.uid);
        });
    });
  }

  /** Share: the document's own address. */
  private share(doc: NuxeoDocument): void {
    this.dialog.open(ShareDialogComponent, {
      data: { title: doc.title, url: this.fileActions.documentLink(doc) } satisfies ShareDialogData,
    });
  }

  /** Publish: through whatever `NXS_PUBLISH_DIALOG_ID` resolves to, as Browse's. */
  private publish(doc: NuxeoDocument, onScreen: () => boolean): void {
    const renditions = doc.contextParameters?.['renditions'] as { name: string }[] | undefined;
    const labels: Record<string, string> = {
      thumbnail: this.translate.instant('rendition.thumbnail'),
      pdf: this.translate.instant('rendition.pdf'),
      zipExport: this.translate.instant('rendition.zip-export'),
      xmlExport: this.translate.instant('rendition.xml-export'),
    };
    void nxsOpenPublishDialog(
      this.dialog,
      this.components,
      {
        documentUid: doc.uid,
        documentTitle: doc.title,
        versionLabel: nxsVersionLabel(doc),
        renditions: renditions
          ? renditions.map((r) => ({ name: r.name, label: labels[r.name] ?? r.name }))
          : Object.entries(labels).map(([name, label]) => ({ name, label })),
      },
      // Not opened over another page, or for a file the user has left, once it has loaded.
      { stillWanted: () => !this.destroyRef.destroyed && onScreen() },
    );
  }

  /** Favourite: adds the document to the user's favourites, or takes it out. */
  private toggleFavorite(doc: NuxeoDocument, favorite: boolean): void {
    this.toggle(doc, () => nxsToggleFavorite(this.detail, doc.uid, favorite), {
      done: (nowFavorite) =>
        nowFavorite
          ? 'browse.header-actions.added-to-favorites'
          : 'browse.header-actions.removed-from-favorites',
      failed: () => 'browse.header-actions.favorites-failed',
    });
  }

  /** Lock or Unlock, by the state the menu showed. */
  private toggleLock(doc: NuxeoDocument, wasLocked: boolean): void {
    this.toggle(
      doc,
      () => (wasLocked ? this.detail.unlockDocument(doc.uid) : this.detail.lockDocument(doc.uid)),
      {
        done: () => (wasLocked ? 'browse.header-actions.unlocked' : 'browse.header-actions.locked'),
        failed: (err) => {
          const status = (err as { status?: number } | null)?.status;
          if (status === 403) {
            return wasLocked
              ? 'common.lock.unlock-no-permission'
              : 'common.lock.lock-no-permission';
          }
          if (status === 409) {
            return wasLocked ? 'common.lock.locked-by-another-user' : 'common.lock.already-locked';
          }
          return 'browse.header-actions.lock-failed';
        },
      },
    );
  }

  /** Notify Me: subscribes to the document's changes, or stops. */
  private toggleSubscription(doc: NuxeoDocument, wasSubscribed: boolean): void {
    this.toggle(
      doc,
      () => (wasSubscribed ? this.detail.unsubscribe(doc.uid) : this.detail.subscribe(doc.uid)),
      {
        done: () =>
          wasSubscribed
            ? 'browse.message.unsubscribed'
            : 'browse.message.subscribed-to-notifications',
        failed: () => 'browse.message.failed-to-update-notifications',
      },
    );
  }

  /**
   * A favourite, lock or subscription change: refused while another such change is in
   * flight (the menu disables the entry meanwhile), marked in flight until it ends, and reported as
   * `updated` once it has succeeded.
   */
  private toggle<T>(
    doc: NuxeoDocument,
    request: () => Observable<T>,
    keys: { done: (result: T) => string; failed: (err: unknown) => string },
  ): void {
    // As Browse: one toggle at a time, whichever document; the viewer's menu disables them meanwhile.
    if (this.changes.inFlight().size > 0) return;
    this.changes.begin(doc.uid);
    request()
      .pipe(
        finalize(() => this.changes.end(doc.uid)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          this.changes.updated(doc.uid);
          this.toast.show(
            this.translate.instant(keys.done(result), { name: nxsDocumentName(doc) }),
          );
        },
        error: (err: unknown) => this.toast.error(this.translate.instant(keys.failed(err))),
      });
  }

  /** A failed operation, said as Browse says it: a refusal as such, anything else as `key`. */
  private failed(err: unknown, key: string): void {
    this.toast.error(
      this.translate.instant(isPermissionDeniedError(err) ? PERMISSION_DENIED_KEY : key),
    );
  }
}
