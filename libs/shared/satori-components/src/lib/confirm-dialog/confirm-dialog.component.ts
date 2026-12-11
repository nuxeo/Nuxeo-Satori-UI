import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslatePipe } from '@ngx-translate/core';

/** What the confirm dialog says, already translated. */
export interface NxsConfirmDialogData {
  /** The heading, such as "Delete user". */
  readonly title: string;
  /** The question, such as `Delete user "jdoe"?`. */
  readonly message: string;
  /** The button that confirms, such as "Delete". */
  readonly confirmLabel: string;
  /**
   * A checkbox the user must tick before the confirm button is enabled, such as "I understand this
   * cannot be undone." — the UX guide's pattern for a deletion with no Undo (Components, "Expired
   * Records dialogs", Delete permanently). Absent, there is none and the button is enabled.
   */
  readonly acknowledgement?: string;
  /** Fills the confirm button with the error colour (`--mat-sys-error`), for a destructive action. */
  readonly destructive?: boolean;
}

/**
 * Asks the user to confirm an action that cannot be undone, as a `MatDialog`. It closes with `true`
 * when the user confirms and with nothing when they cancel, so `afterClosed()` tests for `true`.
 * The dialog does nothing else: the caller performs the action. With an `acknowledgement` the confirm
 * button stays disabled until its checkbox is ticked.
 */
@Component({
  selector: 'nxs-confirm-dialog',
  standalone: true,
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.scss',
  imports: [MatButtonModule, MatCheckboxModule, MatDialogModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-confirm-dialog',
    '[class.nxs-confirm-dialog--acknowledge]': '!!data.acknowledgement',
  },
})
export class NxsConfirmDialogComponent {
  private readonly dialogRef = inject<MatDialogRef<NxsConfirmDialogComponent, true>>(MatDialogRef);
  /** Cancel closes with nothing: undefined, so a caller checking for a result sees no confirmation. */
  protected readonly cancelResult = undefined;
  protected readonly data = inject<NxsConfirmDialogData>(MAT_DIALOG_DATA);
  /** Whether the acknowledgement is ticked; always `true` when there is none to tick. */
  protected readonly acknowledged = signal(!this.data.acknowledgement);

  protected confirm(): void {
    if (!this.acknowledged()) return;
    this.dialogRef.close(true);
  }
}
