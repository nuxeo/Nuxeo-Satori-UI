import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { COLLECTION_NAME_MAX_LENGTH, validateCollectionName } from '@nuxeo/satori-platform/ui';

/** What the dialog needs: the names the collections already have, to refuse a duplicate. */
export interface NewCollectionDialogData {
  readonly existingNames: readonly string[];
}

/**
 * Asks for the name of a new collection, as a `MatDialog`. It closes with the trimmed name when the
 * user presses Create, and with nothing when they cancel. It creates nothing itself: the page does,
 * so a failed request can be reported where the user is.
 *
 * An empty name and a name another collection has are refused, in the dialog, with the reason on the
 * line under the field.
 */
@Component({
  selector: 'lib-new-collection-dialog',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslatePipe,
  ],
  templateUrl: './new-collection-dialog.html',
  styleUrl: './new-collection-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewCollectionDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<NewCollectionDialogComponent, string>>(MatDialogRef);
  private readonly data = inject<NewCollectionDialogData>(MAT_DIALOG_DATA);
  private readonly translate = inject(TranslateService);

  protected readonly maxLength = COLLECTION_NAME_MAX_LENGTH;
  protected readonly name = signal('');
  /** The reason the name was refused, already translated, or blank. */
  protected readonly error = signal('');
  /** Cancel closes with nothing, so a caller checking the result sees no name. */
  protected readonly cancelResult = undefined;

  protected create(): void {
    const name = this.name().trim();
    const problem = validateCollectionName(name, this.data.existingNames);
    if (problem === 'empty') {
      this.error.set(this.translate.instant('collections.new-collection-dialog.name-required'));
      return;
    }
    if (problem === 'duplicate') {
      this.error.set(this.translate.instant('collections.new-collection-dialog.name-taken'));
      return;
    }
    this.dialogRef.close(name);
  }
}
