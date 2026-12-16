import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ViewEncapsulation,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef, type MatDialogConfig } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';

import {
  NXS_PERMISSIONS_PANEL_ID,
  NxsDocumentHistoryComponent,
  NxsErrorStateComponent,
  NxsPermissionsPanelComponent,
  NxsSpinnerComponent,
  nxsErrorStatus,
  provideNxsToast,
  type NxsErrorStatus,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import {
  DocumentDetailService,
  canManageDocumentPermissions,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { BackTitleComponent } from '../back-title/back-title.component';
import { ExternalSharesComponent } from '../external-shares/external-shares.component';
import { PageIntroComponent } from '../page-intro/page-intro.component';

/** Which of the file's screens this is: its Permissions or its History. */
export type ViewerScreenKind = 'permissions' | 'history';

/** The file the screen is about, and which screen; Permissions when `kind` is left out. */
export interface ViewerPermissionsScreenData {
  readonly uid: string;
  readonly title: string;
  readonly kind?: ViewerScreenKind;
}

/** The overlay pane's class; the screen's stylesheet makes that pane fill the window. */
export const VIEWER_PERMISSIONS_SCREEN_PANEL = 'lib-viewer-permissions-screen-panel';

/** Where Escape belongs to what the user is editing, not to Back. */
const VIEWER_PERMISSIONS_EDITING = 'form, input, textarea, select, [contenteditable="true"]';

/**
 * The viewer's More actions button, where Back puts focus (behaviours.md: "Back and Escape return to
 * the row (or the More button)"). What had focus when the screen opened was the menu's Permissions
 * item, gone by the time it closes; the dialog's default would give focus to nothing, and the viewer
 * would take it on its own screen. Scoped to the viewer's title bar, so the page header's More
 * button behind the viewer is never the one chosen.
 */
const VIEWER_MORE_BUTTON = 'nxs-viewer-title-bar .nxs-document-toolbar__more';

/**
 * How the viewer opens the screen: over the whole window, above the viewer. Escape and Back close
 * it, and focus goes back to the viewer's More button.
 */
export const VIEWER_PERMISSIONS_SCREEN_CONFIG: MatDialogConfig = {
  width: '100vw',
  height: '100vh',
  maxWidth: '100vw',
  maxHeight: '100vh',
  panelClass: VIEWER_PERMISSIONS_SCREEN_PANEL,
  autoFocus: 'first-tabbable',
  restoreFocus: VIEWER_MORE_BUTTON,
};

/**
 * The file's Permissions or History screen, opened from the full-screen viewer's More actions
 * (design repo, behaviours.md "Permissions and History for files and folders": "a full-screen layer
 * with a back arrow, the item's name as the subtitle and, on Permissions, an Add permission primary
 * button in the bar … From the preview screen, Back returns to the preview").
 *
 * History is `nxs-document-history` in its screen layout, the five filters over a table that fills
 * the window, as on a collection's History screen; it reads the file's events itself.
 *
 * The same layout as a collection's Permissions screen: the local and inherited entries are the
 * `nxs-` panel, by its registered ID so a customer library can replace it, and the external-users
 * card is under it. It closes with `true` when anything changed, so the viewer reads the file
 * again. The server checks every read and write; this screen only decides what to draw.
 */
@Component({
  selector: 'lib-viewer-permissions-screen',
  standalone: true,
  imports: [
    BackTitleComponent,
    ExtensionOutletComponent,
    ExternalSharesComponent,
    MatButtonModule,
    NxsDocumentHistoryComponent,
    NxsErrorStateComponent,
    NxsPermissionsPanelComponent,
    NxsSpinnerComponent,
    PageIntroComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast()],
  templateUrl: './viewer-permissions-screen.component.html',
  styleUrl: './viewer-permissions-screen.component.scss',
  // Unencapsulated so the stylesheet reaches the overlay pane it is opened in; every selector is
  // under the pane's or the host's class.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lib-viewer-permissions-screen' },
})
export class ViewerPermissionsScreenComponent {
  private readonly dialogRef =
    inject<MatDialogRef<ViewerPermissionsScreenComponent, boolean>>(MatDialogRef);
  private readonly details = inject(DocumentDetailService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = inject<ViewerPermissionsScreenData>(MAT_DIALOG_DATA);
  protected readonly permissionsPanelId = NXS_PERMISSIONS_PANEL_ID;
  protected readonly kind: ViewerScreenKind = this.data.kind ?? 'permissions';

  protected readonly file = signal<NuxeoDocument | null>(null);
  protected readonly error = signal<NxsErrorStatus | null>(null);
  /** Counts presses of Add permission, which the permissions panel answers by opening its editor. */
  protected readonly addRequests = signal(0);
  /**
   * Whether Add permission is offered: the panel's own rule for editing (a version's permissions
   * are its live document's, and changing them needs the right to), so the button is never one the
   * panel would ignore.
   */
  protected readonly canAddPermission = computed(() => {
    const file = this.file();
    return !!file && file.isVersion !== true && canManageDocumentPermissions(file);
  });

  /** Whether a permission or a share changed while the screen was open. */
  private changed = false;
  /** Counts the reads asked for, so only the newest one's answer is used. */
  private loadId = 0;

  /** The panel's and the shares card's report of a change: read the file again. */
  protected readonly reload = (): void => {
    this.changed = true;
    this.load();
  };

  /** Whether the panel has a write in flight, and whether Back was pressed during it. */
  private panelBusy = false;
  private backWanted = false;

  /**
   * The panel's report of a write in flight. Closing the screen then would destroy the panel, cut
   * the rest of a batch of writes short and drop its change notice, so Back waits for it.
   */
  protected readonly busyChanged = (busy: boolean): void => {
    this.panelBusy = busy;
    if (!busy && this.backWanted) this.back();
  };

  /** Retry after a failed read: nothing changed. */
  protected readonly retry = (): void => this.load();

  constructor() {
    // Escape is Back, so the dialog closes with what changed; the dialog's own Escape would close
    // it with no result. Escape in a field (the permissions editor, History's filters) leaves the
    // screen open: the field holds what the user typed. Something that handled Escape
    // itself (an autocomplete panel) marks the event, and the screen stays too.
    this.dialogRef.disableClose = true;
    this.dialogRef
      .keydownEvents()
      .pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (event.target instanceof Element && event.target.closest(VIEWER_PERMISSIONS_EDITING))
          return;
        event.preventDefault();
        this.back();
      });
    // History reads the file's events itself; only Permissions needs the file, with its ACLs.
    if (this.kind === 'permissions') this.load();
  }

  protected load(): void {
    const id = ++this.loadId;
    this.error.set(null);
    this.details
      .getFullDocument(this.data.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (id === this.loadId) this.file.set(doc);
        },
        error: (error: unknown) => {
          if (id === this.loadId) this.error.set(nxsErrorStatus(error));
        },
      });
  }

  protected back(): void {
    if (this.panelBusy) {
      this.backWanted = true;
      return;
    }
    this.dialogRef.close(this.changed);
  }
}
