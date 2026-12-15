import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  COLLECTION_NAME_MAX_LENGTH,
  FieldErrorComponent,
  NEW_COLLECTION_NAME_MAX_LENGTH,
  validateCollectionName,
} from '@nuxeo/satori-platform/ui';

/** What the dialog needs: the names the collections already have, to refuse a duplicate. */
export interface NewCollectionDialogData {
  readonly existingNames: readonly string[];
}

/**
 * Asks for the name of a new collection, as a `MatDialog`. It closes with the trimmed name when the
 * user presses Create, and with nothing when they cancel. It creates nothing itself: the page does,
 * so a failed request can be reported where the user is.
 *
 * An empty name, one over 80 characters and one another collection has are refused, in the dialog,
 * with the reason under the field and the field itself marked, as the design draws an error. Focus
 * goes back to the field.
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
    FieldErrorComponent,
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

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  /** The input stops typing here; a name over `NEW_COLLECTION_NAME_MAX_LENGTH` is refused, saying by how much. */
  protected readonly maxLength = COLLECTION_NAME_MAX_LENGTH;
  protected readonly name = signal('');
  /** The reason the name was refused, already translated, or blank. */
  protected readonly error = signal('');
  /** Shows the field in error — its outline and label — whenever there is a reason. */
  protected readonly matcher: ErrorStateMatcher = { isErrorState: () => this.error() !== '' };
  /** Cancel closes with nothing, so a caller checking the result sees no name. */
  protected readonly cancelResult = undefined;

  /**
   * A field is not marked wrong before the person has tried (UX guide, "Error handling in forms"):
   * nothing is checked while typing until a reason has been shown, and then it is checked at every
   * key, so the reason goes the moment the name is right.
   */
  protected onInput(value: string): void {
    this.name.set(value);
    if (this.error()) this.error.set(this.reasonFor(value) ?? '');
  }

  protected create(): void {
    const name = this.name().trim();
    const reason = this.reasonFor(name);
    if (reason) {
      this.error.set(reason);
      // Focus goes to the first problem, so the person can fix it without looking for it.
      this.field()?.nativeElement.focus();
      return;
    }
    this.dialogRef.close(name);
  }

  /** Why the name cannot be used — what to do, not only what is wrong — or `null`. */
  private reasonFor(value: string): string | null {
    const name = value.trim();
    const t = (key: string, params?: object): string =>
      this.translate.instant(`collections.new-collection-dialog.${key}`, params);
    switch (validateCollectionName(name, this.data.existingNames, NEW_COLLECTION_NAME_MAX_LENGTH)) {
      case 'empty':
        return t('name-required');
      case 'too-long':
        return t('name-too-long', {
          count: name.length - NEW_COLLECTION_NAME_MAX_LENGTH,
          max: NEW_COLLECTION_NAME_MAX_LENGTH,
        });
      case 'duplicate':
        return t('name-taken-named', { name });
      default:
        return null;
    }
  }
}
